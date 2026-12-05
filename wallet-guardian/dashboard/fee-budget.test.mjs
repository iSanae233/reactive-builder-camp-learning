import test from 'node:test';
import assert from 'node:assert/strict';
import {readFeeQuote, estimateReactionFee,estimateBudget,assessObserverHealth} from './fee-budget.mjs';
const word=n=>'0x'+BigInt(n).toString(16).padStart(64,'0');
const quote={block:'100',priceWei:'100000000000',coefficientPer1000:'1000',extraGas:'100000',maxChargeGas:'50000'};
const snapshot={active:true,remaining:'5',balance:'100000000000000000',reserves:'0',debt:'0'};
test('fee estimate uses coefficient and extra charge, not max charge gas',()=>{
 assert.equal(estimateReactionFee(quote,150000),'25000000000000000');
 assert.equal(estimateReactionFee({...quote,maxChargeGas:'1'},150000),'25000000000000000');
 assert.throws(()=>estimateReactionFee(quote,900001),/gas amount/);
});
test('estimate distinguishes execution capacity, quota, debt and shortage',()=>{
 let b=estimateBudget(snapshot,quote);
 assert.equal(b.estimatedExecutions,'4');assert.equal(b.estimatedQuotaCoverage,'4');
 assert.equal(b.estimatedQuotaShortfallWei,'25000000000000000');
 b=estimateBudget({...snapshot,debt:'1',reserves:'20000000000000000'},quote);
 assert.equal(b.estimatedExecutions,'0');assert.equal(b.estimatedQuotaShortfallWei,null);
 assert.equal(assessObserverHealth({...snapshot,debt:'1'},quote).code,'debt');
 assert.equal(assessObserverHealth({...snapshot,active:false},quote).code,'stopped');
 assert.equal(assessObserverHealth({...snapshot,remaining:'1'},quote).code,'quota-low');
 assert.equal(assessObserverHealth({...snapshot,balance:'10000000000000000'},quote).code,'funding-low');
});
test('quote pins system pricing and base fee to one block; current gas price is a separate estimate',async()=>{
 const request=async(method,args)=>{
  if(method==='eth_chainId')return '0x512577';
  if(method==='eth_blockNumber')return '0x64';
  if(method==='eth_getBlockByNumber'){assert.deepEqual(args,['0x64',false]);return {number:'0x64',baseFeePerGas:'0x64'};}
  if(method==='eth_gasPrice')return '0x32';
  assert.equal(args[1],'0x64');
  return word({'0x2c16b16f':1000,'0xe5563728':100000,'0xe166e4f6':50000}[args[0].data]);
 };
 const q=await readFeeQuote(null,request);
 assert.equal(q.priceWei,'100');assert.equal(q.block,'100');
 assert.equal(q.extraGas,'100000');
 await assert.rejects(readFeeQuote('100',async()=> '0x1'),/chain ID/);
});
