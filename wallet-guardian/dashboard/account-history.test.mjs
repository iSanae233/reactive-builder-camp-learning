import test from 'node:test';
import assert from 'node:assert/strict';
import {mergeAccountCheck,validateAccountChecks,accountKey} from './account-history.mjs';
const address='0x'+'11'.repeat(20),delegate='0x'+'22'.repeat(20), p={chainId:11155111,address,id:'token1'}, q={...p,id:'token2'};
const state={profiles:[p,q]};
test('account observations are shared per wallet, not token; initial baseline is not a new-alert event',()=>{
 let v=mergeAccountCheck(state,p,{block:'100',kind:'empty'});
 assert.equal(v.newDelegation,false);
 v=mergeAccountCheck(v.state,q,{block:'101',kind:'delegated',target:delegate});
 assert.equal(v.newDelegation,true);assert.equal(v.state.accountChecks.length,1);assert.equal(v.state.accountChecks[0].key,accountKey(p));assert.equal(v.state.accountChecks[0].changes.length,2);
 v=mergeAccountCheck(v.state,p,{block:'102',kind:'delegated',target:delegate});
 assert.equal(v.newDelegation,false);assert.equal(v.state.accountChecks[0].changes.length,2);
 v=mergeAccountCheck(v.state,p,{block:'103',kind:'empty'});
 assert.equal(v.newDelegation,false);assert.equal(v.state.accountChecks[0].changes.length,3);
 assert.throws(()=>mergeAccountCheck(v.state,p,{block:'90',kind:'empty'}),/backwards/);
 assert.throws(()=>validateAccountChecks([{...v.state.accountChecks[0],key:'unrelated'}],[p]),/Invalid/);
});
