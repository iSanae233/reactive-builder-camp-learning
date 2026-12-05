import test from 'node:test';
import assert from 'node:assert/strict';
import { networksFor, networkById } from './chains.mjs';
import { TRANSFER_TOPIC, APPROVAL_TOPIC, readRecentEvents, readAllowance } from './chain-reader.mjs';
import { makeProfile, emptyState, addProfile, mergeObservations, readWorkspace, writeWorkspace, restoreState } from './personal.mjs';

const addr = n => '0x'+n.toString(16).padStart(40,'0');
const word = n => '0x'+n.toString(16).padStart(64,'0');
const p = (chainId=11155111)=>makeProfile({name:'Synthetic wallet',chainId,address:addr(1),token:addr(2),decimals:6,allowanceLimit:'1',transferLimit:'1',autoSync:true});
const log=(topic,tx,amount,owner=1)=>({removed:false,address:addr(2),topics:[topic,word(owner),word(3)],data:word(amount),transactionHash:word(tx),blockHash:word(10),blockNumber:'0x200',logIndex:'0x0'});
const storage=()=>{const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v)}};

test('network selection separates production and testnets',()=>{
  assert.equal(networkById(1).name,'Ethereum Mainnet');
  assert.equal(networkById(42161).name,'Arbitrum One');
  assert.ok(networksFor('production').every(n=>n.environment==='production'));
  assert.ok(networksFor('development').every(n=>n.environment==='development'));
  assert.ok(networksFor('development').some(n=>n.id===11155111));
});
test('reads and decodes scoped Transfer and Approval logs and rejects invalid logs',async()=>{
  const methods=[];
  const response=await readRecentEvents(p(),'development',async(method,params)=>{
    methods.push(method);
    if(method==='eth_chainId') return '0xaa36a7';
    if(method==='eth_blockNumber') return '0x210';
    assert.equal(params[0].address, addr(2));
    assert.equal(params[0].topics[1],word(1));
    return [log(TRANSFER_TOPIC,1,2000000),log(APPROVAL_TOPIC,2,3000000),log(APPROVAL_TOPIC,3,5,99)];
  });
  assert.deepEqual(methods,['eth_chainId','eth_blockNumber','eth_getLogs']);
  assert.equal(response.skipped,1);
  assert.deepEqual(response.events.map(e=>e.kind),['transfer','approval']);
  const initial=addProfile(emptyState(),p());
  const merged=mergeObservations(initial,response.events);
  assert.equal(mergeObservations(merged,response.events).entries.length,2);
  assert.equal(restoreState(merged).list()[1].event.source,'RPC observation · not independently verified');
});
test('wrong chain and wrong environment stop before retrieving wallet logs',async()=>{
  let called=0;
  await assert.rejects(readRecentEvents(p(),'production',async()=>{called++;}),/environment/);
  assert.equal(called,0);
  await assert.rejects(readRecentEvents(p(),'development',async()=>{called++; return '0x1';}),/chain ID/);
  assert.equal(called,1);
});
test('reads current allowance at a pinned block using only a read-only call',async()=>{
  const methods=[];
  const result=await readAllowance(p(),addr(3),'development',async(method,params)=>{
    methods.push(method);
    if(method==='eth_chainId') return '0xaa36a7';
    if(method==='eth_blockNumber') return '0x200';
    assert.equal(params[0].to,addr(2));
    assert.equal(params[0].data,'0xdd62ed3e'+word(1).slice(2)+word(3).slice(2));
    assert.equal(params[1],'0x200');
    return word(4500000);
  });
  assert.deepEqual(methods,['eth_chainId','eth_blockNumber','eth_call']);
  assert.deepEqual(result,{amount:'4500000',block:'512'});
});
test('production and development data keys are isolated and cross-environment writes fail',()=>{
  const store=storage();
  const dev=addProfile(emptyState(),p());
  const prod=addProfile(emptyState(),p(1));
  writeWorkspace(store,'development',dev);
  writeWorkspace(store,'production',prod);
  assert.deepEqual(readWorkspace(store,'production').state.profiles.map(a=>a.chainId),[1]);
  assert.deepEqual(readWorkspace(store,'development').state.profiles.map(a=>a.chainId),[11155111]);
  assert.throws(()=>writeWorkspace(store,'production',dev),/environment/);
});

test('selected ERC-20 balance is a pinned, read-only snapshot',async()=>{
 const {readAssetBalance}=await import('./chain-reader.mjs'),calls=[];
 const snapshot=await readAssetBalance(p(),'development',async(method,params)=>{
  calls.push(method);
  if(method==='eth_chainId')return '0xaa36a7';
  if(method==='eth_blockNumber')return '0x200';
  assert.equal(method,'eth_call');assert.equal(params[0].to,addr(2));
  assert.equal(params[0].data,'0x70a08231'+word(1).slice(2));assert.equal(params[1],'0x200');
  return word(1234567);
 });
 assert.deepEqual(snapshot,{amount:'1234567',block:'512',chainId:11155111,assetKind:'erc20'});
 assert.deepEqual(calls,['eth_chainId','eth_blockNumber','eth_call']);
});
test('selected native balance is read at the same block and no unavailable result is represented as zero',async()=>{
 const {readAssetBalance}=await import('./chain-reader.mjs');
 const native=makeProfile({name:'Isolated ETH',chainId:11155111,address:addr(1),assetKind:'native',transferLimit:'1'});
 const read=async(method,params)=>{
  if(method==='eth_chainId')return '0xaa36a7';
  if(method==='eth_blockNumber')return '0x200';
  assert.equal(method,'eth_getBalance');assert.deepEqual(params,[addr(1),'0x200']);return '0x10';
 };
 assert.equal((await readAssetBalance(native,'development',read)).amount,'16');
 await assert.rejects(readAssetBalance(native,'production',async()=>assert.fail('No RPC')),/environment/);
 await assert.rejects(readAssetBalance(native,'development',async()=> '0x1'),/chain ID/);
 await assert.rejects(readAssetBalance(p(),'development',async method=>method==='eth_chainId'?'0xaa36a7':method==='eth_blockNumber'?'0x200':'0x'),/valid balance/);
});
