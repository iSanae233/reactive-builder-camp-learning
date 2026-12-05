import { validateAccountChecks } from './account-history.mjs';
import { validateArchive } from './observer-archive.mjs';
import { normalizeAddress, UINT256_MAX, ReviewLedger } from './model.mjs';
import { networkById, supportsNativeEth } from './chains.mjs';

export const STORAGE_KEY = 'wallet-guardian.personal.v1';
const MAX_PROFILES = 50, MAX_OBSERVATIONS = 500;
const addressList = value => {
  const addresses=[...new Set(String(value ?? '').split(/[\s,]+/).filter(Boolean).map(normalizeAddress))];
  if(addresses.length>200)throw new Error('The address list is limited to 200 entries');
  return addresses;
};

export function parseTokenAmount(value, decimals, unlimited = false) {
  if (unlimited) return UINT256_MAX.toString();
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36) throw new Error('Decimals must be 0–36');
  const match = /^(0|[1-9]\d*)(?:\.(\d+))?$/.exec(String(value));
  if (!match || String(value).length > 80 || (match[2]?.length ?? 0) > decimals) throw new Error('Enter a valid token amount with the configured precision');
  const raw = BigInt(match[1]) * 10n ** BigInt(decimals) + BigInt((match[2] ?? '').padEnd(decimals, '0') || '0');
  if (raw > UINT256_MAX) throw new Error('Amount outside uint256');
  return raw.toString();
}

export function formatTokenAmount(raw, decimals) {
  const amount = BigInt(raw);
  const divisor = 10n ** BigInt(decimals);
  const fraction = (amount % divisor).toString().padStart(decimals, '0').replace(/0+$/, '');
  return (amount / divisor).toString() + (fraction ? '.' + fraction : '');
}

export function makeProfile(input) {
  const name = String(input.name ?? '').trim();
  const tokenName=String(input.tokenName??'').trim();
  if(tokenName.length>40||/[\x00-\x1f\x7f]/.test(tokenName))throw new Error('Custom token name must be at most 40 characters without control characters');
  const chainId = Number(input.chainId);
  const native=input.assetKind==='native';
  const decimals=native?18:Number(input.decimals);
  if (!name || name.length > 60) throw new Error('Enter a wallet name (1–60 characters)');
  if (!Number.isSafeInteger(chainId) || chainId <= 0) throw new Error('Enter a valid chain ID');
  if(native&&!supportsNativeEth(chainId))throw new Error('Native ETH is not supported on this network');
  if(!native&&(!Number.isInteger(decimals)||decimals<0||decimals>36||String(input.decimals).trim()===''))throw new Error('Decimals must be 0–36');
  const address = normalizeAddress(String(input.address).trim());
  const token=native?null:normalizeAddress(String(input.token).trim());
  const id=`${chainId}:${address}:${native?'native':token}`;
  const observerAddress = input.observerAddress ? normalizeAddress(String(input.observerAddress).trim()) : null;
  if(observerAddress && (native || chainId !== 11155111 || /^0x0{40}$/.test(observerAddress))) throw new Error('Observer binding requires a Sepolia ERC-20 profile');
  const cold = input.type === 'cold';
  return {
    id, name, address, token, chainId, decimals, assetKind:native?'native':'erc20', tokenName:native?'':tokenName, type: cold ? 'cold' : 'personal',
    observerAddress,
    autoSync: input.autoSync === true || input.autoSync === 'on',
    allowanceLimit: native?'0':parseTokenAmount(input.allowanceLimit, decimals),
    transferLimit: parseTokenAmount(input.transferLimit ?? '1', decimals),
    unfamiliarSpenderHigh: !native&&(input.unfamiliarSpenderHigh === true || input.unfamiliarSpenderHigh === 'on'),
    trustedRecipients: addressList(input.trustedRecipients),
    trustedSpenders: native?[]:addressList(input.trustedSpenders),
    // Delegation samples remain in the demo; personal mode uses manually entered ERC-20 logs only.
    allowDelegation: false, trustedDelegates: [],
    description: (cold?'Personal cold wallet':'Personal wallet') + (native?' · Native ETH observation policy':' · ERC-20 observation policy')
  };
}

