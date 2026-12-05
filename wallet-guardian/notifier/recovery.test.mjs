import test from 'node:test';import assert from 'node:assert/strict';
import {freshState,validateState,markDelivered} from './engine.mjs';
import {stageRecoveryNotifications} from './recovery.mjs';
const a=n=>'0x'+String(n).padStart(40,'0'),h=n=>'0x'+String(n).padStart(64,'0');
const record={reactive:a(1),guardian:a(2),plan:{decimals:18,config:{coldWallet:a(3),expiresAt:String(Math.floor(Date.now()/1000)+3600)}}};
const snapshot=()=>({engine:{active:true,remaining:'2',debt:'0'},source:{armed:true,allowance:'5',recovered:false,debt:'0'},errors:{}});
const rounds=(events=[])=>[{chainId:5318007,range:{to:'100'},events:events.filter(e=>e.chainId===5318007)},{chainId:11155111,range:{to:'100'},events:events.filter(e=>e.chainId===11155111)}];
const event=(kind,chainId=5318007)=>({kind,chainId,block:'99',tx:h(4),logIndex:kind==='observed'?'0':kind==='callback'?'1':'2',risk:true,requested:true,success:true,amount:'5000000000000000000'});
test('recovery notifications distinguish risk, callback request and actual recovery, and deduplicate',()=>{
 const snap=snapshot();snap.source.recovered=true;const rs=rounds([event('observed'),event('callback'),event('result',11155111)]);
 const state=stageRecoveryNotifications(freshState('test'),record,snap,rs,{notifyExisting:true});validateState(state,'test');assert.equal(state.outbox.length,4);assert.match(state.outbox[0].text,/does not prove funds moved/);assert.match(state.outbox[1].text,/Await a recovery result/);assert.match(state.outbox[2].text,/Recovered 5/);
 const delivered=state.outbox.reduce((s,m)=>markDelivered(s,m.id),state);assert.equal(stageRecoveryNotifications(delivered,record,snap,rs).outbox.length,0);
});
test('first live poll baselines historical events and warns when monitoring stops',()=>{
 let state=stageRecoveryNotifications(freshState('test'),record,snapshot(),rounds([event('result',11155111)]));assert.equal(state.outbox.length,1);assert.doesNotMatch(state.outbox[0].text,/Recovered 5/);
 const snap=snapshot();snap.engine.remaining='0';snap.engine.active=false;state=stageRecoveryNotifications(state,record,snap,rounds());assert.match(state.outbox.at(-1).text,/budget exhausted/);
});
test('RPC failures and a full queue cannot advance recovery cursors',()=>{
 const state=freshState('test');assert.throws(()=>stageRecoveryNotifications(state,record,{errors:{engine:'offline'}},rounds()),/unavailable/);assert.deepEqual(state.bindings,{});
 const full={...state,outbox:Array.from({length:200},(_,i)=>({observer:a(1),id:'old'+i,text:'pending'}))};assert.throws(()=>stageRecoveryNotifications(full,record,snapshot(),rounds()),/queue full/);assert.deepEqual(full.bindings,{});
});
test('failed recovery and revoked permission are actionable, not success notifications',()=>{
 const snap=snapshot();snap.source.allowance='0';const e={...event('result',11155111),success:false,reason:'allowance unavailable'};const state=stageRecoveryNotifications(freshState('test'),record,snap,rounds([e]),{notifyExisting:true});assert.match(state.outbox[0].text,/Recovery failed/);assert.equal(state.bindings[a(1)].health,'revoked');
});
