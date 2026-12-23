// PWA upgrade (2.0.0): installable manifest + PNG/maskable icons, offline
// shell service worker (API network-only, never caches check payloads or
// history), install prompt + iOS guidance, app-shell navigation
// (Home/Check/History/Family/Help), share-to-check, international copy.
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

test('version bumped consistently to 2.0.0', async () => {
  assert.equal(VERSION, '2.0.0');
  assert.equal(pkg.version, VERSION);
  const health = await (await fetch(base + '/api/health')).json();
  assert.equal(health.version, '2.0.0');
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
  assert.deepEqual(m.shortcuts.map((s) => s.url), ['/#check', '/#family', '/#help']);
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
  assert.match(sw, /const VERSION = '2\.0\.0'/);
  for (const asset of ['/index.html', '/offline.html', '/manifest.webmanifest',
    '/icons/icon-192.png', '/icons/icon-512.png']) assert.ok(sw.includes(asset), asset);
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
  const res = await fetch(base + '/offline.html');
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /You are offline/);
  assert.match(html, /never guesses a verdict offline/);
  assert.match(html, /tel:1930/);
  assert.match(html, /local emergency number/);
});

test('app shell: Home/Check/History/Family/Help navigation + install UI', async () => {
  const html = await (await fetch(base + '/')).text();
  for (const view of ['home', 'check', 'history', 'family', 'help']) {
    assert.match(html, new RegExp(`data-view="${view}"`), view);
    assert.match(html, new RegExp(`data-nav="${view}"`), view);
  }
  assert.match(html, /class="bottomnav" aria-label="App"/);
  assert.match(html, /aria-current/);
  assert.match(html, /beforeinstallprompt/);
  assert.match(html, /id="installBtn"/);
  assert.match(html, /Add to Home Screen/); // iOS instructions
  assert.match(html, /appinstalled/);
  assert.match(html, /display-mode: standalone/);
  assert.match(html, /navigator\.serviceWorker\.register\('\/sw\.js'/);
  assert.match(html, /id="updateBanner"/);
  assert.match(html, /shared_text/); // share-to-check
  assert.match(html, /apple-touch-icon/);
  assert.match(html, /mobile-web-app-capable/);
  // Existing features still present in the shell.
  for (const s of ['Check before paying', 'Family alert: let a trusted person help',
    'Family code word (on this device only)', 'Your checks', 'Call 1930',
    'risk patterns detected', 'risk patterns not detected', 'practice simulation']) {
    assert.ok(html.includes(s), s);
  }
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
