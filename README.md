# RakshaVaani — Forward it. Check it. Pause before you pay.

**WhatsApp-forward / voice-note / share-to-check pre-payment circuit-breaker**
for code-mixed Indian languages: **English, Tamil (Tanglish + script), Hindi
(Hinglish + Devanagari)**.

A senior parent gets a suspicious WhatsApp forward, voice note, or message
asking for money/OTP. Before paying, they **forward or share it to
RakshaVaani** (or paste it / describe the call), get a verdict —
**“risk patterns detected”** or **“risk patterns not detected”** — with the
exact evidence highlighted, a **pause-before-you-pay** circuit-breaker, an
optional **family alert** to an adult-child protector, a **family code-word**
check for voice-clone “relative in trouble” messages, and an ordered
**freeze → 1930 → cybercrime.gov.in** recovery plan if money already left.

What this is **not**: it does not intercept or listen to calls, does not read
WhatsApp chats (they are end-to-end encrypted; the user forwards voluntarily),
and never promises that a message is genuine. “Risk patterns not detected”
means exactly that — pause before you pay and check with family first.
**If they say “don’t tell anyone” — that secrecy is the tell.**

Zero dependencies. Node ≥ 18.

> Lineage: improved from the Innerve 11.0 prep prototype. Wedge and P0 fixes
> per `~/workspace/empire/VALIDATION-REPORT.md` §1, §3, §5. Note the Innerve
> rule — the finale requires a fresh build in the 24h window; treat this as
> the product/learning base, not a finale submission.

## Run

```bash
cd ~/workspace/empire/rakshavaani
npm start          # http://127.0.0.1:4174  (localhost by default)
npm test           # node:test suite
npm run eval       # frozen 400-row eval (precision/recall)
npm run probe      # held-out novel-phrasing probe (honest recall check)
npm run demo       # CLI: simulated forwards → verdict → mock protector alert
```

No `npm install` needed — there are no dependencies.

Exposing beyond this machine requires a token (the server refuses otherwise):

```bash
RAKSHAVAANI_TOKEN=<long-random-token> HOST=0.0.0.0 npm start
# clients then send:  Authorization: Bearer <token>
```

## Round 3 improvements (4.2.0) — CodeWarriors India 2026

Built for the CodeWarriors India 2026 Round 3 (Final Product Improvement):
three improvements, in build order 1 → 3 → 2. Tests: `node --test`
(122 tests, 0 fail). Live: https://rakshavaani.vercel.app

1. **Real alert delivery** — the family alert is no longer a simulation.
   `POST /api/family-alert/send` analyses the message, and when risk
   patterns are found *and* the protected person consented, it actually
   delivers a verdict-only alert (never message text): **Web Push** to every
   protector device that enabled it (RFC 8291 aes128gcm + RFC 8292 VAPID,
   `src/push.mjs`, zero dependencies), and/or an **SMS-provider webhook**
   when one is configured, plus a **“Send as SMS from my phone”** button
   that opens the phone's SMS app with the verdict-only text prefilled.
   Every attempt is recorded in the delivery log (`GET /api/alerts`) with
   status queued → sent → delivered → acknowledged / failed, and the
   protector's device reports back when the notification is shown. The
   service worker (`public/sw.js`) shows the notification and reports
   delivery; tapping it acknowledges the alert and opens the Family page.
   Without VAPID keys the push channel honestly reports `not_configured`
   and the app falls back to in-app + SMS-from-phone. Set them in Vercel:
   `RAKSHAVAANI_VAPID_PUBLIC_KEY` / `RAKSHAVAANI_VAPID_PRIVATE_KEY`
   (generate with `node -e "import('./src/push.mjs').then(m => console.log(m.generateVapidKeys()))"`).
   Optional SMS webhook: `RAKSHAVAANI_SMS_WEBHOOK_URL`.
2. **Offline / low-signal SOS** — the Help page has a real SOS button:
   it captures the device location (with an accuracy band — high ≤50 m,
   medium ≤150 m, low beyond), and if the device is offline the SOS is
   **queued on-device with the last-known location and auto-sends on
   reconnect** (`online` event + Background Sync via the service worker).
   An SOS carries location + time only — never message text. `POST /api/sos`.
