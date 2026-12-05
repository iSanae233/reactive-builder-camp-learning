import test from 'node:test';
import assert from 'node:assert/strict';
import {mergeObserverHistory,validateArchive,lifecycle} from './observer-archive.mjs';
import {emptyState} from './personal.mjs';
const observer='0x'+'12'.repeat(20), hash=x=>'0x'+BigInt(x).toString(16).padStart(64,'0');
const profile={id:'profile'};
const state={...emptyState(),profiles:[profile]};
const evt=(id,block,risk='High')=>({id:hash(id),kind:'Approval',risk,reason:'Unfamiliar spender',counterparty:observer,
 amount:'1',sourceTx:hash(id+1000),sourceIndex:'2',reactiveTx:hash(id+2000),block:String(block),revision:'1'});
const snapshot=(head,from,events)=>({observer,head:String(head),from:String(from),events});
test('initial history is cached without notification; newly confirmed high alerts are deduplicated',()=>{
 let r=mergeObserverHistory(state,profile.id,snapshot(100,1,[evt(1,80),evt(2,95)]));
 assert.equal(r.newHigh.length,0);assert.equal(r.state.observerArchive[0].events.length,1);
 r=mergeObserverHistory(r.state,profile.id,snapshot(108,1,[evt(1,80),evt(2,95),evt(3,99,'Info')]));
 assert.deepEqual(r.newHigh.map(e=>e.id),[hash(2)]);
 r=mergeObserverHistory(r.state,profile.id,snapshot(109,1,[evt(1,80),evt(2,95)]));
 assert.equal(r.newHigh.length,0);assert.equal(r.state.observerArchive[0].events.length,2);
});
test('overlapping cache is reconciled and windows with gaps preserve older evidence',()=>{
 let r=mergeObserverHistory(state,profile.id,snapshot(100,1,[evt(1,80)]));
 r=mergeObserverHistory(r.state,profile.id,snapshot(120,70,[]));
 assert.equal(r.state.observerArchive[0].events.length,0);
 r=mergeObserverHistory(r.state,profile.id,snapshot(150,100,[evt(2,120)]));
 r=mergeObserverHistory(r.state,profile.id,snapshot(300,200,[evt(3,250)]));
 assert.equal(r.state.observerArchive[0].gap,true);
 assert.deepEqual(r.state.observerArchive[0].events.map(e=>e.id),[hash(3),hash(2)]);
});
test('rejects invalid archives and a backwards confirmation cursor',()=>{
 const r=mergeObserverHistory(state,profile.id,snapshot(100,1,[evt(1,80)]));
 assert.throws(()=>mergeObserverHistory(r.state,profile.id,snapshot(90,1,[])),/backwards/);
 assert.throws(()=>validateArchive([{...r.state.observerArchive[0],events:[{...evt(1,80),reactiveTx:'invalid'}]}],[profile]),/Invalid archived/);
});
test('archive limit is explicit and lifecycle distinguishes debt, stopped, empty and active',()=>{
 const events=Array.from({length:101},(_,i)=>evt(i+1,10+i));
 const r=mergeObserverHistory(state,profile.id,snapshot(200,1,events));
 assert.equal(r.state.observerArchive[0].events.length,100);assert.equal(r.state.observerArchive[0].truncated,true);
 const live={active:true,remaining:'2',balance:'1',reserves:'0',debt:'0'};
 assert.equal(lifecycle(live).title,'Active flag set');assert.equal(lifecycle({...live,debt:'1'}).title,'Blocked by debt');
 assert.equal(lifecycle({...live,remaining:'0'}).title,'Stopped');assert.equal(lifecycle({...live,balance:'0'}).title,'No funds visible');
});
test('local review survives overlap refresh for the same chain decision, but not changed evidence',async()=>{
 const {reviewObserverEvent}=await import('./observer-archive.mjs');
 const e=evt(1,80);
 let r=mergeObserverHistory(state,profile.id,snapshot(100,1,[e]));
 let reviewed=reviewObserverEvent(r.state,profile.id,observer,e.id,'follow-up');
 r=mergeObserverHistory(reviewed,profile.id,snapshot(101,1,[e]));
 assert.equal(r.state.observerArchive[0].events[0].review,'follow-up');
 r=mergeObserverHistory(r.state,profile.id,snapshot(102,1,[{...e,reactiveTx:hash(42)}]));
 assert.equal(r.state.observerArchive[0].events[0].review,undefined);
});
