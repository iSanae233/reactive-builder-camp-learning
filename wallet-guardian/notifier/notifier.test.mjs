import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,stat,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {freshState,stageSnapshot,stageUnavailable,markDelivered,reconcileConfig} from './engine.mjs';
import {deliverPending,pollObservers,runNotificationCycle} from './worker.mjs';
import {telegramSender,discoverPrivateChats,validateChatId} from './telegram.mjs';
import {acquireStateLock,loadNotifierState,saveNotifierState,recipientFingerprint} from './storage.mjs';
import {makeNotifierConfig,validateNotifierConfig} from '../dashboard/notifier-config.mjs';
import {makeProfile,exportAlertPolicy} from '../dashboard/personal.mjs';
const address=n=>'0x'+BigInt(n).toString(16).padStart(40,'0');
const hash=n=>'0x'+BigInt(n).toString(16).padStart(64,'0');
const observer=address(10),wallet=address(11),token=address(12);
const policy=exportAlertPolicy(makeProfile({name:'Synthetic test',chainId:11155111,address:wallet,token,decimals:6,allowanceLimit:'1',transferLimit:'2',unfamiliarSpenderHigh:true}));
const config=validateNotifierConfig(makeNotifierConfig([{observer,policy}]));
const event=(n,block,risk='High')=>({id:hash(n),reactiveTx:hash(n+100),sourceTx:hash(n+200),block:String(block),risk,kind:'Transfer',reason:'Transfer above limit',revision:'2'});
const snapshot=(head,events,changes={})=>({observer,head:String(head),from:'1',events,active:true,remaining:'10',balance:'1000000000000000000',reserves:'0',debt:'0',...changes});
const quote={block:'100',priceWei:'100000000000',coefficientPer1000:'1000',extraGas:'100000',maxChargeGas:'50000'};
test('config validates explicit testnet scope and excludes credentials',()=>{
 assert.equal(config.observers[0].profile.allowanceLimit,'1000000');
 assert.throws(()=>makeNotifierConfig([{observer,policy},{observer,policy}]),/Duplicate/);
 assert.throws(()=>validateNotifierConfig({...makeNotifierConfig([{observer,policy}]),botToken:'secret'}),/environment variables/);
 assert.throws(()=>makeNotifierConfig([{observer,policy:{...policy,environment:'production'}}]),/Development/);
 assert.throws(()=>validateChatId('-100123'),/private chat/);
});
test('confirmed High notifications are queued once, initial history excluded, cursor retained across send failure',async()=>{
 let state=stageSnapshot(freshState('test'),observer,snapshot(100,[event(1,70),event(2,95)]),quote,config);
 assert.equal(state.outbox.length,0);
 state=stageSnapshot(state,observer,snapshot(108,[event(1,70),event(2,95),event(3,96,'Info')]),quote,config);
 assert.equal(state.outbox.length,1);assert.match(state.outbox[0].text,/confirmed high-risk/);assert.match(state.outbox[0].text,new RegExp(hash(102)));
 const failed=await deliverPending(state,{send:async()=>{throw Error('network')},save:async()=>{throw Error('must not save')}});
 assert.equal(failed.failed,true);assert.equal(failed.state.outbox.length,1);
 let delivered=0;const done=await deliverPending(failed.state,{send:async()=>{delivered++},save:async s=>assert.equal(s.outbox.length,0)});
 assert.equal(delivered,1);assert.equal(done.state.outbox.length,0);
 assert.equal(stageSnapshot(done.state,observer,snapshot(109,[event(2,95)]),quote,config).outbox.length,0);
});
test('health changes generate one alert; gap reported; stale fee quote cannot clear funding warning',()=>{
 let s=stageSnapshot(freshState('test'),observer,snapshot(100,[],{balance:'1'}),quote,config);
 assert.equal(s.bindings[observer].health,'funding-low');assert.equal(s.outbox.length,1);
 s=markDelivered(s,s.outbox[0].id);
 s=stageSnapshot(s,observer,snapshot(110,[],{balance:'1'}),null,config);
 assert.equal(s.bindings[observer].health,'funding-low');assert.equal(s.outbox.length,0);
 s=stageSnapshot(s,observer,snapshot(200,[],{from:'150',debt:'1'}),quote,config);
 assert.equal(s.bindings[observer].health,'debt');assert.equal(s.outbox.length,2);
 s=stageUnavailable(s,observer);assert.equal(s.outbox.length,3);
 assert.equal(stageUnavailable(s,observer).outbox.length,3);
 assert.equal(reconcileConfig(s,[]).outbox.length,0);
});
test('poll continues when fee quote unavailable; policy mismatch produces health warning, not a risk event',async()=>{
 let s=freshState('test');
 const r=await pollObservers(s,config,{readQuote:async()=>{throw Error()},readSnapshot:async()=>{throw Error()}});
 assert.equal(r.failures,1);assert.equal(r.state.bindings[observer].health,'unavailable');assert.match(r.state.outbox[0].text,/policy no longer matches/);
});
test('Telegram uses explicit private chat, fixed host, plain text and redacted errors',async()=>{
 const tok='123456:synthetic_example_token',chat='123456789';
 let seen;
 const sender=telegramSender(tok,chat,async(url,options)=>{
  seen={url,body:JSON.parse(options.body),redirect:options.redirect};
  return {ok:true,json:async()=>({ok:true,result:{message_id:1,chat:{id:123456789,type:'private'}}})};
 });
 await sender('Test message');
 assert.equal(seen.url,'https://api.telegram.org/bot'+tok+'/sendMessage');assert.equal(seen.body.chat_id,chat);
 assert.equal(seen.body.parse_mode,undefined);assert.equal(seen.redirect,'error');
 await assert.rejects(telegramSender(tok,chat,async()=>{throw Error(tok)})('Test'),e=>!e.message.includes(tok)&&/unavailable/.test(e.message));
 assert.deepEqual(await discoverPrivateChats(tok,async()=>({ok:true,json:async()=>({ok:true,result:[{message:{chat:{id:123456789,type:'private'},text:'not returned'}},{message:{chat:{id:-123,type:'group'}}}]})})),[chat]);
});
test('atomic state file is private, locked and bound to recipient',async()=>{
 const root=await mkdtemp(join(tmpdir(),'wg-notifier-test-')),path=join(root,'state.json');
 const recipient=recipientFingerprint('123456:synthetic_example_token','123456789');
 const release=await acquireStateLock(path);
 try{
  await assert.rejects(acquireStateLock(path),/locked/);
  let s=await loadNotifierState(path,recipient);
  s=stageSnapshot(s,observer,snapshot(100,[event(1,80)]),quote,{...config,notifyExisting:true});
  await saveNotifierState(path,s);
  assert.equal((await stat(path)).mode&0o777,0o600);
  assert.deepEqual(await loadNotifierState(path,recipient),s);
  assert.ok(!(await readFile(path,'utf8')).includes('synthetic_example_token'));
  await assert.rejects(loadNotifierState(path,'different'),/recipient changed/);
 }finally{await release();await rm(root,{recursive:true,force:true});}
});

