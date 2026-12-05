import { normalizeAddress } from './model.mjs';
import { observerBuild } from './observer-build.mjs';
import { observerBuildV2 } from './observer-build-v2.mjs';
import { observerBuildGuarded } from './observer-build-guarded.mjs';
import { testVaultBuild } from './observer-creation.mjs';

const RPC = 'https://lasna-rpc.rnk.dev/';
const SYSTEM = '0x8888888888888888888888888888888888888888';
export const RISK_TOPIC = '0xb1834a6d15d969288162f14fb1b97641198d78e0e99ba778bc958e52d5d29de4';
export const RISK_TOPIC_V2 = '0x20a4470089a06d60ad494d073fca3c6a241cd949a35615353f71eb89176ad1c9';
export const HOLD_APPLIED_TOPIC='0x136328a8d6b04c13b7adb7ec11bf9bea2bf4ae27a879d45f2d39e0b3bba58c70';
export const HOLD_RELEASED_TOPIC='0xd96a19fba8e7c0ef979fd3ac47a2d82c765adf1b18fa5920e80a164d9d031664';
const WINDOW = 4096n;
const word = value => {
  if (typeof value !== 'string' || !/^0x[0-9a-f]{64}$/i.test(value)) throw new Error('Invalid ABI result');
  return BigInt(value);
};
const quantity = value => {
  if (typeof value !== 'string' || !/^0x(?:0|[1-9a-f][0-9a-f]*)$/i.test(value)) throw new Error('Invalid RPC quantity');
  return BigInt(value);
};
const address = value => {
  word(value);
  if (!/^0x0{24}/i.test(value)) throw new Error('Invalid ABI address');
  return normalizeAddress('0x' + value.slice(-40));
};
const hex = value => '0x' + value.toString(16);
const addressWord = value => normalizeAddress(value).slice(2).padStart(64, '0');
const boolean = v => {
  if (v !== 0n && v !== 1n) throw new Error('Invalid ABI boolean');
  return v === 1n;
};
export const supportedObserverProfile = p => p?.chainId === 11155111 && p.assetKind === 'erc20';

export async function readLasnaRpc(method, params) {
  if(!['eth_chainId','eth_blockNumber','eth_getCode','eth_call','eth_getBalance','eth_getLogs','eth_getBlockByNumber','eth_gasPrice','eth_getTransactionReceipt'].includes(method))throw new Error('Only read-only Lasna queries are supported');
  const response = await fetch(RPC, {
    method:'POST', headers:{'Content-Type':'application/json'},
    body:JSON.stringify({jsonrpc:'2.0',id:1,method,params}),
    credentials:'omit', redirect:'error', signal:AbortSignal.timeout(15000)
  });
  if (!response.ok) throw new Error('Lasna RPC HTTP ' + response.status);
  const data = await response.json();
  if (data.error || !Object.hasOwn(data,'result')) throw new Error('Lasna RPC query rejected');
  return data.result;
}

export async function verifyRuntime(code, build = observerBuild) {
  if (typeof code !== 'string' || !/^0x[0-9a-f]+$/i.test(code) || code.length !== 2 + build.runtimeLength * 2) return false;
  const bytes = Uint8Array.from(code.slice(2).match(/../g), x => Number.parseInt(x, 16));
  for (const {start,length} of build.immutableReferences) bytes.fill(0,start,start+length);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest,x=>x.toString(16).padStart(2,'0')).join('') === build.maskedSha256;
}

const reasons = ['Known recipient','Unfamiliar recipient','Transfer above limit','Zero allowance','Expected approval','Unfamiliar spender','Allowance above limit','Unlimited allowance'];
export function decodeRiskLog(log, observer, from, to, version='v1') {
  const v2=version!=='v1',topic=v2?RISK_TOPIC_V2:RISK_TOPIC;
  if (log.removed !== false || normalizeAddress(log.address) !== observer ||
      log.topics?.length !== 4 || log.topics[0].toLowerCase() !== topic ||
      !(v2?/^0x[0-9a-f]{384}$/i:/^0x[0-9a-f]{320}$/i).test(log.data) || !/^0x[0-9a-f]{64}$/i.test(log.transactionHash)) throw new Error('Invalid observer log');
  const [_,id,kind,counterparty] = log.topics;
  word(id);
  const fields = log.data.slice(2).match(/.{64}/g).map(v => word('0x'+v));
  const [risk,reason,amount,sourceTx,sourceIndex,revision] = fields;
  if(v2&&revision===0n)throw new Error('Invalid policy revision');
  const type = word(kind), block = quantity(log.blockNumber);
  if (type > 1n || risk > 2n || reason > 7n || block < from || block > to) throw new Error('Unexpected risk observation');
  return {id:id.toLowerCase(),kind:['Transfer','Approval'][Number(type)],risk:['Info','Review','High'][Number(risk)],
    reason:reasons[Number(reason)],counterparty:address(counterparty),amount:amount.toString(),
    sourceTx:'0x'+sourceTx.toString(16).padStart(64,'0'),sourceIndex:sourceIndex.toString(),
    reactiveTx:log.transactionHash.toLowerCase(),block:block.toString(),...(v2?{revision:revision.toString()}:{})};
}

