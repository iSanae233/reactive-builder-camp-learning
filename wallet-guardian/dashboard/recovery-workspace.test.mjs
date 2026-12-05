import test from 'node:test';
import assert from 'node:assert/strict';
import {makeProfile} from './personal.mjs';
import {makeAllowanceRecoveryPlan} from './allowance-recovery.mjs';
import {loadRecoveryJournal,saveRecoveryJournal,addRecoveryInstance,importRecoveryJournal,recoveryReadiness,recoverySteps,RECOVERY_TOPICS,decodeRecoveryLog,mergeRecoveryEvents,readRecoveryEvents} from './recovery-workspace.mjs';
const a=n=>'0x'+BigInt(n).toString(16).padStart(40,'0'),h=n=>'0x'+BigInt(n).toString(16).padStart(64,'0');
const p=makeProfile({name:'Synthetic recovery owner',chainId:11155111,address:a(1),token:a(2),decimals:6,transferLimit:'1',allowanceLimit:'2',trustedRecipients:'',trustedSpenders:''});
const plan=()=>makeAllowanceRecoveryPlan(p,{kind:'cold',chainId:11155111,address:a(3)},{maxAmount:'10'});
const storage=()=>{const data=new Map();return {getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)};};
const snapshot=()=>({checkedAt:Date.now(),source:{guardian:a(5),armed:true,activated:true,cancelled:false,recovered:false,allowance:'15000000',ownerBalance:'20000000',policyHash:h(7),debt:'0',balance:'1',reserves:'0'},engine:{guardian:a(5),active:true,remaining:'5',policyHash:h(7),balance:'1',reserves:'0',debt:'0'},errors:{}});

