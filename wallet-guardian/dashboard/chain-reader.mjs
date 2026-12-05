import { normalizeAddress, UINT256_MAX, describeCode } from './model.mjs';
import { networkById, supportsNativeEth } from './chains.mjs';

export const TRANSFER_TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
export const APPROVAL_TOPIC = '0x8c5be1e5ebec7d5bd14f71427d1e84f3dd0314c0f7b2291e5b200ac8c7c3b925';
export const LOOKBACK = 256n;
const WORD = /^0x[0-9a-f]{64}$/i;
const quantity = value => {
  if (typeof value !== 'string' || !/^0x(?:0|[1-9a-f][0-9a-f]*)$/i.test(value)) throw new Error('Invalid RPC quantity');
  return BigInt(value);
};
const hex = n => '0x' + n.toString(16);
const walletTopic = addr => '0x' + normalizeAddress(addr).slice(2).padStart(64, '0');
const parseIndexedAddress = topic => {
  if (typeof topic !== 'string' || !/^0x0{24}[0-9a-f]{40}$/i.test(topic)) throw new Error('Invalid indexed address');
  return normalizeAddress('0x' + topic.slice(-40));
};

export function rpcReader(network, fetcher = fetch) {
  if (!network || networkById(network.id)?.rpc !== network.rpc) throw new Error('Unsupported network');
  return async (method, params) => {
    if (!['eth_chainId','eth_blockNumber','eth_getLogs','eth_call','eth_getBlockByNumber','eth_getTransactionReceipt','eth_getCode','eth_getBalance'].includes(method)) throw new Error('Only read-only chain queries are supported');
    const response = await fetcher(network.rpc, {
      method:'POST', headers:{'Content-Type':'application/json'},
      body:JSON.stringify({jsonrpc:'2.0',id:1,method,params}),
      credentials:'omit', redirect:'error', signal:AbortSignal.timeout(12000)
    });
    if (!response.ok) throw new Error('RPC returned HTTP ' + response.status);
    const result = await response.json();
    if (result.error || !Object.hasOwn(result,'result')) throw new Error('RPC query unavailable or rejected');
    return result.result;
  };
}

export function decodeLog(profile, log, from, to) {
  if (log.removed !== false || normalizeAddress(log.address) !== profile.token ||
      !Array.isArray(log.topics) || log.topics.length !== 3 ||
      !WORD.test(log.data) || !WORD.test(log.transactionHash) || !WORD.test(log.blockHash)) throw new Error('Unexpected event response');
  const [topic, owner, counterparty] = log.topics;
  const kind = topic.toLowerCase() === TRANSFER_TOPIC ? 'transfer' : topic.toLowerCase() === APPROVAL_TOPIC ? 'approval' : null;
  if (!kind || parseIndexedAddress(owner) !== profile.address) throw new Error('Event outside requested wallet scope');
  const blockNumber = quantity(log.blockNumber), index = quantity(log.logIndex);
  if (blockNumber < from || blockNumber > to || index > 999999999n) throw new Error('Event outside queried range');
  const hash = log.transactionHash.toLowerCase(), logIndex = index.toString();
  return {
    profileId: profile.id, chainId: profile.chainId, wallet: profile.address, token: profile.token,
    id: `${hash}:${logIndex}`, hash, logIndex, kind,
    label: kind === 'approval' ? 'ERC-20 approval observation' : 'ERC-20 outbound transfer observation',
    source: 'RPC observation · not independently verified',
    origin: 'rpc', blockNumber: blockNumber.toString(), blockHash: log.blockHash.toLowerCase(),
    counterparty:parseIndexedAddress(counterparty), amount:BigInt(log.data).toString()
  };
}

export async function readRecentEvents(profile, environment, request) {
  if(profile.assetKind==='native')return readNativeTransfers(profile,environment,request);
  const network = networkById(profile.chainId);
  if (!network || network.environment !== environment) throw new Error('Network outside the current environment');
  const read = request ?? rpcReader(network);
  const chain = quantity(await read('eth_chainId', []));
  if (chain !== BigInt(profile.chainId)) throw new Error('RPC chain ID does not match selected network');
  const latest = quantity(await read('eth_blockNumber', []));
  // Fixed bounded recent window, excluding the newest 12 blocks. Not a finality guarantee.
  const to = latest > 12n ? latest - 12n : 0n;
  const from = to >= LOOKBACK - 1n ? to - LOOKBACK + 1n : 0n;
  const logs = await read('eth_getLogs',[{
    address:profile.token, fromBlock:hex(from), toBlock:hex(to),
    topics:[[TRANSFER_TOPIC,APPROVAL_TOPIC],walletTopic(profile.address)]
  }]);
  if (!Array.isArray(logs) || logs.length > 500) throw new Error('RPC result exceeds bounded observation capacity');
  const events = [];
  let skipped = 0;
  for (const log of logs) {
    try { events.push(decodeLog(profile, log, from, to)); }
    catch { skipped++; }
  }
  events.sort((a,b) => BigInt(a.blockNumber) < BigInt(b.blockNumber) ? -1 : BigInt(a.blockNumber) > BigInt(b.blockNumber) ? 1 : Number(a.logIndex)-Number(b.logIndex));
  return { events, from:from.toString(), to:to.toString(), skipped };
}

