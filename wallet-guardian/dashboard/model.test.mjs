import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyEvent, describeCode, ReviewLedger, formatCampAmount } from './model.mjs';
import { profiles, scenarios } from './fixtures.mjs';

const fixture = id => scenarios.find(e => e.id === id);
const verdict = id => {
  const event = fixture(id);
  return classifyEvent(profiles.find(p => p.id === event.profileId), event).level;
};

test('on-chain evidence amounts are displayed exactly in CAMP units', () => {
  assert.equal(formatCampAmount('500000000000000000'), '0.5 CAMP');
  assert.equal(formatCampAmount('2000000000000000000'), '2 CAMP');
  assert.equal(formatCampAmount('0'), '0 CAMP');
});

test('bounded, unknown, unlimited and revoked approvals are distinguished', () => {
  assert.deepEqual(['ap-1', 'ap-2', 'ap-3', 'ap-4', 'ap-5'].map(verdict), ['info', 'review', 'high', 'info', 'high']);
});

test('known recipient is informational and unfamiliar recipient is reviewed', () => {
  assert.equal(verdict('tr-1'), 'info');
  assert.equal(verdict('tr-2'), 'review');
  assert.equal(verdict('tr-3'), 'high');
});

test('EIP-7702 state samples distinguish delegation, empty and non-EOA code', () => {
  assert.equal(describeCode('0x').kind, 'empty');
  assert.equal(describeCode('0x6000').kind, 'other-code');
  assert.equal(describeCode(null).kind, 'unknown');
  assert.equal(describeCode('0xef0100').kind, 'other-code');
  assert.equal(describeCode(fixture('d-1').after).kind, 'delegated');
  assert.deepEqual(['d-1', 'd-2', 'd-3', 'd-4', 'd-5'].map(verdict), ['review', 'high', 'info', 'high', 'unknown']);
});

test('existing delegation outside the cold-wallet policy remains high risk', () => {
  const event = fixture('d-2');
  assert.equal(classifyEvent(profiles[1], { ...event, before: event.after }).level, 'high');
  assert.equal(classifyEvent(profiles[1], { ...event, before: null }).level, 'high');
});

test('only configured wallet, chain and token observations are accepted', () => {
  const event = fixture('ap-1');
  assert.throws(() => classifyEvent(profiles[0], { ...event, chainId: 1 }), /scope/);
  assert.throws(() => classifyEvent(profiles[0], { ...event, wallet: profiles[1].address }), /scope/);
  assert.throws(() => classifyEvent(profiles[0], { ...event, token: profiles[1].address }), /policy/);
});

test('invalid amount is not classified as expected', () => {
  assert.throws(() => classifyEvent(profiles[0], { ...fixture('ap-1'), amount: '-1' }), /amount/);
  assert.throws(() => classifyEvent(profiles[0], { ...fixture('ap-1'), amount: '9'.repeat(79) }), /amount/);
});

test('wallet profiles must have distinct IDs and distinct addresses per chain', () => {
  assert.throws(() => new ReviewLedger([profiles[0], { ...profiles[0], id: 'duplicate' }]), /wallet profile/);
  assert.throws(() => new ReviewLedger([profiles[0], { ...profiles[1], id: profiles[0].id }]), /profile ID/);
});

test('repeated observations do not duplicate the review queue', () => {
  const ledger = new ReviewLedger(profiles);
  assert.equal(ledger.ingest(fixture('ap-2')), true);
  assert.equal(ledger.ingest(fixture('ap-2')), false);
  assert.equal(ledger.list().length, 1);
  assert.equal(ledger.audit.length, 1);
});

test('personal user can acknowledge a risk once without creating a transaction', () => {
  const ledger = new ReviewLedger(profiles);
  ledger.ingest(fixture('ap-5'));
  const record = ledger.list('personal')[0];
  assert.throws(() => ledger.review(record.key, 'invalid'), /decision/);
  assert.equal(ledger.review(record.key, 'acknowledge'), 'reviewed');
  assert.throws(() => ledger.review(record.key, 'acknowledge'), /not open/);
  assert.equal(ledger.audit.length, 2);
  assert.equal(ledger.audit[1].actor, 'Owner (demo)');
});

test('review queues are isolated and follow-up is recorded without an execution action', () => {
  const ledger = new ReviewLedger(profiles);
  for (const event of scenarios) ledger.ingest(event);
  assert.equal(ledger.list('personal').length, 10);
  assert.equal(ledger.list('cold').length, 3);
  const cold = ledger.list('cold').find(r => r.risk.level === 'high');
  assert.equal(ledger.review(cold.key, 'follow-up'), 'follow-up');
  assert.equal(ledger.list('personal').filter(r => r.status === 'follow-up').length, 0);
});
