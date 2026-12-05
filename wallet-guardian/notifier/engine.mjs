import { assessObserverHealth } from '../dashboard/fee-budget.mjs';
const CONFIRMATIONS=12n,MAX_QUEUE=200;
const ADDRESS=/^0x[0-9a-f]{40}$/;
const HASH=/^0x[0-9a-f]{64}$/;
const NUMBER=/^(0|[1-9]\d{0,19})$/;
const HEALTH=new Set(['ok','stopped','debt','empty','quota-low','funding-low','cleanup-pending','unavailable','recovered','expired','revoked']);
const safeShort=a=>a.slice(0,8)+'…'+a.slice(-4);
export const freshState=recipient=>({schema:1,recipient,bindings:{},outbox:[]});
export function validateState(s,recipient){
  if(s?.schema!==1||s.recipient!==recipient||!s.bindings||typeof s.bindings!=='object'||Array.isArray(s.bindings)||
    Object.keys(s.bindings).length>20||!Array.isArray(s.outbox)||s.outbox.length>MAX_QUEUE)throw Error('Invalid notification state or recipient changed');
  for(const [key,b] of Object.entries(s.bindings)){
    if(!ADDRESS.test(key)||!b||!(b.cursor===null||typeof b.cursor==='string'&&NUMBER.test(b.cursor))||
       !(b.health===null||HEALTH.has(b.health))||!Number.isSafeInteger(b.healthSequence)||b.healthSequence<0||
       (b.vaultStatus!==undefined&&!['held','available'].includes(b.vaultStatus))||
       (b.vaultSequence!==undefined&&(!Number.isSafeInteger(b.vaultSequence)||b.vaultSequence<0)))throw Error('Invalid observer cursor');
  }
  const ids=new Set();
  for(const m of s.outbox){
    if(!m||!ADDRESS.test(m.observer)||typeof m.id!=='string'||m.id.length>240||ids.has(m.id)||
       typeof m.text!=='string'||m.text.length<1||m.text.length>3500)throw Error('Invalid notification outbox');
    ids.add(m.id);
  }
  return s;
}
export function reconcileConfig(state,observers){
  const allowed=new Set(observers.map(o=>o.observer));
  return {...state,bindings:Object.fromEntries(Object.entries(state.bindings).filter(([a])=>allowed.has(a))),outbox:state.outbox.filter(m=>allowed.has(m.observer))};
}
function stage(state,observer,messages,binding){
  const existing=new Set(state.outbox.map(m=>m.id));
  const additions=messages.filter(m=>!existing.has(m.id));
  if(state.outbox.length+additions.length>MAX_QUEUE)throw Error('Notification queue full; cursor not advanced');
  return {...state,bindings:{...state.bindings,[observer]:binding},outbox:[...state.outbox,...additions]};
}
const bindingFor=(state,observer)=>state.bindings[observer]??{cursor:null,health:null,healthSequence:0};
function healthMessage(observer,health,previous,sequence){
  return {observer,id:observer+':health:'+sequence,text:'Wallet Guardian · observer status\n'+safeShort(observer)+' · '+(previous==='unavailable'&&health.code==='ok'?'Read access recovered. ':previous&&health.code==='ok'?'Status recovered. ':'')+health.text+'\nhttps://lasna.reactscan.net/address/'+observer};
}
function appendHealth(messages,observer,binding,health){
  if(binding.health===health.code)return binding;
  const sequence=binding.healthSequence+1;
  if(health.code!=='ok'||binding.health!==null)messages.push(healthMessage(observer,health,binding.health,sequence));
  return {...binding,health:health.code,healthSequence:sequence};
}
export function stageUnavailable(state,observer){
  if(!ADDRESS.test(observer))throw Error('Invalid observer');
  const messages=[];
  const binding=appendHealth(messages,observer,bindingFor(state,observer),{code:'unavailable',text:'Observer data unavailable or policy no longer matches. Review configured rules and RPC status.'});
  return stage(state,observer,messages,binding);
}
function appendVaultStatus(messages,observer,binding,snapshot){
  const vault=snapshot.vault;
  if(!vault)return binding;
  if(!ADDRESS.test(vault.address)||typeof vault.locked!=='boolean'||typeof vault.balance!=='string'||!/^\d{1,78}$/.test(vault.balance))throw Error('Invalid vault snapshot');
  const status=vault.locked?'held':'available',previous=binding.vaultStatus;
  if(previous===status)return binding;
  const sequence=(binding.vaultSequence??0)+1;
  if(status==='held'||previous!==undefined){
    const headline=status==='held'?'Isolated test vault withdrawal hold active. Review the alert before releasing.':'Isolated test vault no longer held. Verify the intended owner action.';
    const latest=vault.transitions?.at(-1);
    const link=latest&&HASH.test(latest.reactiveTx)?'\nLatest transition: https://lasna.reactscan.net/tx/'+latest.reactiveTx:'';
    messages.push({observer,id:observer+':vault:'+sequence,text:'Wallet Guardian · test vault status\n'+headline+'\nVerified RPC snapshot at Lasna block '+snapshot.head+' (not finality). Hot wallet assets are outside this scope.\nhttps://lasna.reactscan.net/address/'+observer+link});
  }
  return {...binding,vaultStatus:status,vaultSequence:sequence};
}
export function stageSnapshot(state,observer,snapshot,quote,settings){
  if(!ADDRESS.test(observer)||snapshot.observer!==observer||!NUMBER.test(snapshot.head)||!NUMBER.test(snapshot.from)||
     !Array.isArray(snapshot.events)||snapshot.events.length>1000)throw Error('Invalid observer snapshot');
  let binding=bindingFor(state,observer);
  const messages=[];
  let health;
  try{health=assessObserverHealth(snapshot,quote,settings);}catch{health=assessObserverHealth(snapshot,null,settings);}
  if(!quote&&binding.health==='funding-low'&&health.code==='ok')health={code:'funding-low',text:'Fee quote unavailable; previous funding warning is not cleared.'};
  binding=appendHealth(messages,observer,binding,health);
  binding=appendVaultStatus(messages,observer,binding,snapshot);
  const head=BigInt(snapshot.head),from=BigInt(snapshot.from);
  if(from>head)throw Error('Invalid log window');
  if(head<CONFIRMATIONS||head-CONFIRMATIONS<from)return stage(state,observer,messages,binding);
  const end=head-CONFIRMATIONS;
  if(binding.cursor!==null&&end<BigInt(binding.cursor))throw Error('Confirmation cursor moved backwards');
  if(binding.cursor!==null&&from>BigInt(binding.cursor)+1n){
    messages.push({observer,id:observer+':gap:'+from,text:'Wallet Guardian · sync gap\n'+safeShort(observer)+' · Some blocks are outside the current retrieval window. Verify historical coverage.\nhttps://lasna.reactscan.net/address/'+observer});
  }
  const initial=binding.cursor===null,cursor=initial?null:BigInt(binding.cursor);
  const high=snapshot.events.filter(e=>{
    if(!HASH.test(e.id)||!HASH.test(e.reactiveTx)||!HASH.test(e.sourceTx)||!NUMBER.test(e.block)||
       !['Info','Review','High'].includes(e.risk)||!['Transfer','Approval'].includes(e.kind)||
       !['Known recipient','Unfamiliar recipient','Transfer above limit','Zero allowance','Expected approval','Unfamiliar spender','Allowance above limit','Unlimited allowance'].includes(e.reason)||
       e.revision!==undefined&&!NUMBER.test(e.revision))throw Error('Invalid risk event');
    const block=BigInt(e.block);
    if(block<from||block>head)throw Error('Risk event outside requested window');
    return e.risk==='High'&&block<=end&&((initial&&settings.notifyExisting)||(!initial&&block>cursor));
  }).sort((a,b)=>BigInt(a.block)<BigInt(b.block)?-1:BigInt(a.block)>BigInt(b.block)?1:a.id.localeCompare(b.id));
  if(new Set(high.map(e=>e.id)).size!==high.length)throw Error('Duplicate risk event');
  // Bounded plain-text digests; no wallet name, raw address lists, amounts or user-entered text.
  for(let i=0;i<high.length;i+=8){
    const group=high.slice(i,i+8);
    const lines=group.map(e=>e.kind+' · High · '+e.reason+(e.revision?' · revision '+e.revision:'')+((snapshot.vault?.transitions??[]).some(t=>t.kind==='applied'&&t.id===e.id&&t.reactiveTx===e.reactiveTx)?' · isolated test vault hold applied':'')+'\nSource: https://sepolia.etherscan.io/tx/'+e.sourceTx+'\nReactive: https://lasna.reactscan.net/tx/'+e.reactiveTx);
    messages.push({observer,id:observer+':risk:'+group[0].id+':'+group.at(-1).id,
      text:'Wallet Guardian · confirmed high-risk observations\n'+safeShort(observer)+' · '+group.length+' event(s)\n'+lines.join('\n\n')});
  }
  return stage(state,observer,messages,{...binding,cursor:end.toString()});
}
export function markDelivered(state,id){
  if(!state.outbox.some(m=>m.id===id))throw Error('Unknown notification');
  return {...state,outbox:state.outbox.filter(m=>m.id!==id)};
}
