// Vercel Blob persistence: config parsing, REST client wire format, and
// store round-trips through a fake Blob API. No network, no real store.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BlobClient, BlobDocBackend, blobBackendFromEnv, blobConfigFromEnv } from '../src/blob-store.mjs';
import { AlertStore } from '../src/alerts.mjs';
import { AccountStore } from '../src/accounts.mjs';
import { HistoryLog } from '../src/history.mjs';
import { SosLog, makeSos } from '../src/sos.mjs';

/** In-memory fake of the Vercel Blob REST API (api version 13). */
export function makeFakeBlobFetch() {
  const docs = new Map(); // pathname -> { url, body }
  const calls = [];
  const fetchImpl = async (input, init = {}) => {
    const url = String(input);
    calls.push({ url, method: init.method ?? 'GET', headers: init.headers ?? {} });
    const u = new URL(url);
    if (u.origin === 'https://vercel.com' && u.pathname.startsWith('/api/blob')) {
      if ((init.method ?? 'GET') === 'PUT') {
        const pathname = u.searchParams.get('pathname');
        const body = typeof init.body === 'string' ? init.body : '';
        const blobUrl = `https://storeTest123.private.blob.vercel-storage.com/${pathname}`;
        docs.set(pathname, { url: blobUrl, body });
        return new Response(JSON.stringify({ url: blobUrl, pathname }), { status: 200 });
      }
      if ((init.method ?? 'GET') === 'GET' && u.searchParams.has('prefix')) {
        const prefix = u.searchParams.get('prefix');
        const blobs = [...docs.entries()]
          .filter(([p]) => p.startsWith(prefix))
          .map(([pathname, d]) => ({ url: d.url, pathname, size: d.body.length, uploadedAt: new Date().toISOString() }));
        return new Response(JSON.stringify({ blobs, hasMore: false }), { status: 200 });
      }
      if ((init.method ?? 'GET') === 'POST' && u.pathname.endsWith('/delete')) {
        const { urls } = JSON.parse(init.body);
        for (const [p, d] of [...docs.entries()]) if (urls.includes(d.url)) docs.delete(p);
        return new Response(JSON.stringify({}), { status: 200 });
      }
    }
    if (u.hostname.endsWith('blob.vercel-storage.com')) {
      const pathname = decodeURIComponent(u.pathname.slice(1));
      const doc = docs.get(pathname);
      if (!doc) return new Response('not found', { status: 404 });
      if (!init.headers?.authorization?.startsWith('Bearer ')) {
        return new Response('unauthorized', { status: 401 });
      }
      return new Response(doc.body, { status: 200 });
    }
    return new Response('not found', { status: 404 });
  };
  return { fetchImpl, calls, docs };
}

const RW_TOKEN = 'vercel_blob_rw_storeTest123_abcdefghij1234567890';

test('blobConfigFromEnv: read-write token wins and yields its store id', () => {
  const c = blobConfigFromEnv({ BLOB_READ_WRITE_TOKEN: RW_TOKEN });
  assert.equal(c.kind, 'read-write');
  assert.equal(c.storeId, 'storeTest123');
  assert.equal(c.configured, true);
});

test('blobConfigFromEnv: OIDC path needs token + store id', () => {
  assert.equal(blobConfigFromEnv({ VERCEL_OIDC_TOKEN: 'oidc-1', BLOB_STORE_ID: 'storeX' }).kind, 'oidc');
  assert.equal(blobConfigFromEnv({ VERCEL_OIDC_TOKEN: 'oidc-1' }), null);
  assert.equal(blobConfigFromEnv({}), null);
});

test('blobConfigFromEnv: store id alone is unconnected, not configured', () => {
  const c = blobConfigFromEnv({ BLOB_STORE_ID: 'storeX' });
  assert.equal(c.kind, 'unconnected');
  assert.equal(c.configured, false);
  assert.equal(blobBackendFromEnv({ BLOB_STORE_ID: 'storeX' }), null);
});

test('BlobClient put sends the SDK wire format (version 13, store id, no random suffix)', async () => {
  const { fetchImpl, calls } = makeFakeBlobFetch();
  const client = new BlobClient({ kind: 'read-write', token: RW_TOKEN, storeId: 'storeTest123' }, { fetchImpl });
  const result = await client.put('rakshavaani/alerts.json', '{"a":1}');
  assert.match(result.url, /alerts\.json$/);
  const put = calls.find((c) => c.method === 'PUT');
  assert.equal(put.headers['x-api-version'], '13');
  assert.equal(put.headers['x-vercel-blob-store-id'], 'storeTest123');
  assert.equal(put.headers['x-add-random-suffix'], '0');
  assert.equal(put.headers['x-allow-overwrite'], '1');
  assert.match(put.headers.authorization, /^Bearer vercel_blob_rw_/);
});

