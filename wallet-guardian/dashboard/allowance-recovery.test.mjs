import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {readRecoverySnapshot} from './recovery-workspace.mjs';
import {makeProfile} from './personal.mjs';
import {allowanceRecoveryBuild} from './allowance-recovery-build.mjs';
import {RECOVERY_PROXY,makeAllowanceRecoveryPlan,validateRecoveryPlan,encodeRecoveryConfig,recoveryCreation,verifyRecoveryEngine,verifyRecoveryPair,switchRecoveryNetwork,reviewRecoveryAction,submitRecoveryAction,recoveryReceipt} from './allowance-recovery.mjs';

const address=n=>'0x'+BigInt(n).toString(16).padStart(40,'0');
const word=n=>'0x'+BigInt(n).toString(16).padStart(64,'0');
const hash=word,zero=address(0),engineAddress=address(4),guardianAddress=address(5);
const profile=makeProfile({name:'Synthetic approved wallet',chainId:11155111,address:address(1),token:address(2),decimals:6,transferLimit:'1',allowanceLimit:'2',unfamiliarSpenderHigh:true,trustedRecipients:address(6),trustedSpenders:address(7)});
const destination={kind:'cold',chainId:11155111,address:address(3)};
const makePlan=()=>makeAllowanceRecoveryPlan(profile,destination,{maxAmount:'10',hours:24});
const configSignature='(address,address,address,uint256,uint256,uint256,uint256,bool,address[],address[])';
function tuple(c){return '('+[c.token,c.watched,c.coldWallet,c.transferLimit,c.approvalLimit,c.maxRecovery,c.expiresAt,String(c.strictSpender),'['+c.knownRecipients.join(',')+']','['+c.trustedSpenders.join(',')+']'].join(',')+')';}

async function rpcFixture(plan,overrides={}){
 const builds=allowanceRecoveryBuild;
 const code={};
 for(const name of Object.keys(builds))code[name]=JSON.parse(await readFile(new URL('../out/'+name+'.sol/'+name+'.json',import.meta.url),'utf8')).deployedBytecode.object;
 const state={bound:zero,active:false,armed:false,activated:false,cancelled:false,recovered:false,allowance:0n,...overrides};
 const logs=[];
 const read=(source)=>async(method,params)=>{
  logs.push({source,method,params});
  const name=source?'AllowanceGuardian':state.budgetV2?'AllowanceGuardianReactiveV2':'AllowanceGuardianReactive',build=builds[name];
  if(method==='eth_chainId')return source?'0xaa36a7':'0x512577';
  if(method==='eth_blockNumber')return '0x200';
  if(method==='eth_getCode')return code[name];
  if(method==='eth_getBalance')return '0x10000000000000000';
  if(method==='eth_getLogs')return [];
  if(method==='eth_getTransactionReceipt')return state.receipt??null;
  if(method!=='eth_call')throw Error('Unexpected test method');
  if(source&&params[0].to===plan.config.token){return word(params[0].data.startsWith('0x70a08231')?20n:state.allowance);}
  if(params[0].data.startsWith('0x9b6c56ec')||params[0].data.startsWith('0xd66bd524'))return word(0);
  const selector=params[0].data.slice(2,10),key=Object.keys(build.selectors).find(k=>build.selectors[k]===selector);
  if(key==='accepted(bytes32)')return word(state.accepted?1:0);
  if(key==='risks(bytes32)')return '0x'+[1,2,3,4,5,state.recorded?10:0].map(x=>word(x).slice(2)).join('');
  if(key==='callbackAttempts(bytes32)')return word(state.attempts??0);
  if(key==='configuration()')return '0x'+encodeRecoveryConfig(plan);
  const values={'policyHash()':999,'owner()':1,'token()':2,'coldWallet()':3,'_SERVICE_PROVIDER()':source?RECOVERY_PROXY:state.system??'0x8888888888888888888888888888888888888888','configurationHash()':state.digest??999,'maxRecovery()':state.cap??plan.config.maxRecovery,'expiresAt()':state.expiry??plan.config.expiresAt,'_CALLBACK_SENDER()':engineAddress,'guardian()':state.bound,'active()':state.active?1:0,'remaining()':state.active?3:0,'eventsRemaining()':state.active?20:0,'cleanupPending()':0,'armed()':state.armed?1:0,'activated()':state.activated?1:0,'cancelled()':state.cancelled?1:0,'recovered()':state.recovered?1:0,'armedAtBlock()':100,'protectedAmount()':state.recovered?5:0};
  if(!Object.hasOwn(values,key))throw Error('Unexpected getter '+key);return word(values[key]);
 };
 return {state,logs,readSource:read(true),readReactive:read(false)};
}
function wallet(chain){
 const calls=[];return {calls,chain,async request({method,params}){
  calls.push({method,params});
  if(method==='eth_chainId')return '0x'+BigInt(this.chain).toString(16);
  if(method==='eth_accounts'||method==='eth_requestAccounts')return [profile.address];
  if(method==='eth_estimateGas')return '0x200000';
  if(method==='eth_sendTransaction')return hash(88);
  throw Error('Unexpected wallet method');
 }};
}