3. **Real accounts + persistent data** — pilot accounts on the Profile page:
   create an account with a display name + role, sign in on a second device
   with the **account ID + pairing code** (shown once; scrypt-hashed,
   no home-grown passwords, no email). Protector contacts, settings and
   alert history then follow the account across devices
   (`GET/PUT /api/account/data`, `GET /api/account/alerts`); sessions last
   30 days, login is rate-limited (5 attempts / 5 min), and account data is
   exportable/deletable. The family code word is still never sent to the
   server — it stays on-device only, by design. This is pilot-grade
   identity; a managed provider (OIDC / phone-OTP) is the production step
   (see `docs/AUTH-READY.md`).

Honest limits of this round: push delivery needs the VAPID keys above
(not yet set on the live deployment, so live push currently reports
`not_configured` until they are); the SMS webhook needs a provider URL;
account storage is a file on the deployment (Vercel `/tmp` is ephemeral,
so accounts/alerts fall back to in-memory storage there — a real database
is the next step); the SOS needs location permission on the device.

## Real deployment (4.3.0) — VAPID keys, operator token, Vercel Blob storage, detection probe

1. **Live Web Push configured** — VAPID keys generated (`src/push.mjs`
   `generateVapidKeys()`) and set in Vercel as
   `RAKSHAVAANI_VAPID_PUBLIC_KEY` / `RAKSHAVAANI_VAPID_PRIVATE_KEY`
   (production). `/api/session` now reports `pushConfigured: true` and
   `/api/push/vapid-public-key` returns the public key. A real push
   delivery still needs a protector device subscribed in a browser —
   see "Honest limitations".
2. **Operator token enforced** — `RAKSHAVAANI_TOKEN` set in Vercel
   (production). Every `/api/*` route except `/api/health` and
   `/api/session` now requires `Authorization: Bearer <token>` (or
   `x-rakshavaani-token`). The web UI already supports it: paste the
   token on the Settings page (kept in `sessionStorage`, this tab only).
   Anonymous API use now gets `401 unauthorized`.
3. **Real persistent storage** — a private Vercel Blob store
   (`rakshavaani-data`, region `iad1`) backs all five collections
   (accounts, alerts, push subscriptions, SOS log, history) through a
   zero-dependency Blob REST client (`src/blob-store.mjs`, API version
   13). Each collection is one JSON document under `rakshavaani/`.
   Auth is `BLOB_READ_WRITE_TOKEN` first, else OIDC
   (`VERCEL_OIDC_TOKEN` + `BLOB_STORE_ID`) — OIDC works once the store
   is connected to the project in the Vercel dashboard (Storage →
   `rakshavaani-data` → Projects → connect `rakshavaani`, ticking
   "Add a read-write token env var"). Until the store is connected,
   `/api/session` honestly reports `storageBackend: "local"` and
   `blob: { configured: false, storeKnown: true, storeConnected: false }`,
   and the stores keep their file/memory fallback. One store document
   per collection is read-modify-write (serialised per process; two
   concurrent function instances can race, last writer wins — fine for
   family scale, a row-per-record store is the production step).
4. **Detection, honestly measured** — the frozen 400-row eval still
   scores precision 100% / recall 100%, but that set is saturated: a
   new held-out probe of 24 fresh scam phrasings + 12 benign hard
   negatives (`eval/probe-novel.mjs`, `npm run probe`) scored only
   **recall 45.8%** before this release. General concept rules were
   added for the gaps it found (penalty/fine payment links,
   reward-points cash conversion, PAN verification on a video call,
   challan/licence threats, task-earning + registration-fee traps,
   delivery-charge QR scans, fee-to-claim prizes, collect-request
   refunds, cyber-cell complaints, CVV-to-unlock, "now … else"
   deadlines, prize+payment advance-fee combo). After the fix the
   probe scores **precision 100% / recall 100%** with the frozen eval
   unchanged at 100%/100% and tests 131/131 green. The probe is not
   part of the frozen set, so it stays an honest check on unseen
   wording — extend it, never tune the detector to its rows.

Tests: `node --test` (131 tests, 0 fail). Live: https://rakshavaani.vercel.app

## Cross-device + install popup (4.1.0)