// A hold application is accepted only when a matching High RiskObserved record is
// present in the same transaction. Releases must match the exact release event ABI.
export function decodeVaultTransitions(logs,observer,from,head,events,locked,revision){
  if(!Array.isArray(logs)||logs.length>1000)throw Error('Vault transition response outside supported bounds');
  const seen=new Set();
  const transitions=logs.map(log=>{
    if(log.removed!==false||normalizeAddress(log.address)!==observer||!Array.isArray(log.topics)||!/^0x[0-9a-f]{64}$/i.test(log.transactionHash))throw Error('Invalid vault transition');
    const type=log.topics[0]?.toLowerCase(),block=quantity(log.blockNumber),index=quantity(log.logIndex),reactiveTx=log.transactionHash.toLowerCase();
    if(block<from||block>head)throw Error('Vault transition outside requested window');
    const key=block+':'+index;if(seen.has(key))throw Error('Duplicate vault transition');seen.add(key);
    const base={block:block.toString(),logIndex:index.toString(),reactiveTx};
    if(type===HOLD_RELEASED_TOPIC&&log.topics.length===1&&log.data==='0x')return {...base,kind:'released'};
    if(type!==HOLD_APPLIED_TOPIC||log.topics.length!==2)throw Error('Invalid vault transition event');
    const id=log.topics[1].toLowerCase();word(id);
    const rev=word(log.data).toString();
    const event=events.find(e=>e.id===id&&e.reactiveTx===reactiveTx&&e.block===base.block&&e.revision===rev&&e.risk==='High');
    if(!event||BigInt(rev)>BigInt(revision))throw Error('Vault hold has no matching High decision in this snapshot');
    return {...base,kind:'applied',id,revision:rev,sourceTx:event.sourceTx,reason:event.reason};
  }).sort((a,b)=>BigInt(a.block)<BigInt(b.block)?-1:BigInt(a.block)>BigInt(b.block)?1:BigInt(a.logIndex)<BigInt(b.logIndex)?-1:1);
  for(let i=1;i<transitions.length;i++)if(transitions[i].kind===transitions[i-1].kind)throw Error('Vault transitions are not consistent in the requested window');
  if(transitions.length&&locked!==(transitions.at(-1).kind==='applied'))throw Error('Vault transition history does not match current lock state');
  return transitions;
}