test('BlobDocBackend: save/load/remove round-trip; missing doc loads null', async () => {
  const { fetchImpl } = makeFakeBlobFetch();
  const backend = blobBackendFromEnv({ BLOB_READ_WRITE_TOKEN: RW_TOKEN }, { fetchImpl });
  assert.ok(backend);
  assert.equal(backend.storage, 'blob');
  assert.equal(await backend.load('alerts'), null);
  await backend.save('alerts', [{ id: 'a1' }]);
  assert.deepEqual(await backend.load('alerts'), [{ id: 'a1' }]);
  await backend.save('alerts', [{ id: 'a1' }, { id: 'a2' }]);
  assert.equal((await backend.load('alerts')).length, 2);
  assert.equal(await backend.remove('alerts'), true);
  assert.equal(await backend.load('alerts'), null);
});

test('AlertStore over Blob: records survive a fresh store instance (real persistence shape)', async () => {
  const { fetchImpl } = makeFakeBlobFetch();
  const backend = blobBackendFromEnv({ BLOB_READ_WRITE_TOKEN: RW_TOKEN }, { fetchImpl });
  const first = new AlertStore('/nonexistent/alerts.json', { backend });
  assert.equal(first.storage, 'blob');
  const rec = await first.create({ kind: 'family-alert',
    analysis: { verdict: 'risk_patterns_detected', verdictLabel: 'Risk patterns detected', score: 88, level: 'high', categories: ['credential_request'] } });
  const second = new AlertStore('/nonexistent/alerts.json', { backend });
  const found = await second.get(rec.id);
  assert.ok(found, 'alert must be readable from a new instance');
  assert.equal(found.status, 'queued');
  assert.equal(second.storage, 'blob');
});

test('AccountStore over Blob: create on one instance, login on another', async () => {
  const { fetchImpl } = makeFakeBlobFetch();
  const backend = blobBackendFromEnv({ BLOB_READ_WRITE_TOKEN: RW_TOKEN }, { fetchImpl });
  const first = new AccountStore('/nonexistent/accounts.json', { backend });
  const created = await first.create({ displayName: 'Amma', role: 'protected' });
  const second = new AccountStore('/nonexistent/accounts.json', { backend });
  const login = await second.login(created.account.id, created.pairingCode);
  assert.ok(login.token, 'pairing-code login must work across instances');
  assert.equal(login.account.id, created.account.id);
  await second.setData(created.account.id, { contacts: [{ name: 'Priya', phone: '+911234567890', channel: 'push' }] });
  const third = new AccountStore('/nonexistent/accounts.json', { backend });
  assert.equal((await third.getData(created.account.id)).contacts[0].name, 'Priya');
});

test('HistoryLog and SosLog over Blob: entries persist across instances', async () => {
  const { fetchImpl } = makeFakeBlobFetch();
  const backend = blobBackendFromEnv({ BLOB_READ_WRITE_TOKEN: RW_TOKEN }, { fetchImpl });
  const h1 = new HistoryLog('/nonexistent/history.jsonl', { backend });
  await h1.append({ score: 88, level: 'high', verdict: 'risk_patterns_detected', categories: ['credential_request'], language: { primary: 'en' } }, 'never stored');
  const h2 = new HistoryLog('/nonexistent/history.jsonl', { backend });
  const entries = await h2.list();
  assert.equal(entries.length, 1);
  assert.equal(entries[0].preview, null, 'no plaintext preview in Blob either');

  const s1 = new SosLog('/nonexistent/sos.jsonl', { backend });
  await s1.append(makeSos({ location: { latitude: 12.9, longitude: 77.6, accuracy: 20 } }));
  const s2 = new SosLog('/nonexistent/sos.jsonl', { backend });
  assert.equal((await s2.list()).length, 1);
});

test('stores fall back to memory (and say so) when the Blob backend fails', async () => {
  const failingFetch = async () => { throw new Error('network down'); };
  const backend = blobBackendFromEnv({ BLOB_READ_WRITE_TOKEN: RW_TOKEN }, { fetchImpl: failingFetch });
  const store = new AlertStore('/nonexistent/alerts.json', { backend });
  const rec = await store.create({ kind: 'family-alert',
    analysis: { verdict: 'risk_patterns_detected', verdictLabel: 'Risk patterns detected', score: 80, level: 'high', categories: [] } });
  assert.equal(store.storage, 'memory');
  assert.ok(await store.get(rec.id), 'alert still recorded in memory');
});
