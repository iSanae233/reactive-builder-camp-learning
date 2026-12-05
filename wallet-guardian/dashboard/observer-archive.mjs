import { normalizeAddress, UINT256_MAX } from './model.mjs';

const HASH=/^0x[0-9a-f]{64}$/;
const INTEGER=/^(0|[1-9]\d{0,77})$/;
const CONFIRMATIONS=12n;
const MAX_BINDINGS=60, MAX_EVENTS=100, MAX_TOTAL=600;
const REASONS=new Set(['Known recipient','Unfamiliar recipient','Transfer above limit','Zero allowance','Expected approval','Unfamiliar spender','Allowance above limit','Unlimited allowance']);
const integer=v=>typeof v==='string'&&INTEGER.test(v)&&BigInt(v)<=UINT256_MAX;
const validEvent=e=>e&&HASH.test(e.id)&&HASH.test(e.sourceTx)&&HASH.test(e.reactiveTx)&&
  ['Transfer','Approval'].includes(e.kind)&&['Info','Review','High'].includes(e.risk)&&REASONS.has(e.reason)&&
  /^0x[0-9a-f]{40}$/.test(e.counterparty)&&integer(e.amount)&&integer(e.sourceIndex)&&integer(e.block)&&(e.revision===undefined||(integer(e.revision)&&e.revision!=='0'))&&
  (e.review===undefined||['acknowledged','follow-up'].includes(e.review));

export function validateArchive(archive, profiles) {
  if(archive===undefined)return [];
  if(!Array.isArray(archive)||archive.length>MAX_BINDINGS)throw new Error('Invalid local Reactive history');
  const keys=new Set(),profileIds=new Set(profiles.map(p=>p.id));
  let total=0;
  for(const binding of archive){
    if(!binding||!profileIds.has(binding.profileId)||!/^0x[0-9a-f]{40}$/.test(binding.observer)||
       !integer(binding.lastConfirmed)||typeof binding.gap!=='boolean'||typeof binding.truncated!=='boolean'||
       !Array.isArray(binding.events)||binding.events.length>MAX_EVENTS)throw new Error('Invalid local Reactive history');
    const key=binding.profileId+':'+binding.observer;
    if(keys.has(key))throw new Error('Duplicate archived observer');
    keys.add(key);total+=binding.events.length;
    const ids=new Set();
    for(const event of binding.events){
      if(!validEvent(event)||BigInt(event.block)>BigInt(binding.lastConfirmed)||ids.has(event.id))throw new Error('Invalid archived observer event');
      ids.add(event.id);
    }
  }
  if(total>MAX_TOTAL)throw new Error('Local Reactive history exceeds its storage limit');
  return archive;
}

const newest=(a,b)=>BigInt(a.block)===BigInt(b.block)?a.id.localeCompare(b.id):BigInt(a.block)>BigInt(b.block)?-1:1;

// Only archive confirmed observations. Reconcile the overlapping range so removed
// logs do not remain as confirmed history. No claim of irreversible chain finality.
export function mergeObserverHistory(state,profileId,snapshot){
  const archive=validateArchive(state.observerArchive,state.profiles);
  const observer=normalizeAddress(snapshot.observer);
  const key=b=>b.profileId===profileId&&b.observer===observer;
  const old=archive.find(key);
  if(!state.profiles.some(p=>p.id===profileId))throw new Error('Unknown profile for observer history');
  if(!integer(snapshot.head)||!integer(snapshot.from)||BigInt(snapshot.from)>BigInt(snapshot.head)||
     !Array.isArray(snapshot.events)||snapshot.events.some(e=>!validEvent(e)||BigInt(e.block)<BigInt(snapshot.from)||BigInt(e.block)>BigInt(snapshot.head)))
    throw new Error('Invalid observer snapshot');
  const head=BigInt(snapshot.head),from=BigInt(snapshot.from);
  if(head<CONFIRMATIONS||head-CONFIRMATIONS<from)return {state,newHigh:[]};
  const end=head-CONFIRMATIONS;
  if(old&&end<BigInt(old.lastConfirmed))throw new Error('Observer confirmation cursor moved backwards; retry later');
  const confirmed=snapshot.events.filter(e=>BigInt(e.block)<=end);
  const previousIds=new Set(old?.events.map(e=>e.id)??[]);
  const newHigh=old?confirmed.filter(e=>e.risk==='High'&&!previousIds.has(e.id)&&BigInt(e.block)>BigInt(old.lastConfirmed)):[];
  const retained=(old?.events??[]).filter(e=>BigInt(e.block)<from);
  const previous=new Map((old?.events??[]).map(e=>[e.id,e]));
  const reconciled=confirmed.map(e=>{
    const prev=previous.get(e.id);
    // A changed chain decision requires review again; only retain review for identical evidence.
    return prev?.review&&['sourceTx','sourceIndex','reactiveTx','risk','reason','amount','counterparty','kind','revision','block'].every(k=>prev[k]===e[k])?{...e,review:prev.review}:e;
  });
  const merged=[...new Map([...retained,...reconciled].map(e=>[e.id,e])).values()].sort(newest);
  const next={profileId,observer,lastConfirmed:end.toString(),
    gap:!!old&&(old.gap||from>BigInt(old.lastConfirmed)+1n),truncated:!!old?.truncated||merged.length>MAX_EVENTS,
    events:merged.slice(0,MAX_EVENTS)};
  const updated=[next,...archive.filter(b=>!key(b))];
  // Do not silently drop older bindings; signal the capacity limit.
  if(updated.length>MAX_BINDINGS)throw new Error('Local observer history has reached its binding limit');
  let total=0;
  for(const b of updated){
    const room=Math.max(0,MAX_TOTAL-total);
    if(b.events.length>room){const i=updated.indexOf(b);updated[i]={...b,events:b.events.slice(0,room),truncated:true};}
    total+=Math.min(b.events.length,room);
  }
  return {state:{...state,observerArchive:updated},newHigh};
}

export function reviewObserverEvent(state,profileId,observer,id,decision){
  if(!['acknowledged','follow-up'].includes(decision))throw new Error('Invalid local review status');
  const archive=validateArchive(state.observerArchive,state.profiles);
  let found=false;
  const updated=archive.map(b=>b.profileId===profileId&&b.observer===observer?{...b,events:b.events.map(e=>{
    if(e.id!==id)return e;found=true;return {...e,review:decision};
  })}:b);
  if(!found)throw new Error('Observation not found');
  return {...state,observerArchive:updated};
}

export function lifecycle(snapshot){
  if(!snapshot)return {level:'unknown',title:'Not checked',detail:'Refresh the observer to read its current status.'};
  if(BigInt(snapshot.debt)>0n)return {level:'high',title:'Blocked by debt',detail:'Outstanding debt prevents Reactive execution. Refer to the official funding instructions.'};
  if(snapshot.cleanupPending)return {level:'review',title:'Cleanup pending',detail:'Observer is inactive, but subscription cleanup needs an owner retry. Existing vault hold is unchanged.'};
  if(!snapshot.active||BigInt(snapshot.remaining)===0n)return {level:'review',title:'Stopped',detail:'The observer is inactive or its observation limit is exhausted. Check the owner and subscription state before starting it again.'};
  if(BigInt(snapshot.balance)+BigInt(snapshot.reserves)===0n)return {level:'high',title:'No funds visible',detail:'Active flag is set, but no execution funds are visible. Future execution is not assured.'};
  return {level:'info',title:'Active flag set',detail:'No debt reported at this block. Remaining quota and funds are not a guarantee of future delivery.'};
}
