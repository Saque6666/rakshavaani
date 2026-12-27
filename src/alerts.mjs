// Real family-alert delivery log + channel pipeline (Round 3, improvement 1).
// Replaces the old practice simulation: when a check finds risk patterns and
// the protected person consented, an alert is actually delivered — Web Push to
// the protector's subscribed devices, and/or an SMS-provider webhook when one
// is configured — and every attempt is recorded with a delivery status the
// family can see in-app (queued → sent → delivered → acknowledged / failed).
//
// Privacy, same as the old mock: alerts carry verdict + score + pattern
// categories + time only. Message text, OTPs, phone/account numbers are
// never stored. The code word is never involved.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { redactSensitive } from './privacy.mjs';
import { buildProtectorAlert } from './forward-check.mjs';
import { sendPush, vapidKeysFromEnv } from './push.mjs';

export const ALERT_STATUSES = ['queued', 'sent', 'delivered', 'failed', 'acknowledged'];

/** Verdict-only text for an SMS / push body. No message text, ever. */
export function alertText({ analysis, protectedLabel = 'your family member' }) {
  const patterns = analysis.categories.length ? analysis.categories.join(', ') : 'none';
  return redactSensitive(
    `RakshaVaani alert: ${protectedLabel} just checked a forwarded message. `
    + `Verdict: ${analysis.verdictLabel} (${analysis.score}/100, ${analysis.level}). `
    + `Patterns: ${patterns}. Please call them now and ask them to pause before paying `
    + `or sharing any OTP/PIN. If money already left, call 1930 immediately.`);
}

/** File-backed alert log with an in-memory fallback (ephemeral hosts).
 *  Pass { backend } (a BlobDocBackend) to persist in Vercel Blob instead:
 *  the collection is stored as one JSON document ('alerts') and
 *  `storage` reports 'blob'. A backend failure falls back to memory
 *  rather than failing the alert. */
export class AlertStore {
  constructor(file, { now = () => new Date(), backend = null } = {}) {
    this.file = file;
    this.now = now;
    this.backend = backend;
    this.memory = [];
    this.storage = backend ? 'blob' : 'file';
  }

  async #readAll() {
    if (this.backend) {
      try { return (await this.backend.load('alerts')) ?? []; }
      catch { this.storage = 'memory'; return this.memory; }
    }
    try {
      const raw = await readFile(this.file, 'utf8');
      return JSON.parse(raw || '[]');
    } catch (err) {
      if (err.code === 'ENOENT') return [];
      throw err;
    }
  }

  async #writeAll(records) {
    if (this.backend) {
      try { await this.backend.save('alerts', records); this.storage = 'blob'; return; }
      catch { this.memory = records; this.storage = 'memory'; return; }
    }
    try {
      await mkdir(dirname(this.file), { recursive: true });
      await writeFile(this.file, JSON.stringify(records, null, 2), { encoding: 'utf8', mode: 0o600 });
      this.storage = 'file';
    } catch {
      // Ephemeral/read-only deployment: keep the log in memory for this
      // process and say so honestly instead of failing the alert.
      this.memory = records;
      this.storage = 'memory';
    }
  }

  async #load() {
    if (this.storage === 'memory') return this.memory;
    try { return await this.#readAll(); } catch { return this.memory; }
  }

  async create({ kind = 'family-alert', analysis, protectedLabel, protectorLabel, accountId = null }) {
    const record = {
      id: randomUUID(),
      kind,
      ts: this.now().toISOString(),
      accountId,
      protectedLabel: redactSensitive(protectedLabel ?? 'your family member'),
      protectorLabel: redactSensitive(protectorLabel ?? 'Protector'),
      verdict: analysis.verdict,
      verdictLabel: analysis.verdictLabel,
      score: analysis.score,
      level: analysis.level,
      categories: (analysis.categories ?? []).map((c) => redactSensitive(c)),
      status: 'queued',
      attempts: [],
      receivedAt: null,
      acknowledgedAt: null,
      ackAction: null,
    };
    const all = await this.#load();
    all.push(record);
    await this.#writeAll(all);
    return record;
  }

  async get(id) {
    return (await this.#load()).find((r) => r.id === id) ?? null;
  }

  async update(id, patch) {
    const all = await this.#load();
    const rec = all.find((r) => r.id === id);
    if (!rec) return null;
    Object.assign(rec, patch);
    await this.#writeAll(all);
    return rec;
  }

  async addAttempt(id, attempt) {
    const rec = await this.get(id);
    if (!rec) return null;
    rec.attempts.push({ at: this.now().toISOString(), ...attempt });
    // A successful channel moves the alert to sent, even if an earlier
    // channel failed — the family only cares that it got through somewhere.
    if (attempt.status === 'sent' && (rec.status === 'queued' || rec.status === 'failed')) rec.status = 'sent';
    if (attempt.status === 'failed' && rec.attempts.every((a) => a.status !== 'sent')) rec.status = 'failed';
    return this.update(id, { attempts: rec.attempts, status: rec.status });
  }

  async markReceived(id, via) {
    const rec = await this.get(id);
    if (!rec) return null;
    if (rec.status === 'acknowledged') return rec;
    return this.update(id, { status: 'delivered', receivedAt: this.now().toISOString(), receivedVia: via ?? null });
  }

  async acknowledge(id, action) {
    const rec = await this.get(id);
    if (!rec) return null;
    return this.update(id, { status: 'acknowledged', acknowledgedAt: this.now().toISOString(), ackAction: action ?? null });
  }

  async list(limit = 50, accountId = undefined) {
    const all = await this.#load();
    const scoped = accountId === undefined ? all : all.filter((r) => r.accountId === accountId);
    return scoped.slice(-Math.max(0, limit)).reverse();
  }
}