// One explicitly selected wallet/asset balance at a named block. Read-only;
// never computes or generates a recovery transaction and never enumerates assets.
export async function readAssetBalance(profile,environment,request){
  const network=networkById(profile.chainId);
  if(!network||network.environment!==environment)throw Error('Network outside the current environment');
  const read=request??rpcReader(network),wallet=normalizeAddress(profile.address);
  if(quantity(await read('eth_chainId',[]))!==BigInt(profile.chainId))throw Error('RPC chain ID does not match selected network');
  const block=quantity(await read('eth_blockNumber',[])),at=hex(block);
  let amount;
  if(profile.assetKind==='native'){
    if(!supportsNativeEth(profile.chainId))throw Error('Native ETH is not supported on this network');
    amount=quantity(await read('eth_getBalance',[wallet,at]));
  }else if(profile.assetKind==='erc20'){
    const token=normalizeAddress(profile.token);
    const raw=await read('eth_call',[{to:token,data:'0x70a08231'+wallet.slice(2).padStart(64,'0')},at]);
    if(!WORD.test(raw))throw Error('Token did not return a valid balance');
    amount=BigInt(raw);
  }else throw Error('Unsupported asset type');
  if(amount>UINT256_MAX)throw Error('Balance outside supported uint256 range');
  return {amount:amount.toString(),block:block.toString(),chainId:profile.chainId,assetKind:profile.assetKind};
}

export async function readAllowance(profile, spender, environment, request) {
  if(profile.assetKind==='native')throw new Error('Native ETH does not have an ERC-20 allowance');
  const network = networkById(profile.chainId);
  if (!network || network.environment !== environment) throw new Error('Network outside the current environment');
  const read = request ?? rpcReader(network);
  if (quantity(await read('eth_chainId', [])) !== BigInt(profile.chainId)) throw new Error('RPC chain ID does not match selected network');
  const block = quantity(await read('eth_blockNumber', []));
  const data = '0xdd62ed3e' + normalizeAddress(profile.address).slice(2).padStart(64,'0') + normalizeAddress(spender).slice(2).padStart(64,'0');
  const raw = await read('eth_call', [{to:profile.token,data},hex(block)]);
  if (!WORD.test(raw)) throw new Error('Token did not return a valid allowance');
  return { amount:BigInt(raw).toString(), block:block.toString() };
}

// A bounded lookup of known or observed spenders, pinned to one source-chain block.
export async function readAllowances(profile, spenders, environment, request) {
  if(profile.assetKind==='native')throw new Error('Native ETH does not have ERC-20 allowances');
  const network=networkById(profile.chainId);
  if(!network||network.environment!==environment)throw new Error('Network outside the current environment');
  const targets=[...new Set(spenders.map(normalizeAddress))];
  if(targets.length>20)throw new Error('Check at most 20 spenders at a time');
  const read=request??rpcReader(network);
  if(quantity(await read('eth_chainId',[]))!==BigInt(profile.chainId))throw new Error('RPC chain ID does not match selected network');
  const block=quantity(await read('eth_blockNumber',[]));
  const owner=normalizeAddress(profile.address).slice(2).padStart(64,'0');
  const rows=[];
  for(let i=0;i<targets.length;i+=4){
    const batch=await Promise.all(targets.slice(i,i+4).map(async spender=>{
      try{
        const data='0xdd62ed3e'+owner+spender.slice(2).padStart(64,'0');
        const raw=await read('eth_call',[{to:normalizeAddress(profile.token),data},hex(block)]);
        if(typeof raw!=='string'||!WORD.test(raw))throw new Error('Invalid result');
        return {spender,amount:BigInt(raw).toString()};
      }catch{return {spender,amount:null};}
    }));
    rows.push(...batch);
  }
  return {block:block.toString(),rows};
}

