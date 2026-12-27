// Pilot accounts (Round 3, improvement 2) — real sign-in + persistent data.
// A family can create an account, sign in on a second device with the
// account ID + pairing code, and contacts, alert history and settings follow
// them. No home-grown passwords and no email provider: sign-in is a
// pairing code (scrypt-hashed, shown once at creation), per the plan in
// docs/AUTH-READY.md. This is a pilot-grade identity system — the code is
// the credential and must be kept secret; a managed provider (OIDC /
// phone-OTP) is the production step. The family code word is never part of
// account data: it stays on-device only, by design.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const LOGIN_ATTEMPT_WINDOW_MS = 5 * 60 * 1000;
const LOGIN_ATTEMPT_MAX = 5;

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export function makePairingCode(random = randomBytes) {
  const bytes = random(9);
  let code = '';
  for (let i = 0; i < 9; i++) code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return `${code.slice(0, 3)}-${code.slice(3, 6)}-${code.slice(6, 9)}`;
}

function hashCode(code, salt) {
  return scryptSync(code, salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex');
}

export function validContacts(contacts) {
  if (!Array.isArray(contacts)) return 'contacts must be an array';
  if (contacts.length > 20) return 'at most 20 contacts';
  for (const c of contacts) {
    if (!c || typeof c !== 'object') return 'each contact must be an object';
    if (typeof c.name !== 'string' || !c.name.trim() || c.name.length > 60) return 'each contact needs a name (max 60 chars)';
    if (c.phone !== undefined && (typeof c.phone !== 'string' || c.phone.length > 20)) return 'contact phone must be at most 20 chars';
    if (c.channel !== undefined && !['push', 'sms', 'both'].includes(c.channel)) return 'contact channel must be push, sms or both';
  }
  return null;
}

const SETTING_KEYS = ['theme', 'lang', 'notifyChecks', 'largeText'];
export function validSettings(settings) {
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) return 'settings must be an object';
  for (const k of Object.keys(settings)) {
    if (!SETTING_KEYS.includes(k)) return `unknown setting: ${k}`;
  }
  if (settings.theme !== undefined && !['system', 'light', 'dark'].includes(settings.theme)) return 'theme must be system, light or dark';
  if (settings.lang !== undefined && !['en', 'ta', 'hi', 'tanglish', 'hinglish'].includes(settings.lang)) return 'unknown language';
  if (settings.notifyChecks !== undefined && typeof settings.notifyChecks !== 'boolean') return 'notifyChecks must be a boolean';
  if (settings.largeText !== undefined && typeof settings.largeText !== 'boolean') return 'largeText must be a boolean';
  return null;
}

/** Strip anything that must never be stored server-side (code word, hashes). */
export function sanitiseAccountData(data) {
  const out = { contacts: [], settings: {} };
  if (Array.isArray(data?.contacts)) {
    out.contacts = data.contacts.map((c) => ({
      id: String(c.id ?? '').slice(0, 40) || undefined,
      name: String(c.name ?? '').slice(0, 60),
      phone: c.phone === undefined ? undefined : String(c.phone).slice(0, 20),
      channel: ['push', 'sms', 'both'].includes(c.channel) ? c.channel : 'push',
    })).filter((c) => c.name);
  }
  if (data?.settings && typeof data.settings === 'object') {
    for (const k of SETTING_KEYS) if (data.settings[k] !== undefined) out.settings[k] = data.settings[k];
  }
  return out;
}

export class AccountStore {
  constructor(file, { now = () => Date.now(), backend = null } = {}) {
    this.file = file;
    this.now = now;
    this.backend = backend;
    this.memory = { accounts: {}, sessions: {} };
    this.storage = backend ? 'blob' : 'file';
    this.loginAttempts = new Map(); // accountId -> [timestamps]
  }

