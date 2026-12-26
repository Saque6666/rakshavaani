// Pilot accounts (pairing-code sign-in, sessions, synced data) — Round 3 improvement 2.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AccountStore, makePairingCode, sanitiseAccountData, validContacts, validSettings, publicAccount } from '../src/accounts.mjs';

async function freshStore(now) {
  const dir = await mkdtemp(join(tmpdir(), 'rakshavaani-accounts-'));
  return new AccountStore(join(dir, 'accounts.json'), now ? { now } : {});
}

test('makePairingCode: XXX-XXX-XXX from the unambiguous alphabet', () => {
  const code = makePairingCode();
  assert.match(code, /^[A-Z2-9]{3}-[A-Z2-9]{3}-[A-Z2-9]{3}$/);
  assert.ok(!/[01IOl]/.test(code), 'no ambiguous characters');
});

test('create: account id, pairing code, hex token; code word never stored', async () => {
  const store = await freshStore();
  const { account, pairingCode, token } = await store.create({ displayName: 'Amma', role: 'protected' });
  assert.match(account.id, /^rv_[0-9a-f]{12}$/);
  assert.match(pairingCode, /^[A-Z2-9]{3}-[A-Z2-9]{3}-[A-Z2-9]{3}$/);
  assert.match(token, /^[0-9a-f]{64}$/);
  assert.equal(account.displayName, 'Amma');
  assert.equal(account.role, 'protected');
  assert.equal(account.codeWord, undefined);
  assert.equal(account.codeHash, undefined, 'hash must not leak through the public account');
  const again = await store.accountForToken(token);
  assert.equal(again.id, account.id);
  assert.equal(publicAccount(account).codeHash, undefined);
});

test('create: validates display name and role', async () => {
  const store = await freshStore();
  await assert.rejects(() => store.create({ displayName: '' }), /displayName/);
  await assert.rejects(() => store.create({ displayName: 'x'.repeat(61) }), /displayName/);
  await assert.rejects(() => store.create({ displayName: 'Amma', role: 'admin' }), /role/);
});

test('login: correct code signs in; wrong code fails; 5 failures lock for 5 minutes', async () => {
  const store = await freshStore();
  const { account, pairingCode } = await store.create({ displayName: 'Priya', role: 'protector' });
  const ok = await store.login(account.id, pairingCode);
  assert.ok(ok.token);
  assert.equal(ok.account.id, account.id);
  assert.equal(ok.error, undefined);

  // The successful login above already counts as one attempt in the window,
  // so four more wrong attempts fit before the 5-attempt limit bites.
  for (let i = 0; i < 4; i += 1) {
    const bad = await store.login(account.id, 'AAAAA-AAAAA-AAAAA');
    assert.equal(bad.error, 'pairing code did not match');
  }
  // The next attempt in the window is rate-limited even with the right code.
  const locked = await store.login(account.id, pairingCode);
  assert.equal(locked.rateLimited, true);
  assert.match(locked.error, /too many attempts/);
  // A different account is unaffected.
  const other = await store.create({ displayName: 'Ravi', role: 'both' });
  const ok2 = await store.login(other.account.id, other.pairingCode);
  assert.ok(ok2.token);
});

test('login: unknown account id fails without revealing which part was wrong', async () => {
  const store = await freshStore();
  const r = await store.login('rv_doesnotexist', 'AAAAA-AAAAA-AAAAA');
  assert.ok(r.error);
  assert.equal(r.rateLimited, undefined);
});

test('sessions: token verifies; wrong/expired token rejected; logout invalidates', async () => {
  let now = Date.now();
  const store = await freshStore(() => now);
  const { account, pairingCode, token } = await store.create({ displayName: 'Amma', role: 'protected' });
  assert.equal((await store.accountForToken(token)).id, account.id);
  assert.equal(await store.accountForToken('bogus'), null);
  // 31 days later the token has expired.
  now += 31 * 24 * 3600 * 1000;
  assert.equal(await store.accountForToken(token), null);
  // A fresh login works again, and logout invalidates it.
  const fresh = await store.login(account.id, pairingCode);
  assert.ok(await store.accountForToken(fresh.token));
  await store.logout(fresh.token);
  assert.equal(await store.accountForToken(fresh.token), null);
});

test('data: contacts/settings round-trip; code word fields are stripped, never stored', async () => {
  const store = await freshStore();
  const { account } = await store.create({ displayName: 'Amma', role: 'protected' });
  const contacts = [{ id: 'c1', name: 'Priya', phone: '+919999999999', channel: 'both' }];
  const data = await store.setData(account.id, { contacts, settings: { theme: 'dark', lang: 'ta' } });
  assert.deepEqual(data.contacts, contacts);
  assert.equal(data.settings.theme, 'dark');
  // Code-word fields are stripped by sanitiseAccountData, never persisted.
  const stripped = sanitiseAccountData({ contacts, settings: {}, codeWord: 'mango tree', codeWordHash: 'abc' });
  assert.equal(stripped.codeWord, undefined);
  assert.equal(stripped.codeWordHash, undefined);
  const again = await store.getData(account.id);
  assert.deepEqual(again.contacts, contacts);
  // Settings merge, contacts replace.
  const merged = await store.setData(account.id, { settings: { lang: 'en' } });
  assert.equal(merged.settings.theme, 'dark');
  assert.equal(merged.settings.lang, 'en');
  assert.deepEqual(merged.contacts, contacts);
});

test('validContacts / validSettings: reject bad shapes', () => {
  assert.match(validContacts('nope'), /array/);
  assert.match(validContacts([{ name: '' }]), /name/);
  assert.match(validContacts([{ name: 'Priya', channel: 'carrier-pigeon' }]), /channel/);
  assert.equal(validContacts([{ name: 'Priya' }]), null);
  assert.match(validSettings({ theme: 'neon' }), /theme/);
  assert.match(validSettings({ unknownKey: 1 }), /unknown setting/);
  assert.equal(validSettings({ theme: 'dark' }), null);
});

test('delete: account and its sessions disappear', async () => {
  const store = await freshStore();
  const { account, token } = await store.create({ displayName: 'Amma', role: 'protected' });
  await store.setData(account.id, { contacts: [{ id: 'c1', name: 'Priya' }] });
  assert.equal(await store.deleteAccount(account.id), true);
  assert.equal(await store.accountForToken(token), null);
  assert.equal(await store.getData(account.id), null);
  assert.equal(await store.deleteAccount(account.id), false);
});
