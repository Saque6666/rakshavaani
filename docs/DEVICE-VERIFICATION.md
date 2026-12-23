# Device verification — RakshaVaani 4.1.0

Cross-device layout + install-popup verification, run 2026-12-24 against a
local server (`node src/server.mjs`) in headless Chromium
(chrome-headless-shell 159) driven over CDP with device-metrics emulation.
Pages measured at every width: `/`, `/check`, `/dashboard`, `/family`,
`/help`, `/install`, `/settings`, `/history`, `/result`, `/profile`
(60 page/width combinations). Per page the audit recorded horizontal
overflow (`scrollWidth` vs `clientWidth`, plus every element extending past
the viewport), which navigation surface is visible (sidebar / top nav /
bottom nav), sticky-header height, and every interactive element smaller
than 44px tall. Screenshots were taken at each width and inspected.

## Widths checked

| Width | Class | Navigation shown | Header height | H-overflow | Result |
|---|---|---|---|---|---|
| 360px | phone | bottom nav | 65px (one row) | none, all 10 pages | ✅ pass (after fixes below) |
| 390px | phone | bottom nav | 65px (one row) | none, all 10 pages | ✅ pass |
| 768px | tablet | bottom nav | 72px | none, all 10 pages | ✅ pass (was: no nav at all) |
| 820px | tablet | bottom nav | 72px | none, all 10 pages | ✅ pass (was: no nav at all) |
| 1280px | desktop | sidebar + top nav | 72px | none, all 10 pages | ✅ pass |
| 1440px | desktop | sidebar + top nav | 72px | none, all 10 pages | ✅ pass |

Note: at 768/820/1280/1440 the emulated `clientWidth` reads 15px less
(classic scrollbar); layout widths above are the emulated viewport widths.
Remaining sub-44px targets are only inline links inside sentences
(WCAG 2.5.8 inline exception) and 28px checkboxes inside ≥48px label rows.
Footer nav links, module-table links, brand, social pills and sidebar
note links were raised to ≥44px. Tables (Dashboard/About module lists)
wrap without overflow at 360px; cards/stats/quick-actions reflow
1 → 2 → 3/4 columns across the breakpoints.

## Bugs found by the audit and fixed in 4.1.0

1. **Tablet navigation gap (721–899px):** sidebar and top nav hid at
   ≤899px but the bottom nav only appeared at ≤720px, so 768/820px
   tablets had no primary navigation. Bottom nav (with
   `env(safe-area-inset-bottom)` padding) now covers ≤899px, and body
   bottom padding + toast offset follow it.
2. **360px header wrapped to two rows (119px sticky header).** At ≤480px
   the header is one row (65px): smaller brand mark, avatar menu hidden
   (Profile is in the bottom nav), bell + Call 1930 stay reachable.
3. **Avatar button squeezed to 16px wide on phones** (`button{width:100%}`
   vs `.topbar button{width:auto}` specificity). `min-width:48px` added.
4. **Stray "0" notification badge on every page:** `.badge{display:inline-flex}`
   overrode the `hidden` attribute. Global `[hidden]{display:none!important}`.
5. **Service worker could precache stale assets:** a new shell version
   precached through the HTTP cache, baking in the previous deploy's
   CSS/JS. Precache now uses `cache:'reload'` requests and the
   background refresh revalidates (`cache:'no-cache'`); the page also
   calls `registration.update()` each visit (304 when unchanged).
6. Menu panels: `aria-expanded` now resets on outside-click close, and
   Escape returns focus to the menu button. Skip-link target
   (`<main>`) is focusable (`tabindex="-1"`).

Accessibility spot-checks: `:focus-visible` 3px outline, labelled
controls, alt text (decorative brand mark `alt=""`, hero logo labelled),
`prefers-reduced-motion` disables transitions/animations including the
install popup, system type stack (no webfont), ≥17px inputs (no iOS
focus zoom), muted/accent text colours meet AA on both themes.

