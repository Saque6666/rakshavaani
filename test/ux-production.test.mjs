// Production UX (multi-page since 3.0.0): onboarding, plain language,
// dashboard, empty states, mobile/accessibility hooks, error handling,
// auth-ready stub, scam/legit sample grouping, clear family-alert flow —
// each feature asserted on its own page/asset. Privacy P0 unchanged.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = await mkdtemp(join(tmpdir(), 'rakshavaani-ux-'));
process.env.RAKSHAVAANI_HISTORY = join(dir, 'history.jsonl');
const { createAppServer } = await import('../src/server.mjs');
const { SAMPLES, analyzeTranscript } = await import('../src/detector.mjs');

let server, base, tokenServer, tokenBase;
before(async () => {
  server = createAppServer();
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
  tokenServer = createAppServer({ token: 'test-operator-token' });
  await new Promise((r) => tokenServer.listen(0, r));
  tokenBase = `http://127.0.0.1:${tokenServer.address().port}`;
});
after(() => { server.close(); tokenServer.close(); });

// Every module page + shared/page assets, concatenated: features must exist
// somewhere in the multi-page app (route-level placement is in routes.test).
const getHtml = async () => {
  const paths = ['/', '/dashboard', '/check', '/result', '/history', '/family',
    '/help', '/settings', '/install', '/about', '/offline',
    '/assets/app.css', '/assets/app.js', '/assets/check.js', '/assets/result.js',
    '/assets/dashboard.js', '/assets/history.js', '/assets/family.js',
    '/assets/help.js', '/assets/settings.js'];
  const parts = await Promise.all(paths.map(async (path) => (await fetch(base + path)).text()));
  return parts.join('\n');
};

test('UI: onboarding wizard, plain language, empty states, dashboard', async () => {
  const html = await getHtml();
  assert.match(html, /New here\? A 1-minute guide/);
  assert.match(html, /Step 1 of 4/);
  assert.match(html, /Skip guide/);
  assert.match(html, /Show the guide again/);
  assert.match(html, /Got a message asking for money or an OTP\? Check it here first\./);
  assert.match(html, /No check yet/); // result empty state
  assert.match(html, /Nothing checked this visit yet/); // dashboard empty state
  assert.match(html, /No saved checks/); // history empty state
  assert.match(html, /No simulation run yet/); // family empty state
  assert.match(html, /Your checks/);
  assert.match(html, /This visit/);
  assert.match(html, /Copy summary for family \(verdict only, no message text\)/);
  assert.match(html, /Scam-style examples/);
  assert.match(html, /Genuine-style examples/);
});

test('UI: accessibility + mobile hooks', async () => {
  const html = await getHtml();
  assert.match(html, /class="skip" href="#main"/);
  assert.match(html, /<main/);
  assert.match(html, /aria-label="Main"/);
  assert.match(html, /role="progressbar"/);
  assert.match(html, /aria-live="polite"/);
  assert.match(html, /role="alert"/);
  assert.match(html, /Bigger text/);
  assert.match(html, /prefers-reduced-motion/);
  assert.match(html, /prefers-color-scheme: dark/);
  assert.match(html, /@media \(max-width: 720px\)/);
  assert.match(html, /min-height:48px|min-height: 48px/); // touch targets
  assert.match(html, /<label for="input">/);
  assert.match(html, /<label for="protectedLabel">/);
  assert.match(html, /name="viewport"/);
});

test('UI: error handling + offline + validation copy', async () => {
  const html = await getHtml();
  assert.match(html, /id="errorBanner"/);
  assert.match(html, /Try again/);
  assert.match(html, /You appear to be offline/);
  assert.match(html, /Paste a message first/);
  assert.match(html, /AbortController/); // request timeout
  assert.match(html, /Too many checks in a short time/);
  assert.match(html, /needs an access token/);
});

test('UI: family alert flow is explicit, consent-gated, verdict-only', async () => {
  const html = await getHtml();
  assert.match(html, /Family alert: let a trusted person help/);
  assert.match(html, /practice simulation/);
  assert.match(html, /verdict only — never the message text/);
  assert.match(html, /No agreement means no alert, ever/);
  assert.match(html, /Step 4/);
});