// The only network actions here are read-only, scoped to one testnet observer.
export async function readObserverSnapshot(profile, observerAddress, request = readLasnaRpc) {
  if (!supportedObserverProfile(profile)) throw new Error('Select a Sepolia ERC-20 development profile');
  const observer = normalizeAddress(observerAddress.trim());
  if (quantity(await request('eth_chainId',[])) !== 5318007n) throw new Error('Unexpected Lasna chain ID');
  const head = quantity(await request('eth_blockNumber',[])), at = hex(head);
  const code=await request('eth_getCode',[observer,at]);
  const version=await verifyRuntime(code,observerBuildGuarded)?'guarded':await verifyRuntime(code,observerBuildV2)?'v2':await verifyRuntime(code,observerBuild)?'v1':null;
  if(!version)throw new Error('Address does not match a supported WalletRiskObserver build');
  const build=version==='guarded'?observerBuildGuarded:version==='v2'?observerBuildV2:observerBuild;
  const call = (method, arg = '') => request('eth_call',[{to:observer,data:'0x'+build.selectors[method]+arg},at]);
  const keys = ['sourceChain()','token()','watched()','transferLimit()','allowanceLimit()','strictSpender()','active()','remaining()','owner()','_SERVICE_PROVIDER()'];
  const [chain,token,wallet,transfer,allowance,strict,active,remaining,owner,provider] = await Promise.all(keys.map(k=>call(k)));
  if(address(provider)!==SYSTEM)throw new Error('Observer service provider does not match the Lasna system contract');
  if (word(chain) !== BigInt(profile.chainId) || address(token) !== profile.token ||
      address(wallet) !== profile.address || word(transfer) !== BigInt(profile.transferLimit) ||
      word(allowance) !== BigInt(profile.allowanceLimit) || boolean(word(strict)) !== profile.unfamiliarSpenderHigh)
    throw new Error('Observer chain, token, wallet or threshold policy does not match the profile');
  for (const [method,list] of [['trustedRecipients(address)',profile.trustedRecipients],['trustedSpenders(address)',profile.trustedSpenders]]) {
    if (list.length > 32) throw new Error('Observer trust lists support at most 32 entries');
    // Limit concurrent reads; mappings cannot be enumerated to exclude additional entries.
    for (let i=0;i<list.length;i+=4) {
      const values = await Promise.all(list.slice(i,i+4).map(a=>call(method,addressWord(a))));
      if (values.some(v=>!boolean(word(v)))) throw new Error('Observer is missing a configured trusted address');
    }
  }
  let revision=null;
  if(version!=='v1'){
    const [rev,recipients,spenders]=await Promise.all(['policyRevision()','trustedRecipientCount()','trustedSpenderCount()'].map(k=>call(k)));
    revision=word(rev).toString();
    if(revision==='0'||word(recipients)!==BigInt(new Set(profile.trustedRecipients).size)||word(spenders)!==BigInt(new Set(profile.trustedSpenders).size))
      throw new Error('Observer trust lists or revision do not match the saved policy');
  }
  const from = head >= WINDOW - 1n ? head-WINDOW+1n : 0n;
  const system = selector => request('eth_call',[{to:SYSTEM,data:selector+addressWord(observer)},at]);
  const [balance,debt,reserves,logs] = await Promise.all([
    request('eth_getBalance',[observer,at]),system('0x9b6c56ec'),system('0xd66bd524'),
    request('eth_getLogs',[{address:observer,topics:[version!=='v1'?RISK_TOPIC_V2:RISK_TOPIC],fromBlock:hex(from),toBlock:at}])
  ]);
  if (!Array.isArray(logs) || logs.length > 1000) throw new Error('Observer log response outside supported bounds');
  const events = logs.map(log=>decodeRiskLog(log,observer,from,head,version));
  const ids = new Set();
  for (const event of events) {
    if(version!=='v1'&&BigInt(event.revision)>BigInt(revision))throw new Error('Observation policy revision is outside the observer snapshot');
    if(ids.has(event.id)) throw new Error('Duplicate observer record');
    ids.add(event.id);
  }
  events.sort((a,b)=>a.block===b.block?0:BigInt(a.block)>BigInt(b.block)?-1:1);
  let vault=null,cleanupPending=false;
  if(version==='guarded'){
    const [vaultWord,lockedWord,cleanupWord]=await Promise.all([call('testVault()'),call('vaultLocked()'),call('cleanupPending()')]);
    cleanupPending=boolean(word(cleanupWord));
    if(cleanupPending&&boolean(word(active)))throw Error('Inconsistent observer cleanup status');
    const vaultAddress=address(vaultWord);
    const vaultCode=await request('eth_getCode',[vaultAddress,at]);
    if(!await verifyRuntime(vaultCode,testVaultBuild))throw Error('Test vault runtime does not match the supported build');
    const getVault=key=>request('eth_call',[{to:vaultAddress,data:'0x'+testVaultBuild.selectors[key]},at]);
    const [vaultOwner,vaultObserver,vaultBalance]=await Promise.all([getVault('owner'),getVault('observer'),request('eth_getBalance',[vaultAddress,at])]);
    if(address(vaultOwner)!==address(owner)||address(vaultObserver)!==observer||address(owner)===profile.address)throw Error('Test vault owner or observer mismatch');
    const locked=boolean(word(lockedWord));
    const holdLogs=await request('eth_getLogs',[{address:observer,topics:[[HOLD_APPLIED_TOPIC,HOLD_RELEASED_TOPIC]],fromBlock:hex(from),toBlock:at}]);
    const transitions=decodeVaultTransitions(holdLogs,observer,from,head,events,locked,revision);
    vault={address:vaultAddress,locked,balance:quantity(vaultBalance).toString(),transitions};
  }
  return {observer,owner:address(owner),version,revision,head:head.toString(),from:from.toString(),...(vault?{vault,cleanupPending}:{}),
    active:boolean(word(active)),remaining:word(remaining).toString(),
    balance:quantity(balance).toString(),debt:word(debt).toString(),reserves:word(reserves).toString(),events};
}