Performance: zero dependencies, no webfonts, scripts `defer`, ~100KB
total shell assets. Pages/assets now send ETags with 304 revalidation;
assets `max-age=3600, stale-while-revalidate=86400`, manifest 1h,
icons 7d, `sw.js` `no-cache`, API `no-store` (never cached by the
service worker either — `/api/*` is network-only there).

## Install popup behaviour

Decision logic is pure and unit-tested in
`public/assets/install-logic.js` (`test/install-prompt.test.mjs`), and was
also exercised live in headless Chromium with a synthetic
`beforeinstallprompt` event and an iPhone Safari user-agent:

| Scenario | Expected | Observed |
|---|---|---|
| First load, no engagement, prompt event fires | popup stays hidden | ✅ hidden after 4.6s |
| Engaged (completed a check before), prompt ready | popup shows, Install button visible | ✅ shown |
| Tap **Install app** | native `prompt()` called once, popup hides | ✅ `prompted=1`, hidden |
| **Not now** / × / Escape (focus inside) | hides, 14-day cooldown stored on-device | ✅ timestamp stored |
| Reload during cooldown, prompt ready + engaged | stays hidden | ✅ hidden |
| iOS Safari, engaged | popup with Share → Add to Home Screen steps, no Install button | ✅ shown |
| iOS non-Safari (Chrome/Firefox/Edge) | popup tells user to open in Safari first | unit-tested ✅ |
| Already installed (`display-mode: standalone`) | never shows; install card hidden | unit-tested ✅ (headless-shell cannot emulate display-mode) |
| On `/install` page | no popup (full install card instead) | unit-tested ✅ |
| Second time in same session | does not re-show | unit-tested ✅ |
| Onboarding/confirm dialog open | deferred until closed | unit-tested ✅ |

Engagement = a completed check (`rakshavaani.hasChecked`, set by
`recordVisit`), ≥3 page views, or 20s dwell — checked at 4s (12s on
`/result`, so the verdict gets read first), at dwell expiry, on
`beforeinstallprompt`, and when the tab becomes visible. The popup is a
non-modal `role="dialog"` bottom sheet on phone/tablet (above the bottom
nav, safe-area aware) and a bottom-right card on desktop; it never
steals focus. Saying no to the browser's own install prompt also starts
the cooldown. `appinstalled` clears the dismissal, hides the popup and
toasts confirmation. The pre-4.1 permanent dismissal flag is migrated
into the cooldown instead of silencing the popup forever. All state is
on-device `localStorage`/`sessionStorage`; nothing is transmitted.

Manifest: name/short_name, `start_url` `/dashboard?source=pwa`, scope
`/`, `display: standalone`, theme/background colours, 192/512 `any` +
512 `maskable` PNG icons (real PNGs at declared sizes, test-verified),
shortcuts, share target, and narrow/wide screenshots captured from the
real UI (`public/screenshots/`).

## Honest gaps

- Verified in emulated Chromium only — no physical Android/iOS device,
  no real Safari. iOS behaviour is UA-sniffed + unit-tested, not run on
  WebKit. `display-mode: standalone` could not be emulated in
  headless-shell, so the installed-state path is unit-tested only.
- A real `beforeinstallprompt` (with Chrome's installability heuristics
  and engagement criteria) was simulated, not triggered by Chrome
  itself; installability criteria (manifest, icons, SW, HTTPS) are
  test-verified and live-checked, but the final prompt timing is
  Chrome's.
- Offline shell verified live in emulated Chromium: with network
  emulation offline, `/help` and `/check` rendered from the precached
  shell with the offline banner, and the cache key list contains only
  page shells/assets — no `/api/*` entries. (CDP network emulation does
  not block service-worker-originated fetches, so the API network-only
  path is verified by code + cache contents, not by a failed fetch.)
  A full airplane-mode run on a physical device was not done.