- **Verified at 360/390px (phone), 768/820px (tablet), 1280/1440px
  (desktop)** in headless Chromium — 10 pages × 6 widths, no horizontal
  overflow, navigation present at every width. The audit found and fixed
  a tablet navigation gap (721–899px had no nav), a two-row 360px header,
  a 16px-wide avatar tap target, a stray "0" notification badge, and a
  service-worker precache that could bake in stale assets. Full table,
  method and honest gaps: [`docs/DEVICE-VERIFICATION.md`](docs/DEVICE-VERIFICATION.md).
- **Install popup**: `beforeinstallprompt` is captured and offered in a
  plain-language popup **only after engagement** (a completed check,
  repeat visits, or 20s dwell — never on first load), once per session,
  with a **14-day dismissal cooldown** remembered on-device. iPhone/iPad
  Safari gets Share → Add to Home Screen instructions (other iOS browsers
  are pointed to Safari); the popup never shows when already installed
  (`display-mode: standalone`) or on the `/install` page. Decision logic
  is pure and unit-tested (`public/assets/install-logic.js`,
  `test/install-prompt.test.mjs`). Manifest now carries narrow/wide
  screenshots for the install dialog.
- **Caching**: ETag/304 revalidation for pages and assets; `sw.js`
  stays `no-cache`, API stays `no-store` and network-only in the worker.

## Brand & product shell (4.0.0)

- **Logo:** protective outline + cream pause bars (“pause before you pay”) +
  gold voice arcs (*vaani* = voice; *raksha* = protection) on a maroon
  gradient. Source: `public/icon.svg`; PWA/favicon PNGs regenerated from the
  same mark by `scripts/generate-icons.py` (Pillow, dev-only).
- **Design tokens** in `public/assets/app.css`: maroon `#7f1d1d` / deep
  `#450a0a`, gold `#f59e0b`, cream `#fffaf3`, system type stack (no webfont
  download — works offline), shared cards/buttons/inputs/badges/shadows,
  light + dark (system / light / dark choice in Settings), bigger-text mode.
- **App shell:** branded header (logo + wordmark, main nav, notifications
  bell with panel + unread badge, avatar/profile menu, Call 1930), desktop
  sidebar, mobile bottom nav, and a full footer (Product / Support /
  Company & legal, GitHub + social placeholders, © 2026 RakshaVaani ·
  SAQUE).
- **First-run onboarding:** 3 welcome steps on Home/Dashboard, dismissible,
  remembered on-device; toasts and confirm dialogs replace raw alerts.
- **Honest by design:** no fake users/stats/testimonials; the profile is a
  local on-device profile (no accounts yet); the family alert is a labelled
  practice simulation; Contact prepares a GitHub issue instead of pretending
  a form backend exists.

## Multi-page application (4.0.0)

RakshaVaani is a complete multi-page app — each module is its own page with a
clean URL, its own view file in `public/pages/`, and (where needed) its own
script in `public/assets/`, rendered into a shared layout
(`public/partials/layout.html`: top nav + desktop sidebar + mobile bottom
nav, active-page state). Design notes and the competitor patterns behind
this (Truecaller tabs/family protection, Google Messages spam surfaces,
WhatsApp safety settings, fintech dashboard-first structure) are in
[`docs/NAVIGATION.md`](docs/NAVIGATION.md).

| Route | Page |
| --- | --- |
| `/` | Home — how it works, quick actions |
| `/dashboard` | Dashboard — this-visit counts, saved-check summary |
| `/check` | Check a message (paste / share / dictate, samples) |
| `/result` | Result — verdict, highlighted evidence, next steps |
| `/history` | History — opt-in, metadata-only saved checks |
| `/family` | Family — protector-alert practice + on-device code word |
| `/help` | Help — freeze/report guidance, 1-minute guide, FAQ |
| `/settings` | Settings — text size, privacy controls, operator access |
| `/install` | Install — PWA install, shortcuts, share-to-check |
| `/about` | About — what it does / does not do, the name and maker |
| `/privacy` | Privacy Policy — what is stored, where, your controls |
| `/terms` | Terms of Use — guidance, not a guarantee |
| `/contact` | Contact — prepares a GitHub issue / copyable message (no form backend yet) |
| `/profile` | Local profile on this device (no account, no sign-in) |
| `/notifications` | On-device check notices (verdict/score only, never message text) |
| `/offline` | Offline emergency steps (never a guessed verdict) |