test('deployment history survives reload and new drafts retain all old addresses',()=>{
 const s=storage();let j=loadRecoveryJournal(s,p);j=addRecoveryInstance(j,plan(),p,{id:'old'});j.instances[0].guardian=a(5);j.instances[0].reactive=a(4);j=saveRecoveryJournal(s,p,j);j=addRecoveryInstance(j,plan(),p,{id:'next'});saveRecoveryJournal(s,p,j);
 const restored=loadRecoveryJournal(s,p);assert.equal(restored.instances.length,2);assert.equal(restored.instances[0].guardian,a(5));assert.equal(restored.selectedId,'next');
});
test('conflicting writes from another tab cannot silently overwrite history',()=>{
 const s=storage(),base=loadRecoveryJournal(s,p);const first=saveRecoveryJournal(s,p,addRecoveryInstance(base,plan(),p,{id:'first'}));
 assert.throws(()=>saveRecoveryJournal(s,p,addRecoveryInstance(base,plan(),p,{id:'stale'})),/another tab/);assert.equal(loadRecoveryJournal(s,p).revision,first.revision);
});
test('legacy session migration preserves pending receipts without restoring signing authority',()=>{
 const s=storage(),legacy=storage(),pl=plan();legacy.setItem('wallet-guardian.automatic-recovery.v1:'+p.id,JSON.stringify({plan:pl,guardian:a(5),reactive:a(4),review:{fake:true}}));
 const j=loadRecoveryJournal(s,p,legacy);assert.equal(j.instances.length,1);assert.equal(j.instances[0].guardian,a(5));assert.equal(j.instances[0].review,undefined);assert.equal(loadRecoveryJournal(s,p).revision,1);
});
test('import validates wallet scope, merges without overwriting, and removes executable pending data',()=>{
 let j=loadRecoveryJournal(storage(),p);j=addRecoveryInstance(j,plan(),p,{id:'one'});
 const input=addRecoveryInstance(j,plan(),p,{id:'two'});input.instances[1].pending={hash:h(12),review:{chainId:1,tx:{data:'arbitrary'}}};
 const merged=importRecoveryJournal(j,JSON.stringify(input),p);assert.equal(merged.instances.length,2);assert.equal(merged.instances[1].pending,null);
 input.instances[0].plan.config.coldWallet=a(99);assert.throws(()=>importRecoveryJournal(j,JSON.stringify(input),p),/Conflicting/);
 const wrong={...p,address:a(9)};assert.throws(()=>importRecoveryJournal(loadRecoveryJournal(storage(),wrong),JSON.stringify(j),wrong),/match/);
});
test('corrupt local history fails closed and is not replaced by an empty journal',()=>{
 const s=storage();s.setItem('wallet-guardian.recovery-journal.development.v2:'+p.id,'broken');assert.throws(()=>loadRecoveryJournal(s,p));assert.equal(s.getItem('wallet-guardian.recovery-journal.development.v2:'+p.id),'broken');
});
test('readiness computes coverage independently of imported display state',()=>{
 const pl=plan(),v=snapshot();const ready=recoveryReadiness(pl,v);assert.equal(ready.code,'running');assert.equal(ready.coverage,'10000000');assert.equal(ready.remaining,'10000000');
 v.source.allowance='4000000';assert.equal(recoveryReadiness(pl,v).coverage,'4000000');v.source.allowance='0';assert.equal(recoveryReadiness(pl,v).code,'permission');
});
test('expiry, debt, stale reads and one-shot completion cannot be presented as ready',()=>{
 const pl=plan(),v=snapshot();assert.equal(recoveryReadiness(pl,v,{now:Number(pl.config.expiresAt)*1000}).code,'unknown');
 v.checkedAt=Number(pl.config.expiresAt)*1000;assert.equal(recoveryReadiness(pl,v,{now:v.checkedAt}).code,'expired');v.checkedAt=Date.now();v.engine.debt='1';assert.equal(recoveryReadiness(pl,v).code,'blocked');v.engine.debt='0';v.source.recovered=true;assert.equal(recoveryReadiness(pl,v).code,'completed');v.checkedAt-=100000;assert.equal(recoveryReadiness(pl,v).code,'unknown');
});
test('partial network failures preserve confirmed disabled state and distinguish unknown readiness',()=>{
 const pl=plan(),v=snapshot();v.engine=null;v.errors.engine='RPC down';assert.equal(recoveryReadiness(pl,v).code,'unknown');v.source.cancelled=true;assert.equal(recoveryReadiness(pl,v).code,'disabled');
});
test('setup checks chain facts rather than trusting saved deployment addresses',()=>{
 const r={plan:plan(),reactive:a(4),guardian:a(5)};assert.ok(recoverySteps(r,null).every(x=>!x.complete));assert.ok(recoverySteps(r,snapshot()).every(x=>x.complete));
});
const log=(kind,data,topics=[h(42)])=>({removed:false,address:a(4),topics:[RECOVERY_TOPICS[kind],...topics],data:'0x'+data.map(x=>h(x).slice(2)).join(''),transactionHash:h(80),blockHash:h(81),blockNumber:'0x20',logIndex:'0x1'});
test('confirmed callback request is distinct from actual target recovery result',()=>{
 const request=decodeRecoveryLog(log('callback',[1,1]),a(4),5318007,0,40);assert.equal(request.requested,true);assert.equal(request.success,undefined);
 const result=decodeRecoveryLog(log('result',[1,12,96,0]),a(4),11155111,0,40);assert.equal(result.success,true);assert.equal(result.amount,'12');
 assert.throws(()=>decodeRecoveryLog(log('result',[2,12,96,0]),a(4),11155111,0,40),/Invalid/);assert.throws(()=>decodeRecoveryLog({...log('callback',[1,1]),removed:true},a(4),5318007,0,40),/Invalid/);assert.throws(()=>decodeRecoveryLog(log('callback',[1,1]),a(4),11155111,0,40),/wrong/);
});
test('event overlap replaces reorged query ranges and retains records when RPC fails',()=>{
 const old=decodeRecoveryLog(log('callback',[1,1]),a(4),5318007,0,40);
 assert.equal(mergeRecoveryEvents([old],[{chainId:5318007,range:{from:'0',to:'40'},events:[]}]).length,0);
 assert.equal(mergeRecoveryEvents([old],[{chainId:5318007,range:null,events:[],error:'RPC down'}]).length,1);
});

test('a chain head rewind removes cached entries that no longer have twelve confirmations',()=>{
 const old=decodeRecoveryLog(log('callback',[1,1]),a(4),5318007,0,40);
 assert.equal(mergeRecoveryEvents([old],[{chainId:5318007,range:{from:'0',to:'20'},events:[]}]).length,0);
});

test('a failed callback request can still show the independently read source risk reference',async()=>{
 const tokenTopic='0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
 const observed=log('observed',[10,1],[h(42),tokenTopic,h(3)]);
 const readReactive=async(method)=>{if(method==='eth_getLogs')return [observed];if(method==='eth_call')return '0x'+[20,90,1,BigInt(tokenTopic),3,10].map(x=>h(x).slice(2)).join('');throw Error('Unexpected read');};
 const rounds=await readRecoveryEvents({reactive:a(4),guardian:null},{engine:{block:'60'},source:null},{readReactive});
 assert.equal(rounds[0].events[0].sourceTx,h(90));assert.equal(rounds[0].events[0].sourceIndex,'1');
});
