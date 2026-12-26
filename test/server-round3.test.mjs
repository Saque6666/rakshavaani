// Round 3 server integration: real family-alert send, alerts log, SOS,
// pilot accounts, push key endpoint, session accountsAvailable.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = await mkdtemp(join(tmpdir(), 'rakshavaani-round3-'));
process.env.RAKSHAVAANI_HISTORY = join(dir, 'history.jsonl');
process.env.RAKSHAVAANI_ACCOUNTS = join(dir, 'accounts.json');
process.env.RAKSHAVAANI_ALERTS = join(dir, 'alerts.json');
process.env.RAKSHAVAANI_PUSH_SUBSCRIPTIONS = join(dir, 'subs.json');
process.env.RAKSHAVAANI_SOS = join(dir, 'sos.jsonl');
const { createAppServer } = await import('../src/server.mjs');

let server, base;
before(async () => {
  server = createAppServer();
  await new Promise((resolve) => server.listen(0, resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const post = (path, body, headers = {}) => fetch(base + path, {
  method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body),
});
const get = (path, headers = {}) => fetch(base + path, { headers });
const put = (path, body, headers = {}) => fetch(base + path, {
  method: 'PUT', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body),
});
const accountHeader = (token) => ({ 'x-rakshavaani-account': token });

const SCAM = 'Sir, bank la irundhu pesuren. Account block aagidum, udane KYC update pannunga. OTP sollunga.';

test('health is 4.2.0; session reports accounts available', async () => {
  const health = await (await get('/api/health')).json();
  assert.equal(health.version, '4.2.0');
  const session = await (await get('/api/session')).json();
  assert.equal(session.accountsAvailable, true);
  assert.equal(session.account, null);
  assert.equal(session.pushConfigured, false);
});

test('push key endpoint: unconfigured without env keys; subscribe validates', async () => {
  const key = await (await get('/api/push/vapid-public-key')).json();
  assert.equal(key.configured, false);
  assert.equal(key.publicKey, null);
  const bad = await post('/api/push/subscribe', { subscription: { endpoint: 'x' } });
  assert.equal(bad.status, 400);
});

test('family-alert/send: real alert created for a scam verdict with consent; queued without push configured', async () => {
  const r = await (await post('/api/family-alert/send', {
    text: SCAM, source: 'paste', consentToAlert: true,
    protectedLabel: 'Amma', protectorLabel: 'Priya',
  })).json();
  assert.equal(r.mock, false, 'Round 3 send is real, not a simulation');
  assert.ok(r.analysis.score >= 50);
  assert.equal(r.familyAlert.shouldAlert, true);
  assert.equal(r.familyAlert.status, 'sent', 'real send must not say mock_sent');
  assert.doesNotMatch(JSON.stringify(r), /mock_sent|\(mock\)/, 'no mock wording in a real send');
  assert.ok(r.alert, 'alert record expected');
  assert.equal(r.alert.status, 'queued', 'no push keys configured, so the alert waits as queued');
  assert.equal(r.alert.attempts[0].status, 'not_configured');
  assert.equal(r.alert.messageText, undefined, 'message text must never travel with an alert');
  assert.match(r.alertText, /Risk patterns detected/);

  const list = await (await get('/api/alerts')).json();
  assert.ok(list.alerts.some((a) => a.id === r.alert.id));
});

test('family-alert/send: no alert without consent; low-risk message gets no alert', async () => {
  const noConsent = await (await post('/api/family-alert/send', { text: SCAM, consentToAlert: false })).json();
  assert.equal(noConsent.familyAlert.shouldAlert, false);
  assert.equal(noConsent.alert, null);
  assert.match(noConsent.familyAlert.reason, /consent/i);

  const benign = await (await post('/api/family-alert/send', {
    text: 'Hi Amma, reaching home by 7pm. Love, Priya.', consentToAlert: true,
  })).json();
  assert.equal(benign.familyAlert.shouldAlert, false);
  assert.equal(benign.alert, null);
  assert.match(benign.familyAlert.reason, /below the alert threshold/);
});

test('alerts: delivery + acknowledgement flow updates status', async () => {
  const r = await (await post('/api/family-alert/send', {
    text: SCAM, consentToAlert: true, protectedLabel: 'Amma',
  })).json();
  const id = r.alert.id;
  const recv = await post(`/api/alerts/${id}/received`, {});
  assert.equal(recv.status, 200);
  assert.equal((await recv.json()).alert.status, 'delivered');
  const ack = await post(`/api/alerts/${id}/ack`, { action: 'called_protector' });
  assert.equal(ack.status, 200);
  assert.equal((await ack.json()).alert.status, 'acknowledged');
  const missing = await post('/api/alerts/nonexistent-id/ack', { action: 'called_protector' });
  assert.equal(missing.status, 404);
});

test('SOS: valid SOS received and logged; invalid location rejected', async () => {
  const ok = await (await post('/api/sos', {
    location: { latitude: 12.5, longitude: 79.1, accuracy: 40 },
    consentToAlert: false,
  })).json();
  assert.ok(ok.sos.id);
  assert.equal(ok.sos.status, 'sent');
  assert.equal(ok.sos.location.accuracyBand, 'high');
  assert.equal(ok.alert, null, 'no consent, so no family alert fires');

  const listed = await (await get('/api/sos')).json();
  assert.ok(listed.sos.some((s) => s.id === ok.sos.id));

  const noLoc = await post('/api/sos', {});
  assert.equal(noLoc.status, 400);
  const badLat = await post('/api/sos', { location: { latitude: 200, longitude: 79.1 } });
  assert.equal(badLat.status, 400);
});

test('accounts: create → login → me → data sync → logout → me 401 → delete', async () => {
  const createdRes = await post('/api/account/create', { displayName: 'Amma', role: 'protected' });
  assert.equal(createdRes.status, 201);
  const created = await createdRes.json();
  assert.match(created.account.id, /^rv_/);
  assert.match(created.pairingCode, /^[A-Z2-9]{3}-[A-Z2-9]{3}-[A-Z2-9]{3}$/);
  assert.match(created.token, /^[0-9a-f]{64}$/);
  assert.match(created.warning, /shown once/);

  const me = await (await get('/api/account/me', accountHeader(created.token))).json();
  assert.equal(me.account.id, created.account.id);
  assert.equal(me.account.displayName, 'Amma');

  // The pairing code signs in again on a second device.
  const again = await (await post('/api/account/login', {
    accountId: created.account.id, pairingCode: created.pairingCode,
  })).json();
  assert.ok(again.token);
  assert.equal(again.account.id, created.account.id);
  const auth2 = accountHeader(again.token);

  const contacts = [{ id: 'c1', name: 'Priya', phone: '+919999999999', channel: 'both' }];
  const putRes = await put('/api/account/data', { contacts, settings: { theme: 'dark' } }, auth2);
  assert.equal(putRes.status, 200);
  const got = await (await get('/api/account/data', auth2)).json();
  assert.deepEqual(got.data.contacts, contacts);
  assert.equal(got.data.settings.theme, 'dark');

  // Code word fields are rejected over the wire.
  const bad = await put('/api/account/data', { codeWord: 'mango tree' }, auth2);
  assert.equal(bad.status, 400);

  // No token → 401.
  assert.equal((await get('/api/account/me')).status, 401);
  assert.equal((await get('/api/account/data')).status, 401);

  // Session reports the signed-in account.
  const session = await (await get('/api/session', auth2)).json();
  assert.equal(session.account.id, created.account.id);
  assert.equal(session.account.displayName, 'Amma');

  const out = await post('/api/account/logout', {}, auth2);
  assert.equal(out.status, 200);
  assert.equal((await get('/api/account/me', auth2)).status, 401);

  // Delete the account.
  const login2 = await (await post('/api/account/login', {
    accountId: created.account.id, pairingCode: created.pairingCode,
  })).json();
  const del = await fetch(base + '/api/account', { method: 'DELETE', headers: accountHeader(login2.token) });
  assert.equal(del.status, 200);
  assert.equal((await del.json()).deleted, true);
  assert.equal((await get('/api/account/me', accountHeader(login2.token))).status, 401);
});
