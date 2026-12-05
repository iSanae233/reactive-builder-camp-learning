// Explicit, testnet-only wallet requests for the project's compiled observers.
// No wallet connection is made until a user clicks review; no automatic signing,
// token approval, transferFrom, or data from recovery address books is used.
import { observerCreation,testVaultBuild } from './observer-creation.mjs';
import { prepareObserver,prepareOwnerOperation } from './observer-plan.mjs';
import { normalizeAddress,UINT256_MAX } from './model.mjs';
import { parseTokenAmount,exportAlertPolicy } from './personal.mjs';
import { readLasnaRpc,readObserverSnapshot } from './reactive-reader.mjs';

const CHAIN=5318007n;
const HASH=/^0x[0-9a-f]{64}$/i;
const ownerReviews=new WeakSet();
function sealOwnerReview(plan,tx,gas){
  const review=Object.freeze({plan:Object.freeze(plan),tx:Object.freeze(tx),gas:gas.toString()});
  ownerReviews.add(review);return review;
}
const quantity=x=>{
  const n=BigInt(x);
  if(n<0n||n>UINT256_MAX)throw Error('Invalid quantity');
  return '0x'+n.toString(16);
};
const word=x=>quantity(x).slice(2).padStart(64,'0');
const integerWord=x=>word(BigInt(x));
const addressWord=x=>normalizeAddress(x).slice(2).padStart(64,'0');
function walletRequest(provider,method,params){
  if(!provider||typeof provider.request!=='function')throw Error('No compatible browser wallet found');
  return provider.request({method,...(params?{params}:{})});
}
async function checkNetwork(provider){
  if(BigInt(await walletRequest(provider,'eth_chainId'))!==CHAIN)throw Error('Switch your wallet to Reactive Lasna (5318007) before continuing');
}
async function checkedOwner(provider,owner){
  await checkNetwork(provider);
  const accounts=await walletRequest(provider,'eth_accounts');
  if(!Array.isArray(accounts)||!accounts.length||normalizeAddress(accounts[0])!==owner)throw Error('Wallet account changed; review again');
  await checkNetwork(provider);
}
// ABI layout for the fixed eight-argument constructor. Two dynamic address arrays
// are encoded after the eight-word head. Never accepts arbitrary calldata.
export function encodeObserverConstructor(args){
  const [chain,token,watched,transfer,allowance,strict,recipients,spenders]=args;
  const array=a=>integerWord(a.length)+a.map(addressWord).join('');
  const recipientTail=array(recipients),spenderTail=array(spenders);
  return [integerWord(chain),addressWord(token),addressWord(watched),integerWord(transfer),integerWord(allowance),integerWord(strict?1:0),integerWord(256),integerWord(256+recipientTail.length/2)].join('')+recipientTail+spenderTail;
}
export function deploymentTransaction(profile,variant,quota,funding,owner){
  if(!Object.hasOwn(observerCreation,variant))throw Error('Unsupported deployment variant');
  const plan=prepareObserver(exportAlertPolicy(profile),quota,variant);
  if(variant==='guarded'&&normalizeAddress(owner)===profile.address)throw Error('Guarded test vault requires a separate owner wallet from the monitored hot wallet');
  const value=parseTokenAmount(funding,18);
  if(BigInt(value)<=0n||BigInt(value)>10n**18n)throw Error('Select a positive testnet execution deposit of at most 1 lREACT');
  return {plan,tx:{from:normalizeAddress(owner),data:observerCreation[variant].code+encodeObserverConstructor(plan.constructorArgs),value:quantity(value)}};
}
export async function reviewDeployment(provider,profile,variant,quota,funding){
  await checkNetwork(provider);
  const accounts=await walletRequest(provider,'eth_requestAccounts');
  if(!Array.isArray(accounts)||!accounts.length)throw Error('Select your testnet owner account');
  const owner=normalizeAddress(accounts[0]);
  await checkedOwner(provider,owner);
  const {plan,tx}=deploymentTransaction(profile,variant,quota,funding,owner);
  const gas=BigInt(await walletRequest(provider,'eth_estimateGas',[tx]));
  if(gas<=0n)throw Error('Wallet did not return a usable gas estimate');
  return Object.freeze({owner,variant,quota,funding,profileId:profile.id,plan,tx:Object.freeze(tx),gas:gas.toString()});
}
export async function submitDeployment(provider,review,profile,variant,quota,funding){
  const {tx}=deploymentTransaction(profile,variant,quota,funding,review.owner);
  if(review.profileId!==profile.id||variant!==review.variant||quota!==review.quota||JSON.stringify(tx)!==JSON.stringify(review.tx))throw Error('Deployment settings changed; review again');
  await checkedOwner(provider,review.owner);
  const hash=await walletRequest(provider,'eth_sendTransaction',[tx]);
  if(typeof hash!=='string'||!HASH.test(hash))throw Error('Wallet did not return a transaction hash; check wallet history before retrying');
  return hash.toLowerCase();
}
export async function verifyDeployment(review,hash,profile,request=readLasnaRpc,readSnapshot=readObserverSnapshot){
  if(!HASH.test(hash)||review.profileId!==profile.id)throw Error('Deployment profile or transaction does not match');
  if(BigInt(await request('eth_chainId',[]))!==CHAIN)throw Error('Unexpected receipt network');
  const receipt=await request('eth_getTransactionReceipt',[hash]);
  if(!receipt)return null;
  if(receipt.status!=='0x1')throw Error('Deployment transaction failed');
  if(receipt.transactionHash?.toLowerCase()!==hash.toLowerCase()||normalizeAddress(receipt.from)!==review.owner||receipt.to!==null||!receipt.contractAddress)throw Error('Unexpected deployment receipt');
  const snapshot=await readSnapshot(profile,normalizeAddress(receipt.contractAddress),request);
  if(snapshot.owner!==review.owner||snapshot.version!==review.variant||snapshot.active||BigInt(snapshot.balance)+BigInt(snapshot.reserves)<BigInt(review.tx.value))throw Error('Deployed observer does not match reviewed configuration');
  return snapshot;
}
export async function reviewOwnerOperation(provider,profile,snapshot,action,quota=5){
  const plan=prepareOwnerOperation(snapshot,action,quota);
  if(snapshot.observer!==profile.observerAddress||!Object.hasOwn(observerCreation,snapshot.version))throw Error('Unsupported linked observer');
  await checkNetwork(provider);
  await walletRequest(provider,'eth_requestAccounts');
  await checkedOwner(provider,snapshot.owner);
  const build=observerCreation[snapshot.version];
  const tx={from:snapshot.owner,to:snapshot.observer,value:'0x0',data:'0x'+(action==='start'?build.start+integerWord(quota):build.pause)};
  const gas=BigInt(await walletRequest(provider,'eth_estimateGas',[tx]));
  if(gas<=0n)throw Error('Wallet did not return a usable gas estimate');
  return sealOwnerReview(plan,tx,gas);
}
export const reviewStart=(provider,profile,snapshot,quota)=>reviewOwnerOperation(provider,profile,snapshot,'start',quota);
export async function submitStart(provider,review){
  if(!ownerReviews.has(review))throw Error('Review this owner action before requesting a signature');
  ownerReviews.delete(review);
  await checkedOwner(provider,review.plan.expectedOwner);
  const hash=await walletRequest(provider,'eth_sendTransaction',[review.tx]);
  if(typeof hash!=='string'||!HASH.test(hash))throw Error('Wallet did not return a transaction hash; check wallet history before retrying');
  return hash.toLowerCase();
}

