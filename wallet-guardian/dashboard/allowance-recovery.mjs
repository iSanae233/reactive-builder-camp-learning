// Explicitly opted-in, fixed-destination, bounded ERC-20 recovery on testnets.
import {allowanceRecoveryBuild} from './allowance-recovery-build.mjs';
import {normalizeAddress,UINT256_MAX} from './model.mjs';
import {parseTokenAmount,exportAlertPolicy} from './personal.mjs';
import {rpcReader} from './chain-reader.mjs';
import {networkById} from './chains.mjs';
import {readLasnaRpc,verifyRuntime} from './reactive-reader.mjs';

export const RECOVERY_PROXY='0xaa14d9cd0f788ca23d11805986c1d8bd035d23b4';
const ENGINE=allowanceRecoveryBuild.AllowanceGuardianReactiveV2,LEGACY_ENGINE=allowanceRecoveryBuild.AllowanceGuardianReactive,GUARDIAN=allowanceRecoveryBuild.AllowanceGuardian;
const ZERO='0x'+'0'.repeat(40),HASH=/^0x[0-9a-f]{64}$/i;
const reviews=new WeakSet();
const qty=n=>'0x'+BigInt(n).toString(16);
const uint=n=>{
  if(typeof n!=='string'||!/^(0|[1-9]\d{0,77})$/.test(n)||BigInt(n)>UINT256_MAX)throw Error('Invalid raw uint256');
  return n;
};
const word=n=>BigInt(uint(String(n))).toString(16).padStart(64,'0');
const addr=a=>{const clean=normalizeAddress(a);if(clean===ZERO)throw Error('Zero address is not permitted');return clean;};
const addressWord=a=>addr(a).slice(2).padStart(64,'0');
const abiWord=v=>{if(typeof v!=='string'||!/^0x[0-9a-f]{64}$/i.test(v))throw Error('Invalid ABI word');return BigInt(v);};
const abiAddress=v=>{abiWord(v);if(!/^0x0{24}/i.test(v))throw Error('Invalid ABI address');return normalizeAddress('0x'+v.slice(-40));};
const abiBool=v=>{const n=abiWord(v);if(n>1n)throw Error('Invalid ABI boolean');return n===1n;};
const quantity=v=>{if(typeof v!=='string'||!/^0x(?:0|[1-9a-f][0-9a-f]*)$/i.test(v)||v.length>66)throw Error('Invalid RPC quantity');return BigInt(v);};
const list=a=>{if(!Array.isArray(a)||a.length>32)throw Error('At most 32 trusted addresses per list');const clean=a.map(addr);if(new Set(clean).size!==clean.length)throw Error('Duplicate trusted address');return clean;};