test('delivery failure preserves pending notices and still persists fresh observations',async()=>{
 const settings={...config,notifyExisting:true};
 const initial=stageSnapshot(freshState('test'),observer,snapshot(100,[event(1,80)]),quote,settings);
 let attempts=0,saved;
 const result=await runNotificationCycle(initial,settings,{
   send:async()=>{attempts++;throw Error('temporary unavailable');},
   save:async state=>{saved=state;},
   readQuote:async()=>quote,
   readSnapshot:async()=>snapshot(120,[event(1,80),event(2,102)])
 });
 assert.equal(attempts,1);
 assert.equal(result.failed,true);
 assert.equal(saved.bindings[observer].cursor,'108');
 assert.equal(saved.outbox.length,2);
 assert.deepEqual(result.state,saved);
});
test('a snapshot staging error does not discard healthy observers',async()=>{
 const second=address(20);
 const settings={...config,notifyExisting:true,observers:[...config.observers,{...config.observers[0],observer:second}]};
 const result=await pollObservers(freshState('test'),settings,{
   readQuote:async()=>quote,
   readSnapshot:async(_,id)=>id===observer?snapshot(100,[],{from:'101'}):snapshot(100,[event(2,80)],{observer:second})
 });
 assert.equal(result.failures,1);
 assert.equal(result.state.bindings[observer],undefined);
 assert.equal(result.state.bindings[second].cursor,'88');
 assert.equal(result.state.outbox.length,1);
});

test('isolated vault state transitions are announced once; confirmed risk references matching hold evidence',()=>{
 const vault={address:address(99),balance:'1000',locked:true,transitions:[{kind:'applied',id:hash(2),reactiveTx:hash(102)}]};
 let s=stageSnapshot(freshState('test'),observer,snapshot(100,[],{vault:{...vault,locked:false,transitions:[]}}),quote,config);
 assert.equal(s.outbox.length,0);
 s=stageSnapshot(s,observer,snapshot(120,[event(2,100)],{vault}),quote,config);
 assert.equal(s.bindings[observer].vaultStatus,'held');assert.equal(s.outbox.length,2);
 assert.ok(s.outbox.some(m=>/withdrawal hold active/.test(m.text)));
 assert.ok(s.outbox.some(m=>/isolated test vault hold applied/.test(m.text)));
 for(const m of [...s.outbox])s=markDelivered(s,m.id);
 s=stageSnapshot(s,observer,snapshot(121,[event(2,100)],{vault}),quote,config);
 assert.equal(s.outbox.length,0);
 s=stageSnapshot(s,observer,snapshot(140,[],{vault:{...vault,locked:false,transitions:[]}}),quote,config);
 assert.equal(s.bindings[observer].vaultStatus,'available');assert.match(s.outbox[0].text,/no longer held/);
});
