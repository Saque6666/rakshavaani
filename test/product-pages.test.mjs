// Complete-product shell (4.0.0): brand header/footer, privacy/terms/
// contact/profile/notifications pages, onboarding, toasts, confirm dialog,
// honest local-profile and simulation labelling.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = await mkdtemp(join(tmpdir(), 'rakshavaani-product-'));
process.env.RAKSHAVAANI_HISTORY = join(dir, 'history.jsonl');
const { createAppServer } = await import('../src/server.mjs');
let server, base;
before(async () => {
  server = createAppServer();
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());
const get = async (p) => { const r = await fetch(base + p); return [r.status, await r.text()]; };

test('product pages return 200 with honest copy', async () => {
  const pages = {
    '/privacy': [/Privacy Policy/, /history is off by default/i, /does not\s+read your chats/i],
    '/terms': [/Terms of Use/, /not a guarantee/i, /never proves a message is\s+genuine/i],
    '/contact': [/Contact RakshaVaani/, /no contact-form backend/i, /github\.com\/Saque6666\/rakshavaani/],
    '/profile': [/Your profile/, /optional account|account ID \+ pairing code/i, /local profile/i],
    '/notifications': [/Notifications/, /No notifications yet/, /never message text/i],
    '/about': [/About RakshaVaani/, /SAQUE/],
    '/settings': [/Appearance/, /Notifications/, /Export my data/, /Delete all local data/],
    '/help': [/Common questions/, /Money or a code already went/],
  };
  for (const [route, markers] of Object.entries(pages)) {
    const [status, html] = await get(route);
    assert.equal(status, 200, route);
    for (const m of markers) assert.match(html, m, `${route} ${m}`);
    assert.doesNotMatch(html, /ambur|tamil nadu|scam-proof/i, route);
  }
});

test('brand shell: logo, bell, avatar menu, footer, copyright on every page', async () => {
  for (const route of ['/', '/dashboard', '/check', '/privacy', '/terms', '/contact',
    '/settings', '/profile', '/notifications', '/help', '/about']) {
    const [status, html] = await get(route);
    assert.equal(status, 200, route);
    assert.match(html, /class="brand-mark" src="\/icon\.svg"/, route);
    assert.match(html, /Raksha<span class="brand-accent">Vaani<\/span>/, route);
    assert.match(html, /id="bellBtn"/, route);
    assert.match(html, /id="bellPanel"/, route);
    assert.match(html, /No notifications yet/, route); // bell empty state
    assert.match(html, /id="avatarBtn"/, route);
    assert.match(html, /Local profile — optional account on the Profile page\./, route);
    assert.match(html, /class="site-footer"/, route);
    assert.match(html, /© 2026 RakshaVaani · SAQUE/, route);
    for (const href of ['/privacy', '/terms', '/contact', '/about', '/profile', '/notifications']) {
      assert.ok(html.includes(`href="${href}"`), `${route} footer/sidebar ${href}`);
    }
    assert.match(html, /v4\.2\.0/, route);
    assert.doesNotMatch(html, /Mohammed Saque N|Founded by|Founder/, route);
  }
  const [, icon] = await get('/icon.svg');
  assert.match(icon, /<svg/);
  assert.match(icon, /#f59e0b/); // gold voice arcs
  assert.doesNotMatch(icon, />R</); // no longer a plain letter tile
});

test('onboarding, toasts, confirm dialog and theme wired in shell', async () => {
  const [, html] = await get('/');
  assert.match(html, /id="onboardDialog"/);
  assert.match(html, /Welcome to RakshaVaani/);
  assert.match(html, /id="confirmDialog"/);
  assert.match(html, /id="toastRegion"/);
  const [, appJs] = await get('/assets/app.js');
  assert.match(appJs, /rakshavaani\.onboarded/);
  assert.match(appJs, /function toast/);
  assert.match(appJs, /function confirmAction/);
  assert.match(appJs, /data-theme|dataset\.theme/);
  assert.match(appJs, /exportLocalData/);
  assert.match(appJs, /deleteLocalData/);
  const [, css] = await get('/assets/app.css');
  assert.match(css, /--brand:/);
  assert.match(css, /html\[data-theme="dark"\]/);
  assert.match(css, /\.site-footer/);
  assert.match(css, /\.toast/);
});

test('no fake social proof or accounts anywhere in product pages', async () => {
  // Accounts are a real Round 3 feature, offered on the Profile page only —
  // no other page markets sign-up, and no page carries fake social proof.
  for (const route of ['/', '/about', '/contact', '/privacy', '/terms']) {
    const [, html] = await get(route);
    assert.doesNotMatch(html, /testimonial|trusted by|\d+\+? (users|customers|families protected)/i, route);
    assert.doesNotMatch(html, /create (an )?account|sign up now/i, route);
  }
  const [, profile] = await get('/profile');
  assert.match(profile, /Create my account/);
  assert.match(profile, /account ID \+ pairing code/);
  const health = await (await fetch(base + '/api/health')).json();
  assert.equal(health.version, '4.2.0');
});
