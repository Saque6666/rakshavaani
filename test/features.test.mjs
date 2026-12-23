import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkCodeWord, normalizePhrase } from '../src/codeword.mjs';
import { actionPlan, REPORT } from '../src/guidance.mjs';
import { HistoryLog } from '../src/history.mjs';
import { analyzeTranscript } from '../src/detector.mjs';

test('code word: verified inside a longer answer, case/punctuation-insensitive', () => {
  assert.equal(normalizePhrase('  Mango, TREE! '), 'mango tree');
  const r = checkCodeWord('Mango Tree', 'Amma, code word is mango tree.');
  assert.equal(r.status, 'verified');
  assert.equal(r.verified, true);
  assert.equal(r.scoreBoost, 0);
});

test('code word: mismatch, forgot (EN/Tanglish/Hinglish), missing, not_set', () => {
  assert.equal(checkCodeWord('mango tree', 'banana').status, 'mismatch');
  assert.equal(checkCodeWord('mango tree', 'marandhuten amma').scoreBoost, 20);
  assert.ok(checkCodeWord('mango tree', 'bhool gaya').guidance.some((g) => /1930|known number/.test(g)));
  assert.equal(checkCodeWord('mango tree', '').status, 'missing');
  assert.equal(checkCodeWord('', 'anything').status, 'not_set');
  // A substring of a longer word must not verify ("mango" inside "mangoes" style trap):
  assert.equal(checkCodeWord('mango', 'mangoes are sweet').status, 'mismatch');
});

test('guidance: moneySent puts freeze + 1930 first, portal report present', () => {
  const plan = actionPlan('critical', { moneySent: true });
  assert.equal(plan[0].id, 'freeze-bank');
  assert.ok(plan.some((s) => s.id === 'call-1930' && s.contact === '1930'));
  assert.ok(plan.some((s) => s.id === 'report-portal' && s.contact === REPORT.portal));
  assert.ok(plan.some((s) => s.id === 'preserve-evidence'));
  // No duplicate step ids.
  assert.equal(new Set(plan.map((s) => s.id)).size, plan.length);
});

test('guidance: otpShared => change credentials + freeze; low => preventive only', () => {
  const otp = actionPlan('high', { otpShared: true });
  assert.ok(otp.some((s) => s.id === 'change-credentials'));
  assert.ok(otp.some((s) => s.id === 'freeze-bank'));
  const low = actionPlan('low', {});
  assert.ok(!low.some((s) => s.id === 'call-1930'));
  assert.ok(low.some((s) => /code word/i.test(s.detail)));
  const both = analyzeTranscript('share the OTP immediately', { moneySent: true, otpShared: true });
  assert.equal(new Set(both.actionPlan.map((s) => s.id)).size, both.actionPlan.length);
});

test('history log: append/list newest-first/stats/clear, NO plaintext preview, expiry set', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'rakshavaani-test-'));
  const log = new HistoryLog(join(dir, 'sub', 'history.jsonl'));
  assert.deepEqual(await log.list(), []); // missing file is empty, not an error

  const scam = analyzeTranscript('I am calling from the bank. Share the OTP immediately, account will be blocked.');
  const entry = await log.append(scam, 'OTP is 482913, call 9876543210, account 123456789012');
  assert.equal(entry.preview, null); // no plaintext preview is ever stored
  assert.ok(entry.expiresAt > entry.ts);
  assert.ok(!JSON.stringify(entry).includes('482913'));
  assert.ok(!JSON.stringify(entry).includes('9876543210'));
  assert.ok(entry.id && entry.ts);
  await log.append(analyzeTranscript('hello, lunch tomorrow?'), 'hello, lunch tomorrow?');

  const list = await log.list(10);
  assert.equal(list.length, 2);
  assert.equal(list[0].level, 'low'); // newest first
  const stats = await log.stats();
  assert.equal(stats.total, 2);
  assert.equal(stats.byLevel.low, 1);

  await log.clear();
  assert.deepEqual(await log.list(), []);
});