test('UI: accounts optional, no fake accounts, verdict wording, no banned claims', async () => {
  const html = await getHtml();
  assert.match(html, /Account &amp; sign-in/);
  assert.match(html, /no account needed/i);
  assert.match(html, /Operator access token/);
  assert.doesNotMatch(html, /create (an )?account|sign up now|register now/i);
  assert.match(html, /risk patterns detected/i);
  assert.match(html, /risk patterns not detected/i);
  assert.doesNotMatch(html, /scam-proof/i);
  assert.doesNotMatch(html, /\bsafe\b(?!-area)/i); // CSS env(safe-area-*) is not a claim
  assert.doesNotMatch(html, /shield/i);
  assert.doesNotMatch(html, /\/api\/codeword\/check/);
});

test('samples: grouped scam-style vs genuine-style, verdicts match the label', () => {
  const scam = SAMPLES.filter((s) => s.kind === 'scam-style');
  const genuine = SAMPLES.filter((s) => s.kind === 'genuine-style');
  assert.ok(scam.length >= 5, `scam samples ${scam.length}`);
  assert.ok(genuine.length >= 3, `genuine samples ${genuine.length}`);
  for (const s of scam) assert.equal(analyzeTranscript(s.text).verdict, 'risk_patterns_detected', s.id);
  for (const s of genuine) assert.equal(analyzeTranscript(s.text).verdict, 'risk_patterns_not_detected', s.id);
});

test('static assets + HEAD + manifest + robots', async () => {
  const head = await fetch(base + '/', { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  assert.ok(Number(head.headers.get('content-length')) > 1000);
  const icon = await fetch(base + '/icon.svg');
  assert.equal(icon.status, 200);
  assert.match(icon.headers.get('content-type'), /image\/svg\+xml/);
  const manifest = await (await fetch(base + '/manifest.webmanifest')).json();
  assert.equal(manifest.short_name, 'RakshaVaani');
  assert.equal(manifest.start_url, '/dashboard?source=pwa');
  assert.match(await (await fetch(base + '/robots.txt')).text(), /Disallow: \/api\//);
  assert.equal((await fetch(base + '/src/server.mjs')).status, 404); // allowlist only
  assert.equal((await fetch(base + '/../package.json')).status, 404);
});

test('session stub: open mode, no account; token mode reports auth state', async () => {
  const open = await (await fetch(base + '/api/session')).json();
  assert.deepEqual(
    { mode: open.mode, authenticated: open.authenticated, account: open.account, accountsAvailable: open.accountsAvailable },
    { mode: 'open', authenticated: true, account: null, accountsAvailable: true },
  );
  const anon = await (await fetch(tokenBase + '/api/session')).json();
  assert.equal(anon.mode, 'token');
  assert.equal(anon.authenticated, false);
  assert.equal(anon.account, null);
  const authed = await (await fetch(tokenBase + '/api/session', {
    headers: { authorization: 'Bearer test-operator-token' },
  })).json();
  assert.equal(authed.authenticated, true);
  // API still gated in token mode; health + session stay reachable.
  assert.equal((await fetch(tokenBase + '/api/history')).status, 401);
  assert.equal((await fetch(tokenBase + '/api/health')).status, 200);
});

test('errors carry codes + request id; wrong method is 405 with Allow', async () => {
  const bad = await fetch(base + '/api/analyze', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}',
  });
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).code, 'text_required');
  assert.ok(bad.headers.get('x-request-id'));

  const tooLong = await fetch(base + '/api/analyze', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text: 'x'.repeat(20_001) }),
  });
  assert.equal(tooLong.status, 400);
  assert.equal((await tooLong.json()).code, 'text_too_long');

  const wrong = await fetch(base + '/api/analyze'); // GET on POST route
  assert.equal(wrong.status, 405);
  assert.match(wrong.headers.get('allow'), /POST/);
  assert.equal((await wrong.json()).code, 'method_not_allowed');

  const missing = await fetch(base + '/api/nope');
  assert.equal(missing.status, 404);
  assert.equal((await missing.json()).code, 'not_found');
});
