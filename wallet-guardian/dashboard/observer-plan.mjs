// A reviewed, testnet-only configuration plan. No signing or broadcast.
import { normalizeAddress, UINT256_MAX } from './model.mjs';

function nonzeroAddress(value) {
  const address = normalizeAddress(value);
  if (address === '0x' + '0'.repeat(40)) throw new Error('Zero address is not allowed');
  return address;
}

function amount(value) {
  if (typeof value !== 'string' || !/^(0|[1-9]\d{0,77})$/.test(value) || BigInt(value) > UINT256_MAX)
    throw new Error('Invalid raw token amount');
  return value;
}

function addresses(values) {
  if (!Array.isArray(values) || values.length > 32) throw new Error('Observer supports up to 32 trusted addresses per list');
  return [...new Set(values.map(nonzeroAddress))];
}

export function prepareObserver(policy, quota = 5, version = 'v1') {
  if(!['v1','v2','guarded'].includes(version))throw new Error('Choose observer version v1, v2 or guarded');
  if (policy?.schema !== 'wallet-guardian.alert-policy.v1' || policy.action !== 'record-risk-alert'
      || policy.environment !== 'development' || policy.source?.chainId !== 11155111)
    throw new Error('Test deployment requires a Development Sepolia alert-only policy');
  if (!policy.source.erc20 || policy.source.asset === 'native-eth' || policy.transfer?.event !== 'Transfer'
      || policy.approval?.event !== 'Approval' || typeof policy.approval.unfamiliarSpenderHigh !== 'boolean'
      || policy.approval.unlimitedIsHighRisk !== true || policy.approval.zeroAllowanceIsInformational !== true)
    throw new Error('ERC-20 Transfer and Approval policy required');
  if (!Number.isInteger(quota) || quota < 1 || quota > 100) throw new Error('Invalid observation quota');
  const policyArgs=[
    amount(policy.transfer.unfamiliarRecipientLimitRaw), amount(policy.approval.allowanceLimitRaw),
    policy.approval.unfamiliarSpenderHigh, addresses(policy.transfer.trustedRecipients),
    addresses(policy.approval.trustedSpenders)
  ];
  return {
    contract: version==='guarded'?'src/GuardedWalletRiskObserver.sol:GuardedWalletRiskObserver':version==='v2'?'src/ConfigurableWalletRiskObserver.sol:ConfigurableWalletRiskObserver':'src/WalletRiskObserver.sol:WalletRiskObserver',
    network: 'Reactive Lasna',
    chainId: 5318007,
    constructorArgs: [11155111, nonzeroAddress(policy.source.erc20), nonzeroAddress(policy.source.wallet), ...policyArgs],
    ...(version!=='v1'?{policyUpdateArgs:policyArgs}:{}),
    startQuota: quota,
    note: version==='guarded'?'Lasna-only observer with a separate owner-controlled test vault, automatically held on High. No asset authority over watched wallets. Execution funding and test vault funds are separate.':'Read-only observer, no token approvals or callbacks. Fund before starting; review network and fees separately.'
  };
}



// An owner review artifact for a verified Lasna snapshot; not transaction calldata.
export function prepareOwnerOperation(snapshot,action,quota=5){
  if(!snapshot||!['v1','v2','guarded'].includes(snapshot.version)||typeof snapshot.active!=='boolean')throw Error('Refresh and verify the linked observer first');
  const observer=nonzeroAddress(snapshot.observer),owner=nonzeroAddress(snapshot.owner);
  const debt=amount(snapshot.debt),balance=amount(snapshot.balance),reserves=amount(snapshot.reserves);
  amount(snapshot.head);
  if(!['start','pause'].includes(action))throw Error('Unsupported owner action');
  if(action==='start'){
    if(snapshot.cleanupPending)throw Error('Finish pending subscription cleanup before starting');
    if(snapshot.active||BigInt(debt)>0n)throw Error('Start requires an inactive observer with no outstanding debt');
    if(BigInt(balance)+BigInt(reserves)===0n)throw Error('Visible execution funding is zero. Review the funding guide before starting.');
    if(!Number.isInteger(quota)||quota<1||quota>100)throw Error('Choose a quota from 1–100');
  }
  if(action==='pause'&&!snapshot.active&&!snapshot.cleanupPending)throw Error('Observer is already inactive');
  return {schema:'wallet-guardian.owner-review.v1',chainId:5318007,target:observer,expectedOwner:owner,
    expectedRevision:snapshot.revision,checkedBlock:snapshot.head,method:action==='start'?'start(uint256)':'pause()',
    arguments:action==='start'?[quota]:[],valueWei:'0',visibleFundsWei:(BigInt(balance)+BigInt(reserves)).toString(),
    debtWei:debt,note:'Review current state, correct wallet, gas and funding before signing separately. This plan does not sign or broadcast.'};
}