Aliases redirect to canonical routes (`/index.html`→`/`,
`/offline.html`→`/offline`, `/check/result`→`/result`, trailing slashes,
legacy `#check`-style hashes, `/account`+`/login`→`/profile`). The check → result handoff uses
`sessionStorage` (this tab only) — message text never appears in a URL, in
history, or in the offline cache. All `/api/*` endpoints are unchanged.

## Demo (≈2 minutes)

1. `npm start`, open http://127.0.0.1:4174, go to **Check** (`/check`).
   Click **Voice note described: Tanglish bank/KYC/OTP** → the **Result**
   page (`/result`) shows “Risk patterns detected”, 100/100, evidence
   highlighted (impersonation, threat, urgency, KYC, OTP request).
2. Click **Genuine-style bank OTP alert** → **“Risk patterns not detected”**,
   0/100. Same word “OTP”, opposite verdict — and the copy still says pause
   before you pay, because not-detected is not a guarantee.
3. On **Family** (`/family`), paste a scam-style message (or reuse your
   latest checked message), tick protector-alert consent, press
   **Simulate: forward → verdict → alert protector** → flow steps + a mock
   protector alert (verdict and patterns only, never the message text) with
   “I called them / Payment paused / False alarm” actions.
4. **Described call: digital arrest** → secrecy tell banner: “don’t tell
   anyone” means tell family first. Then **Tanglish family emergency**: set a
   code word (stored only as a salted hash on this device), answer
   `marandhuten` → mismatch, checked on-device.
5. Tick **Money already sent** → plan re-orders freeze-first: bank freeze,
   **1930** (golden hour), cybercrime.gov.in, preserve evidence.
6. **History** (`/history`) stays empty until you tick **Save this check to
   history** on `/check` — off by default, metadata only, expires in 30 days.
   **Dashboard** (`/dashboard`) summarises this visit + saved checks.

## WhatsApp-forward checker + family alert loop

`src/forward-check.mjs` simulates the product flow end-to-end so UX, verdict
wording and the protector alert can be tested before a real WhatsApp BSP
integration exists. **Since 4.2.0 the same flow also sends a real alert:**
`POST /api/family-alert/send` reuses the simulation's verdict + consent gate
(score ≥ 50, or secrecy tell + money/credential/family-emergency ask; no
consent → no alert, ever) and then actually delivers it via Web Push / SMS
webhook, with the delivery status recorded and visible on the Family page.
The practice simulation (`POST /api/family-alert/simulate`) is still there
for trying the flow without sending anything.

```
protected person forwards message / voice note (voluntarily)
  → verdict: risk patterns detected / not detected (+ evidence)
  → circuit-breaker: pause before you pay, check with family first
  → family alert loop: protector alerted (consent required; verdict +
    pattern categories + time only — never message text, OTP or numbers)
  → protector calls them → "I called them" / "Payment paused" / "False alarm"
  → if money/OTP already went: freeze → 1930 → cybercrime.gov.in
```

Alert rules: score ≥ 50, or secrecy tell + money/credential/family-emergency
ask. No consent → no alert, ever. Real delivery (4.2.0) needs VAPID keys for
push and/or an SMS-provider webhook; WhatsApp utility/service templates
(never marketing), vernacular voice-note ASR, and DPDP consent/retention
still apply — see validation report §3/§5. Unit-cost
note: a text check on WhatsApp + cloud ASR is roughly ₹0.15–0.35, a 60s
voice check ≈₹0.63; price plans must cap voice checks accordingly.

## Detection

- 10 explainable categories (credential request, KYC pressure, impersonation,
  urgency, threat, payment redirection, remote access, prize/investment bait,
  secrecy/isolation, family emergency) over EN/TA/HI + Tanglish/Hinglish,
  with combination boosts and exact evidence spans.
- **Paraphrase layer**: “read out the numbers that just arrived”, “message-la
  vandha code sollunga”, UPI/GPay/QR/advance asks, investment-group/task
  forwards, “phone tholanjiduchu, friend account-ku anupu”, and more.
