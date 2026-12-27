// RakshaVaani — zero-dependency Node HTTP server.
// Wedge: WhatsApp-forward / voice-note / share-to-check pre-payment
// circuit-breaker (user forwards voluntarily; no call interception, no
// reading WhatsApp chats).
//
// P0 security (VALIDATION-REPORT §5):
//   * Binds 127.0.0.1 by default (HOST env to override). Binding beyond
//     localhost without RAKSHAVAANI_TOKEN refuses to start.
//   * If RAKSHAVAANI_TOKEN is set, every /api/* route except /api/health
//     requires `Authorization: Bearer <token>` (or x-rakshavaani-token).
//   * Per-IP rate limit (default 120 req/min) with 429 + Retry-After.
//   * History is OFF by default: saved only when body.save === true, and
//     even then metadata only — no plaintext preview (see history.mjs).
//   * The family code word is on-device only: requests carrying codeWord /
//     codeWordResponse are rejected; only codeWordStatus may be sent.
// Pages (multi-page app, clean URLs, separate view files in public/pages/,
// shared layout in public/partials/layout.html, shared CSS/JS in
// public/assets/): / /dashboard /check /result /history /family /help
// /settings /install /about /privacy /terms /contact /profile
// /notifications /offline (+ /check/result → /result,
// /index.html → /, /offline.html → /offline, trailing-slash redirects).
// API:
//   GET    /api/health
//   GET    /api/session                 (token/open mode; pilot accounts available)
//   GET    /api/samples
//   POST   /api/analyze                 {text, codeWordStatus?, moneySent?, otpShared?, save?}
//   POST   /api/whatsapp-forward/simulate  (mock forward → verdict → family alert)
//   POST   /api/family-alert/simulate      (alias of the above)
//   POST   /api/codeword/check          → 410 (on-device only, by design)
//   GET    /api/guidance?level=critical&moneySent=1
//   GET    /api/history?limit=50        DELETE /api/history
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { timingSafeEqual, randomUUID, createHash } from 'node:crypto';
import { analyzeTranscript, SAMPLES } from './detector.mjs';
import { actionPlan, REPORT } from './guidance.mjs';
import { HistoryLog } from './history.mjs';
import { simulateForwardCheck } from './forward-check.mjs';
import { AlertStore, SubscriptionStore, alertText, deliverAlert, sendSmsWebhook } from './alerts.mjs';
import { validSubscription, vapidKeysFromEnv } from './push.mjs';
import { makeSos, validLocation, SosLog } from './sos.mjs';
import { AccountStore } from './accounts.mjs';
import { blobBackendFromEnv, blobConfigFromEnv } from './blob-store.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const publicDir = join(here, '..', 'public');
// Static allowlist only — never serve arbitrary paths from disk.
const STATIC_FILES = {
  '/icon.svg': { file: 'icon.svg', type: 'image/svg+xml', cache: 'public, max-age=86400' },
  '/favicon.ico': { file: 'icon.svg', type: 'image/svg+xml', cache: 'public, max-age=86400' },
  '/manifest.webmanifest': { file: 'manifest.webmanifest', type: 'application/manifest+json; charset=utf-8', cache: 'public, max-age=3600' },
  '/robots.txt': { file: 'robots.txt', type: 'text/plain; charset=utf-8', cache: 'public, max-age=86400' },
  // PWA shell: service worker must never be stale-cached by HTTP caches.
  '/sw.js': { file: 'sw.js', type: 'text/javascript; charset=utf-8', cache: 'no-cache', headers: { 'service-worker-allowed': '/' } },
  '/icons/icon-192.png': { file: 'icons/icon-192.png', type: 'image/png', cache: 'public, max-age=604800, immutable' },
  '/icons/icon-512.png': { file: 'icons/icon-512.png', type: 'image/png', cache: 'public, max-age=604800, immutable' },
  '/icons/icon-maskable-512.png': { file: 'icons/icon-maskable-512.png', type: 'image/png', cache: 'public, max-age=604800, immutable' },
  '/icons/apple-touch-icon.png': { file: 'icons/apple-touch-icon.png', type: 'image/png', cache: 'public, max-age=604800, immutable' },
  // Manifest screenshots (install dialog only; not precached by the SW).
  '/screenshots/home-narrow.png': { file: 'screenshots/home-narrow.png', type: 'image/png', cache: 'public, max-age=604800' },
  '/screenshots/dashboard-wide.png': { file: 'screenshots/dashboard-wide.png', type: 'image/png', cache: 'public, max-age=604800' },
  // Shared shell assets + per-page scripts (allowlisted by exact path).
  '/assets/app.css': { file: 'assets/app.css', type: 'text/css; charset=utf-8', cache: 'public, max-age=3600, stale-while-revalidate=86400' },
  '/assets/app.js': { file: 'assets/app.js', type: 'text/javascript; charset=utf-8', cache: 'public, max-age=3600, stale-while-revalidate=86400' },
  '/assets/install-logic.js': { file: 'assets/install-logic.js', type: 'text/javascript; charset=utf-8', cache: 'public, max-age=3600, stale-while-revalidate=86400' },
  '/assets/check.js': { file: 'assets/check.js', type: 'text/javascript; charset=utf-8', cache: 'public, max-age=3600, stale-while-revalidate=86400' },
  '/assets/result.js': { file: 'assets/result.js', type: 'text/javascript; charset=utf-8', cache: 'public, max-age=3600, stale-while-revalidate=86400' },
  '/assets/dashboard.js': { file: 'assets/dashboard.js', type: 'text/javascript; charset=utf-8', cache: 'public, max-age=3600, stale-while-revalidate=86400' },
  '/assets/history.js': { file: 'assets/history.js', type: 'text/javascript; charset=utf-8', cache: 'public, max-age=3600, stale-while-revalidate=86400' },
  '/assets/family.js': { file: 'assets/family.js', type: 'text/javascript; charset=utf-8', cache: 'public, max-age=3600, stale-while-revalidate=86400' },
  '/assets/help.js': { file: 'assets/help.js', type: 'text/javascript; charset=utf-8', cache: 'public, max-age=3600, stale-while-revalidate=86400' },
  '/assets/settings.js': { file: 'assets/settings.js', type: 'text/javascript; charset=utf-8', cache: 'public, max-age=3600, stale-while-revalidate=86400' },
  '/assets/offline.js': { file: 'assets/offline.js', type: 'text/javascript; charset=utf-8', cache: 'public, max-age=3600, stale-while-revalidate=86400' },
  '/assets/profile.js': { file: 'assets/profile.js', type: 'text/javascript; charset=utf-8', cache: 'public, max-age=3600, stale-while-revalidate=86400' },
  '/assets/notifications.js': { file: 'assets/notifications.js', type: 'text/javascript; charset=utf-8', cache: 'public, max-age=3600, stale-while-revalidate=86400' },
  '/assets/contact.js': { file: 'assets/contact.js', type: 'text/javascript; charset=utf-8', cache: 'public, max-age=3600, stale-while-revalidate=86400' },
  '/assets/sos.js': { file: 'assets/sos.js', type: 'text/javascript; charset=utf-8', cache: 'public, max-age=3600, stale-while-revalidate=86400' },
};
// Multi-page routes: one view file per module, rendered into the shared
// layout with the matching nav item marked aria-current="page".
export const PAGE_ROUTES = {
  '/': { file: 'pages/home.html', nav: 'home',
    title: 'RakshaVaani — Forward it. Check it. Pause before you pay.',
    description: 'RakshaVaani — check a suspicious message, forward or voice note asking for money or a one-time code before you pay, wherever you are. Verdicts say risk patterns detected or risk patterns not detected, with evidence.' },
  '/dashboard': { file: 'pages/dashboard.html', nav: 'dashboard', script: '/assets/dashboard.js',
    title: 'Dashboard — RakshaVaani',
    description: 'Your RakshaVaani overview: this-visit counts, saved-check summary and quick actions. No message text.' },
  '/check': { file: 'pages/check.html', nav: 'check', script: '/assets/check.js',
    title: 'Check a message — RakshaVaani',
    description: 'Paste, share or dictate a suspicious message or voice note and check it before paying — English, Tamil, Hindi, Tanglish and Hinglish.' },
  '/result': { file: 'pages/result.html', nav: 'result', script: '/assets/result.js',
    title: 'Result — RakshaVaani',
    description: 'Your check verdict — risk patterns detected or risk patterns not detected — with highlighted evidence and ordered next steps.' },
  '/history': { file: 'pages/history.html', nav: 'history', script: '/assets/history.js',
    title: 'History — RakshaVaani',
    description: 'Saved checks: off by default, metadata only, never message text. Review or clear them any time.' },
  '/family': { file: 'pages/family.html', nav: 'family', script: '/assets/family.js',
    title: 'Family protection — RakshaVaani',
    description: 'Family code word (on-device only) and protector-alert practice: verdict only, never message text.' },
  '/help': { file: 'pages/help.html', nav: 'help', script: '/assets/help.js',
    title: 'Help & emergency steps — RakshaVaani',
    description: 'Freeze, report and recovery guidance — bank first, then 1930 in India or your local fraud helpline — plus the 1-minute guide and FAQ.' },
  '/settings': { file: 'pages/settings.html', nav: 'settings', script: '/assets/settings.js',
    title: 'Settings — RakshaVaani',
    description: 'Text size, privacy controls and operator access. RakshaVaani works without an account.' },
  '/install': { file: 'pages/install.html', nav: 'install',
    title: 'Install the app — RakshaVaani',
    description: 'Install RakshaVaani on your home screen: share-to-check, app shortcuts and offline emergency guidance.' },
  '/about': { file: 'pages/about.html', nav: 'about',
    title: 'About — RakshaVaani',
    description: 'What RakshaVaani does and does not do: an explainable pre-payment circuit-breaker for English, Tamil, Hindi, Tanglish and Hinglish messages.' },
  '/privacy': { file: 'pages/privacy.html', nav: 'privacy',
    title: 'Privacy Policy — RakshaVaani',
    description: 'RakshaVaani privacy: you choose what to forward, history is off by default and metadata-only, the family code word never leaves your device; accounts are optional.' },
  '/terms': { file: 'pages/terms.html', nav: 'terms',
    title: 'Terms of Use — RakshaVaani',
    description: 'RakshaVaani terms: guidance, not a guarantee. Risk patterns not detected never proves a message is genuine — pause before you pay.' },
  '/contact': { file: 'pages/contact.html', nav: 'contact', script: '/assets/contact.js',
    title: 'Contact — RakshaVaani',
    description: 'Contact RakshaVaani: questions, fraud patterns to add, bug reports — via the public GitHub project.' },
  '/profile': { file: 'pages/profile.html', nav: 'profile', script: '/assets/profile.js',
    title: 'Your profile — RakshaVaani',
    description: 'Your RakshaVaani profile: a local profile on this device, plus an optional account (account ID + pairing code) that syncs contacts and settings.' },
  '/notifications': { file: 'pages/notifications.html', nav: 'notifications', script: '/assets/notifications.js',
    title: 'Notifications — RakshaVaani',
    description: 'On-device RakshaVaani notifications: check verdicts and scores only, never message text.' },
  '/offline': { file: 'pages/offline.html', nav: 'help', script: '/assets/offline.js',
    title: 'You are offline — RakshaVaani',
    description: 'Offline emergency steps. RakshaVaani never guesses a verdict offline — pause before you pay.' },
};
// Canonical redirects for legacy / alias URLs.
const REDIRECTS = {
  '/index.html': '/', '/home': '/', '/offline.html': '/offline',
  '/check/result': '/result', '/guide': '/help', '/codeword': '/family',
  '/account': '/profile', '/login': '/profile', '/signup': '/profile',
  '/legal': '/terms',
};
const KNOWN_ROUTES = {
  '/api/health': ['GET'], '/api/session': ['GET'], '/api/samples': ['GET'],
  '/api/analyze': ['POST'], '/api/whatsapp-forward/simulate': ['POST'],
  '/api/family-alert/simulate': ['POST'], '/api/codeword/check': ['POST'],
  '/api/guidance': ['GET'], '/api/history': ['GET', 'DELETE'],
  // Round 3 (4.2.0): real alert delivery, offline SOS, pilot accounts.
  '/api/push/vapid-public-key': ['GET'],
  '/api/push/subscribe': ['POST'], '/api/push/unsubscribe': ['POST'],
  '/api/family-alert/send': ['POST'],
  '/api/alerts': ['GET'],
  '/api/sos': ['GET', 'POST'],
  '/api/account/create': ['POST'], '/api/account/login': ['POST'],
  '/api/account/logout': ['POST'], '/api/account/me': ['GET'],
  '/api/account/data': ['GET', 'PUT'], '/api/account/alerts': ['GET'],
  '/api/account': ['DELETE'],
};
export const VERSION = '4.3.0';
export const PORT = Number(process.env.PORT || 4174);
export const HOST = process.env.HOST || '127.0.0.1'; // localhost by default
// Persistent storage (4.3.0): a Vercel Blob store when configured — see
// src/blob-store.mjs. Without BLOB_READ_WRITE_TOKEN (or OIDC via a
// connected store) the stores keep their file/memory behaviour and
// /api/session reports the real backend, so nobody mistakes ephemeral
// memory for persistence.
export const blobConfig = blobConfigFromEnv();
export const blobBackend = blobBackendFromEnv();
export const history = new HistoryLog(
  process.env.RAKSHAVAANI_HISTORY || join(here, '..', 'data', 'history.jsonl'),
  { backend: blobBackend },
);
export const alerts = new AlertStore(process.env.RAKSHAVAANI_ALERTS || join(here, '..', 'data', 'alerts.json'), { backend: blobBackend });
export const subscriptions = new SubscriptionStore(process.env.RAKSHAVAANI_PUSH_SUBSCRIPTIONS || join(here, '..', 'data', 'push-subscriptions.json'), { backend: blobBackend });
export const sosLog = new SosLog(process.env.RAKSHAVAANI_SOS || join(here, '..', 'data', 'sos.jsonl'), { backend: blobBackend });
export const accounts = new AccountStore(process.env.RAKSHAVAANI_ACCOUNTS || join(here, '..', 'data', 'accounts.json'), { backend: blobBackend });
// Aliases used by the Round 3 route handlers below.
const alertStore = alerts;
const subscriptionStore = subscriptions;
const accountStore = accounts;
const sosLogStore = sosLog;