function validateStoredProfile(p) {
  const normalized = makeProfile({
    ...p, allowanceLimit: '0', transferLimit: '0',
    trustedRecipients: p.trustedRecipients.join(','), trustedSpenders: p.trustedSpenders.join(',')
  });
  const legacyId=`${normalized.chainId}:${normalized.address}`;
  if ((p.id !== normalized.id && (normalized.assetKind==='native'||p.id!==legacyId)) || (normalized.assetKind==='native'&&(p.token!==null||p.decimals!==18||p.allowanceLimit!=='0'||p.trustedSpenders.length!==0)) || !/^(0|[1-9]\d{0,77})$/.test(p.allowanceLimit) || BigInt(p.allowanceLimit) > UINT256_MAX) throw new Error('Invalid saved profile');
  // Older local profiles retain their original transfer behavior until the user sets a threshold.
  const transferLimit = p.transferLimit ?? UINT256_MAX.toString();
  if (!/^(0|[1-9]\d{0,77})$/.test(transferLimit) || BigInt(transferLimit) > UINT256_MAX) throw new Error('Invalid saved transfer limit');
  return { ...normalized, id:p.id, allowanceLimit: p.allowanceLimit, transferLimit };
}

export function makeObservation(profile, input) {
  const kind = input.kind;
  const native=profile.assetKind==='native';
  if (native && kind!=='transfer')throw new Error('Native ETH has no ERC-20 approval events');
  if (!['approval', 'transfer'].includes(kind)) throw new Error('Select Transfer or Approval');
  const hash = String(input.hash ?? '').trim().toLowerCase();
  if (!/^0x[0-9a-f]{64}$/.test(hash)) throw new Error('Enter a transaction hash (0x + 64 hexadecimal characters)');
  const index=native?'native':String(input.logIndex??'').trim();
  if (!native&&!/^(0|[1-9]\d{0,8})$/.test(index)) throw new Error('Enter the event log index');
  return {
    profileId: profile.id, chainId: profile.chainId, wallet: profile.address, token: profile.token,
    id: `${hash}:${index}`, hash, logIndex: native?null:index, kind, assetKind:native?'native':'erc20',
    label: native?'Native ETH outbound transfer':kind === 'approval' ? 'ERC-20 approval observation' : 'ERC-20 outbound transfer observation',
    source: 'User-entered · not independently verified',
    counterparty: normalizeAddress(String(input.counterparty).trim()),
    amount: parseTokenAmount(input.amount, profile.decimals, kind === 'approval' && input.unlimited === true)
  };
}

// Recovery contacts are address-book entries only. They are never part of a monitored
// token policy, observer plan, token allowance, or transaction request.
const MAX_RECOVERY_DESTINATIONS=32;
export function makeRecoveryDestination(input){
  const name=String(input.name??'').trim(),kind=input.kind;
  const chainId=Number(input.chainId),network=networkById(chainId);
  const address=normalizeAddress(String(input.address??'').trim());
  if(!name||name.length>60||/[\x00-\x1f\x7f]/.test(name))throw Error('Enter a destination name (1–60 characters)');
  if(!['cold','cex'].includes(kind)||!network||/^0x0{40}$/.test(address))throw Error('Enter a supported network and nonzero public destination address');
  return {id:chainId+':'+address,name,kind,chainId,address};
}
function validateRecoveryDestinations(destinations){
  if(destinations===undefined)return;
  if(!Array.isArray(destinations)||destinations.length>MAX_RECOVERY_DESTINATIONS)throw Error('Invalid saved recovery destinations');
  const seen=new Set();
  for(const destination of destinations){
    const clean=makeRecoveryDestination(destination);
    if(clean.id!==destination.id||clean.chainId!==destination.chainId||clean.address!==destination.address||clean.name!==destination.name||seen.has(clean.id))throw Error('Invalid or duplicate recovery destination');
    seen.add(clean.id);
  }
}
export function addRecoveryDestination(state,input,environment){
  const destination=makeRecoveryDestination(input);
  if(networkById(destination.chainId)?.environment!==environment)throw Error('Destination is outside this environment');
  const destinations=[...(state.recoveryDestinations??[]),destination];
  validateRecoveryDestinations(destinations);
  return {...state,recoveryDestinations:destinations};
}
export function removeRecoveryDestination(state,id){
  if(!(state.recoveryDestinations??[]).some(d=>d.id===id))throw Error('Unknown recovery destination');
  return {...state,recoveryDestinations:state.recoveryDestinations.filter(d=>d.id!==id),recoveryPreferences:(state.recoveryPreferences??[]).filter(r=>r.destinationId!==id)};
}
// A per-asset recovery preference is a local reference, not permission or calldata.
function validateRecoveryPreferences(preferences,profiles,destinations){
  if(preferences===undefined)return;
  if(!Array.isArray(preferences)||preferences.length>MAX_PROFILES)throw Error('Invalid recovery preferences');
  const seen=new Set();
  for(const pref of preferences){
    const p=profiles.find(profile=>profile.id===pref?.profileId);
    const d=destinations.find(destination=>destination.id===pref?.destinationId);
    if(!p||!d||p.type==='cold'||p.chainId!==d.chainId||p.address===d.address||seen.has(p.id))throw Error('Invalid recovery preference');
    seen.add(p.id);
  }
}
export function recoveryDestinationFor(state,profileId){
  const preference=(state.recoveryPreferences??[]).find(r=>r.profileId===profileId);
  return preference?(state.recoveryDestinations??[]).find(d=>d.id===preference.destinationId)??null:null;
}
export function setRecoveryPreference(state,profileId,destinationId){
  const profile=state.profiles.find(p=>p.id===profileId);
  if(!profile||profile.type==='cold')throw Error('Select a monitored hot wallet');
  const preferences=(state.recoveryPreferences??[]).filter(r=>r.profileId!==profileId);
  if(destinationId)preferences.push({profileId,destinationId});
  validateRecoveryPreferences(preferences,state.profiles,state.recoveryDestinations??[]);
  return {...state,recoveryPreferences:preferences};
}
export function emptyState() { return { version: 1, profiles: [], entries: [] }; }