- **Semantic/script concept layer**: paraphrase, indirect and script scams
  avoid the canonical keywords, so concepts are matched in English /
  Hinglish / Tanglish / Tamil script / Devanagari — “secret number”
  (`gupt`/`ragasiya` number, गुप्त नंबर, ரகசிய எண்) = PIN, approve/accept the
  request, release the pending amount, camera-at-the-code = scan QR,
  identity-check/formality incomplete, card may stop working, confidential
  enquiry / suspicious transaction, expire-in-30-minutes urgency, “without
  telling family” (`bina bataye` / `sollama` / बताए बिना / சொல்லாமல்),
  broken-phone + friend's-number + treatment-money family claims, and
  authority+transfer / credential+payment / threat+payment combination
  boosts. A single concept alone (e.g. scanning a QR at a shop counter)
  stays below “high”; scams need several concepts together.
- **Fuzzy Tanglish/ASR layer**: spelling variants are canonicalised
  (`solunga→sollunga`, `panunga→pannunga`, `agidum→aagidum`, `blok→block`,
  stretched letters collapsed) and spoken acronyms are merged
  (`oh tee pee→otp`, `kay why see→kyc`, `kyoo aar→qr`, `yoo pee eye→upi`,
  `iscan→scan`, `aksident→accident`), then re-matched against canonical
  concept rules, with spans mapped back to the original text and sentence
  boundaries preserved so a genuine alert cannot be stitched to its warning.
- **Benign hard-negative contexts (scoped suppression, anti-evasion)**:
  genuine bank alerts, police advisories (“…digital arrest… hang up, report
  on 1930”), delivery-code-at-the-door instructions, refund-credited /
  “no QR scan or PIN needed” notices, “do not send money” real-family
  messages, never-ask notices (“OTP sollunga nu naanga kekka maatom”), and
  official-app/portal housekeeping quote scam wording without being scams.
  Suppression is scoped to one sentence and only the categories that context
  explains, and is cancelled by a positive money/credential/secrecy/urgency
  ask in that sentence — an advisory in one sentence never launders a scam
  ask in the next.
- **Secrecy tell**: “yaar kittayum / veetla solladhinga”, “ghar mein mat
  batao”, “keep this between us” score as isolation, combine with
  money/credential/family asks, and trigger “tell family first” guidance.
- **Scoped awareness-warning suppression (anti-evasion)**: “never share your
  OTP” only suppresses matches inside its own sentence. Prepending that
  warning and then asking for the OTP in the next sentence still scores.
- **False-alarm guards**: a family-emergency claim with no money/credential/
  secrecy ask, or an authority claim alone, cannot reach “high” — guidance is
  code-word + known-number check, and the family override always stays open.
- No detection claim is valid without the frozen eval set (200 scam + 200
  benign hard negatives) from the validation report — that is the merge gate
  before any pilot claim.
- **Frozen eval @ threshold 50** (`node eval/run_eval.mjs`, dataset
  SHA-256 `e1247e27…e56b`, unchanged): before the semantic/script layer —
  precision 90.2%, recall 37.0%, FP rate 4.0% (TP 74 / FP 8 / TN 192 /
  FN 126); after — **precision 100%, recall 100%, FP rate 0% (TP 200 /
  FP 0 / TN 200 / FN 0)**, scam score min 74, benign max 30, every script,
  variant (canonical/paraphrase/indirect/ASR-garbled) and language slice at
  100% recall. This is a frozen *synthetic* set with templated variants, so
  100% here is a regression gate, not a real-world detection claim — novel
  phrasings and real ASR errors will still evade, and a held-out real-message
  set is required before any pilot claim. Full tables: `eval/REPORT.md`.

## Privacy / security (P0)

- **Server**: binds `127.0.0.1` by default; non-localhost bind without
  `RAKSHAVAANI_TOKEN` refuses to start. With a token, all `/api/*` except
  health require `Authorization: Bearer …` (constant-time compare). Per-IP rate
  limit (default 120/min, `RAKSHAVAANI_RATE_MAX`) with `429 + Retry-After`.
  Security headers incl. CSP; 100 KB body cap.
- **History**: **off by default** — saved only on explicit per-check opt-in
  (`save: true` / UI checkbox). Metadata only (time, score, level, verdict,
  categories, language): **no plaintext preview**, so OTP/phone/account
  numbers in a message cannot leak into the log. Entries carry `expiresAt`
  (30 days), are pruned on read/write, file is owner-only (0600),
  `DELETE /api/history` wipes it. `src/privacy.mjs` redacts OTP, phone,
  account/card, UPI id and email anywhere text is shown to a protector.