  async #load() {
    if (this.storage === 'memory') return this.memory;
    if (this.backend) {
      try {
        const data = await this.backend.load('accounts');
        return { accounts: data?.accounts ?? {}, sessions: data?.sessions ?? {} };
      } catch { this.storage = 'memory'; return this.memory; }
    }
    try {
      const raw = await readFile(this.file, 'utf8');
      const data = JSON.parse(raw || '{}');
      return { accounts: data.accounts ?? {}, sessions: data.sessions ?? {} };
    } catch (err) {
      if (err.code === 'ENOENT') return { accounts: {}, sessions: {} };
      return this.memory;
    }
  }

  async #save(data) {
    if (this.backend) {
      try { await this.backend.save('accounts', data); this.storage = 'blob'; return; }
      catch { this.memory = data; this.storage = 'memory'; return; }
    }
    try {
      await mkdir(dirname(this.file), { recursive: true });
      await writeFile(this.file, JSON.stringify(data, null, 2), { encoding: 'utf8', mode: 0o600 });
      this.storage = 'file';
    } catch {
      this.memory = data;
      this.storage = 'memory';
    }
  }

  /** Create an account. Returns { account, pairingCode, token } — the code is shown once. */
  async create({ displayName, role = 'protected' } = {}) {
    if (typeof displayName !== 'string' || !displayName.trim() || displayName.length > 60) {
      throw new Error('displayName is required (max 60 chars)');
    }
    if (!['protected', 'protector', 'both'].includes(role)) throw new Error('role must be protected, protector or both');
    const data = await this.#load();
    const id = `rv_${randomBytes(6).toString('hex')}`;
    const pairingCode = makePairingCode();
    const salt = randomBytes(16).toString('hex');
    const account = {
      id, displayName: displayName.trim(), role,
      createdAt: new Date(this.now()).toISOString(),
      codeSalt: salt, codeHash: hashCode(pairingCode, salt),
      data: { contacts: [], settings: {} },
    };
    data.accounts[id] = account;
    const token = this.#newSession(data, id);
    await this.#save(data);
    return { account: publicAccount(account), pairingCode, token };
  }

  #newSession(data, accountId) {
    const token = randomBytes(32).toString('hex');
    data.sessions[token] = { accountId, createdAt: new Date(this.now()).toISOString(),
      expiresAt: new Date(this.now() + SESSION_TTL_MS).toISOString() };
    return token;
  }

  #checkRateLimit(accountId) {
    const now = this.now();
    const attempts = (this.loginAttempts.get(accountId) ?? []).filter((t) => now - t < LOGIN_ATTEMPT_WINDOW_MS);
    if (attempts.length >= LOGIN_ATTEMPT_MAX) return false;
    attempts.push(now);
    this.loginAttempts.set(accountId, attempts);
    return true;
  }

  /** Sign in with account ID + pairing code. Returns { account, token } or { error }. */
  async login(accountId, pairingCode) {
    const data = await this.#load();
    const account = data.accounts[accountId];
    if (!account) return { error: 'account not found' };
    if (!this.#checkRateLimit(accountId)) return { error: 'too many attempts — wait 5 minutes', rateLimited: true };
    if (typeof pairingCode !== 'string') return { error: 'pairing code is required' };
    const presented = Buffer.from(hashCode(pairingCode.trim().toUpperCase(), account.codeSalt), 'hex');
    const expected = Buffer.from(account.codeHash, 'hex');
    if (presented.length !== expected.length || !timingSafeEqual(presented, expected)) {
      return { error: 'pairing code did not match' };
    }
    const token = this.#newSession(data, accountId);
    await this.#save(data);
    return { account: publicAccount(account), token };
  }

  async accountForToken(token) {
    if (!token) return null;
    const data = await this.#load();
    const session = data.sessions[token];
    if (!session) return null;
    if (Date.parse(session.expiresAt) <= this.now()) {
      delete data.sessions[token];
      await this.#save(data);
      return null;
    }
    const account = data.accounts[session.accountId];
    return account ? publicAccount(account) : null;
  }

  async logout(token) {
    if (!token) return;
    const data = await this.#load();
    delete data.sessions[token];
    await this.#save(data);
  }

  async getData(accountId) {
    const data = await this.#load();
    const account = data.accounts[accountId];
    if (!account) return null;
    return sanitiseAccountData(account.data);
  }

  async setData(accountId, patch) {
    const badContacts = patch.contacts !== undefined ? validContacts(patch.contacts) : null;
    if (badContacts) throw new Error(badContacts);
    const badSettings = patch.settings !== undefined ? validSettings(patch.settings) : null;
    if (badSettings) throw new Error(badSettings);
    const data = await this.#load();
    const account = data.accounts[accountId];
    if (!account) return null;
    const next = sanitiseAccountData({ contacts: patch.contacts ?? account.data.contacts,
      settings: { ...account.data.settings, ...(patch.settings ?? {}) } });
    account.data = next;
    await this.#save(data);
    return next;
  }

  async deleteAccount(accountId) {
    const data = await this.#load();
    if (!data.accounts[accountId]) return false;
    delete data.accounts[accountId];
    for (const [token, session] of Object.entries(data.sessions)) {
      if (session.accountId === accountId) delete data.sessions[token];
    }
    await this.#save(data);
    return true;
  }
}

export function publicAccount(account) {
  return { id: account.id, displayName: account.displayName, role: account.role,
    createdAt: account.createdAt };
}
