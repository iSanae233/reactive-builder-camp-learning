import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareObserver} from './prepare-observer.mjs';
import {makeProfile,exportAlertPolicy} from '../dashboard/personal.mjs';
const address = n => '0x' + n.toString(16).padStart(40,'0');
const policy = exportAlertPolicy(makeProfile({name:'Synthetic wallet',chainId:11155111,address:address(1),token:address(2),decimals:6,allowanceLimit:'1',transferLimit:'2',trustedRecipients:address(3),unfamiliarSpenderHigh:true}));
test('prepare an isolated testnet policy with exact integer amounts',()=>{
  const deployment=prepareObserver(policy);
  assert.equal(deployment.chainId,5318007);
  assert.deepEqual(deployment.constructorArgs,[11155111,address(2),address(1),'2000000','1000000',true,[address(3)],[]]);
  assert.equal(deployment.startQuota,5);
});
test('reject production, native ETH, malformed limits and oversized lists',()=>{
  assert.throws(()=>prepareObserver({...policy,environment:'production'}),/Development/);
  assert.throws(()=>prepareObserver({...policy,source:{...policy.source,asset:'native-eth'}}),/ERC-20/);
  assert.throws(()=>prepareObserver({...policy,transfer:{...policy.transfer,unfamiliarRecipientLimitRaw:'1.5'}}),/raw token/);
  assert.throws(()=>prepareObserver({...policy,transfer:{...policy.transfer,trustedRecipients:Array(33).fill(address(3))}}),/32 trusted/);
});

test('configurable version uses the same reviewed alert policy constructor',()=>{
 const original=prepareObserver(policy,5);
 const configurable=prepareObserver(policy,5,'v2');
 assert.match(configurable.contract,/ConfigurableWalletRiskObserver/);
 assert.deepEqual(configurable.constructorArgs,original.constructorArgs);
 assert.deepEqual(configurable.policyUpdateArgs,original.constructorArgs.slice(3));
 assert.throws(()=>prepareObserver(policy,5,'wrong'),/version/);
});
test('owner plan requires verified state, appropriate lifecycle and funds before start',async()=>{
 const {prepareOwnerOperation}=await import('../dashboard/observer-plan.mjs');
 const snap={version:'v2',observer:address(1),owner:address(2),revision:'2',head:'100',active:false,debt:'0',balance:'1',reserves:'0'};
 assert.equal(prepareOwnerOperation(snap,'start',5).method,'start(uint256)');
 assert.equal(prepareOwnerOperation({...snap,active:true},'pause').method,'pause()');
 assert.throws(()=>prepareOwnerOperation({...snap,debt:'1'},'start'),/outstanding debt/);
 assert.throws(()=>prepareOwnerOperation({...snap,balance:'0'},'start'),/funding is zero/);
 assert.throws(()=>prepareOwnerOperation(snap,'pause'),/already inactive/);
});

test('owner may retry cleanup when inactive; start waits for cleanup',async()=>{
 const {prepareOwnerOperation}=await import('../dashboard/observer-plan.mjs');
 const pending={version:'guarded',observer:'0x0000000000000000000000000000000000000001',owner:'0x0000000000000000000000000000000000000002',head:'100',revision:'1',active:false,remaining:'0',balance:'1000',reserves:'0',debt:'0',cleanupPending:true};
 assert.throws(()=>prepareOwnerOperation(pending,'start',2),/cleanup/);
 assert.equal(prepareOwnerOperation(pending,'pause').method,'pause()');
});