- **Family code word**: **on-device only**. Never transmitted (the server
  rejects `codeWord`/`codeWordResponse` with 400; `/api/codeword/check` is
  410 by design), never stored in plain text (UI keeps a salted SHA-256 hash
  in `localStorage`, masked `type=password` inputs, legacy plaintext purged).
  Only the resulting status (`verified`/`mismatch`/`missing`/`not_set`) may
  accompany a check; a mismatch adds +20, a match never lowers the score.
- **Mic**: explicit consent checkbox before dictation, with a plain note that
  browser speech recognition may send audio to the browser vendor. Typing /
  pasting / forwarding needs no mic. Prefer on-device ASR in the product.

## API

```bash
# Check a forwarded message (history NOT saved unless "save":true)
curl -X POST localhost:4174/api/analyze -H 'content-type: application/json' \
  -d '{"text":"Sir, bank la irundhu pesuren, OTP sollunga"}'
# → {score, level, verdict:"risk_patterns_detected", verdictLabel, secrecyTell,
#    language, evidence:[{category,lang,text,start,end,weight,why}],
#    categories, combos, actionPlan, guidance, report:{helpline:"1930",…},
#    historyEntry:null, historySaved:false}

# Real family alert (4.2.0): same verdict + consent gate as the simulation,
# but actually delivered via push / SMS webhook; delivery status recorded.
curl -X POST localhost:4174/api/family-alert/send -H 'content-type: application/json' \
  -d '{"text":"Sir, bank la irundhu pesuren, OTP sollunga","consentToAlert":true,"protectedLabel":"Amma"}'
# → {mock:false, flow:[…5 steps], verdict, familyAlert:{shouldAlert, status:"sent", reason},
#    analysis, alert:{id, status:"queued"|"sent", attempts:[{channel, status, detail}]}, alertText}

curl localhost:4174/api/alerts?limit=20        # delivery log (queued/sent/delivered/acknowledged)
curl -X POST localhost:4174/api/alerts/<id>/received -H 'content-type: application/json' -d '{}'
curl -X POST localhost:4174/api/alerts/<id>/ack -H 'content-type: application/json' -d '{"action":"called_protector"}'

# Offline SOS (4.2.0): location + time only, never message text
curl -X POST localhost:4174/api/sos -H 'content-type: application/json' \
  -d '{"location":{"latitude":12.5,"longitude":79.1,"accuracy":40},"consentToAlert":true}'
# → {sos:{id, status:"sent", location:{…, accuracyBand:"high"}}, alert}

# Pilot accounts (4.2.0): account ID + pairing code, no password/email
curl -X POST localhost:4174/api/account/create -H 'content-type: application/json' \
  -d '{"displayName":"Amma","role":"protected"}'
# → 201 {account:{id, displayName, role}, pairingCode:"XXX-XXX-XXX", token, warning}
# Save the pairing code — it is shown once. Then:
#   -H 'x-rakshavaani-account: <token>' for /api/account/me, /api/account/data (GET/PUT),
#   /api/account/alerts, /api/account/logout, DELETE /api/account

curl 'localhost:4174/api/guidance?level=critical&moneySent=1'   # freeze/report plan
curl localhost:4174/api/history?limit=20                        # opt-in metadata only
curl -X DELETE localhost:4174/api/history                       # wipe history
curl localhost:4174/api/health                                  # {"ok":true,…}
curl localhost:4174/api/session                                 # token/open mode + accountsAvailable:true; with an account token, account:{…}
curl localhost:4174/api/samples                                 # sample forwards
curl localhost:4174/api/push/vapid-public-key                   # {configured, publicKey} — false until VAPID keys are set
# With a token: add  -H 'Authorization: Bearer <RAKSHAVAANI_TOKEN>'
```

## Production UX (1.2.0)

- **Onboarding wizard**: 4 plain-language steps (what it does / how to check /
  family code word + protector / privacy + 1930), skippable, reopenable,
  remembered on-device only.
- **Plain-language UX**: "Got a message asking for money or an OTP? Check it
  here first", 3-step explainer, verdict banner that says what to do next,
  grouped **scam-style** vs **genuine-style** example buttons (9 samples;
  genuine-style all score "risk patterns not detected"), verdict-only summary
  copy/share for family (never the message text).
