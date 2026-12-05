import test from 'node:test';
import assert from 'node:assert/strict';
import {makeProfile} from './personal.mjs';
import {observerCreation} from './observer-creation.mjs';
import {deploymentTransaction,reviewDeployment,submitDeployment,verifyDeployment,reviewStart,reviewVaultAction} from './observer-deploy.mjs';

const address=n=>'0x'+BigInt(n).toString(16).padStart(40,'0');
const hash=n=>'0x'+BigInt(n).toString(16).padStart(64,'0');
const p=makeProfile({name:'Synthetic hot profile',chainId:11155111,address:address(1),token:address(2),decimals:6,transferLimit:'1',allowanceLimit:'2',trustedRecipients:address(3),trustedSpenders:address(4),unfamiliarSpenderHigh:true});
const owner=address(5),observer=address(6),vault=address(7);
const provider=(network='0x512577',account=owner)=>{
 const calls=[];
 return {calls,async request({method,params}){
  calls.push({method,params});
  if(method==='eth_chainId')return network;
  if(method==='eth_requestAccounts'||method==='eth_accounts')return [account];
  if(method==='eth_estimateGas')return '0x100000';
  if(method==='eth_sendTransaction')return hash(9);
  throw Error('Unsupported test wallet call');
 }};
};
const snap={observer,owner,version:'guarded',active:false,revision:'1',head:'100',balance:'150000000000000000',reserves:'0',debt:'0',vault:{address:vault,locked:false,balance:'10000000000000000'}};

test('only supported compiled creation, testnet policy and explicit bounded funding can be reviewed',()=>{
 const {tx}=deploymentTransaction(p,'guarded',5,'0.15',owner);
 assert.equal(tx.from,owner);assert.equal(tx.to,undefined);
 assert.ok(tx.data.startsWith(observerCreation.guarded.code));
 const raw=tx.data.slice(observerCreation.guarded.code.length);
 assert.equal(BigInt('0x'+raw.slice(6*64,7*64)),256n);
 assert.equal(BigInt('0x'+raw.slice(7*64,8*64)),320n);
 assert.throws(()=>deploymentTransaction(p,'guarded',5,'0.15',p.address),/separate owner/);
 assert.throws(()=>deploymentTransaction(p,'guarded',5,'2',owner),/at most/);
 assert.throws(()=>deploymentTransaction(makeProfile({...p,chainId:1,transferLimit:'1',allowanceLimit:'2',trustedRecipients:address(3),trustedSpenders:address(4)}),'guarded',5,'0.15',owner),/Development/);
});
test('wallet review does not send and explicit deployment rechecks current chain, owner and settings',async()=>{
 const wallet=provider();
 const review=await reviewDeployment(wallet,p,'guarded',5,'0.15');
 assert.ok(!wallet.calls.some(c=>c.method==='eth_sendTransaction'));
 await assert.rejects(submitDeployment(wallet,review,p,'guarded',6,'0.15'),/changed/);
 await assert.rejects(submitDeployment(provider('0x1'),review,p,'guarded',5,'0.15'),/Lasna/);
 await assert.rejects(submitDeployment(provider('0x512577',address(9)),review,p,'guarded',5,'0.15'),/account changed/);
 assert.equal(await submitDeployment(wallet,review,p,'guarded',5,'0.15'),hash(9));
 assert.equal(wallet.calls.filter(c=>c.method==='eth_sendTransaction').length,1);
});
test('deployment receipt must confirm before linking verified matching observer',async()=>{
 const review=await reviewDeployment(provider(),p,'guarded',5,'0.15');
 const request=result=>async(method)=>method==='eth_chainId'?'0x512577':result;
 assert.equal(await verifyDeployment(review,hash(9),p,request(null),async()=>assert.fail('No pending verification')),null);
 const receipt={transactionHash:hash(9),from:owner,to:null,contractAddress:observer,status:'0x1'};
 assert.deepEqual(await verifyDeployment(review,hash(9),p,request(receipt),async()=>snap),snap);
 await assert.rejects(verifyDeployment(review,hash(9),p,request({...receipt,status:'0x0'}),async()=>snap),/failed/);
 await assert.rejects(verifyDeployment(review,hash(9),p,request(receipt),async()=>({...snap,owner:address(8)})),/does not match/);
});
test('separate owner operations are manual, testnet and verified vault scoped',async()=>{
 const wallet=provider(),linked={...p,observerAddress:observer};
 const start=await reviewStart(wallet,linked,snap,3);
 assert.equal(start.tx.to,observer);assert.equal(start.tx.value,'0x0');
 assert.ok(!wallet.calls.some(c=>c.method==='eth_sendTransaction'));
 await assert.rejects(reviewStart(wallet,linked,{...snap,active:true},3),/inactive/);
 const deposit=await reviewVaultAction(wallet,linked,snap,'deposit','0.01');
 assert.equal(deposit.tx.to,vault);
 assert.equal(BigInt(deposit.tx.value),10n**16n);
 const withdraw=await reviewVaultAction(wallet,linked,snap,'withdraw','0.001');
 assert.equal(withdraw.tx.to,vault);assert.equal(withdraw.tx.value,'0x0');
 const release=await reviewVaultAction(wallet,linked,{...snap,vault:{...snap.vault,locked:true}},'release','');
 assert.equal(release.tx.to,observer);assert.equal(release.tx.value,'0x0');
 await assert.rejects(reviewVaultAction(wallet,linked,{...snap,vault:{...snap.vault,locked:true}},'withdraw','0.001'),/held/);
 assert.ok(!wallet.calls.some(c=>c.method==='eth_sendTransaction'));
});

test('pause and revisioned policy updates use only the linked observer, with explicit wallet confirmation',async()=>{
 const {reviewOwnerOperation,reviewPolicyUpdate,makePendingPolicyUpdate,verifyPolicyUpdate,submitStart}=await import('./observer-deploy.mjs');
 const wallet=provider(),current={...p,observerAddress:observer},next={...current,transferLimit:'2000000'};
 const pause=await reviewOwnerOperation(wallet,current,{...snap,active:true},'pause');
 assert.equal(pause.tx.to,observer);assert.equal(pause.tx.data,'0x'+observerCreation.guarded.pause);
 assert.ok(!wallet.calls.some(c=>c.method==='eth_sendTransaction'));
 assert.equal(await submitStart(wallet,pause),hash(9));
 const review=await reviewPolicyUpdate(wallet,current,next,snap);
 assert.equal(review.tx.to,observer);assert.ok(review.tx.data.startsWith('0x'+observerCreation.guarded.update));
 assert.equal(review.tx.value,'0x0');
 assert.equal(await submitStart(wallet,review),hash(9));
 const pending=makePendingPolicyUpdate(review,hash(9),current,next);
 const receipt={status:'0x1',transactionHash:hash(9),from:owner,to:observer};
 const request=result=>async(method)=>method==='eth_chainId'?'0x512577':result;
 assert.equal(await verifyPolicyUpdate(pending,current,request(null),async()=>assert.fail('Pending receipt')),null);
 const verified=await verifyPolicyUpdate(pending,current,request(receipt),async(proposed)=>{assert.equal(proposed.transferLimit,'2000000');return {...snap,revision:'2'};});
 assert.equal(verified.profile.observerAddress,observer);assert.equal(verified.profile.transferLimit,'2000000');
 await assert.rejects(verifyPolicyUpdate(pending,current,request(receipt),async()=>({...snap,revision:'3'})),/revision/);
 await assert.rejects(verifyPolicyUpdate(pending,current,request({...receipt,status:'0x0'}),async()=>snap),/failed/);
});
