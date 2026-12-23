# Navigation design notes (3.0.0 multi-page rebuild)

RakshaVaani used to be one HTML page with hash-switched views. It is now a
complete multi-page application: every module has its own clean URL, view
file (`public/pages/*.html`) and, where needed, page script
(`public/assets/*.js`), rendered into one shared layout
(`public/partials/layout.html`) with shared CSS/JS (`public/assets/app.css`,
`app.js`). Zero dependencies; `src/server.mjs` routes and renders.

## Route map

| Route | Module | View file |
| --- | --- | --- |
| `/` | Home — how it works, quick actions, install teaser | `pages/home.html` |
| `/dashboard` | Dashboard — this-visit counts, saved summary, module index | `pages/dashboard.html` |
| `/check` | Check — paste/share/dictate, samples, consent flags | `pages/check.html` |
| `/result` | Result — verdict, evidence, ordered next steps | `pages/result.html` |
| `/history` | History — opt-in metadata-only saved checks | `pages/history.html` |
| `/family` | Family — protector simulation + on-device code word | `pages/family.html` |
| `/help` | Help — freeze/report guidance, guide, FAQ, privacy | `pages/help.html` |
| `/settings` | Settings — text size, privacy controls, operator access | `pages/settings.html` |
| `/install` | Install — PWA install, shortcuts, share-to-check | `pages/install.html` |
| `/about` | About — what it does / does not do, page index | `pages/about.html` |
| `/offline` | Offline — emergency steps, never a guessed verdict | `pages/offline.html` |

Aliases redirect (301) to canonical routes: `/index.html` and `/home` → `/`,
`/offline.html` → `/offline`, `/check/result` → `/result`, `/guide` →
`/help`, `/codeword` → `/family`, `/account` → `/settings`, plus trailing
slashes. Legacy hash links (`/#check` etc.) are redirected client-side by
`app.js`. Unknown pages return an HTML 404 in the same layout; unknown
`/api/*` routes stay JSON.

## Patterns borrowed from comparable products

- **Truecaller** splits the app into distinct top/bottom tabs (Calls,
  Messages, Scams, Assistant, Contacts) with Settings behind the profile —
  one job per destination, a persistent bottom bar on mobile, and a
  dedicated family-protection area. RakshaVaani mirrors that: bottom nav
  (Home / Check / Dashboard / Family / Help) on mobile, a grouped sidebar
  on desktop (Protect / People & support / App), Settings as its own page.
- **Google Messages / Phone** keep spam protection as a distinct settings
  surface with a separate "Spam & blocked" list — protection state is
  inspectable, not buried in the inbox. RakshaVaani's equivalent is the
  Dashboard + History pair: counts and saved metadata are their own pages,
  separate from the Check flow.
- **WhatsApp** puts safety controls under Settings → Privacy with
  block/report in context. RakshaVaani keeps emergency/report guidance on
  its own Help page (reachable in one tap from every page's header/sidebar)
  and privacy controls on Settings.
- **Fintech apps** generally: dashboard-first home after sign-in, a primary
  action kept prominent, history as a first-class list, help/support and
  settings as separate destinations. The installed PWA therefore opens on
  `/dashboard`, Check is the primary action everywhere, and shortcuts jump
  to `/check`, `/dashboard`, `/family`, `/help`.

## Invariants kept during the rebuild

- All `/api/*` endpoints unchanged (health, session, samples, analyze,
  whatsapp-forward/family-alert simulate, codeword 410, guidance, history).
- History off by default, metadata only; code word hashed on-device, only
  its status may accompany a check; protector alerts verdict-only.
- Verdict language stays "risk patterns detected / not detected".
- Service worker precaches each page shell + shared assets and falls back
  to `/offline`; `/api/*` and non-GET are network-only and never cached,
  and share-target query strings are never used as cache keys.
- The check → result handoff uses `sessionStorage` (this tab only): the
  message never appears in a URL, in history, or in the offline cache.
- International framing: bank-first guidance everywhere, 1930 /
  cybercrime.gov.in for India, local emergency/fraud lines elsewhere;
  EN/Tamil/Hindi/Tanglish/Hinglish detection is a feature, not a locale.
