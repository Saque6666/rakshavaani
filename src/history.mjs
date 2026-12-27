// History log — P0 privacy posture (VALIDATION-REPORT §5):
//   * OFF by default: the server only appends when the user explicitly
//     opts in per check (`save: true`); the UI checkbox starts unchecked.
//   * NO plaintext preview: stored fields are metadata only (time, score,
//     level, categories, language). Message text is never written, so an
//     OTP / phone / account number in a forwarded message cannot leak
//     into this file. redactSensitive() is applied to every stored string
//     as defence-in-depth.
//   * EXPIRY: entries carry expiresAt (default 30 days) and are pruned on
//     append/list. DELETE /api/history wipes the file.
//   * File is created owner-only (0600) where the OS supports it.
import { appendFile, readFile, writeFile, mkdir, chmod } from 'node:fs/promises';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { redactSensitive } from './privacy.mjs';

export const HISTORY_TTL_DAYS = 30;

export class HistoryLog {
  constructor(file, { ttlDays = HISTORY_TTL_DAYS, now = () => new Date(), backend = null } = {}) {
    this.file = file;
    this.ttlMs = ttlDays * 24 * 60 * 60 * 1000;
    this.now = now;
    // Blob mode stores the same entries as one JSON array document
    // ('history') instead of JSONL; the metadata-only + expiry rules are
    // unchanged. A backend failure falls back to memory, never to losing
    // the caller's explicit save.
    this.backend = backend;
    this.memory = [];
    this.storage = backend ? 'blob' : 'file';
  }

  #isLive(entry, nowMs) {
    const exp = Date.parse(entry?.expiresAt ?? '');
    if (Number.isFinite(exp)) return exp > nowMs;
    const ts = Date.parse(entry?.ts ?? ''); // legacy entries: expire by age
    return Number.isFinite(ts) ? ts + this.ttlMs > nowMs : false;
  }

  async #readAll() {
    if (this.backend) {
      try { return (await this.backend.load('history')) ?? []; }
      catch { this.storage = 'memory'; return this.memory; }
    }
    let raw;
    try {
      raw = await readFile(this.file, 'utf8');
    } catch (err) {
      if (err.code === 'ENOENT') return [];
      throw err;
    }
    const entries = [];
    for (const line of raw.split('\n')) {
      if (!line.trim()) continue;
      try { entries.push(JSON.parse(line)); } catch { /* skip corrupt line */ }
    }
    return entries;
  }

  async #writeAll(entries) {
    if (this.backend) {
      try { await this.backend.save('history', entries); this.storage = 'blob'; return; }
      catch { this.memory = entries; this.storage = 'memory'; return; }
    }
    await mkdir(dirname(this.file), { recursive: true });
    await writeFile(this.file, entries.map((e) => JSON.stringify(e)).join('\n') + (entries.length ? '\n' : ''),
      { encoding: 'utf8', mode: 0o600 });
    await chmod(this.file, 0o600).catch(() => {});
  }

  /** Append metadata only. `text` is accepted for API compatibility and
   *  deliberately never stored (not even redacted, not even a preview). */
  async append(result, _text = '') {
    const now = this.now();
    const entry = {
      id: randomUUID(),
      ts: now.toISOString(),
      expiresAt: new Date(now.getTime() + this.ttlMs).toISOString(),
      score: result.score,
      level: result.level,
      verdict: result.verdict ?? null,
      categories: (result.categories ?? []).map((c) => redactSensitive(c)),
      language: result.language?.primary ?? null,
      preview: null, // explicit: no plaintext preview is stored
    };
    const live = (await this.#readAll()).filter((e) => this.#isLive(e, now.getTime()));
    live.push(entry);
    await this.#writeAll(live);
    return entry;
  }

  async list(limit = 50) {
    const nowMs = this.now().getTime();
    const all = await this.#readAll();
    const live = all.filter((e) => this.#isLive(e, nowMs));
    if (live.length !== all.length) await this.#writeAll(live); // prune expired
    // Strip any legacy plaintext preview on the way out.
    return live.slice(-Math.max(0, limit)).reverse()
      .map(({ preview: _legacy, ...rest }) => ({ ...rest, preview: null }));
  }

  async clear() {
    await this.#writeAll([]);
  }

  async stats() {
    const all = await this.list(Number.MAX_SAFE_INTEGER);
    const byLevel = { low: 0, medium: 0, high: 0, critical: 0 };
    for (const e of all) if (e.level in byLevel) byLevel[e.level]++;
    return { total: all.length, byLevel, lastAt: all[0]?.ts ?? null, ttlDays: this.ttlMs / 86400000 };
  }
}