export function validateRecoveryPlan(plan,{now=Math.floor(Date.now()/1000),allowExpired=false}={}){
  if(plan?.schema!=='wallet-guardian.allowance-recovery.v1'||plan.sourceChainId!==11155111||plan.reactiveChainId!==5318007||plan.callbackProxy!==RECOVERY_PROXY)throw Error('Sepolia / Lasna recovery plan required');
  const c=plan.config;
  if(!c||typeof c.strictSpender!=='boolean'||!Number.isInteger(plan.decimals)||plan.decimals<0||plan.decimals>36)throw Error('Invalid recovery policy');
  const token=addr(c.token),watched=addr(c.watched),coldWallet=addr(c.coldWallet);
  if(watched===coldWallet||token===coldWallet)throw Error('Choose a separate cold wallet');
  const maxRecovery=uint(c.maxRecovery),expiresAt=uint(c.expiresAt);
  if(BigInt(maxRecovery)===0n||BigInt(maxRecovery)===UINT256_MAX)throw Error('A finite positive recovery cap is required');
  const expiry=BigInt(expiresAt);
  if(!allowExpired&&(expiry<=BigInt(now)||expiry>BigInt(now)+30n*86400n))throw Error('Choose an expiry within the next 30 days');
  return {...plan,config:{token,watched,coldWallet,transferLimit:uint(c.transferLimit),approvalLimit:uint(c.approvalLimit),maxRecovery,expiresAt,strictSpender:c.strictSpender,knownRecipients:list(c.knownRecipients),trustedSpenders:list(c.trustedSpenders)}};
}
export function makeAllowanceRecoveryPlan(profile,destination,{maxAmount,hours=24,now=Math.floor(Date.now()/1000)}={}){
  const alert=exportAlertPolicy(profile);
  if(alert.environment!=='development'||profile.chainId!==11155111||profile.assetKind!=='erc20'||profile.type==='cold')throw Error('Select a Sepolia ERC-20 hot wallet in Dev Testing');
  if(destination?.kind!=='cold'||destination.chainId!==profile.chainId)throw Error('Select a Cold Wallet on the same Sepolia network');
  if(!Number.isInteger(hours)||hours<1||hours>720||!Number.isSafeInteger(now))throw Error('Choose a duration from 1–720 hours');
  return validateRecoveryPlan({schema:'wallet-guardian.allowance-recovery.v1',sourceChainId:11155111,reactiveChainId:5318007,callbackProxy:RECOVERY_PROXY,decimals:profile.decimals,
    config:{token:profile.token,watched:profile.address,coldWallet:destination.address,transferLimit:profile.transferLimit,approvalLimit:profile.allowanceLimit,maxRecovery:parseTokenAmount(maxAmount,profile.decimals),expiresAt:String(now+hours*3600),strictSpender:profile.unfamiliarSpenderHigh,knownRecipients:profile.trustedRecipients,trustedSpenders:profile.trustedSpenders},
    note:'One successful recovery of min(wallet balance, remaining allowance, fixed cap). Owner approves a finite ERC-20 amount and separately arms the Guardian. Fixed cold wallet; no custody deposit.'},{now});
}
function tupleBody(c){
  const array=a=>word(a.length)+a.map(addressWord).join('');
  const r=array(c.knownRecipients),s=array(c.trustedSpenders);
  return [addressWord(c.token),addressWord(c.watched),addressWord(c.coldWallet),word(c.transferLimit),word(c.approvalLimit),word(c.maxRecovery),word(c.expiresAt),word(c.strictSpender?1:0),word(320),word(320+r.length/2)].join('')+r+s;
}
export const encodeRecoveryConfig=plan=>word(32)+tupleBody(validateRecoveryPlan(plan,{allowExpired:true}).config);
export function recoveryCreation(plan,kind,reactive){
  plan=validateRecoveryPlan(plan);
  if(kind==='engine')return ENGINE.code+encodeRecoveryConfig(plan);
  if(kind!=='guardian')throw Error('Select a supported recovery deployment');
  return GUARDIAN.code+addressWord(RECOVERY_PROXY)+addressWord(reactive)+word(96)+tupleBody(plan.config);
}
const fundingValue=(funding,engine)=>{const n=BigInt(parseTokenAmount(funding,18));if(n<=0n||n>(engine?10n**18n:5n*10n**16n))throw Error('Select a positive bounded testnet funding deposit');return qty(n);};
const call=(read,target,build,key,block)=>read('eth_call',[{to:target,data:'0x'+build.selectors[key]},block]);
export async function verifyRecoveryEngine(plan,reactive,read=readLasnaRpc){
  plan=validateRecoveryPlan(plan,{allowExpired:true});reactive=addr(reactive);
  if(quantity(await read('eth_chainId',[]))!==5318007n)throw Error('Unexpected Reactive network');
  const block=qty(quantity(await read('eth_blockNumber',[])));
  const code=await read('eth_getCode',[reactive,block]);
  const budgetV2=await verifyRuntime(code,ENGINE);
  if(!budgetV2&&!await verifyRuntime(code,LEGACY_ENGINE))throw Error('Recovery engine runtime mismatch');
  const keys=['configuration()','policyHash()','owner()','guardian()','active()','remaining()','cleanupPending()','_SERVICE_PROVIDER()','configurationHash()'];
  const values=await Promise.all(keys.map(k=>call(read,reactive,ENGINE,k,block)));
  if(values[0].toLowerCase()!=='0x'+encodeRecoveryConfig(plan))throw Error('Recovery engine policy mismatch');
  if(abiAddress(values[2])!==plan.config.watched||!HASH.test(values[1]))throw Error('Recovery engine owner mismatch');
  if(abiAddress(values[7])!=='0x8888888888888888888888888888888888888888'||values[8].toLowerCase()!==values[1].toLowerCase())throw Error('Recovery engine system or policy digest mismatch');
  return {address:reactive,policyHash:values[1].toLowerCase(),guardian:abiAddress(values[3]),active:abiBool(values[4]),remaining:abiWord(values[5]).toString(),cleanupPending:abiBool(values[6]),budgetMode:budgetV2?'risk-and-events':'legacy-events',...(budgetV2?{eventsRemaining:abiWord(await call(read,reactive,ENGINE,'eventsRemaining()',block)).toString()}:{}),block:quantity(block).toString()};
}
// Source-chain emergency actions must remain available when Lasna RPC is down.
export async function verifyRecoveryGuardian(plan,guardian,{reactive,readSource=rpcReader(networkById(11155111))}={}){
  plan=validateRecoveryPlan(plan,{allowExpired:true});guardian=addr(guardian);
  if(guardian===plan.config.watched||guardian===plan.config.coldWallet)throw Error('Guardian must be distinct from the user wallets');
  if(quantity(await readSource('eth_chainId',[]))!==11155111n)throw Error('Unexpected source network');
  const block=qty(quantity(await readSource('eth_blockNumber',[])));
  if(!await verifyRuntime(await readSource('eth_getCode',[guardian,block]),GUARDIAN))throw Error('Guardian runtime mismatch');
  const keys=['configuration()','policyHash()','owner()','token()','coldWallet()','_SERVICE_PROVIDER()','_CALLBACK_SENDER()','armed()','activated()','cancelled()','recovered()','armedAtBlock()','protectedAmount()','maxRecovery()','expiresAt()'];
  const v=await Promise.all(keys.map(k=>call(readSource,guardian,GUARDIAN,k,block)));
  if(v[0].toLowerCase()!=='0x'+encodeRecoveryConfig(plan)||!HASH.test(v[1])||abiAddress(v[2])!==plan.config.watched||abiAddress(v[3])!==plan.config.token||abiAddress(v[4])!==plan.config.coldWallet||abiAddress(v[5])!==RECOVERY_PROXY||(reactive&&abiAddress(v[6])!==addr(reactive)))throw Error('Guardian configuration or callback route mismatch');
  if(abiWord(v[13])!==BigInt(plan.config.maxRecovery)||abiWord(v[14])!==BigInt(plan.config.expiresAt))throw Error('Guardian immutable cap or expiry mismatch');
  const raw=await readSource('eth_call',[{to:plan.config.token,data:'0xdd62ed3e'+addressWord(plan.config.watched)+addressWord(guardian)},block]);
  return {guardian,reactive:abiAddress(v[6]),policyHash:v[1].toLowerCase(),allowance:abiWord(raw).toString(),armed:abiBool(v[7]),activated:abiBool(v[8]),cancelled:abiBool(v[9]),recovered:abiBool(v[10]),armedAtBlock:abiWord(v[11]).toString(),protectedAmount:abiWord(v[12]).toString(),sourceBlock:quantity(block).toString()};
}
export async function verifyRecoveryPair(plan,reactive,guardian,{readSource=rpcReader(networkById(11155111)),readReactive=readLasnaRpc}={}){
  const [engine,source]=await Promise.all([verifyRecoveryEngine(plan,reactive,readReactive),verifyRecoveryGuardian(plan,guardian,{reactive,readSource})]);
  if(engine.guardian!==ZERO&&engine.guardian!==source.guardian)throw Error('Recovery engine is bound to another Guardian');
  if(source.policyHash!==engine.policyHash)throw Error('Guardian policy digest mismatch');
  return {...source,engine};
}
export async function switchRecoveryNetwork(provider,chain){
  if(![11155111,5318007].includes(chain))throw Error('Only Sepolia and Lasna testnets are supported');
  await provider.request({method:'eth_requestAccounts'});
  await provider.request({method:'wallet_switchEthereumChain',params:[{chainId:qty(chain)}]});
  if(quantity(await provider.request({method:'eth_chainId'}))!==BigInt(chain))throw Error('Wallet network switch was not confirmed');
}
async function walletIdentity(provider,chain,owner,connect=false){
  if(!provider||typeof provider.request!=='function')throw Error('Install a compatible browser wallet');
  if(quantity(await provider.request({method:'eth_chainId'}))!==BigInt(chain))throw Error('Switch wallet to '+(chain===5318007?'Reactive Lasna':'Sepolia')+' ('+chain+')');
  const accounts=await provider.request({method:connect?'eth_requestAccounts':'eth_accounts'});
  if(!Array.isArray(accounts)||!accounts.length||addr(accounts[0])!==owner)throw Error('Use the monitored wallet account '+owner);
  if(quantity(await provider.request({method:'eth_chainId'}))!==BigInt(chain))throw Error('Wallet network changed');
}
async function actionTransaction(plan,action,{reactive,guardian,funding='0',quota=5,eventBudget=100,eventId},readers){
  const from=plan.config.watched;
  let chainId,tx,warning;
  if(action==='deploy-engine'||action==='deploy-guardian'){
    const engine=action==='deploy-engine';chainId=engine?5318007:11155111;
    if(!engine)await verifyRecoveryEngine(plan,reactive,readers.readReactive);
    const amount=BigInt(fundingValue(funding,engine));
    tx={from,value:qty(amount),data:recoveryCreation(plan,engine?'engine':'guardian',reactive)};
  }else if(action==='test-approval'){
    const pair=await verifyRecoveryPair(plan,reactive,guardian,readers);
    if(!pair.armed||pair.recovered||pair.cancelled||!pair.engine.active||BigInt(pair.engine.remaining)===0n||BigInt(pair.allowance)===0n)throw Error('A live, armed testnet recovery pair is required');
    const amount=BigInt(plan.config.approvalLimit)+10n**BigInt(plan.decimals);
    if(amount>5n*10n**BigInt(plan.decimals)||amount>BigInt(plan.config.maxRecovery))throw Error('Test approval exceeds the bounded test budget; use a smaller test policy');
    chainId=11155111;tx={from,to:plan.config.token,value:'0x0',data:'0x095ea7b3'+addressWord(from)+word(amount)};
    warning='Test approval to your own address. This exceeds the approval limit and may trigger automatic recovery to the fixed Cold Wallet. Clear this self-allowance after testing.';
  }else if(['revoke','disarm','retry-guardian','fund-guardian','revoke-test'].includes(action)){
    const source=await verifyRecoveryGuardian(plan,guardian,{reactive,readSource:readers.readSource});
    chainId=11155111;tx={from,to:source.guardian,value:'0x0',data:''};
    if(action==='revoke-test'){tx.to=plan.config.token;tx.data='0x095ea7b3'+addressWord(from)+word(0);}
    if(action==='revoke'){tx.to=plan.config.token;tx.data='0x095ea7b3'+addressWord(source.guardian)+word(0);}
    if(action==='disarm')tx.data='0x'+GUARDIAN.selectors['disarm()'];
    if(action==='retry-guardian'){
      if(!HASH.test(eventId??'')||!source.armed||source.cancelled||source.recovered)throw Error('An accepted risk and active Guardian are required for retry');
      const read=readers.readSource??rpcReader(networkById(11155111));
      if(!abiBool(await read('eth_call',[{to:source.guardian,data:'0x'+GUARDIAN.selectors['accepted(bytes32)']+eventId.slice(2)},qty(source.sourceBlock)])))throw Error('Risk has not been authenticated by this Guardian');
      tx.data='0x'+GUARDIAN.selectors['retry(bytes32)']+eventId.slice(2);
    }
    if(action==='fund-guardian'){tx.to=RECOVERY_PROXY;tx.data='0xb760faf9'+addressWord(source.guardian);tx.value=fundingValue(funding,false);}
  }else if(['pause','retry-callback','fund-engine'].includes(action)){
    const engine=await verifyRecoveryEngine(plan,reactive,readers.readReactive);
    chainId=5318007;tx={from,to:engine.address,value:'0x0',data:'0x'+ENGINE.selectors['pause()']};
    if(action==='retry-callback'){
      if(!HASH.test(eventId??''))throw Error('Choose a recorded risk event ID');
      const read=readers.readReactive??readLasnaRpc;
      const raw=await read('eth_call',[{to:engine.address,data:'0x'+ENGINE.selectors['risks(bytes32)']+eventId.slice(2)},qty(engine.block)]);
      const attempts=await read('eth_call',[{to:engine.address,data:'0x'+ENGINE.selectors['callbackAttempts(bytes32)']+eventId.slice(2)},qty(engine.block)]);
      if(!/^0x[0-9a-f]{384}$/i.test(raw)||BigInt('0x'+raw.slice(-64))===0n||abiWord(attempts)>=3n)throw Error('Recorded risk or callback retry quota unavailable');
      tx.data='0x'+ENGINE.selectors['retryCallback(bytes32)']+eventId.slice(2);
    }
    if(action==='fund-engine'){tx.to='0x8888888888888888888888888888888888888888';tx.data='0xb760faf9'+addressWord(engine.address);tx.value=fundingValue(funding,true);}
  }else{
    const pair=await verifyRecoveryPair(plan,reactive,guardian,readers);
    tx={from,to:guardian,value:'0x0',data:''};chainId=11155111;
    switch(action){
      case 'bind':
        if(pair.engine.guardian!==ZERO)throw Error('Guardian is already bound');
        chainId=5318007;tx.to=reactive;tx.data='0x'+ENGINE.selectors['bindGuardian(address)']+addressWord(guardian);break;
      case 'start':
        if(pair.engine.guardian!==guardian||pair.engine.active||pair.engine.cleanupPending||!pair.armed||pair.cancelled||pair.recovered)throw Error('Bind, approve and arm the Guardian before starting; check existing subscription state');
        if(!Number.isInteger(quota)||quota<1||quota>100)throw Error('Choose a quota from 1–100');
        if(pair.engine.budgetMode==='risk-and-events'&&(!Number.isInteger(eventBudget)||eventBudget<quota||eventBudget>1000))throw Error('Total event budget must cover risk quota and be at most 1000');
        chainId=5318007;tx.to=reactive;tx.data=pair.engine.budgetMode==='risk-and-events'?'0x'+ENGINE.selectors['startWithBudget(uint256,uint256)']+word(quota)+word(eventBudget):'0x'+ENGINE.selectors['start(uint256)']+word(quota);break;
      case 'approve':
        if(pair.cancelled||pair.recovered||pair.activated&&!pair.armed)throw Error('Guardian is closed');
        if(pair.activated)warning='Restoring permission to an activated Guardian allows already-requested callbacks to execute. Permanently disable it instead if you intend to stop protection.';
        if(BigInt(pair.allowance)!==0n)throw Error('Existing allowance is nonzero; revoke it before setting a new finite amount');
        tx.to=plan.config.token;tx.data='0x095ea7b3'+addressWord(guardian)+word(plan.config.maxRecovery);break;
      case 'arm':
        if(pair.engine.guardian!==guardian||pair.activated||pair.cancelled||pair.recovered||BigInt(pair.allowance)===0n||BigInt(pair.allowance)>BigInt(plan.config.maxRecovery))throw Error('Bind and set a finite allowance before arming');
        tx.data='0x'+GUARDIAN.selectors['arm()'];break;
      default:throw Error('Unsupported recovery action');
    }
  }
  // Pin the network in the wallet request too, not only in preflight reads.
  tx.chainId=qty(chainId);
  return {chainId,tx,...(warning?{warning}: {})};
}
export async function reviewRecoveryAction(provider,plan,action,options={},readers={}){
  plan=validateRecoveryPlan(plan,{allowExpired:['revoke','disarm','pause','fund-engine','fund-guardian','revoke-test'].includes(action)});
  const normalized={...options,...(options.reactive?{reactive:addr(options.reactive)}:{}),...(options.guardian?{guardian:addr(options.guardian)}:{})};
  const prepared=await actionTransaction(plan,action,normalized,readers);
  await walletIdentity(provider,prepared.chainId,plan.config.watched,true);
  const gas=quantity(await provider.request({method:'eth_estimateGas',params:[prepared.tx]}));
  if(gas===0n)throw Error('Gas estimate unavailable');
  const gasLimit=(gas*120n+99n)/100n;
  if(gasLimit>16777216n)throw Error('Gas estimate exceeds the supported testnet transaction budget');
  const review=Object.freeze({action,chainId:prepared.chainId,tx:Object.freeze({...prepared.tx,gas:qty(gasLimit)}),gas:gas.toString(),warning:prepared.warning??null,plan:JSON.stringify(plan),options:JSON.stringify(normalized)});
  reviews.add(review);return review;
}
export async function submitRecoveryAction(provider,review,readers={}){
  if(!reviews.has(review))throw Error('Review the exact recovery action first');
  reviews.delete(review);
  const plan=JSON.parse(review.plan),options=JSON.parse(review.options);
  validateRecoveryPlan(plan,{allowExpired:['revoke','disarm','pause','fund-engine','fund-guardian','revoke-test'].includes(review.action)});
  const prepared=await actionTransaction(plan,review.action,options,readers);
  if(prepared.chainId!==review.chainId||JSON.stringify({...prepared.tx,gas:qty((BigInt(review.gas)*120n+99n)/100n)})!==JSON.stringify(review.tx)||(prepared.warning??null)!==review.warning)throw Error('Recovery state changed; review again');
  await walletIdentity(provider,review.chainId,plan.config.watched);
  const currentGas=quantity(await provider.request({method:'eth_estimateGas',params:[review.tx]}));
  if(currentGas===0n||currentGas>BigInt(review.tx.gas))throw Error('Gas estimate changed; review this step again');
  // Pass the simulated budget to the wallet instead of relying on its creation-gas defaults.
  const hash=await provider.request({method:'eth_sendTransaction',params:[review.tx]});
  if(typeof hash!=='string'||!HASH.test(hash))throw Error('No transaction hash returned; check wallet history before any retry');
  return hash.toLowerCase();
}
export async function recoveryReceipt(review,hash,{readSource=rpcReader(networkById(11155111)),readReactive=readLasnaRpc}={}){
  if(!HASH.test(hash))throw Error('Invalid transaction reference');
  const read=review.chainId===5318007?readReactive:readSource;
  if(quantity(await read('eth_chainId',[]))!==BigInt(review.chainId))throw Error('Receipt network mismatch');
  const receipt=await read('eth_getTransactionReceipt',[hash]);
  if(!receipt)return null;
  if(receipt.transactionHash?.toLowerCase()!==hash||abiOwner(receipt.from)!==review.tx.from||(receipt.to===null?undefined:abiOwner(receipt.to))!==review.tx.to)throw Error('Unexpected recovery receipt');
  if(receipt.status!=='0x1')throw Error('Recovery action failed');
  return {hash,contractAddress:receipt.contractAddress?addr(receipt.contractAddress):null,block:quantity(receipt.blockNumber).toString()};
}
const abiOwner=value=>addr(value);
