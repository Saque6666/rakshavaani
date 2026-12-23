# Auth-ready design (no accounts yet — by design)

RakshaVaani 1.2.0 is **auth-ready, not account-based**. There are no user
accounts, no passwords, no sign-up, and no fake/demo accounts anywhere in the
product. The UI says this plainly in its "Account & sign-in" section. This
document is the contract a future real account system must implement, so the
stub can be replaced without breaking the privacy P0 rules.

## What exists today: operator token / session stub

| Piece | Behaviour |
|---|---|
| `RAKSHAVAANI_TOKEN` env var | Optional shared operator token. Unset = open deployment (server binds `127.0.0.1` by default and refuses a non-localhost bind without a token). Set = every `/api/*` route except `/api/health` and `/api/session` requires `Authorization: Bearer <token>` (or `x-rakshavaani-token`), compared in constant time. |
| `GET /api/session` | Session stub. Always reachable so the UI can explain itself. Returns only `{ ok, version, mode: "open" \| "token", authenticated, account: null, accountsAvailable: false }`. `authenticated` means "this request may use the API" (true in open mode, or when the presented token is valid). It never returns user data, because there are no users. |
| UI token field | Kept in `sessionStorage` only (cleared when the tab closes), sent as a bearer token. Labelled as an operator access token, never as a personal password. |
| Rate limiting | Per-IP fixed window (default 120/min, `RAKSHAVAANI_RATE_MAX`), `429` + `Retry-After` + `code: "rate_limited"`. |
| Error shape | `{ error, code }` on every API error, plus an `x-request-id` response header for support/debugging. 5xx responses never leak internals. |

This token is a **deployment gate**, not identity: everyone with the token is
the same principal, history is per-deployment (metadata-only, opt-in), and the
family code word never leaves the device regardless of auth state.

## Rules any future account system must keep (privacy P0)

1. **No fake accounts.** Until real auth ships, UI and API must keep saying
   accounts do not exist (`account: null`, `accountsAvailable: false`).
2. **Code word stays on-device.** Accounts must never sync, store, or transmit
   the family code word or its hash. Only `codeWordStatus` may reach a server.
3. **History stays opt-in and metadata-only**, now scoped per account, with the
   same 30-day expiry and one-tap delete. Message text is never stored.
4. **Protector alerts stay verdict-only** (verdict + pattern categories + time),
   consent-gated per protected person, revocable, and auditable by them.
5. **Verdict wording is unchanged** by auth tier: "risk patterns detected" /
   "risk patterns not detected", never a guarantee about a message.

## Planned real auth (when a pilot needs it)

- **Identity**: phone-OTP or OIDC (e.g. Google) via a managed provider; no
  home-grown password storage. Protected person and protector are separate
  principals with an explicit, revocable link (both sides consent).
- **Session**: short-lived access token + rotating refresh token in
  `HttpOnly; Secure; SameSite=Lax` cookies (replacing the `sessionStorage`
  operator token in the UI); CSRF token on state-changing routes.
- **Authorisation**: a protector can see only alert metadata for people who
  linked them; a protected person can unlink and delete history at any time.
- **Migration path**: `GET /api/session` gains `account: { id, role }` and
  `accountsAvailable: true`; `mode` becomes `"account"`. The operator token
  remains for self-hosted single-household deployments.
- **Compliance before launch**: DPDP consent + retention notice, protector
  opt-in records, WhatsApp BSP template approval (utility/service only), and
  an abuse/rate-limit review. None of this is claimed as done today.

## Operator checklist

```bash
# Local (default): no token, binds 127.0.0.1
npm start

# Exposed deployment: token required, put HTTPS (reverse proxy / platform) in front
HOST=0.0.0.0 PORT=4174 RAKSHAVAANI_TOKEN='<long random secret>' npm start
curl localhost:4174/api/session            # {"mode":"token","authenticated":false,...}
curl -H 'Authorization: Bearer <secret>' localhost:4174/api/session
```

Rotate the token by changing the env var and restarting; there is no token
store to leak. Never commit a real token — `.env` files are not read by the
server, and no secret belongs in this repo.
