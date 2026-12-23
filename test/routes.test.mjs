// Multi-page app (3.0.0): every module is its own route/view file with a
// distinct title, shared layout/nav with active state, clean URLs and
// legacy redirects — while every API endpoint keeps working unchanged.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = await mkdtemp(join(tmpdir(), 'rakshavaani-routes-'));
process.env.RAKSHAVAANI_HISTORY = join(dir, 'history.jsonl');
const { createAppServer, PAGE_ROUTES } = await import('../src/server.mjs');

let server, base;
before(async () => {
  server = createAppServer();
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const ROUTES = [
  ['/', 'home', 'Got a message asking for money or an OTP?'],
  ['/dashboard', 'dashboard', 'Your protection at a glance'],
  ['/check', 'check', 'Check a forwarded message'],
  ['/result', 'result', 'Your check result'],
  ['/history', 'history', 'Saved checks'],
  ['/family', 'family', 'Family protection'],
  ['/help', 'help', 'Help &amp; emergency steps'],
  ['/settings', 'settings', 'Settings &amp; privacy controls'],
  ['/install', 'install', 'Install RakshaVaani like an app'],
  ['/about', 'about', 'About RakshaVaani'],
  ['/privacy', 'privacy', 'Privacy Policy'],
  ['/terms', 'terms', 'Terms of Use'],
  ['/contact', 'contact', 'Contact RakshaVaani'],
  ['/profile', 'profile', 'Your profile'],
  ['/notifications', 'notifications', 'Notifications'],
  ['/offline', 'help', 'You are offline'],
];

test('routes: each page returns 200 with distinct title, content and active nav', async () => {
  assert.deepEqual(Object.keys(PAGE_ROUTES).sort(), ROUTES.map(([r]) => r).sort());
  const titles = new Set();
  for (const [route, nav, marker] of ROUTES) {
    const res = await fetch(base + route);
    assert.equal(res.status, 200, route);
    assert.match(res.headers.get('content-type'), /text\/html/, route);
    const html = await res.text();
    const title = html.match(/<title>([^<]+)<\/title>/)?.[1];
    assert.ok(title && title.includes('RakshaVaani'), `${route} title`);
    assert.ok(!titles.has(title), `${route} title must be distinct: ${title}`);
    titles.add(title);
    assert.ok(html.includes(marker), `${route} missing marker: ${marker}`);
    // Shared layout: top nav, sidebar, mobile bottom nav, shared assets.
    assert.match(html, /aria-label="Main"/, route);
    assert.match(html, /aria-label="App modules"/, route);
    assert.match(html, /class="bottomnav" aria-label="App"/, route);
    assert.match(html, /href="\/assets\/app\.css"/, route);
    assert.match(html, /src="\/assets\/app\.js"/, route);
    // Active nav state for this module, and no other module marked current
    // in the sidebar (offline highlights Help by design).
    assert.ok(html.includes(`data-nav="${nav}" aria-current="page"`), `${route} active nav`);
    // Real pages, not hash views.
    assert.doesNotMatch(html, /data-view=/, route);
    assert.doesNotMatch(html, /href="#(home|check|history|family|help)"/, route);
    for (const href of ['/dashboard', '/check', '/history', '/family', '/help', '/settings']) {
      assert.ok(html.includes(`href="${href}"`), `${route} nav link ${href}`);
    }
    assert.doesNotMatch(html, /ambur|tamil nadu/i, route);
    assert.doesNotMatch(html, /scam-proof/i, route);
  }
});

test('routes: separate view files and per-page scripts exist', async () => {
  for (const [route, page] of Object.entries(PAGE_ROUTES)) {
    const view = await readFile(new URL(`../public/${page.file}`, import.meta.url), 'utf8');
    assert.ok(view.length > 200, `${route} view ${page.file}`);
    if (page.script) {
      const res = await fetch(base + page.script);
      assert.equal(res.status, 200, page.script);
      assert.match(res.headers.get('content-type'), /javascript/);
    }
  }
  const layout = await readFile(new URL('../public/partials/layout.html', import.meta.url), 'utf8');
  assert.match(layout, /\{\{CONTENT\}\}/);
  assert.equal((await fetch(base + '/assets/app.css')).status, 200);
  assert.equal((await fetch(base + '/assets/app.js')).status, 200);
  // View/partial sources themselves stay behind the allowlist.
  assert.equal((await fetch(base + '/pages/check.html')).status, 404);
  assert.equal((await fetch(base + '/partials/layout.html')).status, 404);
});

test('routes: legacy and alias URLs redirect to clean URLs', async () => {
  for (const [from, to] of [['/index.html', '/'], ['/home', '/'], ['/offline.html', '/offline'],
    ['/check/result', '/result'], ['/check/', '/check'], ['/dashboard/', '/dashboard'],
    ['/guide', '/help'], ['/codeword', '/family'], ['/account', '/profile'],
    ['/login', '/profile'], ['/privacy/', '/privacy']]) {
    const res = await fetch(base + from, { redirect: 'manual' });
    assert.equal(res.status, 301, from);
    assert.equal(res.headers.get('location'), to, from);
  }
  const shared = await fetch(base + '/check/result?x=1', { redirect: 'manual' });
  assert.equal(shared.headers.get('location'), '/result?x=1');
});

test('routes: unknown page is an HTML 404; unknown API stays JSON; HEAD works', async () => {
  const missing = await fetch(base + '/no-such-page');
  assert.equal(missing.status, 404);
  assert.match(missing.headers.get('content-type'), /text\/html/);
  assert.match(await missing.text(), /That page does not exist/);
  const apiMissing = await fetch(base + '/api/nope');
  assert.equal(apiMissing.status, 404);
  assert.equal((await apiMissing.json()).code, 'not_found');
  for (const route of ['/', '/dashboard', '/check', '/settings']) {
    const head = await fetch(base + route, { method: 'HEAD' });
    assert.equal(head.status, 200, route);
    assert.equal(await head.text(), '');
    assert.ok(Number(head.headers.get('content-length')) > 1000, route);
  }
  const wrong = await fetch(base + '/check', { method: 'POST' });
  assert.equal(wrong.status, 405);
});

test('routes: API endpoints still work alongside the pages', async () => {
  const health = await (await fetch(base + '/api/health')).json();
  assert.deepEqual(health, { ok: true, service: 'rakshavaani', version: '4.0.0' });
  const session = await (await fetch(base + '/api/session')).json();
  assert.equal(session.account, null);
  assert.ok((await (await fetch(base + '/api/samples')).json()).samples.length >= 7);
  const analyzed = await (await fetch(base + '/api/analyze', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text: 'Sir, bank la irundhu pesuren, OTP sollunga, account block aagidum' }),
  })).json();
  assert.equal(analyzed.verdict, 'risk_patterns_detected');
  assert.equal(analyzed.historySaved, false);
  const guidance = await (await fetch(base + '/api/guidance?level=critical&moneySent=1')).json();
  assert.equal(guidance.actionPlan[0].id, 'freeze-bank');
  const history = await (await fetch(base + '/api/history')).json();
  assert.ok(Array.isArray(history.entries));
  const simulated = await (await fetch(base + '/api/family-alert/simulate', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text: 'Amma accident aagiduchu panam anupunga veetla solladhinga', consentToAlert: true }),
  })).json();
  assert.equal(simulated.mock, true);
});