// Manual owner actions for the verified isolated Lasna vault. These are never
// invoked by react(), alerts, or an address-book entry. Withdrawals return to
// the fixed vault owner; the user must separately approve each wallet request.
export async function reviewVaultAction(provider,profile,snapshot,action,amount){
  if(snapshot.version!=='guarded'||!snapshot.vault||snapshot.observer!==profile.observerAddress)throw Error('Verify the linked guarded observer and test vault first');
  await checkNetwork(provider);
  await walletRequest(provider,'eth_requestAccounts');
  await checkedOwner(provider,snapshot.owner);
  const tx={from:snapshot.owner,to:snapshot.vault.address,value:'0x0',data:''};
  if(action==='release'){
    if(!snapshot.vault.locked)throw Error('Vault is not held');
    tx.to=snapshot.observer;tx.data='0x'+observerCreation.guarded.release;
  }else if(action==='deposit'||action==='withdraw'){
    if(snapshot.vault.locked)throw Error('Vault is held; review the risk before releasing the hold');
    const raw=parseTokenAmount(amount,18);
    if(BigInt(raw)<=0n||BigInt(raw)>10n**18n)throw Error('Choose a positive testnet amount of at most 1 lREACT');
    if(action==='deposit'){tx.value=quantity(raw);tx.data='0x'+testVaultBuild.selectors.deposit;}
    else{if(BigInt(raw)>BigInt(snapshot.vault.balance))throw Error('Amount exceeds available test vault balance');tx.data='0x'+testVaultBuild.selectors.withdraw+integerWord(raw);}
  }else throw Error('Unsupported test vault action');
  const gas=BigInt(await walletRequest(provider,'eth_estimateGas',[tx]));
  if(gas<=0n)throw Error('Wallet did not return a usable gas estimate');
  return sealOwnerReview({expectedOwner:snapshot.owner},tx,gas);
}

