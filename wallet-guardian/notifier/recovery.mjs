// Independent, read-only recovery notifications. Never signs or retries a callback.
import {validateRecoveryPlan} from '../dashboard/allowance-recovery.mjs';
import {normalizeAddress} from '../dashboard/model.mjs';
import {readRecoverySnapshot,readRecoveryEvents} from '../dashboard/recovery-workspace.mjs';
import {formatTokenAmount} from '../dashboard/personal.mjs';
export function recoveryNotificationRecord(run){
 const plan=validateRecoveryPlan(run.plan,{allowExpired:true});
 const reactive=normalizeAddress(run.engine?.address),guardian=normalizeAddress(run.guardian?.address);
 if(/^0x0{40}$/.test(reactive)||/^0x0{40}$/.test(guardian))throw Error('Two deployed recovery contracts are required');
 return {plan,reactive,guardian};
}
export function stageRecoveryNotifications(state,record,snapshot,rounds,{notifyExisting=false}={}){
 const observer=record.reactive,previous=state.bindings[observer],messages=[];
 if(rounds.some(r=>r.error)||Object.keys(snapshot.errors??{}).length||!snapshot.engine||!snapshot.source)throw Error('Recovery RPC data unavailable; notification cursors retained');
 if(previous?.sourceCursor!==undefined&&!/^(0|[1-9]\d{0,19})$/.test(previous.sourceCursor))throw Error('Invalid recovery source cursor');
 const binding=previous??{cursor:null,sourceCursor:null,health:null,healthSequence:0};
 const heads=new Map(rounds.map(r=>[r.chainId,r.range?.to]));
 if(!heads.get(5318007)||!heads.get(11155111))throw Error('Confirmed recovery log windows unavailable');
 const add=(id,text)=>messages.push({observer,id:observer+':'+id,text:'Wallet Guardian · recovery\n'+text});
 for(const round of rounds){const cursor=round.chainId===5318007?binding.cursor:binding.sourceCursor;
  if(cursor===null||cursor===undefined){if(!notifyExisting)continue;}
  for(const e of round.events){if(cursor!==null&&cursor!==undefined&&BigInt(e.block)<=BigInt(cursor))continue;
   let text;
   if(e.kind==='observed'&&e.risk)text='Risk rule matched. This does not prove funds moved.';
   else if(e.kind==='callback')text=e.requested?'Callback requested. Await a recovery result.':'Callback request failed. Review the recorded risk; retries require owner confirmation.';
   else if(e.kind==='result')text=e.success?'Recovered '+formatTokenAmount(e.amount,record.plan.decimals)+' configured tokens to fixed Cold Wallet '+record.plan.config.coldWallet+'. This one-shot protection is complete.':'Recovery failed: '+e.reason+'. Funds movement was not established.';
   if(text)add(e.chainId+':'+e.tx+':'+e.logIndex,text+'\n'+(e.chainId===5318007?'https://lasna.reactscan.net/tx/':'https://sepolia.etherscan.io/tx/')+e.tx);
  }
 }
 const s=snapshot.source,e=snapshot.engine;
 const health=s.recovered?'recovered':BigInt(s.debt)>0n||BigInt(e.debt)>0n?'debt':Date.now()/1000>=Number(record.plan.config.expiresAt)?'expired':!s.armed||BigInt(s.allowance)===0n?'revoked':!e.active||BigInt(e.remaining)===0n?'stopped':'ok';
 const sequence=binding.healthSequence+(binding.health===health?0:1);
 if(binding.health!==health)add('health:'+sequence,({recovered:'Recovery completed; no further recovery is possible with this instance.',debt:'Execution blocked by debt. Fund the affected service provider.',expired:'Policy expired. Expiry does not revoke token allowance.',revoked:'Guardian is not armed or has no token permission.',stopped:'Monitoring stopped or observation budget exhausted. No new events are watched.',ok:'Recovery pair currently armed and monitoring.'})[health]);
 const existing=new Set(state.outbox.map(m=>m.id)),additions=messages.filter(m=>!existing.has(m.id));
 if(state.outbox.length+additions.length>200)throw Error('Notification queue full; cursors retained');
 // A reorg never advances a cursor past an unconfirmed window. Delivery can be duplicated after a crash.
 return {...state,bindings:{[observer]:{cursor:heads.get(5318007),sourceCursor:heads.get(11155111),health,healthSequence:sequence}},outbox:[...state.outbox,...additions]};
}
export async function pollRecoveryNotifications(state,record,options={}){
 const snapshot=await (options.readSnapshot??readRecoverySnapshot)(record);
 const rounds=await (options.readEvents??readRecoveryEvents)(record,snapshot);
 return stageRecoveryNotifications(state,record,snapshot,rounds,options);
}