export function restoreState(data) {
  if (data?.version !== 1 || !Array.isArray(data.profiles) || !Array.isArray(data.entries)
      || data.profiles.length > MAX_PROFILES || data.entries.length > MAX_OBSERVATIONS) throw new Error('Invalid saved workspace');
  validateRecoveryDestinations(data.recoveryDestinations);
  const profiles = data.profiles.map(validateStoredProfile);
  validateRecoveryPreferences(data.recoveryPreferences,profiles,data.recoveryDestinations??[]);
  validateArchive(data.observerArchive,profiles);
  validateAccountChecks(data.accountChecks,profiles);
  const ledger = new ReviewLedger(profiles, "Local user");
  const ids = new Set();
  for (const entry of data.entries) {
    const event = entry.event;
    const profile = ledger.profiles.get(event.profileId);
    const native=profile?.assetKind==='native';
    const reference=native?event.kind==='transfer'&&event.assetKind==='native'&&event.logIndex===null&&event.id===`${event.hash}:native`:/^(0|[1-9]\d{0,8})$/.test(event.logIndex)&&event.id===`${event.hash}:${event.logIndex}`;
    if (!profile || !['transfer','approval'].includes(event.kind) || !/^0x[0-9a-f]{64}$/.test(event.hash) || !reference) throw new Error('Invalid saved observation');
    const unique = `${profile.chainId}:${event.id}`;
    if (ids.has(unique)) throw new Error('Duplicate event reference');
    ids.add(unique);
    const rpc = event.origin === 'rpc';
    if (rpc && (!/^(0|[1-9]\d*)$/.test(event.blockNumber) || !/^0x[0-9a-f]{64}$/.test(event.blockHash))) throw new Error('Invalid RPC observation provenance');
    const clean = { ...event, source: rpc ? 'RPC observation · not independently verified' : 'User-entered · not independently verified', label: native?'Native ETH outbound transfer':event.kind === 'approval' ? 'ERC-20 approval observation' : 'ERC-20 outbound transfer observation' };
    if (!ledger.ingest(clean)) throw new Error('Duplicate observation');
    if (entry.decision) ledger.review([...ledger.records.keys()].at(-1), entry.decision);
  }
  return ledger;
}

export function readState(storage) {
  const raw = storage.getItem(STORAGE_KEY);
  const state = raw === null ? emptyState() : JSON.parse(raw);
  return { state, ledger: restoreState(state) };
}

export function writeState(storage, state) {
  const ledger = restoreState(state);
  storage.setItem(STORAGE_KEY, JSON.stringify(state));
  return ledger;
}

export function addProfile(state, profile) {
  return { ...state, profiles: [...state.profiles, profile] };
}

