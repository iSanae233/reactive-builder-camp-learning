// Synthetic addresses and observations for a deterministic, offline demonstration.
import { UINT256_MAX } from './model.mjs';

const address = value => `0x${value.padStart(40, '0')}`;
const token = address('cafe');
const trusted = address('101');
const unknown = address('202');
const delegate = address('303');
const unrecognizedDelegate = address('404');
const codeFor = target => `0xef0100${target.slice(2)}`;

export const profiles = [
  { id: 'personal', name: 'Personal wallet', address: address('a11ce'), chainId: 11155111, token, allowanceLimit: '10000000000000000000', transferLimit: '1000000000000000000', trustedSpenders: [trusted], trustedRecipients: [trusted], allowDelegation: true, trustedDelegates: [delegate], description: 'Everyday wallet · bounded approvals and known destinations' },
  { id: 'cold', name: 'Personal cold wallet', address: address('c01d'), chainId: 11155111, token, allowanceLimit: '1000000000000000000', transferLimit: '1000000000000000000', trustedSpenders: [], trustedRecipients: [trusted], allowDelegation: false, trustedDelegates: [], description: 'Cold storage · delegation changes require review' },
];

const base = (profile, id, kind, label) => ({ profileId: profile.id, chainId: profile.chainId, wallet: profile.address, token: profile.token, id, kind, label, source: 'Synthetic fixture' });
const amount = n => (BigInt(n) * 10n ** 18n).toString();
const transfer = (p, id, label, counterparty, n) => ({ ...base(p, id, 'transfer', label), counterparty, amount: amount(n) });
const approval = (p, id, label, counterparty, raw) => ({ ...base(p, id, 'approval', label), counterparty, amount: raw });
const delegation = (p, id, label, before, after) => ({ ...base(p, id, 'delegation', label), before, after });
const [personal, cold] = profiles;

export const scenarios = [
  transfer(personal, 'tr-1', 'Transfer to a known recipient', trusted, 1),
  transfer(personal, 'tr-2', 'Transfer to an unfamiliar recipient', unknown, 1),
  transfer(personal, 'tr-3', 'Unfamiliar recipient above limit', unknown, 2),
  approval(personal, 'ap-1', 'Known spender, bounded amount', trusted, amount(5)),
  approval(personal, 'ap-2', 'Unfamiliar spender', unknown, amount(2)),
  approval(personal, 'ap-3', 'Unlimited approval', trusted, UINT256_MAX.toString()),
  approval(personal, 'ap-4', 'Allowance revoked', unknown, '0'),
  delegation(personal, 'd-1', 'Recognized delegation change', '0x', codeFor(delegate)),
  delegation(cold, 'd-2', 'Cold wallet delegation observed', '0x', codeFor(unrecognizedDelegate)),
  delegation(cold, 'd-3', 'Delegation cleared', codeFor(unrecognizedDelegate), '0x'),
  approval(personal, 'ap-5', 'Allowance above personal limit', trusted, amount(12)),
  delegation(personal, 'd-4', 'Unrecognized delegation observed', '0x', codeFor(unrecognizedDelegate)),
  delegation(cold, 'd-5', 'Cold wallet state unavailable', '0x', null),
];
