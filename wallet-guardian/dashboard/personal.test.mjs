import test from 'node:test';
import assert from 'node:assert/strict';
import { STORAGE_KEY, parseTokenAmount, formatTokenAmount, makeProfile, makeObservation, emptyState, addProfile, addObservation, restoreState, readState, writeState, exportAlertPolicy, approvalSummary } from './personal.mjs';
import { UINT256_MAX } from './model.mjs';

const address = n => '0x' + n.toString(16).padStart(40,'0');
const hash = n => '0x' + n.toString(16).padStart(64,'0');
const profile = makeProfile({ name:'My local wallet', address:address(1), token:address(2), type:'personal', chainId:'11155111', decimals:'6', allowanceLimit:'1.5', trustedRecipients:address(3), trustedSpenders:address(4) });
const observation = (kind, counterparty, amount, n, unlimited=false) => makeObservation(profile, { kind, counterparty, amount, hash:hash(n), logIndex:'0', unlimited });
const mockStorage = () => {
  const map = new Map();
  return { getItem: k => map.get(k) ?? null, setItem: (k,v) => map.set(k,v) };
};

test('amount conversion uses exact token precision and rejects malformed input', () => {
  assert.equal(parseTokenAmount('1.234567',6),'1234567');
  assert.equal(formatTokenAmount('1234567',6),'1.234567');
  assert.equal(formatTokenAmount('1',0),'1');
  assert.equal(parseTokenAmount('0',6),'0');
  assert.equal(parseTokenAmount('',6,true), UINT256_MAX.toString());
  for (const x of ['-1','1e6','0.0000001','1.',' 1','9'.repeat(79)]) assert.throws(() => parseTokenAmount(x,6));
});

test('profile validates addresses and policy and rejects duplicate chain/address', () => {
  assert.equal(profile.allowanceLimit,'1500000');
  assert.throws(() => makeProfile({ ...profile, address:'not an address' }), /address/i);
  assert.throws(() => restoreState(addProfile(addProfile(emptyState(),profile),profile)), /Duplicate/);
});

test('personal workspace classifies transfer and approval categories independently', () => {
  let state = addProfile(emptyState(),profile);
  for (const input of [observation('transfer',address(3),'1',1), observation('transfer',address(5),'1',2),
      observation('approval',address(4),'1',3), observation('approval',address(5),'1',4),
      observation('approval',address(4),'2',5), observation('approval',address(4),'',6,true), observation('approval',address(5),'0',7)]) {
    state = addObservation(state,input);
  }
  assert.deepEqual(restoreState(state).list().map(r=>r.risk.level), ['info','review','info','review','high','high','info']);
  assert.ok(restoreState(state).list().every(r=>r.event.source.includes('not independently verified')));
});

test('new storage starts empty, and profile, observations and review survive reload', () => {
  const storage = mockStorage();
  assert.equal(readState(storage).ledger.list().length,0);
  let state = addProfile(emptyState(),profile);
  const event = observation('approval',address(5),'2',1);
  state = addObservation(state,event);
  state.entries[0].decision = 'follow-up';
  writeState(storage,state);
  const loaded = readState(storage);
  assert.equal(loaded.ledger.profiles.get(profile.id).name,profile.name);
  assert.equal(loaded.ledger.list()[0].status,'follow-up');
  assert.equal(loaded.ledger.audit.at(-1).actor,'Local user');
});

test('duplicate event reference, invalid references and saves cannot overwrite prior state', () => {
  const storage = mockStorage();
  const state = addObservation(addProfile(emptyState(),profile),observation('transfer',address(5),'1',1));
  writeState(storage,state);
  const snapshot = storage.getItem(STORAGE_KEY);
  assert.throws(() => writeState(storage,addObservation(state,observation('approval',address(4),'1',1))), /Duplicate/);
  assert.equal(storage.getItem(STORAGE_KEY),snapshot);
  assert.throws(() => makeObservation(profile,{kind:'approval',hash:'x',logIndex:'0'}), /hash/);
  storage.setItem(STORAGE_KEY,'invalid');
  assert.throws(() => readState(storage));
  assert.equal(storage.getItem(STORAGE_KEY),'invalid');
});