export async function readAccountState(profile,environment,request){
  const network=networkById(profile.chainId);
  if(![1,11155111].includes(profile.chainId)||!network||network.environment!==environment)throw new Error('Account delegation state is supported only on Ethereum mainnet and Sepolia');
  const read=request??rpcReader(network);
  if(quantity(await read('eth_chainId',[]))!==BigInt(profile.chainId))throw new Error('RPC chain ID does not match selected network');
  const block=quantity(await read('eth_blockNumber',[]));
  const code=await read('eth_getCode',[normalizeAddress(profile.address),hex(block)]);
  const state=describeCode(code);
  if(state.kind==='unknown')throw new Error('Account code unavailable or invalid');
  return {block:block.toString(),...state};
}

export async function readTokenDecimals(chainId, token, environment, request) {
  const network=networkById(chainId);
  if(!network || network.environment!==environment) throw new Error('Network outside the current environment');
  const address=normalizeAddress(token);
  const read=request??rpcReader(network);
  if(quantity(await read('eth_chainId',[]))!==BigInt(chainId)) throw new Error('RPC chain ID does not match selected network');
  const raw=await read('eth_call',[{to:address,data:'0x313ce567'},'latest']);
  if(typeof raw!=='string'||!WORD.test(raw)||BigInt(raw)>36n) throw new Error('Token did not return a supported decimals value (0–36)');
  return Number(BigInt(raw));
}

// A small, fixed block window for one configured wallet. Native ETH has no ERC-20 log,
// so only direct, successful transactions with positive value and an explicit recipient
// are observed. Internal transfers, gas fees, contract creation and complete history are excluded.
export const NATIVE_LOOKBACK = 6n;
export async function readNativeTransfers(profile,environment,request) {
  const network=networkById(profile.chainId);
  if(profile.assetKind!=='native'||!supportsNativeEth(profile.chainId)||!network||network.environment!==environment)
    throw new Error('Native ETH observation is not supported in this environment');
  const read=request??rpcReader(network);
  if(quantity(await read('eth_chainId',[]))!==BigInt(profile.chainId))throw new Error('RPC chain ID does not match selected network');
  const latest=quantity(await read('eth_blockNumber',[]));
  const to=latest>12n?latest-12n:0n;
  const from=to>=NATIVE_LOOKBACK-1n?to-NATIVE_LOOKBACK+1n:0n;
  const events=[];
  let checked=0,skipped=0;
  for(let number=from;number<=to;number++){
    const block=await read('eth_getBlockByNumber',[hex(number),true]);
    if(!block||quantity(block.number)!==number||!WORD.test(block.hash)||!Array.isArray(block.transactions)||block.transactions.length>6000)
      throw new Error('Native ETH block data unavailable or outside response limits');
    for(const tx of block.transactions) {
      if(typeof tx!=='object'||tx===null||typeof tx.from!=='string')throw new Error('Full transaction data unavailable');
      if(tx.from.toLowerCase()!==profile.address)continue;
      if(tx.to===null)continue;
      const value=quantity(tx.value);
      if(value===0n)continue;
      if(value>UINT256_MAX||!WORD.test(tx.hash)||tx.blockHash?.toLowerCase()!==block.hash.toLowerCase()||quantity(tx.blockNumber)!==number)
        throw new Error('Invalid wallet transaction response');
      const recipient=normalizeAddress(tx.to);
      if(++checked>50)throw new Error('Native ETH receipt limit reached');
      const receipt=await read('eth_getTransactionReceipt',[tx.hash]);
      if(!receipt||receipt.transactionHash?.toLowerCase()!==tx.hash.toLowerCase()||
         receipt.blockHash?.toLowerCase()!==block.hash.toLowerCase()||quantity(receipt.blockNumber)!==number)
        throw new Error('Wallet transaction receipt unavailable or inconsistent');
      if(receipt.status==='0x0'){skipped++;continue;}
      if(receipt.status!=='0x1')throw new Error('Wallet transaction receipt has unknown status');
      const hash=tx.hash.toLowerCase();
      events.push({profileId:profile.id,chainId:profile.chainId,wallet:profile.address,token:null,assetKind:'native',
        id:hash+':native',hash,logIndex:null,kind:'transfer',label:'Native ETH outbound transfer',
        source:'RPC observation · not independently verified',origin:'rpc',blockNumber:number.toString(),blockHash:block.hash.toLowerCase(),
        counterparty:recipient,amount:value.toString()});
    }
  }
  return {events,from:from.toString(),to:to.toString(),skipped,native:true};
}