const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'content-security-policy':
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; worker-src 'self'; manifest-src 'self'; base-uri 'none'; frame-ancestors 'none'",
};

function json(res, status, body, extra = {}) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...SECURITY_HEADERS, ...extra,
  });
  res.end(JSON.stringify(body));
}

async function readJson(req) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 100_000) {
      const err = new Error('request body too large');
      err.status = 413;
      throw err;
    }
  }
  if (!raw.trim()) return {};
  try {
    return JSON.parse(raw);
  } catch {
    const err = new Error('invalid JSON body');
    err.status = 400;
    throw err;
  }
}

const truthy = (v) => v === true || v === '1' || v === 'true';
const CODEWORD_STATUSES = ['verified', 'mismatch', 'missing', 'not_set'];

function tokenOk(req, token) {
  if (!token) return true;
  const header = req.headers.authorization ?? '';
  const presented = header.startsWith('Bearer ')
    ? header.slice(7) : (req.headers['x-rakshavaani-token'] ?? '');
  const a = Buffer.from(String(presented));
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Pilot-account identity for this request (header x-rakshavaani-account), or null. */
async function accountFromReq(req, store = accounts) {
  const t = req.headers['x-rakshavaani-account'];
  if (!t || typeof t !== 'string') return null;
  return store.accountForToken(t);
}

/** Optional protector phone: digits and a leading +, 7–15 chars. */
function validPhone(v) {
  if (v === undefined || v === null || v === '') return null;
  const s = String(v).replace(/[\s()-]/g, '');
  return /^\+?\d{7,15}$/.test(s) ? s : false;
}

/** Fixed-window per-IP rate limiter. Returns retryAfterSeconds or 0. */
export function makeRateLimiter({ max = 120, windowMs = 60_000 } = {}) {
  const buckets = new Map();
  return (key, now = Date.now()) => {
    const bucket = buckets.get(key);
    if (!bucket || now - bucket.start >= windowMs) {
      buckets.set(key, { start: now, count: 1 });
      return 0;
    }
    bucket.count++;
    if (bucket.count > max) return Math.max(1, Math.ceil((bucket.start + windowMs - now) / 1000));
    return 0;
  };
}


let layoutCache = null;
async function renderPage(route, page) {
  if (!layoutCache) layoutCache = await readFile(join(publicDir, 'partials/layout.html'), 'utf8');
  const content = await readFile(join(publicDir, page.file), 'utf8');
  return layoutCache
    .replaceAll('{{TITLE}}', page.title)
    .replaceAll('{{DESCRIPTION}}', page.description)
    .replaceAll('{{ROUTE}}', route)
    .replaceAll('{{VERSION}}', VERSION)
    .replace('{{PAGE_SCRIPT}}', page.script
      ? `<script src="${page.script}" defer></script>` : '')
    .replace('{{CONTENT}}', content)
    // Mark every nav link for this module active (top nav, sidebar, bottom nav).
    .replaceAll(`data-nav="${page.nav}"`, `data-nav="${page.nav}" aria-current="page"`);
}
const etagOf = (body) => '"' + createHash('sha256').update(body).digest('hex').slice(0, 32) + '"';
const etagMatches = (req, etag) => {
  const header = req.headers['if-none-match'];
  return Boolean(header) && header.split(',').map((t) => t.trim().replace(/^W\//, ''))
    .some((t) => t === etag || t === '*');
};
async function sendPage(req, res, route, page, status = 200) {
  const body = Buffer.from(await renderPage(route, page));
  const etag = etagOf(body);
  if (status === 200 && etagMatches(req, etag)) {
    res.writeHead(304, { etag, 'cache-control': 'no-cache', ...SECURITY_HEADERS });
    res.end();
    return;
  }
  res.writeHead(status, {
    'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache',
    etag, 'content-length': body.length, ...SECURITY_HEADERS,
  });
  res.end(req.method === 'HEAD' ? undefined : body);
}

export function createAppServer({
  historyLog = history,
  token = process.env.RAKSHAVAANI_TOKEN || '',
  rateLimit = { max: Number(process.env.RAKSHAVAANI_RATE_MAX || 120), windowMs: 60_000 },
} = {}) {
  const limiter = makeRateLimiter(rateLimit);
  return createServer(async (req, res) => {
    try {
      res.setHeader('x-request-id', randomUUID());
      const url = new URL(req.url, 'http://localhost');
      const path = url.pathname;

      const retryAfter = limiter(req.socket.remoteAddress ?? 'unknown');
      if (retryAfter) {
        return json(res, 429, { error: 'rate limit exceeded, retry later', code: 'rate_limited' },
          { 'retry-after': String(retryAfter) });
      }
      if (path.startsWith('/api/') && path !== '/api/health' && path !== '/api/session'
        && !tokenOk(req, token)) {
        return json(res, 401, { error: 'unauthorized: send Authorization: Bearer <RAKSHAVAANI_TOKEN>', code: 'unauthorized' },
          { 'www-authenticate': 'Bearer' });
      }

      const redirectTo = REDIRECTS[path]
        || (path.length > 1 && path.endsWith('/') && PAGE_ROUTES[path.slice(0, -1)]
          ? path.slice(0, -1) : null);
      if ((req.method === 'GET' || req.method === 'HEAD') && redirectTo) {
        res.writeHead(301, { location: redirectTo + url.search, ...SECURITY_HEADERS });
        res.end();
      } else if ((req.method === 'GET' || req.method === 'HEAD') && PAGE_ROUTES[path]) {
        await sendPage(req, res, path, PAGE_ROUTES[path]);
      } else if ((req.method === 'GET' || req.method === 'HEAD') && STATIC_FILES[path]) {
        const asset = STATIC_FILES[path];
        const body = await readFile(join(publicDir, asset.file));
        const etag = etagOf(body);
        if (etagMatches(req, etag)) {
          res.writeHead(304, {
            etag, 'cache-control': asset.cache, ...SECURITY_HEADERS, ...(asset.headers || {}),
          });
          res.end();
        } else {
          res.writeHead(200, {
            'content-type': asset.type, 'cache-control': asset.cache, etag,
            'content-length': body.length, ...SECURITY_HEADERS, ...(asset.headers || {}),
          });
          res.end(req.method === 'HEAD' ? undefined : body);
        }
      } else if (req.method === 'GET' && path === '/api/health') {
        json(res, 200, { ok: true, service: 'rakshavaani', version: VERSION });
      } else if (req.method === 'GET' && path === '/api/session') {
        // Round 3 (4.2.0): pilot accounts exist now. Anonymous callers still
        // get account: null; a valid account token returns the public account.
        const account = await accountFromReq(req, accountStore);
        json(res, 200, {
          ok: true, version: VERSION,
          mode: token ? 'token' : 'open',
          authenticated: token ? tokenOk(req, token) : true,
          account,
          accountsAvailable: true,
          pushConfigured: Boolean(vapidKeysFromEnv()),
          alertStorage: alertStore.storage,
          accountStorage: accountStore.storage,
          historyStorage: historyLog.storage,
          sosStorage: sosLogStore.storage,
          subscriptionStorage: subscriptionStore.storage,
          // Persistent-storage truth: 'blob' only when a Blob backend is
          // actually configured; 'local' means files on disk locally and
          // per-instance memory on serverless (ephemeral).
          storageBackend: blobBackend ? 'blob' : 'local',
          blob: {
            configured: Boolean(blobBackend),
            storeKnown: Boolean(blobConfig?.storeId),
            storeConnected: Boolean(blobConfig?.configured),
            auth: blobConfig ? blobConfig.kind : null,
          },
        });
      } else if (req.method === 'GET' && path === '/api/samples') {
        json(res, 200, { samples: SAMPLES });
      } else if (req.method === 'POST' && path === '/api/analyze') {
        const body = await readJson(req);
        if ('codeWord' in body || 'codeWordResponse' in body) {
          return json(res, 400, {
            error: 'code word is on-device only and must never be transmitted; send codeWordStatus instead',
            code: 'codeword_must_not_be_transmitted',
          });
        }
        if (typeof body.text !== 'string') {
          return json(res, 400, { error: 'body.text (string) is required', code: 'text_required' });
        }
        if (body.codeWordStatus !== undefined && !CODEWORD_STATUSES.includes(body.codeWordStatus)) {
          return json(res, 400, { error: `codeWordStatus must be one of ${CODEWORD_STATUSES.join('/')}`, code: 'invalid_codeword_status' });
        }
        if (body.text.length > 20_000) {
          return json(res, 400, {
            error: 'message is too long to check; paste just the suspicious part',
            code: 'text_too_long',
          });
        }
        const result = analyzeTranscript(body.text, {
          codeWordStatus: body.codeWordStatus,
          moneySent: truthy(body.moneySent),
          otpShared: truthy(body.otpShared),
        });
        // History OFF by default — explicit opt-in only, metadata only.
        let historyEntry = null;
        if (body.save === true && body.text.trim()) {
          historyEntry = await historyLog.append(result, body.text);
        }
        json(res, 200, { ...result, historyEntry, historySaved: Boolean(historyEntry) });
      } else if (req.method === 'POST'
        && (path === '/api/whatsapp-forward/simulate' || path === '/api/family-alert/simulate')) {
        const body = await readJson(req);
        if ('codeWord' in body || 'codeWordResponse' in body) {
          return json(res, 400, {
            error: 'code word is on-device only and must never be transmitted; send codeWordStatus instead',
            code: 'codeword_must_not_be_transmitted',
          });
        }
        if (typeof body.text !== 'string' || !body.text.trim()) {
          return json(res, 400, { error: 'body.text (string) is required', code: 'text_required' });
        }
        json(res, 200, simulateForwardCheck({
          text: body.text,
          source: body.source,
          protectedLabel: typeof body.protectedLabel === 'string' ? body.protectedLabel.slice(0, 60) : undefined,
          protectorLabel: typeof body.protectorLabel === 'string' ? body.protectorLabel.slice(0, 60) : undefined,
          consentToAlert: truthy(body.consentToAlert),
          moneySent: truthy(body.moneySent),
          otpShared: truthy(body.otpShared),
          codeWordStatus: CODEWORD_STATUSES.includes(body.codeWordStatus) ? body.codeWordStatus : undefined,
        }));
      } else if (req.method === 'GET' && path === '/api/push/vapid-public-key') {
        const keys = vapidKeysFromEnv();
        json(res, 200, { configured: Boolean(keys), publicKey: keys ? keys.publicKey : null });
      } else if (req.method === 'POST' && path === '/api/push/subscribe') {
        const body = await readJson(req);
        const err = validSubscription(body.subscription);
        if (err) return json(res, 400, { error: err, code: 'invalid_subscription' });
        const account = await accountFromReq(req, accountStore);
        await subscriptionStore.add(body.subscription, account ? account.id : null);
        json(res, 200, { ok: true, subscribed: true, pushConfigured: Boolean(vapidKeysFromEnv()) });
      } else if (req.method === 'POST' && path === '/api/push/unsubscribe') {
        const body = await readJson(req);
        if (typeof body.endpoint !== 'string') {
          return json(res, 400, { error: 'body.endpoint (string) is required', code: 'endpoint_required' });
        }
        await subscriptionStore.remove(body.endpoint);
        json(res, 200, { ok: true, subscribed: false });
      } else if (req.method === 'POST' && path === '/api/family-alert/send') {
        // Real delivery (Round 3): same verdict + consent gate as the
        // simulation, but the alert is actually sent via Web Push / SMS
        // webhook and its delivery status is recorded and returned.
        const body = await readJson(req);
        if ('codeWord' in body || 'codeWordResponse' in body) {
          return json(res, 400, {
            error: 'code word is on-device only and must never be transmitted; send codeWordStatus instead',
            code: 'codeword_must_not_be_transmitted',
          });
        }
        if (typeof body.text !== 'string' || !body.text.trim()) {
          return json(res, 400, { error: 'body.text (string) is required', code: 'text_required' });
        }
        const phone = validPhone(body.protectorPhone);
        if (phone === false) {
          return json(res, 400, { error: 'protectorPhone must be a phone number (7–15 digits)', code: 'invalid_phone' });
        }
        const account = await accountFromReq(req, accountStore);
        const simulated = simulateForwardCheck({
          text: body.text, source: body.source,
          protectedLabel: typeof body.protectedLabel === 'string' ? body.protectedLabel.slice(0, 60) : undefined,
          protectorLabel: typeof body.protectorLabel === 'string' ? body.protectorLabel.slice(0, 60) : undefined,
          consentToAlert: truthy(body.consentToAlert),
          moneySent: truthy(body.moneySent), otpShared: truthy(body.otpShared),
          codeWordStatus: CODEWORD_STATUSES.includes(body.codeWordStatus) ? body.codeWordStatus : undefined,
        });
        if (!simulated.familyAlert.shouldAlert) {
          return json(res, 200, { ...simulated, mock: false, alert: null });
        }
        // The simulation's wording is mock wording — a real send must not
        // claim "mock" anywhere in its response.
        simulated.familyAlert.status = 'sent';
        simulated.familyAlert.alert = null; // the real record is top-level `alert`
        const alertStep = simulated.flow.find((f) => f.id === 'family_alert');
        if (alertStep) alertStep.label = 'Family alert loop: protector alerted for real — delivery status below';
        simulated.disclaimer = 'Real alert: the verdict only was sent to the protector — never the message text, codes or account numbers. Delivery status is shown on the Family page.';
        const record = await alertStore.create({
          kind: 'family-alert', analysis: simulated.analysis,
          protectedLabel: body.protectedLabel, protectorLabel: body.protectorLabel,
          accountId: account ? account.id : null,
        });
        const delivered = await deliverAlert(alertStore, record, {
          analysis: simulated.analysis,
          subscriptions: await subscriptionStore.list(account ? account.id : undefined),
          smsTo: phone,
        });
        json(res, 200, { ...simulated, mock: false, alert: delivered,
          alertText: alertText({ analysis: simulated.analysis, protectedLabel: body.protectedLabel }) });
      } else if (req.method === 'GET' && path === '/api/alerts') {
        const account = await accountFromReq(req, accountStore);
        const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit') || 50) || 50));
        json(res, 200, { alerts: await alertStore.list(limit, account ? account.id : undefined),
          storage: alertStore.storage });
      } else if (req.method === 'POST' && path.startsWith('/api/alerts/')) {
        const [, , , id, action] = path.split('/');
        const body = action === 'ack' || action === 'channel-sent' ? await readJson(req) : {};
        let updated = null;
        if (action === 'received') updated = await alertStore.markReceived(id, body.via ?? 'push');
        else if (action === 'ack') updated = await alertStore.acknowledge(id, typeof body.action === 'string' ? body.action.slice(0, 40) : null);
        else if (action === 'channel-sent' && ['sms-phone', 'sms-webhook', 'push'].includes(body.channel)) {
          updated = await alertStore.addAttempt(id, { channel: body.channel, status: 'sent',
            detail: body.detail ? String(body.detail).slice(0, 200) : 'Confirmed in-app by the family.' });
          if (updated && updated.status === 'queued') updated = await alertStore.update(id, { status: 'sent' });
        }
        if (!updated) return json(res, 404, { error: 'alert not found', code: 'not_found' });
        json(res, 200, { alert: updated });
      } else if (req.method === 'POST' && path === '/api/sos') {
        const body = await readJson(req);
        let sos;
        try {
          sos = makeSos({ location: body.location, verdictRef: typeof body.verdictRef === 'string' ? body.verdictRef.slice(0, 80) : null,
            protectedLabel: typeof body.protectedLabel === 'string' ? body.protectedLabel.slice(0, 60) : null });
        } catch (err) {
          return json(res, 400, { error: err.message, code: 'invalid_sos' });
        }
        sos.status = 'sent';
        sos.sentAt = new Date().toISOString();
        await sosLogStore.append(sos);
        // An SOS also fires the family alert pipeline (verdict-only, consent
        // required) so the protector actually gets it.
        let alert = null;
        if (truthy(body.consentToAlert)) {
          const account = await accountFromReq(req, accountStore);
          const analysis = { verdict: 'sos', verdictLabel: 'SOS raised', score: 100, level: 'critical',
            categories: ['sos'] };
          const record = await alertStore.create({ kind: 'sos', analysis,
            protectedLabel: body.protectedLabel, protectorLabel: body.protectorLabel,
            accountId: account ? account.id : null });
          alert = await deliverAlert(alertStore, record, {
            analysis, subscriptions: await subscriptionStore.list(account ? account.id : undefined),
            smsTo: validPhone(body.protectorPhone) || null,
          });
        }
        json(res, 200, { sos, alert });
      } else if (req.method === 'GET' && path === '/api/sos') {
        const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit') || 50) || 50));
        json(res, 200, { sos: await sosLogStore.list(limit), storage: sosLogStore.storage });
      } else if (req.method === 'POST' && path === '/api/account/create') {
        const body = await readJson(req);
        try {
          const created = await accountStore.create({ displayName: body.displayName, role: body.role });
          json(res, 201, { ...created, storage: accountStore.storage,
            warning: 'Save the pairing code now — it is shown once and cannot be recovered. It is the only way to sign in on another device.' });
        } catch (err) {
          json(res, 400, { error: err.message, code: 'invalid_account' });
        }
      } else if (req.method === 'POST' && path === '/api/account/login') {
        const body = await readJson(req);
        const result = await accountStore.login(body.accountId, body.pairingCode);
        if (result.error) {
          return json(res, result.rateLimited ? 429 : 401,
            { error: result.error, code: result.rateLimited ? 'rate_limited' : 'invalid_login' });
        }
        json(res, 200, { ...result, storage: accountStore.storage });
      } else if (req.method === 'POST' && path === '/api/account/logout') {
        const t = req.headers['x-rakshavaani-account'];
        if (typeof t === 'string') await accountStore.logout(t);
        json(res, 200, { ok: true });
      } else if (req.method === 'GET' && path === '/api/account/me') {
        const account = await accountFromReq(req, accountStore);
        if (!account) return json(res, 401, { error: 'sign in with your account ID + pairing code', code: 'unauthorized' });
        json(res, 200, { account });
      } else if (req.method === 'GET' && path === '/api/account/data') {
        const account = await accountFromReq(req, accountStore);
        if (!account) return json(res, 401, { error: 'sign in with your account ID + pairing code', code: 'unauthorized' });
        json(res, 200, { data: await accountStore.getData(account.id), storage: accountStore.storage });
      } else if (req.method === 'PUT' && path === '/api/account/data') {
        const account = await accountFromReq(req, accountStore);
        if (!account) return json(res, 401, { error: 'sign in with your account ID + pairing code', code: 'unauthorized' });
        const body = await readJson(req);
        if ('codeWord' in body || 'codeWordHash' in body) {
          return json(res, 400, { error: 'the family code word must never be sent to the server', code: 'codeword_must_not_be_transmitted' });
        }
        try {
          json(res, 200, { data: await accountStore.setData(account.id, body), storage: accountStore.storage });
        } catch (err) {
          json(res, 400, { error: err.message, code: 'invalid_account_data' });
        }
      } else if (req.method === 'GET' && path === '/api/account/alerts') {
        const account = await accountFromReq(req, accountStore);
        if (!account) return json(res, 401, { error: 'sign in with your account ID + pairing code', code: 'unauthorized' });
        const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit') || 50) || 50));
        json(res, 200, { alerts: await alertStore.list(limit, account.id), storage: alertStore.storage });
      } else if (req.method === 'DELETE' && path === '/api/account') {
        const account = await accountFromReq(req, accountStore);
        if (!account) return json(res, 401, { error: 'sign in with your account ID + pairing code', code: 'unauthorized' });
        const t = req.headers['x-rakshavaani-account'];
        if (typeof t === 'string') await accountStore.logout(t);
        json(res, 200, { ok: true, deleted: await accountStore.deleteAccount(account.id) });
      } else if (req.method === 'POST' && path === '/api/codeword/check') {
        // Deliberately gone: comparing on the server would mean transmitting
        // the code word. The UI compares on-device against a stored hash.
        json(res, 410, {
          error: 'code-word check is on-device only; the code word must never be transmitted or stored on a server',
          code: 'codeword_on_device_only',
        });
      } else if (req.method === 'GET' && path === '/api/guidance') {
        const level = ['low', 'medium', 'high', 'critical'].includes(url.searchParams.get('level'))
          ? url.searchParams.get('level') : 'low';
        json(res, 200, {
          level,
          report: REPORT,
          actionPlan: actionPlan(level, {
            moneySent: truthy(url.searchParams.get('moneySent')),
            otpShared: truthy(url.searchParams.get('otpShared')),
            secrecyTell: truthy(url.searchParams.get('secrecyTell')),
          }),
        });
      } else if (req.method === 'GET' && path === '/api/history') {
        const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit') || 50) || 50));
        json(res, 200, { entries: await historyLog.list(limit), stats: await historyLog.stats() });
      } else if (req.method === 'DELETE' && path === '/api/history') {
        await historyLog.clear();
        json(res, 200, { ok: true, cleared: true });
      } else if (KNOWN_ROUTES[path] || STATIC_FILES[path] || PAGE_ROUTES[path] || REDIRECTS[path]) {
        const allow = KNOWN_ROUTES[path] || ['GET', 'HEAD'];
        json(res, 405, { error: 'method not allowed', code: 'method_not_allowed' },
          { allow: allow.join(', ') });
      } else if ((req.method === 'GET' || req.method === 'HEAD') && !path.startsWith('/api/')) {
        await sendPage(req, res, path, {
          file: 'pages/not-found.html', nav: 'home',
          title: 'Page not found — RakshaVaani',
          description: 'That RakshaVaani page does not exist. Open Home, Check, Dashboard, Family or Help instead.',
        }, 404);
      } else {
        json(res, 404, { error: 'not found', code: 'not_found' });
      }
    } catch (err) {
      const status = err.status ?? 500;
      if (status >= 500) console.error('request failed:', err);
      json(res, status, {
        // Never leak internals on 5xx; client errors keep their message.
        error: status < 500 ? String(err?.message ?? err) : 'internal server error',
        code: status === 413 ? 'body_too_large' : status < 500 ? 'bad_request' : 'internal_error',
      });
    }
  });
}

export const server = createAppServer();

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const isLocal = ['127.0.0.1', 'localhost', '::1'].includes(HOST);
  if (!isLocal && !process.env.RAKSHAVAANI_TOKEN) {
    console.error(`Refusing to bind ${HOST} without RAKSHAVAANI_TOKEN set. `
      + 'Set a token, or keep the default localhost bind.');
    process.exit(1);
  }
  server.listen(PORT, HOST, () => {
    console.log(`RakshaVaani: http://${HOST}:${PORT} (WhatsApp-forward / voice-note / share-to-check circuit-breaker)`);
    console.log('API: POST /api/analyze · POST /api/whatsapp-forward/simulate · GET /api/history · GET /api/guidance');
    console.log(process.env.RAKSHAVAANI_TOKEN
      ? 'Auth: RAKSHAVAANI_TOKEN required for /api/* (except health).'
      : 'Auth: no token set (localhost only). Set RAKSHAVAANI_TOKEN before exposing beyond this machine.');
  });
}
export default server;

