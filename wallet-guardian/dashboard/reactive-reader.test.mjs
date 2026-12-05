import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readObserverSnapshot,verifyRuntime,decodeRiskLog,RISK_TOPIC,supportedObserverProfile} from './reactive-reader.mjs';
import {makeProfile,restoreState} from './personal.mjs';
const wallet='0x'+'11'.repeat(20), token='0x'+'22'.repeat(20), observer='0x'+'33'.repeat(20);
const p=makeProfile({name:'Testing',address:wallet,token,chainId:11155111,decimals:18,allowanceLimit:'1',transferLimit:'1',autoSync:true});
const w=n=>BigInt(n).toString(16).padStart(64,'0');
const src='0x'+'00'.repeat(31)+'01', tx='0x'+'44'.repeat(32);
const log={removed:false,address:observer,topics:[RISK_TOPIC,'0x'+w(42),'0x'+w(1),'0x'+w(wallet)],data:'0x'+[0,3,0,src,17].map(w).join(''),transactionHash:tx,blockNumber:'0x10'};
test('Reactive observation preserves the source and Lasna transaction identifiers',()=>{
 const v=decodeRiskLog(log,observer,1n,20n);
 assert.equal(v.sourceTx,src);assert.equal(v.reactiveTx,tx);assert.equal(v.sourceIndex,'17');
 assert.equal(v.risk,'Info');assert.equal(v.reason,'Zero allowance');assert.equal(v.kind,'Approval');
});
test('decoder rejects unrelated, removed, invalid enum and out-of-window logs',()=>{
 for(const bad of [{...log,removed:true},{...log,address:token},{...log,topics:[RISK_TOPIC,'0x'+w(42),'0x'+w(2),'0x'+w(wallet)]},{...log,blockNumber:'0x21'}])assert.throws(()=>decodeRiskLog(bad,observer,1n,20n));
});
test('runtime fingerprint accepts immutable variations only',async()=>{
 const build={runtimeLength:3,immutableReferences:[{start:1,length:1}],maskedSha256:createHash('sha256').update(Buffer.from([1,0,3])).digest('hex')};
 assert.equal(await verifyRuntime('0x01ff03',build),true);
 assert.equal(await verifyRuntime('0x02ff03',build),false);
 assert.equal(await verifyRuntime('0x',build),false);
});
test('reader rejects unsupported network, wrong RPC chain, and unknown runtime',async()=>{
 assert.equal(supportedObserverProfile({...p,chainId:1}),false);
 await assert.rejects(readObserverSnapshot({...p,chainId:1},observer),/Sepolia ERC-20/);
 await assert.rejects(readObserverSnapshot(p,observer,async()=> '0x1'),/chain ID/);
 await assert.rejects(readObserverSnapshot(p,observer,async method=>method==='eth_chainId'?'0x512577':method==='eth_blockNumber'?'0x1':'0x'),/match a supported/);
});
test('observer binding is saved and reconstructed only on Sepolia ERC-20',()=>{
 const linked={...p,observerAddress:observer};
 assert.equal(restoreState({version:1,profiles:[linked],entries:[]}).profiles.get(p.id).observerAddress,observer);
 assert.throws(()=>makeProfile({name:'Bad',address:wallet,token,chainId:1,decimals:18,allowanceLimit:'1',observerAddress:observer}),/requires a Sepolia/);
});

test('configurable observer event includes policy revision and rejects zero revision',async()=>{
 const {RISK_TOPIC_V2}=await import('./reactive-reader.mjs');
 const v2={...log,topics:[RISK_TOPIC_V2,...log.topics.slice(1)],data:log.data+w(2)};
 assert.equal(decodeRiskLog(v2,observer,1n,20n,'v2').revision,'2');
 assert.throws(()=>decodeRiskLog({...v2,data:log.data+w(0)},observer,1n,20n,'v2'),/revision/);
});
