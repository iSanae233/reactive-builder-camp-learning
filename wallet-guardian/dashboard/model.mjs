export const UINT256_MAX = (1n << 256n) - 1n;
const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const DELEGATION = /^0xef0100([0-9a-fA-F]{40})$/i;
const DECIMAL = /^(0|[1-9][0-9]*)$/;

export function normalizeAddress(value) {
  if (typeof value !== 'string' || !ADDRESS.test(value)) throw new Error('Invalid address');
  return value.toLowerCase();
}

function rawAmount(value) {
  if (typeof value !== 'string' || value.length > 78 || !DECIMAL.test(value)) throw new Error('Invalid amount');
  const amount = BigInt(value);
  if (amount > UINT256_MAX) throw new Error('Amount outside uint256');
  return amount;
}

export function formatCampAmount(value) {
  const amount = rawAmount(value);
  const unit = 10n ** 18n;
  const whole = amount / unit;
  const fraction = (amount % unit).toString().padStart(18, '0').replace(/0+$/, '');
  return `${whole}${fraction ? '.' + fraction : ''} CAMP`;
}

export function describeCode(code) {
  if (typeof code !== 'string' || !/^0x(?:[0-9a-f]{2})*$/i.test(code)) return { kind: 'unknown' };
  if (code.toLowerCase() === '0x') return { kind: 'empty' };
  const match = DELEGATION.exec(code);
  if (match) return { kind: 'delegated', target: normalizeAddress(`0x${match[1]}`) };
  return { kind: 'other-code' };
}

function severity(level, reason, recommendation) {
  return { level, reason, recommendation };
}

export function classifyEvent(profile, event) {
  if (event.chainId !== profile.chainId || normalizeAddress(event.wallet) !== normalizeAddress(profile.address)) {
    throw new Error('Event outside configured wallet scope');
  }
  if (event.kind === 'approval' || event.kind === 'transfer') {
    if (profile.assetKind === 'native') {
      if(event.kind !== 'transfer' || event.assetKind !== 'native' || event.token !== null) throw new Error('Native ETH policy only accepts native transfers');
    } else {
      if(event.assetKind === 'native' || normalizeAddress(event.token) !== normalizeAddress(profile.token)) throw new Error('Token outside policy');
    }
    const amount = rawAmount(event.amount);
    const target = normalizeAddress(event.counterparty);
    if (event.kind === 'approval') {
      if (amount === 0n) return severity('info', 'Allowance is zero', 'Record the observed permission state.');
      if (amount === UINT256_MAX) return severity('high', 'Unlimited allowance', 'Review the approval and its intended scope.');
      if (amount > rawAmount(profile.allowanceLimit)) return severity('high', 'Allowance above policy limit', 'Confirm requested allowance with the owner.');
      if (!profile.trustedSpenders.map(normalizeAddress).includes(target)) {
        return severity(profile.unfamiliarSpenderHigh ? 'high' : 'review', 'Unfamiliar spender', 'Compare with the approved contract list.');
      }
      return severity('info', 'Expected bounded approval', 'Record for audit.');
    }
    if (amount === 0n) return severity('info', 'Zero-value transfer', 'No asset movement observed.');
    if (target === normalizeAddress(profile.address) || profile.trustedRecipients.map(normalizeAddress).includes(target)) {
      return severity('info', 'Known recipient', 'Record for audit.');
    }
    if (profile.transferLimit !== undefined && amount > rawAmount(profile.transferLimit)) {
      return severity('high', 'Unfamiliar recipient above transfer limit', 'Verify the destination and the amount before taking any action.');
    }
    return severity('review', 'Unfamiliar recipient', 'Ask the wallet owner to verify the destination.');
  }
  if (event.kind === 'delegation') {
    const before = describeCode(event.before);
    const after = describeCode(event.after);
    if (after.kind === 'unknown') return severity('unknown', 'Current account state unavailable', 'Review the observation source; do not infer safety.');
    if (after.kind === 'other-code') return severity('unknown', 'Account code outside EOA observer scope', 'Use an account-specific review.');
    if (after.kind === 'delegated' && !profile.allowDelegation) return severity('high', 'Delegation outside wallet policy', 'Escalate for independent review.');
    if (after.kind === 'delegated' && !profile.trustedDelegates.map(normalizeAddress).includes(after.target)) return severity('high', 'Unrecognized delegate', 'Verify delegation against the approved policy.');
    if (before.kind === 'unknown' || before.kind === 'other-code') return severity('unknown', 'Previous account state unavailable or outside scope', 'Review historical evidence before classifying the change.');
    if (before.kind === after.kind && before.target === after.target) return severity('info', 'No delegation change observed', 'Record the checked state.');
    if (after.kind === 'empty') return severity('info', 'Delegation cleared', 'Record the permission change.');
    return severity('review', 'Recognized delegation changed', 'Confirm the change was intended.');
  }
  throw new Error('Unsupported observation');
}

export function eventIdentity(event) {
  // Demo identifiers refer to input observations, not an inferred transaction sender.
  if (typeof event.id !== 'string' || !event.id) throw new Error('Missing observation ID');
  return `${event.chainId}:${normalizeAddress(event.wallet)}:${event.kind}:${event.id}`;
}

export class ReviewLedger {
  constructor(profiles, actor = "Owner (demo)") {
    this.actor = actor;
    this.profiles = new Map(profiles.map(p => [p.id, p]));
    if (this.profiles.size !== profiles.length) throw new Error('Duplicate profile ID');
    const walletKeys = profiles.map(p => `${p.chainId}:${normalizeAddress(p.address)}:${p.assetKind === 'native' ? 'native' : normalizeAddress(p.token)}`);
    if (new Set(walletKeys).size !== profiles.length) throw new Error('Duplicate wallet profile');
    this.records = new Map();
    this.audit = [];
  }

  ingest(event) {
    const profile = this.profiles.get(event.profileId);
    if (!profile) throw new Error('Unknown wallet profile');
    const risk = classifyEvent(profile, event);
    const key = eventIdentity(event);
    if (this.records.has(key)) return false;
    this.records.set(key, { key, event: { ...event }, risk, status: risk.level === 'info' ? 'recorded' : 'open' });
    this.audit.push({ key, actor: 'observer', action: 'recorded', note: risk.reason });
    return true;
  }

  review(key, decision) {
    const record = this.records.get(key);
    if (!record || record.status !== 'open') throw new Error('Record is not open');
    if (!['acknowledge', 'follow-up'].includes(decision)) throw new Error('Unsupported review decision');
    record.status = decision === 'acknowledge' ? 'reviewed' : 'follow-up';
    this.audit.push({ key, actor: this.actor, action: decision, note: record.status });
    return record.status;
  }

  list(profileId = 'all') {
    return [...this.records.values()].filter(r => profileId === 'all' || r.event.profileId === profileId);
  }
}
