// Offline / low-signal SOS (Round 3, improvement 3).
// A protected person can raise an SOS with their last-known location even
// with no signal: the SOS is queued on the device and auto-sent the moment
// connectivity returns. No message text is ever stored — only location,
// time and a reference to the last check verdict.
//
// Pure logic here (testable without a browser); the browser queue lives in
// public/assets/sos.js and the server endpoint in src/server.mjs.
import { randomUUID } from 'node:crypto';
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

/** Server-side SOS log (JSONL, metadata only — location + time, no message text).
 *  Pass { backend } for Vercel Blob persistence ('sos' JSON array doc). */
export class SosLog {
  constructor(file, { backend = null } = {}) {
    this.file = file;
    this.backend = backend;
    this.memory = [];
    this.storage = backend ? 'blob' : 'file';
  }

  async append(record) {
    if (this.backend) {
      try {
        const all = (await this.backend.load('sos')) ?? [];
        all.push(record);
        await this.backend.save('sos', all);
        this.storage = 'blob';
      } catch {
        this.memory.push(record);
        this.storage = 'memory';
      }
      return record;
    }
    try {
      await mkdir(dirname(this.file), { recursive: true });
      await appendFile(this.file, JSON.stringify(record) + '\n', { encoding: 'utf8', mode: 0o600 });
      this.storage = 'file';
    } catch {
      this.memory.push(record);
      this.storage = 'memory';
    }
    return record;
  }

  async list(limit = 50) {
    let all = this.memory;
    if (this.backend) {
      try { all = (await this.backend.load('sos')) ?? []; }
      catch { this.storage = 'memory'; all = this.memory; }
    } else {
      try {
        const raw = await readFile(this.file, 'utf8');
        all = raw.split('\n').filter(Boolean).map((l) => JSON.parse(l));
      } catch (err) {
        if (err.code !== 'ENOENT') all = this.memory;
      }
    }
    return all.slice(-Math.max(0, limit)).reverse();
  }
}

/** Location accuracy band from the Geolocation API's accuracy (metres). */
export function classifyAccuracy(accuracy) {
  if (accuracy === null || accuracy === undefined || !Number.isFinite(accuracy) || accuracy < 0) return 'unknown';
  if (accuracy <= 50) return 'high';
  if (accuracy <= 150) return 'medium';
  return 'low';
}

export function accuracyLabel(band) {
  return { high: 'High accuracy', medium: 'Medium accuracy', low: 'Low accuracy', unknown: 'Location unknown' }[band]
    ?? 'Location unknown';
}

export function validLocation(loc) {
  if (!loc || typeof loc !== 'object') return 'location is required';
  const { latitude, longitude, accuracy } = loc;
  if (typeof latitude !== 'number' || latitude < -90 || latitude > 90) return 'latitude must be between -90 and 90';
  if (typeof longitude !== 'number' || longitude < -180 || longitude > 180) return 'longitude must be between -180 and 180';
  if (accuracy !== undefined && accuracy !== null
    && (typeof accuracy !== 'number' || accuracy < 0 || accuracy > 100000)) return 'accuracy must be 0–100000 metres';
  return null;
}

/** Build one SOS record (metadata only). `at` is injectable for tests. */
export function makeSos({ location, verdictRef = null, protectedLabel = null, at = new Date() } = {}) {
  const bad = validLocation(location);
  if (bad) throw new Error(bad);
  const accuracyBand = classifyAccuracy(location.accuracy ?? null);
  return {
    id: randomUUID(),
    ts: (at instanceof Date ? at : new Date(at)).toISOString(),
    location: {
      latitude: location.latitude,
      longitude: location.longitude,
      accuracy: location.accuracy ?? null,
      accuracyBand,
      // Last-known fix: if the fix is older than 10 minutes, say so.
      fixAt: location.fixAt ?? null,
    },
    verdictRef,
    protectedLabel: protectedLabel ? String(protectedLabel).slice(0, 60) : null,
    status: 'queued',
    attempts: 0,
    sentAt: null,
  };
}

/** Client-side outbox: plain array, serialisable to localStorage. */
export function enqueueSos(queue, record) {
  if (!queue.some((q) => q.id === record.id)) queue.push(record);
  return queue;
}

/**
 * Flush a queued outbox through `sendOne(record)` (returns truthy on success).
 * Returns the records still queued afterwards. Never throws on a single
 * failure — a failed SOS stays queued for the next reconnect.
 */
export async function flushSosQueue(queue, sendOne) {
  const remaining = [];
  for (const record of queue) {
    let ok = false;
    try { ok = Boolean(await sendOne(record)); } catch { ok = false; }
    if (ok) record.status = 'sent';
    else { record.attempts = (record.attempts || 0) + 1; remaining.push(record); }
  }
  return remaining;
}
