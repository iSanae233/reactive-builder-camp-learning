import { readObserverSnapshot } from '../dashboard/reactive-reader.mjs';
import { readFeeQuote } from '../dashboard/fee-budget.mjs';
import { reconcileConfig, stageUnavailable, stageSnapshot, markDelivered } from './engine.mjs';

// Polling is bounded and strictly read-only; enqueue is durable before any delivery.
export async function pollObservers(state,config,{readSnapshot=readObserverSnapshot,readQuote=readFeeQuote,onStatus=()=>{}}={}){
  state=reconcileConfig(state,config.observers);
  let quote=null;
  try{quote=await readQuote();}catch{onStatus('Fee quote unavailable; risk observations remain enabled.');}
  let failures=0;
  for(const {observer,profile} of config.observers){
    let snapshot;
    try{snapshot=await readSnapshot(profile,observer);}
    catch{
      failures++;onStatus('Observer '+observer.slice(0,8)+' unavailable or configuration mismatch.');
      try{state=stageUnavailable(state,observer);}catch{onStatus('Observer status could not be queued; existing cursor retained.');}
      continue;
    }
    try{state=stageSnapshot(state,observer,snapshot,quote,config);}
    catch{
      failures++;onStatus('Observer '+observer.slice(0,8)+' snapshot could not be staged; existing cursor retained.');
      continue;
    }
    onStatus('Observer '+observer.slice(0,8)+' · block '+snapshot.head+' · '+snapshot.events.length+' recent decisions · '+state.bindings[observer].health);
  }
  return {state,failures};
}
export async function deliverPending(state,{send,save,maxMessages=6,onStatus=()=>{}}){
  let delivered=0;
  while(state.outbox.length&&delivered<maxMessages){
    const message=state.outbox[0];
    try{await send(message.text);}catch{onStatus('Telegram delivery unavailable; pending messages retained.');return {state,delivered,failed:true};}
    // If delivery was accepted but persistence fails, retry may duplicate a message.
    // Do not continue delivering subsequent messages before saving the acknowledgment.
    const next=markDelivered(state,message.id);
    await save(next);
    state=next;delivered++;
  }
  return {state,delivered,failed:false};
}

// A Telegram outage must not interrupt the independent read-only observer poll.
export async function runNotificationCycle(state,config,{send,save,maxMessages=6,onStatus=()=>{},...readers}){
  state=reconcileConfig(state,config.observers);
  const pending=await deliverPending(state,{send,save,maxMessages,onStatus});
  const polled=await pollObservers(pending.state,config,{...readers,onStatus});
  await save(polled.state);
  if(pending.failed)return {...pending,state:polled.state,failures:polled.failures};
  const next=await deliverPending(polled.state,{send,save,maxMessages:maxMessages-pending.delivered,onStatus});
  return {...next,delivered:pending.delivered+next.delivered,failures:polled.failures};
}
