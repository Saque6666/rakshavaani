// Install popup (4.1.1): pure decision logic shipped in
// public/assets/install-logic.js, popup markup/wiring in the layout +
// app.js, responsive breakpoints (tablet bottom nav, small-phone header),
// manifest completeness, ETag revalidation. Cross-device measurements:
// docs/DEVICE-VERIFICATION.md.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

await import('../public/assets/install-logic.js');
const IL = globalThis.RVInstallLogic;
assert.ok(IL, 'install-logic exposes RVInstallLogic');

const dir = await mkdtemp(join(tmpdir(), 'rakshavaani-install-'));
process.env.RAKSHAVAANI_HISTORY = join(dir, 'history.jsonl');
const { createAppServer } = await import('../src/server.mjs');

let server, base;
before(async () => {
  server = createAppServer();
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const NOW = 1_800_000_000_000;
const engagedPrompt = {
  standalone: false, route: '/check', dismissedAt: null, now: NOW,
  hasPrompt: true, isIOS: false, isIOSSafari: false,
  engaged: true, shownThisSession: false, dialogOpen: false,
};

test('install logic: engagement gate — never on first load', () => {
  assert.equal(IL.isEngaged({}), false);
  assert.equal(IL.isEngaged({ pageViews: 1, dwellMs: 1000 }), false);
  assert.equal(IL.isEngaged({ hasChecked: true }), true);
  assert.equal(IL.isEngaged({ pageViews: IL.REPEAT_PAGE_VIEWS }), true);
  assert.equal(IL.isEngaged({ dwellMs: IL.DWELL_MS }), true);
  const firstLoad = IL.installDecision({ ...engagedPrompt, engaged: false });
  assert.deepEqual(firstLoad, { show: false, mode: null, reason: 'not-engaged-yet' });
  assert.equal(IL.installDecision(engagedPrompt).show, true);
  assert.equal(IL.installDecision(engagedPrompt).mode, 'prompt');
});

test('install logic: dismissal cooldown is 14 days, then eligible again', () => {
  const dismissedAt = NOW - IL.COOLDOWN_MS + 1000;
  assert.equal(IL.isDismissalActive(dismissedAt, NOW), true);
  assert.equal(IL.installDecision({ ...engagedPrompt, dismissedAt }).reason,
    'dismissal-cooldown');
  const expired = NOW - IL.COOLDOWN_MS - 1000;
  assert.equal(IL.isDismissalActive(expired, NOW), false);
  assert.equal(IL.installDecision({ ...engagedPrompt, dismissedAt: expired }).show, true);
  assert.equal(IL.isDismissalActive(null, NOW), false);
  assert.equal(IL.isDismissalActive('junk', NOW), false);
  assert.equal(IL.isDismissalActive(NOW + 60_000, NOW), true); // clock skew
});

test('install logic: never when installed, on /install, twice a session, or over a dialog', () => {
  assert.equal(IL.installDecision({ ...engagedPrompt, standalone: true }).reason,
    'already-installed');
  assert.equal(IL.installDecision({ ...engagedPrompt, route: '/install' }).reason,
    'install-page');
  assert.equal(IL.installDecision({ ...engagedPrompt, shownThisSession: true }).reason,
    'already-shown-this-session');
  assert.equal(IL.installDecision({ ...engagedPrompt, dialogOpen: true }).reason,
    'dialog-open');
  assert.equal(IL.installDecision({ ...engagedPrompt, hasPrompt: false }).reason,
    'no-install-path');
});

test('install logic: iOS Safari gets Share instructions, other iOS browsers get Safari guidance', () => {
  const safari = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) '
    + 'AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
  const chromeIOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) '
    + 'AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/120.0 Mobile/15E148 Safari/604.1';
  const android = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 '
    + '(KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36';
  assert.deepEqual(IL.detectPlatform(safari), { isIOS: true, isIOSSafari: true });
  assert.deepEqual(IL.detectPlatform(chromeIOS), { isIOS: true, isIOSSafari: false });
  assert.deepEqual(IL.detectPlatform(android), { isIOS: false, isIOSSafari: false });
  // iPad with desktop UA.
  assert.equal(IL.detectPlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15',
    { platform: 'MacIntel', maxTouchPoints: 5 }).isIOS, true);
  const ios = { ...engagedPrompt, hasPrompt: false, isIOS: true, isIOSSafari: true };
  assert.equal(IL.installDecision(ios).mode, 'ios');
  assert.equal(IL.installDecision({ ...ios, isIOSSafari: false }).mode, 'ios-other');
});