/** Push-subscription store (file + in-memory fallback, same pattern).
 *  Pass { backend } for Vercel Blob persistence ('push-subscriptions'). */
export class SubscriptionStore {
  constructor(file, { backend = null } = {}) {
    this.file = file;
    this.backend = backend;
    this.memory = [];
    this.storage = backend ? 'blob' : 'file';
  }

  async #load() {
    if (this.storage === 'memory') return this.memory;
    if (this.backend) {
      try { return (await this.backend.load('push-subscriptions')) ?? []; }
      catch { this.storage = 'memory'; return this.memory; }
    }
    try {
      const raw = await readFile(this.file, 'utf8');
      return JSON.parse(raw || '[]');
    } catch (err) {
      if (err.code === 'ENOENT') return [];
      return this.memory;
    }
  }

  async #save(list) {
    if (this.backend) {
      try { await this.backend.save('push-subscriptions', list); this.storage = 'blob'; return; }
      catch { this.memory = list; this.storage = 'memory'; return; }
    }
    try {
      await mkdir(dirname(this.file), { recursive: true });
      await writeFile(this.file, JSON.stringify(list, null, 2), { encoding: 'utf8', mode: 0o600 });
      this.storage = 'file';
    } catch {
      this.memory = list;
      this.storage = 'memory';
    }
  }

  async add(subscription, accountId = null) {
    const list = (await this.#load()).filter((s) => s.endpoint !== subscription.endpoint);
    list.push({ ...subscription, accountId, createdAt: new Date().toISOString() });
    await this.#save(list);
    return list.length;
  }

  async remove(endpoint) {
    const list = (await this.#load()).filter((s) => s.endpoint !== endpoint);
    await this.#save(list);
    return list.length;
  }

  async list(accountId = undefined) {
    const all = await this.#load();
    return accountId === undefined ? all : all.filter((s) => s.accountId === accountId || s.accountId === null);
  }
}

/** Optional SMS-provider webhook (generic JSON POST). Unconfigured = honest no-op. */
export async function sendSmsWebhook(url, { to, text }, fetchImpl = fetch) {
  if (!url) return { channel: 'sms-webhook', status: 'not_configured', detail: 'No SMS provider is configured on this deployment. Use “Send SMS from my phone” instead.' };
  try {
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ to, text }),
    });
    return { channel: 'sms-webhook', status: res.ok ? 'sent' : 'failed',
      detail: res.ok ? `SMS provider accepted the message (${res.status})` : `SMS provider replied ${res.status}` };
  } catch (err) {
    return { channel: 'sms-webhook', status: 'failed', detail: `SMS provider unreachable: ${err.message}` };
  }
}

/**
 * Deliver one alert record through the enabled channels.
 * `deps` is injectable for tests: { pushSender, vapid, smsWebhookUrl, fetchImpl }.
 * Returns the updated record.
 */
export async function deliverAlert(store, record, { analysis, subscriptions = [], pushSender = sendPush,
  vapid = vapidKeysFromEnv(), smsWebhookUrl = process.env.RAKSHAVAANI_SMS_WEBHOOK_URL || null,
  smsTo = null, fetchImpl = fetch } = {}) {
  const text = alertText({ analysis, protectedLabel: record.protectedLabel });
  const payload = { title: 'RakshaVaani family alert', body: text, alertId: record.id, url: '/family' };

  let anySent = false;
  for (const sub of subscriptions) {
    const r = await pushSender(sub, payload, vapid, fetchImpl);
    await store.addAttempt(record.id, { channel: 'push', status: r.ok ? 'sent' : 'failed', detail: r.detail });
    if (r.ok) anySent = true;
  }
  if (subscriptions.length === 0) {
    await store.addAttempt(record.id, { channel: 'push', status: 'not_configured',
      detail: 'No protector device has push enabled yet. Enable push on the Family page.' });
  }
  if (smsTo) {
    const r = await sendSmsWebhook(smsWebhookUrl, { to: smsTo, text }, fetchImpl);
    await store.addAttempt(record.id, { channel: r.channel, status: r.status, detail: r.detail });
    if (r.status === 'sent') anySent = true;
  }
  const updated = await store.get(record.id);
  if (!anySent && updated && updated.status === 'queued') {
    // Nothing could be sent yet — keep it queued (visible in-app) rather
    // than pretending it went out. The in-app + SMS-from-phone paths below
    // are the fallback the family can still use right now.
    await store.update(record.id, { status: 'queued' });
  }
  return store.get(record.id);
}

/** Build the protector alert text object (kept for the practice flow). */
export { buildProtectorAlert };