// Revisioned policy updates use only the supported observer's exact ABI.
export function encodePolicyUpdate(args){
  const [transfer,allowance,strict,recipients,spenders]=args;
  const array=a=>integerWord(a.length)+a.map(addressWord).join('');
  const r=array(recipients),sp=array(spenders);
  return [integerWord(transfer),integerWord(allowance),integerWord(strict?1:0),integerWord(160),integerWord(160+r.length/2)].join('')+r+sp;
}
const policyKey=profile=>JSON.stringify(exportAlertPolicy(profile));
function policyUpdatePlan(current,proposed,snapshot){
  if(!['v2','guarded'].includes(snapshot.version)||snapshot.observer!==current.observerAddress||current.id!==proposed.id||
    current.chainId!==proposed.chainId||current.address!==proposed.address||current.token!==proposed.token||
    !/^[1-9]\d{0,77}$/.test(snapshot.revision??''))throw Error('Requires a verified configurable observer and unchanged wallet scope');
  const before=prepareObserver(exportAlertPolicy(current),5,snapshot.version).policyUpdateArgs;
  const after=prepareObserver(exportAlertPolicy(proposed),5,snapshot.version).policyUpdateArgs;
  const canonical=args=>JSON.stringify([...args.slice(0,3),[...args[3]].sort(),[...args[4]].sort()]);
  if(canonical(before)===canonical(after))throw Error('No on-chain risk fields changed; use Save local policy for local settings');
  return after;
}
export async function reviewPolicyUpdate(provider,current,proposed,snapshot){
  const args=policyUpdatePlan(current,proposed,snapshot);
  await checkNetwork(provider);await walletRequest(provider,'eth_requestAccounts');await checkedOwner(provider,snapshot.owner);
  const tx={from:snapshot.owner,to:snapshot.observer,value:'0x0',data:'0x'+observerCreation[snapshot.version].update+encodePolicyUpdate(args)};
  const gas=BigInt(await walletRequest(provider,'eth_estimateGas',[tx]));
  if(gas<=0n)throw Error('Wallet did not return a usable gas estimate');
  return sealOwnerReview({expectedOwner:snapshot.owner,observer:snapshot.observer,version:snapshot.version,previousRevision:snapshot.revision,
    previousPolicy:policyKey(current)},tx,gas);
}
export function makePendingPolicyUpdate(review,hash,current,proposed){
  if(!HASH.test(hash)||review.plan.previousPolicy!==policyKey(current))throw Error('Policy review does not match the current profile');
  policyUpdatePlan(current,proposed,{version:review.plan.version,observer:review.plan.observer,revision:review.plan.previousRevision});
  return {hash,owner:review.plan.expectedOwner,observer:review.plan.observer,version:review.plan.version,previousRevision:review.plan.previousRevision,previousPolicy:review.plan.previousPolicy,proposed};
}
export async function verifyPolicyUpdate(pending,current,request=readLasnaRpc,readSnapshot=readObserverSnapshot){
  if(!pending||!HASH.test(pending.hash)||pending.previousPolicy!==policyKey(current))throw Error('Pending update no longer matches the saved profile');
  const proposed=pending.proposed;
  policyUpdatePlan(current,proposed,{version:pending.version,observer:pending.observer,revision:pending.previousRevision});
  const receipt=await readPolicyUpdateReceipt(pending,request);
  if(!receipt)return null;
  if(receipt.status==='0x0')throw Error('Policy update transaction failed');
  const snapshot=await readSnapshot(proposed,pending.observer,request);
  if(snapshot.owner!==pending.owner||snapshot.version!==pending.version||BigInt(snapshot.revision)!==BigInt(pending.previousRevision)+1n)throw Error('Updated policy or revision is not the reviewed next revision; refresh and reconcile manually');
  return {snapshot,profile:{...proposed,observerAddress:pending.observer}};
}

export async function readPolicyUpdateReceipt(pending,request=readLasnaRpc){
  if(!pending||!HASH.test(pending.hash)||normalizeAddress(pending.owner)!==pending.owner||normalizeAddress(pending.observer)!==pending.observer)throw Error('Invalid pending update reference');
  if(BigInt(await request('eth_chainId',[]))!==CHAIN)throw Error('Unexpected receipt network');
  const receipt=await request('eth_getTransactionReceipt',[pending.hash]);
  if(!receipt)return null;
  if(receipt.transactionHash?.toLowerCase()!==pending.hash.toLowerCase()||normalizeAddress(receipt.from)!==pending.owner||normalizeAddress(receipt.to)!==pending.observer)throw Error('Unexpected policy update receipt');
  if(!['0x0','0x1'].includes(receipt.status))throw Error('Unconfirmed policy update receipt');
  return receipt;
}