test('wallet scope does not accept a mismatched token and storage failures are surfaced', () => {
  const state = addObservation(addProfile(emptyState(),profile),observation('transfer',address(5),'1',1));
  assert.throws(() => restoreState({...state,entries:[{event:{...state.entries[0].event,token:address(9)}}]}),/policy/);
  assert.throws(() => writeState({setItem(){throw new Error('quota full')}},state), /quota full/);
});

test('configurable threshold flags only unfamiliar transfers strictly above the limit', () => {
  let state = addProfile(emptyState(),profile);
  for (const input of [observation('transfer',address(5),'0',20), observation('transfer',address(5),'1',21),
      observation('transfer',address(5),'1.000001',22), observation('transfer',address(3),'99',23)])
    state = addObservation(state,input);
  assert.deepEqual(restoreState(state).list().map(r=>r.risk.level),['info','review','high','info']);
});

test('unfamiliar spender classification is configurable, but zero and unlimited retain their meaning', () => {
  const strict = {...profile, unfamiliarSpenderHigh:true};
  let state = addProfile(emptyState(),strict);
  for (const input of [observation('approval',address(5),'1',25),observation('approval',address(5),'0',26),
      observation('approval',address(4),'',27,true)]) state=addObservation(state,input);
  assert.deepEqual(restoreState(state).list().map(r=>r.risk.level),['high','info','high']);
});

test('export is an alert-only draft and accurately preserves raw limits', () => {
  const draft = exportAlertPolicy(profile);
  assert.equal(draft.action,'record-risk-alert');
  assert.equal(draft.environment,'development');
  assert.equal(draft.transfer.unfamiliarRecipientLimitRaw,'1000000');
  assert.equal(draft.approval.allowanceLimitRaw,'1500000');
  assert.equal(draft.source.erc20,profile.token);
  assert.equal(draft.approval.unlimitedIsHighRisk,true);
  assert.match(draft.note, /no subscription, callback/);
});

test('legacy browser profiles retain review-only unknown transfer behavior', () => {
  const old = {...profile}; delete old.transferLimit;
  const state = addObservation(addProfile(emptyState(),old),observation('transfer',address(5),'100',30));
  assert.equal(restoreState(state).list()[0].risk.level,'review');
});

test('approval management counts recorded signals without treating transfer or zero records as active allowances', () => {
  const strict = {...profile, unfamiliarSpenderHigh:true};
  let state = addProfile(emptyState(),strict);
  for (const input of [observation('transfer',address(5),'10',31),observation('approval',address(5),'1',32),
      observation('approval',address(4),'',33,true),observation('approval',address(4),'0',34)])
    state = addObservation(state,input);
  state.entries[1].decision='acknowledge';
  assert.deepEqual(approvalSummary(restoreState(state).list()),{total:3, high:2, unlimited:1, zero:1, open:1});
});

test('multiple distinct ERC-20 profiles coexist with a legacy wallet ID; duplicates are rejected',()=>{
 const legacy={...profile,id:`${profile.chainId}:${profile.address}`};
 const next=makeProfile({...profile,token:address(99),transferLimit:'1',allowanceLimit:'1'});
 const state={version:1,profiles:[legacy,next],entries:[{event:{...observation('transfer',address(3),'1',100),profileId:legacy.id},decision:null}]};
 const ledger=restoreState(state);
 assert.equal(ledger.profiles.size,2);assert.equal(ledger.list(legacy.id).length,1);
 assert.throws(()=>restoreState({...state,profiles:[legacy,profile,next]}),/Duplicate wallet profile/);
});
test('local edit detaches outdated observer without reclassifying persisted chain evidence',async()=>{
 const {editPolicy}=await import('./personal.mjs');
 const linked={...profile,observerAddress:address(88)};
 const state=addProfile(emptyState(),linked);
 const next=editPolicy(state,linked.id,{transferLimit:'2',allowanceLimit:'3',trustedRecipients:[],trustedSpenders:[],unfamiliarSpenderHigh:true,autoSync:true});
 assert.equal(next.profiles[0].observerAddress,null);
 assert.equal(next.profiles[0].transferLimit,'2000000');
 assert.equal(next.profiles[0].id,linked.id);
 assert.equal(state.profiles[0].observerAddress,address(88));
});

