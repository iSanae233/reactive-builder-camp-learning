import test from 'node:test';
import assert from 'node:assert/strict';
import { makeProfile, makeObservation, emptyState, addProfile, mergeObservations, restoreState, exportAlertPolicy } from './personal.mjs';
import { readRecentEvents, readAllowance, NATIVE_LOOKBACK } from './chain-reader.mjs';
import {supportsNativeEth} from './chains.mjs';
const address=n=>'0x'+n.toString(16).padStart(40,'0');
const word=n=>'0x'+n.toString(16).padStart(64,'0');
const q=n=>'0x'+n.toString(16);
const p=()=>makeProfile({name:'ETH watcher',chainId:11155111,address:address(1),assetKind:'native',transferLimit:'1'});
test('native ETH profile does not use an ERC-20 address or allowance',()=>{
  const profile=p();
  assert.equal(profile.token,null);
  assert.equal(profile.decimals,18);
  assert.equal(profile.allowanceLimit,'0');
  assert.ok(supportsNativeEth(1));
  assert.equal(supportsNativeEth(56),false);
  const draft=exportAlertPolicy(profile);
  assert.equal(draft.source.asset,'native-eth');
  assert.equal(draft.approval,undefined);
  assert.throws(()=>makeObservation(profile,{kind:'approval'}),/no ERC-20/);
});
test('native ETH read observes one successful direct transfer and ignores unrelated, zero and reverted transactions',async()=>{
  const profile=p();
  const tx=(hash,from,to,value,block=16)=>({hash:word(hash),from:address(from),to:to===null?null:address(to),value:q(value),blockNumber:q(block),blockHash:word(block)});
  const methods=[];
  const response=await readRecentEvents(profile,'development',async(method,params)=>{
    methods.push(method);
    if(method==='eth_chainId')return '0xaa36a7';
    if(method==='eth_blockNumber')return '0x1c';
    if(method==='eth_getBlockByNumber'){
      const num=Number(BigInt(params[0]));assert.equal(params[1],true);
      return {number:q(num),hash:word(num),transactions:num===16?[tx(101,1,2,2n*10n**18n),tx(102,3,2,1),tx(103,1,2,0),tx(104,1,2,1),tx(105,1,null,10)]:[]};
    }
    if(method==='eth_getTransactionReceipt')return {transactionHash:params[0],blockHash:word(16),blockNumber:'0x10',status:params[0]===word(101)?'0x1':'0x0'};
    assert.fail(method);
  });
  assert.equal(response.events.length,1);
  assert.equal(response.skipped,1);
  assert.equal(response.events[0].id,word(101)+':native');
  assert.equal(response.events[0].logIndex,null);
  assert.equal(methods.filter(m=>m==='eth_getBlockByNumber').length,Number(NATIVE_LOOKBACK));
  assert.equal(methods.filter(m=>m==='eth_getTransactionReceipt').length,2);
  const saved=mergeObservations(addProfile(emptyState(),profile),response.events);
  assert.equal(mergeObservations(saved,response.events).entries.length,1);
  assert.equal(restoreState(saved).list()[0].risk.level,'high');
});
test('native profile cannot query allowance, wrong environment or accept missing receipt',async()=>{
  await assert.rejects(readAllowance(p(),address(2),'development'),/does not have/);
  await assert.rejects(readRecentEvents(p(),'production',()=>assert.fail()),/environment/);
  await assert.rejects(readRecentEvents(p(),'development',async (method,params)=>{
    if(method==='eth_chainId')return '0xaa36a7';
    if(method==='eth_blockNumber')return '0x1c';
    if(method==='eth_getBlockByNumber'){const n=Number(BigInt(params[0]));return {number:q(n),hash:word(n),transactions:[{hash:word(5),from:address(1),to:address(2),value:'0x1',blockHash:word(n),blockNumber:q(n)}]};}
    return null;
  }),/receipt/);
});
test('same wallet can distinguish native ETH and an ERC-20 while rejecting native events under token policy',()=>{
  const native=p();
  const erc=makeProfile({name:'Token watcher',chainId:11155111,address:address(1),token:address(8),decimals:6,allowanceLimit:'1'});
  let state=addProfile(addProfile(emptyState(),native),erc);
  const n=makeObservation(native,{kind:'transfer',hash:word(100),counterparty:address(2),amount:'2'});
  const e=makeObservation(erc,{kind:'approval',hash:word(100),counterparty:address(3),logIndex:'0',amount:'2'});
  state=mergeObservations(state,[n,e]);
  assert.equal(restoreState(state).list().length,2);
  assert.throws(()=>restoreState(mergeObservations(addProfile(emptyState(),erc),[{...n,profileId:erc.id}])));
});
