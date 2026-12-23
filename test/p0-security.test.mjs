import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { redactSensitive, containsSensitive } from '../src/privacy.mjs';
import { HistoryLog } from '../src/history.mjs';
import { analyzeTranscript } from '../src/detector.mjs';
import { createAppServer, makeRateLimiter, HOST } from '../src/server.mjs';

test('redactSensitive: OTP, phone, account, UPI id, email', () => {
  const out = redactSensitive(
    'OTP is 482913, call +91 98765 43210, account 123456789012, '
    + 'pay saquen@okhdfcbank or mail a@b.com, code 991122');
  for (const secret of ['482913', '98765', '123456789012', 'saquen@', 'a@b.com', '991122']) {
    assert.ok(!out.includes(secret), `${secret} leaked in: ${out}`);
  }
  assert.match(out, /redacted-otp/);
  assert.match(out, /redacted-phone/);
  assert.match(out, /redacted-account/);
  assert.equal(containsSensitive('hello amma'), false);
  assert.equal(redactSensitive('call 1930 now'), 'call 1930 now'); // helpline untouched
});

test('history: metadata only, no preview, expired entries pruned', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'rakshavaani-p0-'));
  const file = join(dir, 'history.jsonl');
  let now = new Date('2026-12-24T00:00:00Z');
  const log = new HistoryLog(file, { ttlDays: 30, now: () => now });
  const entry = await log.append(
    analyzeTranscript('Share the OTP 482913, account 123456789012 will be blocked'),
    'Share the OTP 482913, account 123456789012, phone 9876543210');
  assert.equal(entry.preview, null);
  const onDisk = await readFile(file, 'utf8');
  for (const secret of ['482913', '123456789012', '9876543210', 'Share the OTP']) {
    assert.ok(!onDisk.includes(secret), `${secret} stored in history file`);
  }
  assert.equal((await log.list()).length, 1);
  now = new Date('2027-02-01T00:00:00Z'); // past 30-day expiry
  assert.deepEqual(await log.list(), []);
  assert.equal((await readFile(file, 'utf8')).trim(), ''); // pruned from disk
});

test('history: legacy plaintext previews are stripped on read', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'rakshavaani-legacy-'));
  const file = join(dir, 'history.jsonl');
  await writeFile(file, JSON.stringify({
    id: 'x', ts: new Date().toISOString(), score: 90, level: 'critical',
    categories: [], language: 'en', preview: 'OTP is 482913 share it',
  }) + '\n');
  const [entry] = await new HistoryLog(file).list();
  assert.equal(entry.preview, null);
  assert.ok(!JSON.stringify(entry).includes('482913'));
});

test('rate limiter: allows up to max, then reports retry-after', () => {
  const limiter = makeRateLimiter({ max: 3, windowMs: 60_000 });
  assert.equal(limiter('1.2.3.4', 0), 0);
  assert.equal(limiter('1.2.3.4', 1), 0);
  assert.equal(limiter('1.2.3.4', 2), 0);
  assert.ok(limiter('1.2.3.4', 3) > 0);
  assert.equal(limiter('5.6.7.8', 3), 0); // other IPs unaffected
  assert.equal(limiter('1.2.3.4', 61_000), 0); // window resets
});

test('default bind host is localhost', () => {
  assert.ok(['127.0.0.1', 'localhost', '::1'].includes(HOST), HOST);
});

// Auth + rate limit + forward API over real HTTP, with injected config.
let server, base;
before(async () => {
  const dir = await mkdtemp(join(tmpdir(), 'rakshavaani-auth-'));
  server = createAppServer({
    historyLog: new HistoryLog(join(dir, 'history.jsonl')),
    token: 'test-token-123',
    rateLimit: { max: 100, windowMs: 60_000 },
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const authed = (path, opts = {}) => fetch(base + path, {
  ...opts,
  headers: { 'content-type': 'application/json', authorization: 'Bearer test-token-123', ...(opts.headers || {}) },
});

test('auth token: API rejects missing/wrong token, health stays open', async () => {
  assert.equal((await fetch(base + '/api/history')).status, 401);
  assert.equal((await fetch(base + '/api/history', {
    headers: { authorization: 'Bearer wrong' },
  })).status, 401);
  assert.equal((await authed('/api/history')).status, 200);
  assert.equal((await fetch(base + '/api/health')).status, 200);
  const analyze = await authed('/api/analyze', {
    method: 'POST', body: JSON.stringify({ text: 'OTP sollunga, account block aagidum' }),
  });
  assert.equal(analyze.status, 200);
  assert.equal((await analyze.json()).historySaved, false);
});

test('forward simulate API: verdict + mock alert, code word rejected', async () => {
  const res = await authed('/api/whatsapp-forward/simulate', {
    method: 'POST',
    body: JSON.stringify({
      text: 'Amma, naan unga paiyan, accident aagiduchu, veetla solladhinga, panam anupunga.',
      source: 'whatsapp_forward', consentToAlert: true,
      protectedLabel: 'Amma', protectorLabel: 'Son (protector)',
    }),
  });
  assert.equal(res.status, 200);
  const r = await res.json();
  assert.equal(r.mock, true);
  assert.equal(r.verdict, 'risk_patterns_detected');
  assert.equal(r.familyAlert.status, 'mock_sent');
  const rejected = await authed('/api/whatsapp-forward/simulate', {
    method: 'POST', body: JSON.stringify({ text: 'hi', codeWord: 'mango tree' }),
  });
  assert.equal(rejected.status, 400);
});

test('rate limit over HTTP returns 429 with Retry-After', async () => {
  const limited = createAppServer({ token: '', rateLimit: { max: 2, windowMs: 60_000 } });
  await new Promise((resolve) => limited.listen(0, '127.0.0.1', resolve));
  try {
    const url = `http://127.0.0.1:${limited.address().port}/api/health`;
    assert.equal((await fetch(url)).status, 200);
    assert.equal((await fetch(url)).status, 200);
    const third = await fetch(url);
    assert.equal(third.status, 429);
    assert.ok(Number(third.headers.get('retry-after')) > 0);
  } finally {
    limited.close();
  }
});

test('UI copy: wedge wording, mic consent, on-device code word, no banned claims', async () => {
  // Multi-page: wedge/mic copy on /check, code-word copy on /family.
  const html = (await Promise.all(['/', '/check', '/family', '/history']
    .map(async (path) => (await fetch(base + path)).text()))).join('\n');
  assert.match(html, /WhatsApp forward/);
  assert.match(html, /voice note/i);
  assert.match(html, /[Pp]ause before you pay/);
  assert.match(html, /risk patterns detected/i);
  assert.match(html, /risk patterns not detected/i);
  assert.match(html, /Mic consent/);
  assert.match(html, /browser vendor/);
  assert.match(html, /never transmitted/);
  assert.match(html, /salted hash/);
  assert.match(html, /off by default/i);
  assert.doesNotMatch(html, /scam-proof/i);
  assert.doesNotMatch(html, /\bsafe\b/i);
  assert.doesNotMatch(html, /shield/i);
  assert.doesNotMatch(html, /\/api\/codeword\/check/); // UI must never send the word
});
