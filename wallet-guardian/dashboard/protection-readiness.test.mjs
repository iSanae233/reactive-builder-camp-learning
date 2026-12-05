import test from 'node:test';
import assert from 'node:assert/strict';
import {protectionReadiness} from './protection-readiness.mjs';
import {decodeVaultTransitions,HOLD_APPLIED_TOPIC,HOLD_RELEASED_TOPIC} from './reactive-reader.mjs';

const address=n=>'0x'+BigInt(n).toString(16).padStart(40,'0'),hash=n=>'0x'+BigInt(n).toString(16).padStart(64,'0'),word=n=>hash(n);
const snapshot={active:true,remaining:'10',balance:'1000000000000000000',reserves:'0',debt:'0',head:'100',vault:{balance:'1000',locked:false}};
const quote={block:'100',priceWei:'100000000000',coefficientPer1000:'1000',extraGas:'100000',maxChargeGas:'50000'};
test('readiness separates alert-only, empty, limited and funded active guard states',()=>{
 assert.equal(protectionReadiness(null).code,'unverified');
 assert.equal(protectionReadiness({...snapshot,vault:null},quote).code,'alert-only');
 assert.equal(protectionReadiness({...snapshot,vault:{balance:'0',locked:false}},quote).code,'unfunded');
 assert.equal(protectionReadiness(snapshot).code,'limited');
 assert.equal(protectionReadiness({...snapshot,balance:'1'},quote).code,'limited');
 assert.equal(protectionReadiness(snapshot,quote).code,'armed');
 assert.equal(protectionReadiness({...snapshot,active:false},quote).code,'stopped');
});
test('a current hold stays distinct from stopped or indebted monitoring',()=>{
 const held=protectionReadiness({...snapshot,debt:'1',vault:{locked:true,balance:'1000'}},quote);
 assert.equal(held.code,'held');assert.equal(held.monitor,'Unavailable');assert.match(held.detail,/Debt/);
});
test('hold timeline links exact High decision and release event in their block order',()=>{
 const observer=address(4),id=hash(1),high={id,risk:'High',revision:'2',block:'20',reactiveTx:hash(5),sourceTx:hash(6),reason:'Transfer above limit'};
 const applied={address:observer,removed:false,blockNumber:'0x14',logIndex:'0x2',transactionHash:hash(5),topics:[HOLD_APPLIED_TOPIC,id],data:word(2)};
 const released={address:observer,removed:false,blockNumber:'0x15',logIndex:'0x1',transactionHash:hash(7),topics:[HOLD_RELEASED_TOPIC],data:'0x'};
 const records=decodeVaultTransitions([released,applied],observer,1n,40n,[high],false,'2');
 assert.deepEqual(records.map(r=>r.kind),['applied','released']);
 assert.equal(records[0].sourceTx,high.sourceTx);
 assert.equal(decodeVaultTransitions([applied],observer,1n,40n,[high],true,'2')[0].reason,high.reason);
 assert.throws(()=>decodeVaultTransitions([applied],observer,1n,40n,[],true,'2'),/matching High/);
 assert.throws(()=>decodeVaultTransitions([released,applied],observer,1n,40n,[high],true,'2'),/lock state/);
});

test('cleanup pending prevents readiness but does not release a verified hold',()=>{
 const pending={...snapshot,active:false,cleanupPending:true};
 assert.equal(protectionReadiness(pending,quote).code,'cleanup-pending');
 const held=protectionReadiness({...pending,vault:{locked:true,balance:'1000'}},quote);
 assert.equal(held.code,'held');assert.match(held.detail,/cleanup/);
});
