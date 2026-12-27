// Vercel Blob-backed persistent JSON documents — zero dependencies.
//
// Why this exists: on Vercel serverless the local filesystem is read-only
// except /tmp, which is wiped between invocations, so the file-backed
// stores (accounts, alerts, push subscriptions, SOS log, history) were
// silently falling back to per-instance memory — data vanished whenever
// Vercel recycled the function. This module stores each collection as one
// JSON document in a real Vercel Blob store, so data survives restarts.
//
// Protocol: the public Vercel Blob REST API, as implemented by the
// @vercel/blob SDK (v2.x, BLOB_API_VERSION 13):
//   PUT  https://vercel.com/api/blob/?pathname=<name>   (body = bytes)
//   GET  https://vercel.com/api/blob/?prefix=<prefix>   (list, JSON)
//   POST https://vercel.com/api/blob/delete { urls: [...] }
//   GET  <blob url> with Authorization: Bearer <token> (private reads)
// Every API call carries: x-api-version: 13, x-vercel-blob-store-id,
// Authorization: Bearer <token>, x-api-blob-request-id.
// Put headers: x-vercel-blob-access, x-add-random-suffix: 0 (stable
// document pathnames — no random suffix), x-allow-overwrite: 1,
// x-content-type: application/json.
//
// Auth, in order:
//   1. BLOB_READ_WRITE_TOKEN (long-lived token for this one store).
//   2. OIDC: VERCEL_OIDC_TOKEN + BLOB_STORE_ID (no secret; Vercel
//      rotates the token). Works only once the store is connected to the
//      project in the Vercel dashboard (Storage -> store -> Projects).
// Without either, blobConfigFromEnv() returns null and the stores fall
// back to their existing file/memory behaviour — and /api/session says so.
//
// Concurrency note: each collection is one JSON document, updated
// read-modify-write. Writes are serialised per process with a mutex, but
// two concurrent function instances can still race and the last writer
// wins. That is acceptable for a family-scale pilot (a handful of writes
// a day); a row-per-record store is the production step. Nothing here
// invents durability it does not have.
export const BLOB_API_URL = 'https://vercel.com/api/blob';
export const BLOB_API_VERSION = '13';
export const BLOB_PREFIX = 'rakshavaani/';

/** Read the Blob configuration from the environment. Returns null when
 *  no Blob auth is configured at all. `storeId` alone (no token) is still
 *  reported so /api/session can tell the operator the store exists but
 *  is not connected yet. */
export function blobConfigFromEnv(env = process.env) {
  const readWriteToken = typeof env.BLOB_READ_WRITE_TOKEN === 'string'
    && env.BLOB_READ_WRITE_TOKEN.trim() ? env.BLOB_READ_WRITE_TOKEN.trim() : null;
  const oidcToken = typeof env.VERCEL_OIDC_TOKEN === 'string'
    && env.VERCEL_OIDC_TOKEN.trim() ? env.VERCEL_OIDC_TOKEN.trim() : null;
  // The Blob API wants the store id WITHOUT the `store_` prefix (the
  // @vercel/blob SDK's normalizeStoreId strips it). BLOB_STORE_ID is
  // normally the full `store_…` id, so normalise it the same way.
  const normalise = (id) => id.startsWith('store_') ? id.slice('store_'.length) : id;
  const storeId = typeof env.BLOB_STORE_ID === 'string'
    && env.BLOB_STORE_ID.trim() ? normalise(env.BLOB_STORE_ID.trim()) : null;
  // The store id is also encoded in a read-write token, whose shape is
  // `vercel_blob_rw_<storeId>_<secret>` (no underscores inside the id —
  // same split the @vercel/blob SDK uses).
  const tokenStoreId = readWriteToken ? readWriteToken.split('_')[3] ?? null : null;
  const resolvedStoreId = storeId ?? (tokenStoreId || null);
  if (readWriteToken && resolvedStoreId) {
    return { kind: 'read-write', token: readWriteToken, storeId: resolvedStoreId, configured: true };
  }
  if (oidcToken && resolvedStoreId) {
    return { kind: 'oidc', token: oidcToken, storeId: resolvedStoreId, configured: true };
  }
  if (resolvedStoreId) return { kind: 'unconnected', token: null, storeId: resolvedStoreId, configured: false };
  return null;
}