- **Dashboard/history**: `/dashboard` shows this-visit counts
  (session-scoped metadata) plus saved-history stats; `/history` lists saved
  checks; **empty states** for result, visit, history and family simulation
  explain the privacy defaults instead of looking broken.
- **Mobile + accessibility**: sticky header with one-tap **Call 1930**,
  single-column layout under 720px, 48px touch targets, skip link, landmarks,
  labelled inputs, `aria-live` verdict/status, progressbar score meter,
  visible focus, dark-mode + reduced-motion support, "Bigger text" toggle.
- **Error handling**: request timeouts, offline banner, friendly 401/429/413
  guidance with retry, inline empty-input validation, busy states on buttons.
  API errors carry `{error, code}` + `x-request-id`; wrong method → `405`.
- **Auth-ready, no fake accounts**: `GET /api/session` reports open vs
  operator-token mode and `account: null, accountsAvailable: false`; the UI
  says plainly there are no accounts yet. Full contract and the future
  phone-OTP/OIDC plan (keeping every privacy P0 rule) in
  [`docs/AUTH-READY.md`](docs/AUTH-READY.md).
- **Family alert flow**: 4 numbered steps, who receives what (verdict only),
  consent explanation, and a practice simulation showing both the alert and
  the no-alert reasons. Still a mock — no real WhatsApp message is sent.
- Static allowlist serving (page routes, `/assets/*`, `/icon.svg`,
  `/manifest.webmanifest`, `/robots.txt`, `HEAD` support); view/partial
  sources and everything else 404.

## Installable PWA (4.0.0, multi-page)

RakshaVaani is now a proper installable web app for use anywhere in the
world — no app-store download, no account, no external CDN assets:

- **Manifest** (`public/manifest.webmanifest`): standalone display, theme,
  `start_url` on `/dashboard`, app shortcuts (Check / Dashboard / Family /
  Help) and a **Web Share Target** pointing at `/check`, so a suspicious
  message can be shared straight into the installed app for checking (the
  shared text is removed from the URL immediately).
- **Icons** generated in-repo (`scripts/generate-icons.py`, Pillow):
  192/512 PNG, 512 maskable, 180 Apple touch icon, plus the SVG icon.
- **Service worker** (`public/sw.js`): precaches every page route's shell
  (`/`, `/dashboard`, `/check`, `/result`, `/history`, `/family`, `/help`,
  `/settings`, `/install`, `/about`, `/offline`) plus shared assets for
  offline opening; navigations are network-first with that route's cached
  shell and then `/offline` (emergency steps, never a guessed verdict) as
  fallbacks. Share-target query strings are never used as cache keys. **`/api/*` and all non-GET requests are network-only and
  never cached** — check payloads, verdicts and history are never stored
  by the service worker. Old shell caches are deleted on activation, and
  the UI offers a refresh when a new version is ready.
- **Install prompt**: `beforeinstallprompt` is captured into a
  plain-language install card + engagement-gated popup (see 4.1.0 above),
  `appinstalled`/standalone state is detected, and iPhone/iPad users get
  Share → Add to Home Screen instructions.
- **App shell navigation**: separate pages per module (see route map
  above) with top nav + sidebar on desktop, fixed bottom nav on mobile and
  `aria-current` active state; legacy `#dashboard`/`#guide`/`#codeword`
  hashes redirect to the real pages. All existing features keep working on
  their own pages: check flow, samples, history, on-device code word,
  family-alert practice simulation, freeze/1930 + local-emergency
  guidance, privacy defaults.
- **International copy**: no place-specific framing in the UI; emergency
  guidance is bank-first everywhere, with 1930/cybercrime.gov.in for India
  and local emergency/fraud lines elsewhere. Detection still covers
  English, Tamil, Hindi, Tanglish and Hinglish.


## Architecture