// Local policy edits preserve the wallet/asset identity and history. A changed policy must
// be matched against an existing or freshly configured observer before it is linked again.
export function editPolicy(state, profileId, input) {
  const previous=state.profiles.find(p=>p.id===profileId);
  if(!previous)throw new Error('Unknown wallet profile');
  const p=validateStoredProfile(previous);
  const next=makeProfile({...p,...input,chainId:p.chainId,address:p.address,token:p.token,assetKind:p.assetKind,decimals:p.decimals,
    allowanceLimit: input.allowanceLimit,transferLimit:input.transferLimit,
    trustedRecipients:input.trustedRecipients, trustedSpenders:input.trustedSpenders, observerAddress:null});
  const fields=['transferLimit','allowanceLimit','unfamiliarSpenderHigh','trustedRecipients','trustedSpenders'];
  const canonical=v=>Array.isArray(v)?JSON.stringify([...v].sort()):JSON.stringify(v);
  const changed=fields.some(k=>canonical(p[k])!==canonical(next[k]));
  return {...state,profiles:state.profiles.map(x=>x.id===profileId?{...next,id:profileId,observerAddress:changed?null:p.observerAddress}:x)};
}

export function addObservation(state, event) {
  return { ...state, entries: [...state.entries, { event, decision: null }] };
}

// Portable read-only policy draft. Exporting this file does not deploy or activate a subscription.
export function exportAlertPolicy(profile) {
  const p = validateStoredProfile(profile);
  return {
    schema: 'wallet-guardian.alert-policy.v1',
    environment: networkById(p.chainId)?.environment ?? 'unclassified',
    action: 'record-risk-alert',
    source: { chainId: p.chainId, wallet: p.address, ...(p.assetKind==='native'?{asset:'native-eth'}:{erc20:p.token}), decimals: p.decimals },
    transfer: { event: p.assetKind==='native'?'Top-level native ETH value transaction':'Transfer', unfamiliarRecipientLimitRaw: p.transferLimit, trustedRecipients: p.trustedRecipients },
    ...(p.assetKind==='native'?{}:{approval: { event: 'Approval', allowanceLimitRaw: p.allowanceLimit, trustedSpenders: p.trustedSpenders, unfamiliarSpenderHigh: p.unfamiliarSpenderHigh, unlimitedIsHighRisk: true, zeroAllowanceIsInformational: true }}),
    note: 'Draft only: no subscription, callback, spending permission, or asset movement.'
  };
}

// Counts observations, not currently outstanding authorizations.
export function approvalSummary(records) {
  const approvals = records.filter(r => r.event.kind === 'approval');
  return {
    total: approvals.length,
    high: approvals.filter(r => r.risk.level === 'high').length,
    unlimited: approvals.filter(r => BigInt(r.event.amount) === UINT256_MAX).length,
    zero: approvals.filter(r => BigInt(r.event.amount) === 0n).length,
    open: approvals.filter(r => r.status === 'open').length
  };
}

export const ENVIRONMENT_KEY = 'wallet-guardian.environment.v1';

function workspaceKey(environment) {
  if (!['production','development'].includes(environment)) throw new Error('Unknown environment');
  return 'wallet-guardian.personal.' + environment + '.v1';
}

function checkEnvironment(state, environment) {
  validateRecoveryDestinations(state.recoveryDestinations);
  for(const destination of state.recoveryDestinations??[])if(networkById(destination.chainId)?.environment!==environment)throw Error('Destination is outside this environment');
  for (const profile of state.profiles) {
    if (networkById(profile.chainId)?.environment !== environment) throw new Error('Profile is outside this environment');
  }
}

export function readWorkspace(storage, environment) {
  const raw = storage.getItem(workspaceKey(environment));
  let state;
  if (raw !== null) state = JSON.parse(raw);
  else {
    // Copy only known profiles from the legacy key. Unrecognized chains remain untouched there.
    const previous = readState(storage).state;
    const profiles = previous.profiles.filter(p => networkById(p.chainId)?.environment === environment).map(p=>({...p,autoSync:false}));
    const ids = new Set(profiles.map(p=>p.id));
    state = {version:1,profiles,entries:previous.entries.filter(e=>ids.has(e.event.profileId))};
  }
  checkEnvironment(state, environment);
  return {state,ledger:restoreState(state)};
}

export function writeWorkspace(storage, environment, state) {
  checkEnvironment(state, environment);
  const ledger = restoreState(state);
  storage.setItem(workspaceKey(environment),JSON.stringify(state));
  return ledger;
}

export function mergeObservations(state, events) {
  const ids = new Set(state.entries.map(e=> e.event.chainId+':'+e.event.id));
  const entries = [...state.entries];
  for (const event of events) {
    const id = event.chainId+':'+event.id;
    if (!ids.has(id)) { entries.push({event,decision:null}); ids.add(id); }
  }
  return {...state,entries};
}
