import test from 'node:test';
import assert from 'node:assert/strict';
import {readAccountState,readAllowances} from './chain-reader.mjs';
const wallet='0x'+'11'.repeat(20), token='0x'+'22'.repeat(20), spender='0x'+'33'.repeat(20), second='0x'+'44'.repeat(20);
const p={chainId:11155111,address:wallet,token,assetKind:'erc20'};
test('current allowance batch deduplicates and pins to one block; failures are unknown',async()=>{
 const calls=[];
 const r=await readAllowances(p,[spender,second,spender],'development',async(method,args)=>{
   if(method==='eth_chainId')return '0xaa36a7';
   if(method==='eth_blockNumber')return '0x10';
   calls.push(args);
   if(args[0].data.endsWith(second.slice(2)))throw Error('unavailable');
   return '0x'+'0'.repeat(63)+'5';
 });
 assert.deepEqual(r.rows,[{spender,amount:'5'},{spender:second,amount:null}]);assert.equal(r.block,'16');
 assert.ok(calls.every(c=>c[1]==='0x10'&&c[0].to===token));
});
test('account state is only a current verified-chain code snapshot',async()=>{
 const r=await readAccountState(p,'development',async(method,args)=>{
   if(method==='eth_chainId')return '0xaa36a7';
   if(method==='eth_blockNumber')return '0x20';
   assert.deepEqual(args,[wallet,'0x20']);return '0xef0100'+spender.slice(2);
 });
 assert.deepEqual(r,{block:'32',kind:'delegated',target:spender});
 await assert.rejects(readAccountState({...p,chainId:8453},'production'),/only on Ethereum/);
 await assert.rejects(readAccountState(p,'production'),/only on Ethereum/);
});