test('finite recovery plan accepts only distinct Cold Wallet and Sepolia ERC-20 owner opt-in',()=>{
 const plan=makePlan();assert.equal(plan.config.maxRecovery,'10000000');
 assert.equal(plan.config.watched,profile.address);assert.equal(plan.config.coldWallet,destination.address);
 assert.throws(()=>makeAllowanceRecoveryPlan(profile,{...destination,address:profile.address},{maxAmount:'1'}),/separate/);
 assert.throws(()=>makeAllowanceRecoveryPlan(profile,{...destination,kind:'cex'},{maxAmount:'1'}),/Cold Wallet/);
 assert.throws(()=>makeAllowanceRecoveryPlan({...profile,chainId:1},destination,{maxAmount:'1'}));
 assert.throws(()=>makeAllowanceRecoveryPlan(profile,destination,{maxAmount:'0'}),/finite/);
 assert.throws(()=>makeAllowanceRecoveryPlan(profile,destination,{maxAmount:'1',hours:721}),/duration/);
 assert.throws(()=>validateRecoveryPlan({...plan,config:{...plan.config,expiresAt:'1'}}),/expiry/);
});
test('constructor config encoding agrees with cast, creation code agrees with compiler output',async()=>{
 const plan=makePlan(),cast=process.env.CAST_BINARY??'cast';
 const encoded=execFileSync(cast,['abi-encode','f('+configSignature+')',tuple(plan.config)],{encoding:'utf8'}).trim();
 assert.equal('0x'+encodeRecoveryConfig(plan),encoded);
 const guardianArgs=execFileSync(cast,['abi-encode','f(address,address,'+configSignature+')',RECOVERY_PROXY,engineAddress,tuple(plan.config)],{encoding:'utf8'}).trim();
 assert.equal(recoveryCreation(plan,'guardian',engineAddress),allowanceRecoveryBuild.AllowanceGuardian.code+guardianArgs.slice(2));
 for(const [name,b] of Object.entries(allowanceRecoveryBuild)){
  const artifact=JSON.parse(await readFile(new URL('../out/'+name+'.sol/'+name+'.json',import.meta.url),'utf8'));
  assert.equal(b.code,artifact.bytecode.object);
 }
});
test('verified immutable pair cannot redirect recovered tokens or substitute a policy',async()=>{
 const plan=makePlan(),rpc=await rpcFixture(plan);
 const pair=await verifyRecoveryPair(plan,engineAddress,guardianAddress,rpc);
 assert.equal(pair.guardian,guardianAddress);assert.equal(pair.allowance,'0');assert.equal(pair.engine.guardian,zero);
 const changed={...plan,config:{...plan.config,coldWallet:address(9)}};
 await assert.rejects(verifyRecoveryEngine(changed,engineAddress,rpc.readReactive),/policy mismatch/);
 await assert.rejects(verifyRecoveryPair(changed,engineAddress,guardianAddress,rpc),/policy mismatch|configuration or callback route mismatch/);
 rpc.state.bound=address(9);
 await assert.rejects(verifyRecoveryPair(plan,engineAddress,guardianAddress,rpc),/another Guardian/);
});
test('pair verification rejects substituted system, policy digest, immutable cap or expiry before approval',async()=>{
 const plan=makePlan();
 for(const invalid of [{system:address(9)},{digest:998},{cap:'999999999'},{expiry:'9999999999'}]){
  const rpc=await rpcFixture(plan,invalid),w=wallet(11155111);
  await assert.rejects(reviewRecoveryAction(w,plan,'approve',{reactive:engineAddress,guardian:guardianAddress},rpc),/system or policy digest|immutable cap or expiry/);
  assert.equal(w.calls.length,0);
 }
});
test('finite approve is separately reviewed and sends only to configured ERC-20 with exact Guardian cap',async()=>{
 const plan=makePlan(),rpc=await rpcFixture(plan),w=wallet(11155111);
 const review=await reviewRecoveryAction(w,plan,'approve',{reactive:engineAddress,guardian:guardianAddress},rpc);
 assert.ok(!w.calls.some(c=>c.method==='eth_sendTransaction'));
 assert.equal(review.tx.to,profile.token);assert.equal(review.tx.value,'0x0');assert.equal(review.tx.chainId,'0xaa36a7');
 assert.equal(review.tx.data,'0x095ea7b3'+guardianAddress.slice(2).padStart(64,'0')+word(10000000).slice(2));
 assert.equal(await submitRecoveryAction(w,review,rpc),hash(88));
 await assert.rejects(submitRecoveryAction(w,review,rpc),/Review/);
});
test('changed network or allowance requires a fresh review rather than sending old permissions',async()=>{
 const plan=makePlan(),rpc=await rpcFixture(plan),w=wallet(11155111);
 const review=await reviewRecoveryAction(w,plan,'approve',{reactive:engineAddress,guardian:guardianAddress},rpc);
 rpc.state.allowance=1n;
 await assert.rejects(submitRecoveryAction(w,review,rpc),/revoke/);
 rpc.state.allowance=0n;
 const next=await reviewRecoveryAction(w,plan,'approve',{reactive:engineAddress,guardian:guardianAddress},rpc);
 w.chain=1;await assert.rejects(submitRecoveryAction(w,next,rpc),/Switch wallet/);
 assert.ok(!w.calls.some(c=>c.method==='eth_sendTransaction'));
});
test('activation requires bounded permission and engine binding; subscription waits for consent',async()=>{
 const plan=makePlan(),rpc=await rpcFixture(plan),source=wallet(11155111),lasna=wallet(5318007);
 const options={reactive:engineAddress,guardian:guardianAddress,quota:3};
 await assert.rejects(reviewRecoveryAction(source,plan,'arm',options,rpc),/Bind/);
 rpc.state.bound=guardianAddress;rpc.state.allowance=10000000n;
 const arm=await reviewRecoveryAction(source,plan,'arm',options,rpc);
 assert.equal(arm.tx.to,guardianAddress);
 await assert.rejects(reviewRecoveryAction(lasna,plan,'start',options,rpc),/arm/);
 rpc.state.armed=true;rpc.state.activated=true;
 const start=await reviewRecoveryAction(lasna,plan,'start',options,rpc);
 assert.equal(start.tx.to,engineAddress);assert.equal(start.tx.value,'0x0');assert.equal(start.tx.chainId,'0x512577');
 const revoke=await reviewRecoveryAction(source,plan,'revoke',options,rpc);
 assert.equal(BigInt('0x'+revoke.tx.data.slice(-64)),0n);
});
test('receipt verification distinguishes pending, successful and failed owner actions',async()=>{
 const plan=makePlan(),rpc=await rpcFixture(plan),w=wallet(11155111);
 const review=await reviewRecoveryAction(w,plan,'approve',{reactive:engineAddress,guardian:guardianAddress},rpc);
 assert.equal(await recoveryReceipt(review,hash(88),rpc),null);
 rpc.state.receipt={transactionHash:hash(88),from:profile.address,to:profile.token,status:'0x1',blockNumber:'0x200'};
 assert.equal((await recoveryReceipt(review,hash(88),rpc)).block,'512');
 rpc.state.receipt.status='0x0';await assert.rejects(recoveryReceipt(review,hash(88),rpc),/failed/);
});

