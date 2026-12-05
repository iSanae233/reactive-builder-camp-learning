#!/usr/bin/env node
// Run locally or on a trusted always-on host. Dry-run is the default; no secrets in config.
import { readFile } from 'node:fs/promises';
import { resolve,join } from 'node:path';
import { homedir } from 'node:os';
import { setTimeout as sleep } from 'node:timers/promises';
import { recoveryNotificationRecord,pollRecoveryNotifications } from '../notifier/recovery.mjs';
import { validateNotifierConfig } from '../dashboard/notifier-config.mjs';
import { freshState,reconcileConfig } from '../notifier/engine.mjs';
import { pollObservers,runNotificationCycle,deliverPending } from '../notifier/worker.mjs';
import { telegramSender,discoverPrivateChats,validateBotToken,validateChatId } from '../notifier/telegram.mjs';
import { acquireStateLock,loadNotifierState,saveNotifierState,recipientFingerprint } from '../notifier/storage.mjs';

const usage='Usage: node script/telegram-notifier.mjs --config <config.json> [--state <local-state.json>] [--watch] [--send]\n       node script/telegram-notifier.mjs --discover-chat\n       node script/telegram-notifier.mjs --recovery-run recovery-testnet-run.json [--state <separate-state.json>] [--send --watch]';
function parse(args){
 const opts={state:join(homedir(),'.local','state','wallet-guardian','telegram-state.json'),watch:false,send:false};
 for(let i=0;i<args.length;i++){
   const arg=args[i];
   if(['--config','--state','--recovery-run'].includes(arg)){if(!args[i+1]||args[i+1].startsWith('--'))throw Error(usage);opts[arg.slice(2)]=args[++i];}
   else if(arg==='--watch')opts.watch=true;
   else if(arg==='--send')opts.send=true;
   else if(arg==='--discover-chat')opts.discover=true;
   else if(arg==='--help')opts.help=true;
   else throw Error(usage);
 }
 return opts;
}
async function main(){
 const opts=parse(process.argv.slice(2));
 if(opts.help){console.log(usage);return;}
 if(opts.discover){
   if(opts.config||opts.send||opts.watch)throw Error(usage);
   const chats=await discoverPrivateChats(validateBotToken(process.env.TELEGRAM_BOT_TOKEN));
   console.log(chats.length?chats.join('\n'):'No private chat found. Send /start to your own bot, then try again.');
   return;
 }
 if(!!opts.config===!!opts['recovery-run'])throw Error('Use either --config or --recovery-run');
 const text=await readFile(resolve(opts.config??opts['recovery-run']),'utf8');
 if(text.length>500_000)throw Error('Notifier configuration exceeds size limit');
 const recovery=opts['recovery-run']?recoveryNotificationRecord(JSON.parse(text)):null;
 const config=recovery?{pollSeconds:60,observers:[{observer:recovery.reactive}]}:validateNotifierConfig(JSON.parse(text));
 if(!opts.send&&opts.watch)throw Error('Dry-run is a single poll. Use --send --watch only after configuring your own private chat.');
 const statePath=resolve(opts.state);
 let release=async()=>{},state=freshState('dry-run'),send=null;
 if(opts.send){
   const token=validateBotToken(process.env.TELEGRAM_BOT_TOKEN),chat=validateChatId(process.env.TELEGRAM_CHAT_ID);
   send=telegramSender(token,chat);
   release=await acquireStateLock(statePath);
   try{
     state=await loadNotifierState(statePath,recipientFingerprint(token,chat));
     // Explicitly removed observers must never be sent from an older queued configuration.
     state=reconcileConfig(state,config.observers);
     await saveNotifierState(statePath,state);
   }
   catch(error){await release();throw error;}
 }
 const controller=new AbortController();
 const stop=()=>controller.abort();
 process.once('SIGINT',stop);process.once('SIGTERM',stop);
 try{
   do{
     try{
       if(recovery){
         state=await pollRecoveryNotifications(state,recovery,{notifyExisting:!opts.send});
         if(!opts.send){console.log('Recovery dry-run: '+state.outbox.length+' messages; no Telegram requests.');for(const m of state.outbox)console.log('\n'+m.text);}
         else {await saveNotifierState(statePath,state);const result=await deliverPending(state,{send,save:s=>saveNotifierState(statePath,s),onStatus:console.log});state=result.state;if(result.failed&&!opts.watch)process.exitCode=1;}
       }else if(!opts.send){
         const polled=await pollObservers(state,config,{onStatus:console.log});
         state=polled.state;
         console.log('Dry-run: '+state.outbox.length+' message(s); no Telegram API calls and no saved cursor.');
         for(const m of state.outbox)console.log('\n'+m.text);
         if(polled.failures)process.exitCode=1;
       }else{
         const result=await runNotificationCycle(state,config,{send,save:s=>saveNotifierState(statePath,s),onStatus:console.log});
         state=result.state;
         console.log('Delivered '+result.delivered+'; pending '+state.outbox.length+'.');
         if((result.failed||result.failures)&&!opts.watch)process.exitCode=1;
       }
     }catch{
       // Keep credentials and upstream response bodies out of logs.
       console.error('Notifier poll could not complete. Check local state, queue capacity and read-only RPC availability.');
       // Do not resume using stale in-memory state after a failed durable write.
       process.exitCode=1;break;
     }
     if(opts.watch&&!controller.signal.aborted)await sleep(config.pollSeconds*1000,undefined,{signal:controller.signal}).catch(()=>{});
   }while(opts.watch&&!controller.signal.aborted);
 }finally{
   process.removeListener('SIGINT',stop);process.removeListener('SIGTERM',stop);
   await release();
 }
}
main().catch(()=>{console.error('Notifier configuration or local state unavailable. Use --help and inspect your local configuration; no credentials are logged.');process.exitCode=1;});
