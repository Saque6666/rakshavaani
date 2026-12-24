// PWA (3.0.0 multi-page): installable manifest + PNG/maskable icons, offline
// shell service worker precaching every page route (API network-only, never
// caches check payloads or history), install prompt + iOS guidance,
// share-to-check into /check, international copy.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = await mkdtemp(join(tmpdir(), 'rakshavaani-pwa-'));
process.env.RAKSHAVAANI_HISTORY = join(dir, 'history.jsonl');
const { createAppServer, VERSION } = await import('../src/server.mjs');
const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));

let server, base;
before(async () => {
  server = createAppServer();
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

test('version bumped consistently to 4.1.2', async () => {
  assert.equal(VERSION, '4.1.2');
  assert.equal(pkg.version, VERSION);
  const health = await (await fetch(base + '/api/health')).json();
  assert.equal(health.version, '4.1.2');
});

test('manifest: installable, icons, shortcuts, share target', async () => {
  const res = await fetch(base + '/manifest.webmanifest');
  assert.match(res.headers.get('content-type'), /application\/manifest\+json/);
  const m = await res.json();
  assert.equal(m.short_name, 'RakshaVaani');
  assert.equal(m.display, 'standalone');
  assert.equal(m.scope, '/');
  assert.ok(m.start_url.startsWith('/'));
  assert.equal(m.theme_color, '#7f1d1d');
  const sizes = m.icons.map((i) => `${i.sizes}:${i.purpose}`);
  assert.ok(sizes.includes('192x192:any'), sizes.join(','));
  assert.ok(sizes.includes('512x512:any'));
  assert.ok(sizes.includes('512x512:maskable'));
  for (const icon of m.icons) assert.ok(!/^https?:/.test(icon.src), 'no external CDN icons');
  assert.equal(m.start_url, '/dashboard?source=pwa');
  assert.deepEqual(m.shortcuts.map((s) => s.url), ['/check', '/dashboard', '/family', '/help']);
  assert.equal(m.share_target.action, '/check');
  assert.equal(m.share_target.method, 'GET');
  assert.equal(m.share_target.params.text, 'shared_text');
});

test('icons: real PNGs at declared sizes, served as image/png', async () => {
  for (const [path, size] of [['/icons/icon-192.png', 192], ['/icons/icon-512.png', 512],
    ['/icons/icon-maskable-512.png', 512], ['/icons/apple-touch-icon.png', 180]]) {
    const res = await fetch(base + path);
    assert.equal(res.status, 200, path);
    assert.match(res.headers.get('content-type'), /image\/png/);
    const buf = Buffer.from(await res.arrayBuffer());
    assert.deepEqual([...buf.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], 'PNG signature');
    assert.equal(buf.readUInt32BE(16), size, `${path} width`);
    assert.equal(buf.readUInt32BE(20), size, `${path} height`);
  }
});

test('service worker: offline shell, API network-only, never caches payloads', async () => {
  const res = await fetch(base + '/sw.js');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /javascript/);
  assert.equal(res.headers.get('cache-control'), 'no-cache');
  assert.equal(res.headers.get('service-worker-allowed'), '/');
  const sw = await res.text();
  assert.match(sw, /rakshavaani-shell-v\$\{VERSION\}/);
  assert.match(sw, /const VERSION = '4\.1\.2'/);
  for (const asset of ['/', '/dashboard', '/check', '/result', '/history', '/family',
    '/help', '/settings', '/install', '/about', '/privacy', '/terms', '/contact',
    '/profile', '/notifications', '/offline', '/assets/app.css',
    '/assets/app.js', '/manifest.webmanifest',
    '/icons/icon-192.png', '/icons/icon-512.png']) assert.ok(sw.includes(`'${asset}'`), asset);
  assert.doesNotMatch(sw, /index\.html|offline\.html/);
  // Sensitive paths bypass every cache.
  assert.match(sw, /url\.pathname\.startsWith\('\/api\/'\)/);
  assert.match(sw, /request\.method !== 'GET'/);
  assert.match(sw, /Network-only: API \(sensitive check payloads\/history\)/);
  assert.doesNotMatch(sw, /cache\.put\([^)]*api/i);
  assert.match(sw, /request\.mode === 'navigate'/); // network-first navigations
  assert.match(sw, /caches\.delete/); // old shell versions cleaned up
  assert.match(sw, /SKIP_WAITING/);
});

test('offline page: emergency guidance, no verdict guessing', async () => {
  const res = await fetch(base + '/offline');
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /You are offline/);
  assert.match(html, /never guesses a verdict offline/);
  assert.match(html, /tel:1930/);
  assert.match(html, /local emergency number/);
});

test('app shell: multi-page navigation + install UI', async () => {
  const home = await (await fetch(base + '/')).text();
  const install = await (await fetch(base + '/install')).text();
  const appJs = await (await fetch(base + '/assets/app.js')).text();
  for (const nav of ['home', 'dashboard', 'check', 'result', 'history', 'family',
    'help', 'settings', 'install', 'about']) {
    assert.match(home, new RegExp(`data-nav="${nav}"`), nav);
  }
  assert.match(home, /class="bottomnav" aria-label="App"/);
  assert.match(home, /aria-label="App modules"/); // desktop sidebar
  assert.match(home, /data-nav="home" aria-current="page"/);
  assert.match(install, /data-nav="install" aria-current="page"/);
  assert.match(appJs, /beforeinstallprompt/);
  assert.match(install, /id="installBtn"/);
  assert.match(install, /Add to Home Screen/); // iOS instructions
  assert.match(appJs, /appinstalled/);
  assert.match(appJs, /display-mode: standalone/);
  assert.match(appJs, /navigator\.serviceWorker\.register\('\/sw\.js'/);
  assert.match(home, /id="updateBanner"/);
  const checkJs = await (await fetch(base + '/assets/check.js')).text();
  assert.match(checkJs, /shared_text/); // share-to-check into /check
  assert.match(home, /apple-touch-icon/);
  assert.match(home, /mobile-web-app-capable/);
  // Existing features live on their own pages now.
  const pages = {
    '/check': 'Check before paying',
    '/family': 'Family code word (on this device only)',
    '/dashboard': 'Your protection at a glance',
    '/help': 'Money or a code already went?',
  };
  for (const [route, marker] of Object.entries(pages)) {
    assert.ok((await (await fetch(base + route)).text()).includes(marker), route);
  }
  assert.ok(home.includes('Call 1930'));
  assert.ok(home.includes('risk patterns detected'));
  assert.ok(home.includes('risk patterns not detected'));
});

test('international copy: no local-only framing in UI', async () => {
  const html = await (await fetch(base + '/')).text();
  assert.doesNotMatch(html, /ambur|tamil nadu/i);
  assert.match(html, /wherever you are/i);
  assert.match(html, /local emergency number|local fraud helpline/i);
  assert.doesNotMatch(html, /scam-proof/i);
  assert.doesNotMatch(html, /listens to (your )?calls(?![^<]*does not)/i);
});

test('PWA assets stay behind the static allowlist', async () => {
  assert.equal((await fetch(base + '/icons/../server.mjs')).status, 404);
  assert.equal((await fetch(base + '/scripts/generate-icons.py')).status, 404);
  const head = await fetch(base + '/sw.js', { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
});