test('recovery destinations are separate from monitoring policies and persist by environment',async()=>{
 const {addRecoveryDestination,removeRecoveryDestination,readWorkspace,writeWorkspace}=await import('./personal.mjs');
 const storage=mockStorage();
 let state=addProfile(emptyState(),profile);
 state=addRecoveryDestination(state,{name:'Cold storage',kind:'cold',chainId:11155111,address:address(10)},'development');
 state=addRecoveryDestination(state,{name:'Exchange deposit',kind:'cex',chainId:11155111,address:address(11)},'development');
 assert.equal(restoreState(state).profiles.size,1);
 assert.equal(state.recoveryDestinations.length,2);
 assert.equal(JSON.stringify(exportAlertPolicy(profile)).includes(address(10)),false);
 writeWorkspace(storage,'development',state);
 assert.deepEqual(readWorkspace(storage,'development').state.recoveryDestinations,state.recoveryDestinations);
 assert.equal((readWorkspace(storage,'production').state.recoveryDestinations??[]).length,0);
 assert.throws(()=>writeWorkspace(storage,'production',state),/outside this environment/);
 state=removeRecoveryDestination(state,state.recoveryDestinations[0].id);
 assert.equal(state.recoveryDestinations.length,1);
 assert.equal(state.profiles[0].id,profile.id);
});
test('recovery destinations reject unsupported networks, duplicate addresses and invalid entries',async()=>{
 const {addRecoveryDestination}=await import('./personal.mjs');
 const input={name:'Cold wallet',kind:'cold',chainId:11155111,address:address(10)};
 const state=addRecoveryDestination(emptyState(),input,'development');
 assert.throws(()=>addRecoveryDestination(state,input,'development'),/duplicate/);
 assert.throws(()=>addRecoveryDestination(emptyState(),{...input,chainId:1},'development'),/outside/);
 assert.throws(()=>addRecoveryDestination(emptyState(),{...input,address:address(0)},'development'),/nonzero/);
 assert.throws(()=>addRecoveryDestination(emptyState(),{...input,kind:'unknown'},'development'),/supported/);
});

test('per-asset recovery preference uses a distinct same-chain address and does not modify alert policy',async()=>{
 const {addRecoveryDestination,removeRecoveryDestination,setRecoveryPreference,recoveryDestinationFor,readWorkspace,writeWorkspace}=await import('./personal.mjs');
 let state=addProfile(emptyState(),profile);
 state=addRecoveryDestination(state,{name:'Sepolia recovery',kind:'cold',chainId:11155111,address:address(10)},'development');
 state=addRecoveryDestination(state,{name:'Other network',kind:'cex',chainId:84532,address:address(11)},'development');
 state=addRecoveryDestination(state,{name:'Same address',kind:'cold',chainId:11155111,address:profile.address},'development');
 assert.throws(()=>setRecoveryPreference(state,profile.id,state.recoveryDestinations[1].id),/Invalid recovery/);
 assert.throws(()=>setRecoveryPreference(state,profile.id,state.recoveryDestinations[2].id),/Invalid recovery/);
 const d=state.recoveryDestinations[0];
 const priorPolicy=exportAlertPolicy(profile);
 state=setRecoveryPreference(state,profile.id,d.id);
 assert.equal(recoveryDestinationFor(state,profile.id).id,d.id);
 assert.deepEqual(exportAlertPolicy(restoreState(state).profiles.get(profile.id)),priorPolicy);
 const storage=mockStorage();writeWorkspace(storage,'development',state);
 assert.equal(recoveryDestinationFor(readWorkspace(storage,'development').state,profile.id).id,d.id);
 assert.equal(recoveryDestinationFor(readWorkspace(storage,'production').state,profile.id),null);
 state=removeRecoveryDestination(state,d.id);
 assert.equal(recoveryDestinationFor(state,profile.id),null);
 assert.equal(state.recoveryPreferences.length,0);
});
