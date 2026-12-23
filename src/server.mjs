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
// API:
//   GET    /api/health
//   GET    /api/session                 (auth-ready stub: token/open mode, no accounts yet)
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
import { timingSafeEqual, randomUUID } from 'node:crypto';
import { analyzeTranscript, SAMPLES } from './detector.mjs';
import { actionPlan, REPORT } from './guidance.mjs';
import { HistoryLog } from './history.mjs';
import { simulateForwardCheck } from './forward-check.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const publicDir = join(here, '..', 'public');
// Static allowlist only — never serve arbitrary paths from disk.
const STATIC_FILES = {
  '/': { file: 'index.html', type: 'text/html; charset=utf-8', cache: 'no-cache' },
  '/index.html': { file: 'index.html', type: 'text/html; charset=utf-8', cache: 'no-cache' },
  '/icon.svg': { file: 'icon.svg', type: 'image/svg+xml', cache: 'public, max-age=86400' },
  '/favicon.ico': { file: 'icon.svg', type: 'image/svg+xml', cache: 'public, max-age=86400' },
  '/manifest.webmanifest': { file: 'manifest.webmanifest', type: 'application/manifest+json; charset=utf-8', cache: 'public, max-age=86400' },
  '/robots.txt': { file: 'robots.txt', type: 'text/plain; charset=utf-8', cache: 'public, max-age=86400' },
  // PWA shell: service worker must never be stale-cached by HTTP caches.
  '/sw.js': { file: 'sw.js', type: 'text/javascript; charset=utf-8', cache: 'no-cache', headers: { 'service-worker-allowed': '/' } },
  '/offline.html': { file: 'offline.html', type: 'text/html; charset=utf-8', cache: 'no-cache' },
  '/icons/icon-192.png': { file: 'icons/icon-192.png', type: 'image/png', cache: 'public, max-age=604800, immutable' },
  '/icons/icon-512.png': { file: 'icons/icon-512.png', type: 'image/png', cache: 'public, max-age=604800, immutable' },
  '/icons/icon-maskable-512.png': { file: 'icons/icon-maskable-512.png', type: 'image/png', cache: 'public, max-age=604800, immutable' },
  '/icons/apple-touch-icon.png': { file: 'icons/apple-touch-icon.png', type: 'image/png', cache: 'public, max-age=604800, immutable' },
};
const KNOWN_ROUTES = {
  '/api/health': ['GET'], '/api/session': ['GET'], '/api/samples': ['GET'],
  '/api/analyze': ['POST'], '/api/whatsapp-forward/simulate': ['POST'],
  '/api/family-alert/simulate': ['POST'], '/api/codeword/check': ['POST'],
  '/api/guidance': ['GET'], '/api/history': ['GET', 'DELETE'],
};
export const VERSION = '2.0.0';
export const PORT = Number(process.env.PORT || 4174);
export const HOST = process.env.HOST || '127.0.0.1'; // localhost by default
export const history = new HistoryLog(
  process.env.RAKSHAVAANI_HISTORY || join(here, '..', 'data', 'history.jsonl'),
);

const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'content-security-policy':
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; worker-src 'self'; manifest-src 'self'; base-uri 'none'; frame-ancestors 'none'",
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

      if ((req.method === 'GET' || req.method === 'HEAD') && STATIC_FILES[path]) {
        const asset = STATIC_FILES[path];
        const body = await readFile(join(publicDir, asset.file));
        res.writeHead(200, {
          'content-type': asset.type, 'cache-control': asset.cache,
          'content-length': body.length, ...SECURITY_HEADERS, ...(asset.headers || {}),
        });
        res.end(req.method === 'HEAD' ? undefined : body);
      } else if (req.method === 'GET' && path === '/api/health') {
        json(res, 200, { ok: true, service: 'rakshavaani', version: VERSION });
      } else if (req.method === 'GET' && path === '/api/session') {
        // Auth-ready stub (see docs/AUTH-READY.md): reports only whether this
        // deployment is token-protected and whether the presented token is
        // valid. There are no user accounts yet — account is always null.
        json(res, 200, {
          ok: true, version: VERSION,
          mode: token ? 'token' : 'open',
          authenticated: token ? tokenOk(req, token) : true,
          account: null, accountsAvailable: false,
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
      } else if (KNOWN_ROUTES[path] || STATIC_FILES[path]) {
        const allow = KNOWN_ROUTES[path] || ['GET', 'HEAD'];
        json(res, 405, { error: 'method not allowed', code: 'method_not_allowed' },
          { allow: allow.join(', ') });
      } else {
        json(res, 404, { error: 'not found', code: 'not_found' });
      }
    } catch (err) {
      const status = err.status ?? 500;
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

