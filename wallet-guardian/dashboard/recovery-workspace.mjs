// Public deployment journal and on-chain readiness. Stored records never grant authority.
import {validateRecoveryPlan,verifyRecoveryGuardian,verifyRecoveryEngine,RECOVERY_PROXY} from './allowance-recovery.mjs';
import {allowanceRecoveryBuild} from './allowance-recovery-build.mjs';
import {normalizeAddress} from './model.mjs';
import {rpcReader} from './chain-reader.mjs';
import {networkById} from './chains.mjs';
import {readLasnaRpc} from './reactive-reader.mjs';
export const RECOVERY_STEPS=[
 {action:'deploy-engine',label:'Deploy risk engine',chain:5318007,description:'Create your fixed-policy Reactive contract on Lasna.'},
 {action:'deploy-guardian',label:'Deploy recovery contract',chain:11155111,description:'Create a Guardian on Sepolia with the same policy and Cold Wallet.'},
 {action:'bind',label:'Connect the contracts',chain:5318007,description:'Bind this Guardian once. Tokens stay in your Hot Wallet.'},
 {action:'approve',label:'Approve a finite amount',chain:11155111,description:'Give only this verified Guardian the displayed token allowance.'},
 {action:'arm',label:'Activate the Guardian',chain:11155111,description:'Record your consent and the activation block.'},
 {action:'start',label:'Start monitoring',chain:5318007,description:'Subscribe to Transfer and Approval. Normal positive events also use quota.'}
];
const ZERO='0x'+'0'.repeat(40),SYSTEM='0x8888888888888888888888888888888888888888';
const HASH=/^0x[0-9a-f]{64}$/i;
const qty=n=>{if(typeof n!=='string'||!/^0x(?:0|[1-9a-f][0-9a-f]*)$/i.test(n)||n.length>66)throw Error('Invalid RPC quantity');return BigInt(n);};
const word=n=>{if(typeof n!=='string'||!HASH.test(n))throw Error('Invalid ABI word');return BigInt(n);};
const hex=n=>'0x'+BigInt(n).toString(16),addressWord=a=>normalizeAddress(a).slice(2).padStart(64,'0');
const address=a=>{const n=normalizeAddress(a);if(n===ZERO)throw Error('Zero deployment address');return n;};
const text=(v,max=300)=>{if(typeof v!=='string'||v.length>max)throw Error('Invalid journal text');return v;};
const scopePlan=(plan,p)=>{const v=validateRecoveryPlan(plan,{allowExpired:true});if(v.config.watched!==p.address||v.config.token!==p.token||v.decimals!==p.decimals||p.chainId!==11155111||p.assetKind!=='erc20')throw Error('Recovery journal does not match this wallet / token');return v;};
export const recoveryJournalKey=p=>'wallet-guardian.recovery-journal.development.v2:'+p.id;
const cleanTx=t=>{
 if(!t||!HASH.test(t.hash)||![11155111,5318007].includes(t.chainId))throw Error('Invalid transaction reference');
 return {hash:t.hash.toLowerCase(),chainId:t.chainId,action:text(t.action,40),state:['submitted','confirmed','failed','imported'].includes(t.state)?t.state:'imported'};
};
export function validateJournal(value,p,{imported=false}={}){
 if(value?.schema!=='wallet-guardian.recovery-journal.v2'||!Array.isArray(value.instances)||value.instances.length>30)throw Error('Invalid or oversized recovery journal');
 if(value.revision!==undefined&&(!Number.isSafeInteger(value.revision)||value.revision<0))throw Error('Invalid journal revision');
 const ids=new Set(),guardians=new Set();
 const instances=value.instances.map(r=>{
  if(!/^[a-zA-Z0-9_-]{1,80}$/.test(r.id??'')||ids.has(r.id))throw Error('Invalid or duplicate recovery instance');ids.add(r.id);
  if(!Number.isSafeInteger(r.createdAt)||r.createdAt<0||!Array.isArray(r.transactions)||r.transactions.length>60)throw Error('Invalid deployment record');
  const record={id:r.id,createdAt:r.createdAt,plan:scopePlan(r.plan,p),reactive:r.reactive?address(r.reactive):null,guardian:r.guardian?address(r.guardian):null,transactions:r.transactions.map(cleanTx),events:[],pending:null};
  if(record.guardian){if(guardians.has(record.guardian))throw Error('Guardian is already recorded in another instance');guardians.add(record.guardian);}
  if(imported)record.transactions=record.transactions.map(t=>({...t,state:'imported'}));
  // Imported files contain public references only, never a sendable wallet request.
  if(!imported&&r.pending){
   const pending=r.pending,tx=pending.review?.tx;
   if(!HASH.test(pending.hash)||!tx||tx.from!==p.address||!/^0x[0-9a-f]*$/i.test(tx.data??'')||tx.data.length>150000||![11155111,5318007].includes(pending.review.chainId))throw Error('Invalid pending receipt');
   record.pending={hash:pending.hash.toLowerCase(),review:{action:text(pending.review.action,40),chainId:pending.review.chainId,tx:{from:p.address,...(tx.to?{to:address(tx.to)}:{}),value:hex(qty(tx.value)),data:tx.data,...(tx.chainId?{chainId:hex(qty(tx.chainId))}:{})}}};
  }
  return record;
 });
 return {schema:value.schema,revision:value.revision??0,selectedId:ids.has(value.selectedId)?value.selectedId:instances.at(-1)?.id??null,instances};
}
export function loadRecoveryJournal(storage,p,legacyStorage){
 const saved=storage.getItem(recoveryJournalKey(p));
 if(saved!==null){if(saved.length>4000000)throw Error('Recovery journal is too large');return validateJournal(JSON.parse(saved),p);}
 const old=legacyStorage?.getItem('wallet-guardian.automatic-recovery.v1:'+p.id);
 if(old){
  const v=JSON.parse(old);if(v?.plan){
   const id='migrated-v1',r={id,createdAt:Date.now(),plan:v.plan,reactive:v.reactive??null,guardian:v.guardian??null,pending:v.pending??null,transactions:v.pending?[{hash:v.pending.hash,chainId:v.pending.review.chainId,action:v.pending.review.action,state:'submitted'}]:[]};
   const migrated=validateJournal({schema:'wallet-guardian.recovery-journal.v2',selectedId:id,instances:[r]},p);return saveRecoveryJournal(storage,p,migrated);
  }
 }
 return {schema:'wallet-guardian.recovery-journal.v2',revision:0,selectedId:null,instances:[]};
}
export function saveRecoveryJournal(storage,p,journal){
 const clean=validateJournal(journal,p),key=recoveryJournalKey(p),saved=storage.getItem(key);
 if(saved!==null){const existing=JSON.parse(saved);if((existing.revision??0)!==clean.revision)throw Error('Deployment history changed in another tab; reload before sending or saving');}
 clean.revision++;storage.setItem(key,JSON.stringify(clean));return clean;
}
export function addRecoveryInstance(journal,plan,p,{id=crypto.randomUUID(),now=Date.now()}={}){
 if(journal.instances.some(r=>r.pending))throw Error('Resolve existing pending transactions before preparing a replacement');
 return validateJournal({...journal,selectedId:id,instances:[...journal.instances,{id,createdAt:now,plan,reactive:null,guardian:null,transactions:[]}]},p);
}
export function importRecoveryJournal(journal,input,p){
 if(typeof input!=='string'||input.length>4000000)throw Error('Import must be a JSON journal under 4 MB');
 const incoming=validateJournal(JSON.parse(input),p,{imported:true});
 // A conflicting id cannot overwrite an existing instance or pending operation.
 const known=new Map(journal.instances.map(r=>[r.id,r]));
 for(const r of incoming.instances){if(known.has(r.id)){const old=known.get(r.id);if(JSON.stringify(old.plan)!==JSON.stringify(r.plan)||old.reactive!==r.reactive||old.guardian!==r.guardian)throw Error('Conflicting deployment ID; existing history was kept');}else known.set(r.id,r);}
 return validateJournal({...journal,selectedId:incoming.selectedId??journal.selectedId,instances:[...known.values()]},p);
}
export function recoverySteps(record,snapshot){
 const s=snapshot?.source,e=snapshot?.engine;
 const completed=[!!e,!!s,!!s&&e?.guardian===record.guardian,!!s&&BigInt(s.allowance)>0n,!!s?.activated,!!e?.active&&e.remaining!=='0'];
 return RECOVERY_STEPS.map((step,i)=>({...step,complete:completed[i]}));
}
export function recoveryReadiness(plan,snapshot,{now=Date.now()}={}){
 const c=validateRecoveryPlan(plan,{allowExpired:true}).config,s=snapshot?.source,e=snapshot?.engine;
 const fail=(code,title,detail)=>({code,title,detail,coverage:null,remaining:null});
 if(!snapshot)return fail('unknown','Not verified','Read both networks before relying on protection.');
 if(now-snapshot.checkedAt>90000)return fail('unknown','Status out of date','Refresh chain state. Previous results are not current protection.');
 if(s?.recovered)return {...fail('completed','Recovery complete · protection ended','This instance has completed its one recovery and cannot protect again. Prepare a new instance to continue. Revoke any residual allowance and check that monitoring stopped.'),coverage:'0',remaining:s.ownerBalance??null};
 if(s?.cancelled)return fail('disabled','Guardian disabled','The Guardian is permanently closed. Revoke any remaining allowance; stop Lasna monitoring separately.');
 if(s&&BigInt(c.expiresAt)*1000n<=BigInt(Math.floor(now)))return fail('expired','Policy expired','New recovery is blocked. The token allowance does not expire automatically.');
 if(snapshot.errors?.source||snapshot.errors?.engine)return fail('unknown','Network state unavailable','A failed read is not proof that protection is running. Emergency actions remain separated by network.');
 if(!s||!e)return fail('setup','Setup incomplete','Continue the verified deployment steps below.');
 if(s.policyHash!==e.policyHash||e.guardian!==s.guardian)return fail('setup','Contracts not connected','Bind the verified Guardian before activation.');
 if(s.debt===undefined||e.debt===undefined)return fail('unknown','Fee state unavailable','Read execution balances, reserves and debt on both networks.');
 if(BigInt(s.debt)>0n||BigInt(e.debt)>0n)return fail('blocked','Execution blocked by debt','Top up the affected service provider, then verify debt has cleared.');
 if(BigInt(s.balance)+BigInt(s.reserves)===0n||BigInt(e.balance)+BigInt(e.reserves)===0n)return fail('funding','Execution funds needed','Fund both the Lasna engine and Sepolia callback separately.');
 if(!s.armed)return fail('setup',s.activated?'Guardian inactive':'Activation required','Approve a finite amount and explicitly activate this Guardian.');
 if(BigInt(s.allowance)===0n)return fail('permission','No recovery allowance','This Guardian cannot move tokens. Restore bounded permission only if you intend to continue.');
 if(!e.active||BigInt(e.remaining)===0n)return fail('paused','Monitoring stopped · no new events watched','A monitoring budget was exhausted or the owner paused this engine. Review the engine version, both budgets, funds and permissions before explicitly starting another round; in-flight callbacks may still execute.');
 if(s.ownerBalance===undefined)return fail('unknown','Asset balance unavailable','Current recoverable amount could not be established.');
 const coverage=[s.ownerBalance,s.allowance,c.maxRecovery].map(BigInt).reduce((a,b)=>a<b?a:b);
 return {code:coverage===0n?'empty':'running',title:coverage===0n?'No tokens to recover':'Protection ready',detail:'Verified snapshot, not a guarantee of delivery or transaction priority. One successful recovery per instance.',coverage:coverage.toString(),remaining:(BigInt(s.ownerBalance)-coverage).toString()};
}
async function accounting(read,contract,service,block){
 const [balance,debt,reserves]=await Promise.all([read('eth_getBalance',[contract,hex(block)]),read('eth_call',[{to:service,data:'0x9b6c56ec'+addressWord(contract)},hex(block)]),read('eth_call',[{to:service,data:'0xd66bd524'+addressWord(contract)},hex(block)])]);
 return {balance:qty(balance).toString(),debt:word(debt).toString(),reserves:word(reserves).toString()};
}
export async function readRecoverySnapshot(record,{readSource=rpcReader(networkById(11155111)),readReactive=readLasnaRpc,now=Date.now()}={}){
 const {plan,reactive,guardian}=record;
 const engineTask=async()=>{if(!reactive)return null;const e=await verifyRecoveryEngine(plan,reactive,readReactive);return {...e,...await accounting(readReactive,e.address,SYSTEM,e.block)};};
 const sourceTask=async()=>{if(!guardian)return null;const s=await verifyRecoveryGuardian(plan,guardian,{reactive,readSource});const balance=who=>readSource('eth_call',[{to:plan.config.token,data:'0x70a08231'+addressWord(who)},hex(s.sourceBlock)]);
  const [fees,ownerBalance,coldBalance]=await Promise.all([accounting(readSource,guardian,RECOVERY_PROXY,s.sourceBlock),balance(plan.config.watched),balance(plan.config.coldWallet)]);return {...s,...fees,ownerBalance:word(ownerBalance).toString(),coldBalance:word(coldBalance).toString()};};
 const [e,s]=await Promise.allSettled([engineTask(),sourceTask()]);
 return {checkedAt:now,engine:e.status==='fulfilled'?e.value:null,source:s.status==='fulfilled'?s.value:null,errors:{...(e.status==='rejected'?{engine:String(e.reason.message??e.reason)}:{}),...(s.status==='rejected'?{source:String(s.reason.message??s.reason)}:{})}};
}
export const RECOVERY_TOPICS={observed:'0xcdcd354e960eed197225fe386a32f2454c5edd7d6289f7318dda7c6841868371',callback:'0x780af32980e4cb189888b3a04328bf2444287b0f58238271f99b71bc39c1ac93',accepted:'0xdc230735fa501288eb29e46220af4a4e58c5b53fe2c7d880277c49e78782e23b',result:'0xd8cb20cc055f4e1489c56ee357ccfc65e6ae28a7241c21ca3d0308f2d3eff24f'};
export function decodeRecoveryLog(log,contract,chainId,from,to){
 if(!log||log.removed!==false||normalizeAddress(log.address)!==contract||!HASH.test(log.transactionHash)||!HASH.test(log.blockHash)||!Array.isArray(log.topics)||!HASH.test(log.topics[1]??'')||!/^0x(?:[0-9a-f]{64})+$/i.test(log.data))throw Error('Invalid recovery log');
 const type=Object.keys(RECOVERY_TOPICS).find(k=>RECOVERY_TOPICS[k]===log.topics[0]?.toLowerCase());
 if(!type||((chainId===5318007)!==['observed','callback'].includes(type)))throw Error('Recovery event on wrong network');
 const block=qty(log.blockNumber),index=qty(log.logIndex);
 if(block<BigInt(from)||block>BigInt(to)||index>999999999n)throw Error('Recovery log outside range');
 const words=log.data.slice(2).match(/.{64}/g),n=i=>BigInt('0x'+words[i]);
 const out={kind:type,id:log.topics[1].toLowerCase(),chainId,tx:log.transactionHash.toLowerCase(),block:block.toString(),blockHash:log.blockHash.toLowerCase(),logIndex:index.toString()};
 if(type==='observed'){
  if(log.topics.length!==4||words.length!==2||n(1)>1n||!['0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef','0x8c5be1e5ebec7d5bd14f71427d1e84f3dd0314c0f7b2291e5b200ac8c7c3b925'].includes(log.topics[2]?.toLowerCase())||!/^0x0{24}[0-9a-f]{40}$/i.test(log.topics[3]))throw Error('Invalid risk observation');
  Object.assign(out,{amount:n(0).toString(),risk:n(1)===1n,counterparty:'0x'+log.topics[3].slice(-40)});
 }else if(type==='callback'){
  if(log.topics.length!==2||words.length!==2||n(1)>1n||n(0)<1n||n(0)>3n)throw Error('Invalid callback request');Object.assign(out,{attempt:n(0).toString(),requested:n(1)===1n});
 }else if(type==='accepted'){
  if(log.topics.length!==2||words.length!==3||n(1)===0n)throw Error('Invalid accepted risk');Object.assign(out,{sourceBlock:n(0).toString(),sourceTx:'0x'+words[1],sourceIndex:n(2).toString()});
 }else{
  if(log.topics.length!==2||words.length<4||n(0)>1n||n(2)!==96n||n(3)>256n||words.length!==4+Math.ceil(Number(n(3))/32))throw Error('Invalid recovery result');
  const bytes=words.slice(4).join('').slice(0,Number(n(3))*2);const reason=new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.from(bytes.match(/../g)??[],s=>parseInt(s,16)));
  Object.assign(out,{success:n(0)===1n,amount:n(1).toString(),reason});
 }
 return out;
}
export async function readRecoveryEvents(record,snapshot,{readSource=rpcReader(networkById(11155111)),readReactive=readLasnaRpc}={}){
 const requests=[{chainId:5318007,address:record.reactive,part:snapshot.engine,read:readReactive,kinds:['observed','callback']},{chainId:11155111,address:record.guardian,part:snapshot.source,read:readSource,kinds:['accepted','result']}];
 const output=await Promise.allSettled(requests.map(async r=>{
  if(!r.address||!r.part)return {chainId:r.chainId,events:[],range:null};const head=BigInt(r.part.block??r.part.sourceBlock);if(head<12n)return {chainId:r.chainId,events:[],range:null};
  const to=head-12n,from=to>2047n?to-2047n:0n;
  const logs=await r.read('eth_getLogs',[{address:r.address,topics:[r.kinds.map(k=>RECOVERY_TOPICS[k])],fromBlock:hex(from),toBlock:hex(to)}]);
  if(!Array.isArray(logs)||logs.length>1000)throw Error('Recovery log response too large');
  const decoded=logs.map(l=>decodeRecoveryLog(l,r.address,r.chainId,from,to));
  // Source references for failed requests are retained in the engine's authenticated risk map.
  const risks=decoded.filter(e=>e.kind==='observed'&&e.risk).slice(-20);
  await Promise.all(risks.map(async e=>{
   try{
    const data=await r.read('eth_call',[{to:r.address,data:'0x'+allowanceRecoveryBuild.AllowanceGuardianReactive.selectors['risks(bytes32)']+e.id.slice(2)},hex(head)]);
    if(!/^0x[0-9a-f]{384}$/i.test(data))throw Error('Invalid risk metadata');
    const fields=data.slice(2).match(/.{64}/g);
    if(BigInt('0x'+fields[1])===0n||BigInt('0x'+fields[5]).toString()!==e.amount||'0x'+fields[4].slice(-40)!==e.counterparty)throw Error('Risk metadata does not match observation');
    e.sourceTx='0x'+fields[1];e.sourceIndex=BigInt('0x'+fields[2]).toString();
   }catch{e.sourceReferenceUnavailable=true;}
  }));
  return {chainId:r.chainId,events:decoded,range:{from:from.toString(),to:to.toString()}};
 }));
 return output.map((v,i)=>v.status==='fulfilled'?v.value:{chainId:requests[i].chainId,error:String(v.reason.message??v.reason),events:[],range:null});
}
export function mergeRecoveryEvents(old,rounds){
 let result=[...old];
 for(const r of rounds){if(r.range)result=result.filter(e=>e.chainId!==r.chainId||BigInt(e.block)<BigInt(r.range.from));result.push(...r.events);}
 const map=new Map(result.map(e=>[e.chainId+':'+e.tx+':'+e.logIndex,e]));return [...map.values()].sort((a,b)=>a.chainId-b.chainId||(BigInt(a.block)>BigInt(b.block)?1:BigInt(a.block)<BigInt(b.block)?-1:Number(BigInt(a.logIndex)-BigInt(b.logIndex)))).slice(-100);
}