test('install popup: markup on every page, wired prompt/dismiss/cooldown in app.js', async () => {
  for (const route of ['/', '/check', '/dashboard', '/install']) {
    const html = await (await fetch(base + route)).text();
    assert.match(html, /id="installPrompt"[^>]*role="dialog"/, route);
    assert.match(html, /aria-labelledby="installPromptTitle"/, route);
    assert.match(html, /id="installPromptBtn"[^>]*>Install app</, route);
    assert.match(html, /id="installPromptDismiss"[^>]*>Not now</, route);
    assert.match(html, /id="installPromptClose"[^>]*aria-label="Dismiss install suggestion"/, route);
    assert.match(html, /Share<\/strong> button/, route); // iOS fallback copy
    assert.match(html, /Add to Home Screen/, route);
    // install-logic loads before app.js (both deferred, order preserved).
    assert.ok(html.indexOf('/assets/install-logic.js')
      < html.indexOf('/assets/app.js'), route);
  }
  const appJs = await (await fetch(base + '/assets/app.js')).text();
  assert.match(appJs, /beforeinstallprompt/);
  assert.match(appJs, /promptEvent\.prompt\(\)/);
  assert.match(appJs, /promptEvent\.userChoice/);
  assert.match(appJs, /appinstalled/);
  assert.match(appJs, /display-mode: standalone/);
  assert.match(appJs, /rakshavaani\.installDismissedAt/); // cooldown timestamp
  assert.match(appJs, /rakshavaani\.installPromptShown/); // once per session
  assert.match(appJs, /rakshavaani\.hasChecked/); // after-a-check engagement
  assert.doesNotMatch(appJs, /installDismissed', '1'/); // no permanent dismissal
  const logic = await (await fetch(base + '/assets/install-logic.js')).text();
  assert.match(logic, /COOLDOWN_MS = 14/);
  const sw = await (await fetch(base + '/sw.js')).text();
  assert.ok(sw.includes("'/assets/install-logic.js'"), 'precached for offline');
  assert.match(sw, /cache: 'reload'/); // precache bypasses stale HTTP cache
});

test('manifest: complete install metadata', async () => {
  const m = await (await fetch(base + '/manifest.webmanifest')).json();
  assert.ok(m.name && m.short_name && m.start_url && m.scope);
  assert.equal(m.display, 'standalone');
  assert.ok(m.theme_color && m.background_color);
  const byPurpose = (p) => m.icons.filter((i) => i.purpose === p).map((i) => i.sizes);
  assert.ok(byPurpose('any').includes('192x192'));
  assert.ok(byPurpose('any').includes('512x512'));
  assert.ok(byPurpose('maskable').includes('512x512'));
  for (const icon of m.icons) {
    assert.equal((await fetch(base + icon.src)).status, 200, icon.src);
  }
  assert.deepEqual(m.screenshots.map((s) => s.form_factor), ['narrow', 'wide']);
  for (const shot of m.screenshots) {
    assert.equal((await fetch(base + shot.src)).status, 200, shot.src);
    assert.match(shot.sizes, /^\d+x\d+$/);
  }
});

test('responsive CSS: tablet bottom nav, small-phone header, 44px targets, hidden wins', async () => {
  const css = await (await fetch(base + '/assets/app.css')).text();
  assert.match(css, /\[hidden\]\{display:none!important\}/);
  // Bottom nav covers the tablet range where sidebar/top nav are hidden.
  assert.match(css, /@media \(max-width:899px\)\{[^}]*body\{padding-bottom/);
  assert.match(css, /@media \(max-width:899px\)[\s\S]*?nav\.bottomnav\{display:flex/);
  assert.match(css, /env\(safe-area-inset-bottom/);
  // One-row small-phone header; avatar cannot be squeezed below 48px.
  assert.match(css, /@media \(max-width:480px\)/);
  assert.match(css, /\.avatar-btn\{min-width:48px/);
  // Footer/table/sidebar links reach 44px.
  assert.match(css, /\.footer-grid nav a\{min-height:44px/);
  assert.match(css, /table\.routes th a\{[^}]*min-height:44px/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /:focus-visible\{outline:3px/);
});

test('cache headers: ETag revalidation for pages and assets, SW never stale', async () => {
  const page = await fetch(base + '/');
  const etag = page.headers.get('etag');
  assert.ok(etag, 'page etag');
  assert.equal(page.headers.get('cache-control'), 'no-cache');
  const again = await fetch(base + '/', { headers: { 'if-none-match': etag } });
  assert.equal(again.status, 304);
  const asset = await fetch(base + '/assets/app.css');
  assert.match(asset.headers.get('cache-control'), /max-age=3600/);
  const assetAgain = await fetch(base + '/assets/app.css',
    { headers: { 'if-none-match': asset.headers.get('etag') } });
  assert.equal(assetAgain.status, 304);
  const sw = await fetch(base + '/sw.js');
  assert.equal(sw.headers.get('cache-control'), 'no-cache');
  const api = await fetch(base + '/api/health');
  assert.equal(api.headers.get('cache-control'), 'no-store'); // API never cached
});