test('Sepolia revoke and disable remain usable during a Lasna RPC outage',async()=>{
 const plan=makePlan(),rpc=await rpcFixture(plan,{allowance:10n,armed:true});
 const readers={...rpc,readReactive:async()=>{throw Error('Lasna unavailable');}};
 for(const action of ['revoke','disarm']){
  const w=wallet(11155111),review=await reviewRecoveryAction(w,plan,action,{guardian:guardianAddress,reactive:engineAddress},readers);
  assert.equal(review.chainId,11155111);await submitRecoveryAction(w,review,readers);
  assert.equal(w.calls.filter(c=>c.method==='eth_sendTransaction').length,1);
 }
 assert.ok(rpc.logs.every(x=>x.source));
});
test('Lasna pause remains usable during a Sepolia RPC outage',async()=>{
 const plan=makePlan(),rpc=await rpcFixture(plan),w=wallet(5318007);
 const review=await reviewRecoveryAction(w,plan,'pause',{reactive:engineAddress},{...rpc,readSource:async()=>{throw Error('Sepolia unavailable');}});
 assert.equal(review.tx.to,engineAddress);assert.ok(rpc.logs.every(x=>!x.source));
});
test('maintenance top-ups target fixed service providers and bounded reserves deposits',async()=>{
 const plan=makePlan(),rpc=await rpcFixture(plan),options={reactive:engineAddress,guardian:guardianAddress,funding:'0.01'};
 const source=await reviewRecoveryAction(wallet(11155111),plan,'fund-guardian',options,rpc);
 assert.equal(source.tx.to,RECOVERY_PROXY);assert.equal(source.tx.data,'0xb760faf9'+guardianAddress.slice(2).padStart(64,'0'));
 const engine=await reviewRecoveryAction(wallet(5318007),plan,'fund-engine',options,rpc);
 assert.equal(engine.tx.to,'0x8888888888888888888888888888888888888888');
 await assert.rejects(reviewRecoveryAction(wallet(11155111),plan,'fund-guardian',{...options,funding:'0.06'},rpc),/bounded/);
});
test('retry actions require an authenticated or recorded risk and remain bounded',async()=>{
 const plan=makePlan(),rpc=await rpcFixture(plan,{bound:guardianAddress,armed:true}),options={reactive:engineAddress,guardian:guardianAddress,eventId:hash(42)};
 await assert.rejects(reviewRecoveryAction(wallet(11155111),plan,'retry-guardian',options,rpc),/authenticated/);
 rpc.state.accepted=true;assert.equal((await reviewRecoveryAction(wallet(11155111),plan,'retry-guardian',options,rpc)).tx.to,guardianAddress);
 await assert.rejects(reviewRecoveryAction(wallet(5318007),plan,'retry-callback',options,rpc),/quota/);
 rpc.state.recorded=true;assert.equal((await reviewRecoveryAction(wallet(5318007),plan,'retry-callback',options,rpc)).tx.to,engineAddress);
 rpc.state.attempts=3;await assert.rejects(reviewRecoveryAction(wallet(5318007),plan,'retry-callback',options,rpc),/quota/);
});
test('network switching is explicit and cannot request a mainnet chain',async()=>{
 const w=wallet(5318007);w.request=async function({method,params}){this.calls.push({method,params});if(method==='eth_chainId')return '0xaa36a7';if(method==='eth_requestAccounts')return [profile.address];};
 await switchRecoveryNetwork(w,11155111);assert.equal(w.calls.filter(x=>x.method==='wallet_switchEthereumChain').length,1);
 await assert.rejects(switchRecoveryNetwork(w,1),/testnets/);
});
test('readiness snapshot preserves Sepolia state when Lasna is unavailable',async()=>{
 const plan=makePlan(),rpc=await rpcFixture(plan,{allowance:10n,armed:true}),record={plan,reactive:engineAddress,guardian:guardianAddress};
 const snap=await readRecoverySnapshot(record,{...rpc,readReactive:async()=>{throw Error('Lasna unavailable');}});
 assert.equal(snap.source.allowance,'10');assert.equal(snap.source.ownerBalance,'20');assert.equal(snap.source.debt,'0');assert.equal(snap.engine,null);assert.match(snap.errors.engine,/Lasna unavailable/);
});

