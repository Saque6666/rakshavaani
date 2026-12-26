// Alert store + delivery pipeline — Round 3 improvement 1.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { AlertStore, SubscriptionStore, deliverAlert, sendSmsWebhook, alertText } from '../src/alerts.mjs';

async function freshStore() {
  const dir = await mkdtemp(join(tmpdir(), 'rakshavaani-alerts-'));
  return new AlertStore(join(dir, 'alerts.json'));
}

const analysis = { verdict: 'risk_patterns_detected', verdictLabel: 'Risk patterns detected',
  score: 72, level: 'high', categories: ['otp'] };

test('alertText: verdict-only, no message text', () => {
  const text = alertText({ analysis, protectedLabel: 'Amma' });
  assert.match(text, /Risk patterns detected \(72\/100, high\)/);
  assert.match(text, /1930/);
  assert.doesNotMatch(text, /OTP sollunga|bank la/);
});

test('AlertStore: create/list/attempt/received/ack round-trip, verdict-only', async () => {
  const store = await freshStore();
  const a = await store.create({ kind: 'family-alert', analysis, protectedLabel: 'Amma', protectorLabel: 'Priya' });
  assert.ok(a.id);
  assert.equal(a.status, 'queued');
  assert.deepEqual(a.attempts, []);
  assert.equal(a.messageText, undefined, 'message text must never be stored with an alert');
  assert.equal(a.verdictLabel, 'Risk patterns detected');

  await store.addAttempt(a.id, { channel: 'push', status: 'sent' });
  const afterSent = await store.get(a.id);
  assert.equal(afterSent.status, 'sent');

  await store.markReceived(a.id, 'push');
  const afterRecv = await store.get(a.id);
  assert.equal(afterRecv.status, 'delivered');
  assert.ok(afterRecv.receivedAt);

  await store.acknowledge(a.id, 'called_protector');
  const afterAck = await store.get(a.id);
  assert.equal(afterAck.status, 'acknowledged');
  assert.equal(afterAck.ackAction, 'called_protector');

  const list = await store.list(10);
  assert.equal(list.length, 1);
  assert.equal(list[0].id, a.id);
  // Scoped listing: an account only sees its own alerts.
  assert.equal((await store.list(10, 'rv_other')).length, 0);
});

test('AlertStore: failed attempt marks failed; attempts recorded on disk', async () => {
  const store = await freshStore();
  const a = await store.create({ kind: 'family-alert', analysis });
  await store.addAttempt(a.id, { channel: 'push', status: 'failed', detail: 'gone' });
  const after = await store.get(a.id);
  assert.equal(after.status, 'failed');
  assert.equal(after.attempts[0].detail, 'gone');
  const raw = await readFile(store.file, 'utf8');
  assert.match(raw, /"channel": "push"/);
});

test('SubscriptionStore: add dedupes by endpoint; list scopes to account + anonymous', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'rakshavaani-subs-'));
  const store = new SubscriptionStore(join(dir, 'subs.json'));
  const sub = { endpoint: 'https://push.example.com/a', keys: { p256dh: 'x', auth: 'y' } };
  await store.add(sub, 'rv_1');
  await store.add(sub, 'rv_1');
  assert.equal((await store.list()).length, 1);
  await store.add({ endpoint: 'https://push.example.com/b', keys: {} }, null);
  assert.equal((await store.list('rv_1')).length, 2, 'anonymous subscriptions are shared');
  assert.equal((await store.list('rv_2')).length, 1, 'rv_2 only sees the anonymous one');
  await store.remove('https://push.example.com/a');
  assert.equal((await store.list()).length, 1);
});

test('deliverAlert: push sender success → attempt sent, record sent', async () => {
  const store = await freshStore();
  const a = await store.create({ kind: 'family-alert', analysis });
  const sub = { endpoint: 'https://push.example.com/a', keys: {} };
  const out = await deliverAlert(store, a, { analysis, subscriptions: [sub],
    pushSender: async () => ({ ok: true, status: 201, detail: 'delivered to push service' }) });
  assert.equal(out.status, 'sent');
  assert.equal(out.attempts[0].channel, 'push');
  assert.equal(out.attempts[0].status, 'sent');
});

test('deliverAlert: no subscriptions → stays queued with a not_configured attempt', async () => {
  const store = await freshStore();
  const a = await store.create({ kind: 'family-alert', analysis });
  const out = await deliverAlert(store, a, { analysis, subscriptions: [] });
  assert.equal(out.status, 'queued');
  assert.equal(out.attempts[0].status, 'not_configured');
  // A later successful delivery still works.
  const later = await deliverAlert(store, a, { analysis,
    subscriptions: [{ endpoint: 'https://push.example.com/a', keys: {} }],
    pushSender: async () => ({ ok: true, status: 201, detail: 'ok' }) });
  assert.equal(later.status, 'sent');
});

test('deliverAlert: push failure falls through to SMS webhook; both fail → failed', async () => {
  const store = await freshStore();
  const a = await store.create({ kind: 'family-alert', analysis });
  const out = await deliverAlert(store, a, { analysis,
    subscriptions: [{ endpoint: 'https://push.example.com/a', keys: {} }],
    pushSender: async () => ({ ok: false, status: 410, detail: 'gone' }),
    smsTo: '+919999999999',
    smsWebhookUrl: 'https://sms.example.com/hook',
    fetchImpl: async () => ({ ok: true, status: 200 }) });
  assert.equal(out.status, 'sent', 'SMS webhook accepted, so the alert counts as sent');
  assert.equal(out.attempts[0].channel, 'push');
  assert.equal(out.attempts[1].channel, 'sms-webhook');

  const b = await store.create({ kind: 'family-alert', analysis });
  const out2 = await deliverAlert(store, b, { analysis,
    subscriptions: [{ endpoint: 'https://push.example.com/a', keys: {} }],
    pushSender: async () => ({ ok: false, status: 410, detail: 'gone' }),
    smsTo: '+919999999999',
    smsWebhookUrl: 'https://sms.example.com/hook',
    fetchImpl: async () => ({ ok: false, status: 500 }) });
  assert.equal(out2.status, 'failed');
  assert.equal(out2.attempts.length, 2);
});

test('sendSmsWebhook: unconfigured is an honest no-op; provider errors are failed', async () => {
  const none = await sendSmsWebhook(null, { to: '+919999999999', text: 'hi' });
  assert.equal(none.status, 'not_configured');
  const bad = await sendSmsWebhook('https://sms.example.com/hook', { to: '+91', text: 'hi' },
    async () => ({ ok: false, status: 500 }));
  assert.equal(bad.status, 'failed');
  const unreachable = await sendSmsWebhook('https://sms.example.com/hook', { to: '+91', text: 'hi' },
    async () => { throw new Error('dns fail'); });
  assert.equal(unreachable.status, 'failed');
  assert.match(unreachable.detail, /dns fail/);
  void randomBytes;
});