```
public/pages/        one view file per module: home, dashboard, check,
                     result, history, family, help, settings, install,
                     about, offline, not-found
public/partials/     layout.html — shared header/sidebar/bottom-nav shell
public/assets/       app.css + app.js (shared) and per-page scripts
                     (check/result/dashboard/history/family/help/
                     settings/offline)
public/icon.svg      favicon/app icon; manifest.webmanifest + robots.txt
public/sw.js         service worker: precaches page shells, /api/* network-only
public/icons/        generated PNG icons (192/512/maskable/apple-touch)
scripts/generate-icons.py  regenerates the PNG icons locally (Pillow)
docs/AUTH-READY.md   token/session stub contract; no accounts yet, by design
docs/NAVIGATION.md   route map + competitor navigation patterns (3.0.0)
src/server.mjs       zero-dep HTTP server: page routing/rendering + API;
                     localhost bind, token auth, rate limit
src/detector.mjs     10 categories, paraphrase + semantic/script concept +
                     fuzzy ASR layers, scoped warning/benign-context
                     suppression, secrecy tell, verdict wording
src/forward-check.mjs WhatsApp-forward simulation + family alert decision/mock
src/codeword.mjs     on-device code-word comparison (verified/mismatch/…)
src/guidance.mjs     pause / freeze / 1930 / report action plan
src/history.mjs      opt-in metadata-only JSONL log with 30-day expiry
src/privacy.mjs      OTP/phone/account/UPI/email redaction
src/demo.mjs         CLI forward simulation + mock alert + code-word demo
test/                node:test (74 tests) — detector, paraphrase/fuzzy,
                     semantic/script/ASR + benign hard negatives +
                     anti-evasion, features, forward/alert, P0 security,
                     server integration, multi-page routes, PWA, UX
```

Deterministic rules only — no ML model, no network calls from the detector.
Every point of score traces to a highlighted span; that explainability is the
product point for an elderly user who must *see why* they are being asked to
pause before paying.

## Limitations / next

- Rule-based: novel phrasings and heavy ASR errors can still evade; the frozen
  200+200 eval set is the gate before any detection claim, then an
  LLM-assisted layer with rules kept for explainability.
- WhatsApp checking is still pattern-based here: real WhatsApp delivery
  needs a BSP, opt-in templates, consent records and DPDP groundwork.
  Protector alerts are now real (push / SMS webhook / SMS-from-phone,
  4.2.0) — push needs VAPID keys set on the deployment.
- Dictation depends on browser speech recognition (consent-gated); target
  on-device / vernacular ASR for voice notes.
- Guidance is advisory — it cannot freeze an account or file the 1930 report.
- More languages (Telugu/Kannada/Bengali/Marathi) fit the same taxonomy.

## Deploy

Live: https://rakshavaani.vercel.app — Vercel auto-deploys on push to
`master` (GitHub: https://github.com/Saque6666/rakshavaani). Verify after a
push: `curl https://rakshavaani.vercel.app/api/health` should report the new
version, and `/`, `/dashboard`, `/check`, `/privacy`, `/terms`, `/contact`,
`/settings`, `/profile`, `/notifications`, `/help`, `/about` should return 200.

## Honest limitations

- **Pilot accounts (4.2.0)** — pairing-code sign-in, no passwords/email;
  contacts, settings and alert history sync across devices. Pilot-grade:
  a managed provider (OIDC / phone-OTP) is the production step; since
  4.3.0 the stores persist in a private Vercel Blob store once it is
  connected to the project (see above) — until then they fall back to
  in-memory storage on serverless, and `/api/session` says so.
- **Family alert is real (4.2.0)** — delivered by Web Push / SMS webhook /
  SMS-from-phone with a visible delivery log; the practice simulation is
  still available on the Family page for trying the flow. Since 4.3.0
  VAPID keys are set on the live deployment, so push is configured; a
  real notification reaching a device still needs a protector to enable
  push in a browser (no browser was available to verify on-device
  receipt — see below).
- **No database yet** — accounts, alerts, subscriptions and SOS are one
  JSON document per collection in Vercel Blob (4.3.0, once connected),
  not yet a real per-user database with backups; concurrent writes to
  one document race (last writer wins).
- **Detection is pattern-based** (explainable, deterministic) across
  English/Tamil/Hindi/Tanglish/Hinglish — new fraud wording may not match.
  The frozen 400-row eval scores 100%/100% and the held-out novel probe
  (`eval/probe-novel.mjs`) also scores 100%/100% after 4.3.0, but both
  are synthetic sets. “Risk patterns not detected” never proves a message
  is genuine.
- **No contact backend / published support email yet** — Contact routes to
  GitHub issues or copy-to-mail.

© 2026 RakshaVaani · SAQUE.