test('restoring finite permission is explicit, warns about in-flight callbacks, and cannot reopen a closed Guardian',async()=>{
 const plan=makePlan(),rpc=await rpcFixture(plan,{bound:guardianAddress,activated:true,armed:true}),w=wallet(11155111),options={guardian:guardianAddress,reactive:engineAddress};
 const review=await reviewRecoveryAction(w,plan,'approve',options,rpc);assert.match(review.warning,/already-requested callbacks/);assert.equal(BigInt('0x'+review.tx.data.slice(-64)),10000000n);
 rpc.state.cancelled=true;await assert.rejects(submitRecoveryAction(w,review,rpc),/closed/);assert.equal(w.calls.filter(x=>x.method==='eth_sendTransaction').length,0);
});

test('activation changes after approve review require the in-flight-callback warning to be reviewed again',async()=>{
 const plan=makePlan(),rpc=await rpcFixture(plan,{bound:guardianAddress}),w=wallet(11155111);
 const review=await reviewRecoveryAction(w,plan,'approve',{guardian:guardianAddress,reactive:engineAddress},rpc);
 assert.equal(review.warning,null);rpc.state.activated=true;rpc.state.armed=true;
 await assert.rejects(submitRecoveryAction(w,review,rpc),/state changed/);assert.equal(w.calls.filter(x=>x.method==='eth_sendTransaction').length,0);
});
test('deployment sends a reviewed gas limit with headroom and refuses a changed estimate',async()=>{
 const plan=makePlan(),rpc=await rpcFixture(plan),w=wallet(11155111),request=w.request;
 let estimate=12471565n;
 w.request=async function(q){if(q.method==='eth_estimateGas'){this.calls.push(q);return '0x'+estimate.toString(16);}return request.call(this,q);};
 const review=await reviewRecoveryAction(w,plan,'deploy-guardian',{reactive:engineAddress,funding:'0.02'},rpc);
 assert.equal(BigInt(review.tx.gas),(estimate*120n+99n)/100n);
 await submitRecoveryAction(w,review,rpc);
 assert.equal(w.calls.find(x=>x.method==='eth_sendTransaction').params[0].gas,review.tx.gas);
 const next=await reviewRecoveryAction(w,plan,'deploy-guardian',{reactive:engineAddress,funding:'0.02'},rpc);
 estimate=16000000n;
 await assert.rejects(submitRecoveryAction(w,next,rpc),/Gas estimate changed/);
 assert.equal(w.calls.filter(x=>x.method==='eth_sendTransaction').length,1);
});
test('Dev Testing self-approval is bounded, requires live protection and can be cleared after recovery',async()=>{
 const plan=makePlan(),rpc=await rpcFixture(plan),w=wallet(11155111),options={reactive:engineAddress,guardian:guardianAddress};
 await assert.rejects(reviewRecoveryAction(w,plan,'test-approval',options,rpc),/live, armed/);
 Object.assign(rpc.state,{bound:guardianAddress,active:true,armed:true,activated:true,allowance:10000000n});
 const review=await reviewRecoveryAction(w,plan,'test-approval',options,rpc);
 assert.equal(review.tx.to,plan.config.token);assert.equal(review.tx.value,'0x0');assert.equal(review.tx.data,'0x095ea7b3'+profile.address.slice(2).padStart(64,'0')+word(3000000).slice(2));assert.match(review.warning,/may trigger automatic recovery/);
 rpc.state.active=false;await assert.rejects(submitRecoveryAction(w,review,rpc),/live, armed/);assert.ok(!w.calls.some(c=>c.method==='eth_sendTransaction'));
 rpc.state.recovered=true;rpc.state.armed=false;
 const cleanup=await reviewRecoveryAction(w,plan,'revoke-test',options,rpc);assert.equal(cleanup.tx.to,plan.config.token);assert.equal(cleanup.tx.data,'0x095ea7b3'+profile.address.slice(2).padStart(64,'0')+word(0).slice(2));
 const big={...plan,config:{...plan.config,approvalLimit:'6000000'}};const other=await rpcFixture(big,{bound:guardianAddress,active:true,armed:true,allowance:10000000n});await assert.rejects(reviewRecoveryAction(w,big,'test-approval',options,other),/bounded test budget/);
});

test('new deployments use split budgets while legacy runtime remains identifiable',async()=>{
 const plan=makePlan(),rpc=await rpcFixture(plan,{budgetV2:true,bound:guardianAddress,armed:true,activated:true,allowance:10000000n}),w=wallet(5318007);
 const current=await verifyRecoveryEngine(plan,engineAddress,rpc.readReactive);assert.equal(current.budgetMode,'risk-and-events');assert.equal(current.eventsRemaining,'0');
 const q=await reviewRecoveryAction(w,plan,'start',{reactive:engineAddress,guardian:guardianAddress,quota:3,eventBudget:20},rpc);
 assert.equal(q.tx.data,'0x'+allowanceRecoveryBuild.AllowanceGuardianReactiveV2.selectors['startWithBudget(uint256,uint256)']+word(3).slice(2)+word(20).slice(2));
 await assert.rejects(reviewRecoveryAction(w,plan,'start',{reactive:engineAddress,guardian:guardianAddress,quota:3,eventBudget:2},rpc),/Total event budget/);
 const legacy=await rpcFixture(plan);assert.equal((await verifyRecoveryEngine(plan,engineAddress,legacy.readReactive)).budgetMode,'legacy-events');
});