/** Minimal Blob REST client (fetch-injectable for tests). */
export class BlobClient {
  constructor(config, { fetchImpl = fetch, apiUrl = BLOB_API_URL } = {}) {
    this.config = config;
    this.fetchImpl = fetchImpl;
    this.apiUrl = apiUrl;
  }

  #headers(extra = {}) {
    return {
      'x-api-version': BLOB_API_VERSION,
      'x-vercel-blob-store-id': this.config.storeId,
      'x-api-blob-request-id': `${this.config.storeId}:${Date.now()}:${Math.random().toString(16).slice(2)}`,
      authorization: `Bearer ${this.config.token}`,
      ...extra,
    };
  }

  async #api(path, init) {
    const res = await this.fetchImpl(`${this.apiUrl}${path}`, {
      ...init, headers: this.#headers(init?.headers),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      const err = new Error(`Blob API ${res.status}: ${detail.slice(0, 200) || res.statusText}`);
      err.status = res.status;
      throw err;
    }
    return res;
  }

  /** Upload (or overwrite) one document. Returns the put result. */
  async put(pathname, body, { contentType = 'application/json', access = 'private' } = {}) {
    const params = new URLSearchParams({ pathname });
    const res = await this.#api(`/?${params.toString()}`, {
      method: 'PUT',
      headers: {
        'x-vercel-blob-access': access,
        'x-add-random-suffix': '0',
        'x-allow-overwrite': '1',
        'x-content-type': contentType,
        'content-type': contentType,
      },
      body,
    });
    return res.json();
  }

  /** List blobs under a prefix. Returns { blobs: [{ url, pathname, size, uploadedAt }], cursor, hasMore }. */
  async list(prefix, { limit = 100, cursor } = {}) {
    const params = new URLSearchParams({ prefix, limit: String(limit) });
    if (cursor) params.set('cursor', cursor);
    const res = await this.#api(`/?${params.toString()}`, { method: 'GET' });
    return res.json();
  }

  /** Delete blobs by URL. */
  async del(urls) {
    await this.#api('/delete', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ urls }),
    });
    return true;
  }

  /** Read one blob's bytes from its URL (private stores need the token). */
  async getUrl(url) {
    const res = await this.fetchImpl(url, {
      headers: { authorization: `Bearer ${this.config.token}` },
    });
    if (!res.ok) {
      const err = new Error(`Blob read ${res.status}: ${url}`);
      err.status = res.status;
      throw err;
    }
    return res.text();
  }
}

/**
 * One JSON document per collection name, stored as
 * `<prefix><name>.json` in the Blob store. `load` returns null when the
 * document does not exist yet. All writes are serialised per instance.
 */
export class BlobDocBackend {
  constructor(client, { prefix = BLOB_PREFIX } = {}) {
    this.client = client;
    this.prefix = prefix;
    this.storage = 'blob';
    this._queue = Promise.resolve();
    this._urls = new Map(); // pathname -> blob url (from put/list)
  }

  _pathname(name) { return `${this.prefix}${name}.json`; }

  async _findUrl(pathname) {
    if (this._urls.has(pathname)) return this._urls.get(pathname);
    const { blobs } = await this.client.list(pathname, { limit: 1 });
    const hit = (blobs ?? []).find((b) => b.pathname === pathname);
    if (!hit) return null;
    this._urls.set(pathname, hit.url);
    return hit.url;
  }

  async load(name) {
    const pathname = this._pathname(name);
    const url = await this._findUrl(pathname);
    if (!url) return null;
    const raw = await this.client.getUrl(url);
    try { return JSON.parse(raw); } catch { return null; }
  }

  async save(name, value) {
    const run = this._queue.then(async () => {
      const pathname = this._pathname(name);
      const result = await this.client.put(pathname, JSON.stringify(value));
      if (result?.url) this._urls.set(pathname, result.url);
      return true;
    });
    // Keep the queue alive even if this write fails.
    this._queue = run.catch(() => {});
    return run;
  }

  async remove(name) {
    const pathname = this._pathname(name);
    const url = await this._findUrl(pathname);
    if (!url) return false;
    await this.client.del([url]);
    this._urls.delete(pathname);
    return true;
  }
}

/** Build a BlobDocBackend from the environment, or null when Blob is
 *  not configured (stores then use their file/memory fallback). */
export function blobBackendFromEnv(env = process.env, { fetchImpl = fetch } = {}) {
  const config = blobConfigFromEnv(env);
  if (!config || !config.configured) return null;
  return new BlobDocBackend(new BlobClient(config, { fetchImpl }));
}
