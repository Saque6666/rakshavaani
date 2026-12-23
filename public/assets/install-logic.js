'use strict';
/* RakshaVaani install-prompt decision logic — pure functions, no DOM.
   Loaded before app.js in the browser (window.RVInstallLogic) and imported
   directly by the Node test suite, so the popup rules are unit-tested
   exactly as shipped.

   Rules (do not weaken):
   - Never nag: no popup on first load. The popup needs engagement first
     (a completed check, repeat visits, or real dwell time).
   - A dismissal (ours or the browser's own prompt) starts a 14-day
     cooldown stored on-device; nothing is sent anywhere.
   - Never show when already installed (standalone display mode), on the
     dedicated /install page, or twice in one session.
   - iOS has no beforeinstallprompt: Safari gets Share → Add to Home
     Screen instructions; other iOS browsers are told to open Safari. */
(function (root) {
  const COOLDOWN_MS = 14 * 24 * 60 * 60 * 1000; // 14 days
  const DWELL_MS = 20000; // 20s of reading counts as engagement
  const REPEAT_PAGE_VIEWS = 3; // third page view counts as engagement

  /** True while a dismissal timestamp is still inside its cooldown. */
  function isDismissalActive(dismissedAt, now = Date.now(), cooldownMs = COOLDOWN_MS) {
    const at = Number(dismissedAt);
    if (!Number.isFinite(at) || at <= 0) return false;
    if (at > now) return true; // clock skew: respect the dismissal
    return now - at < cooldownMs;
  }

  /** Engagement gate: checked before, came back, or stayed and read. */
  function isEngaged({ hasChecked = false, pageViews = 0, dwellMs = 0 } = {}) {
    return Boolean(hasChecked)
      || Number(pageViews) >= REPEAT_PAGE_VIEWS
      || Number(dwellMs) >= DWELL_MS;
  }

  /** Platform sniffing from a user-agent string (pure, testable). */
  function detectPlatform(ua = '', { platform = '', maxTouchPoints = 0 } = {}) {
    const agent = String(ua);
    const isIOS = /iphone|ipad|ipod/i.test(agent)
      || (platform === 'MacIntel' && maxTouchPoints > 1); // iPad desktop UA
    // Safari proper: WebKit without the Chrome/Firefox/Edge iOS tokens.
    const isIOSSafari = isIOS && /safari/i.test(agent)
      && !/crios|fxios|edgios|opios|gsa\//i.test(agent);
    return { isIOS, isIOSSafari };
  }

  /**
   * Decide whether the install popup may show right now, and in which mode.
   * mode: 'prompt' (native beforeinstallprompt ready),
   *       'ios' (Safari Share → Add to Home Screen instructions),
   *       'ios-other' (iOS non-Safari: open in Safari first), or null.
   */
  function installDecision({
    standalone = false,
    route = '/',
    dismissedAt = null,
    now = Date.now(),
    hasPrompt = false,
    isIOS = false,
    isIOSSafari = false,
    engaged = false,
    shownThisSession = false,
    dialogOpen = false,
  } = {}) {
    const no = (reason) => ({ show: false, mode: null, reason });
    if (standalone) return no('already-installed');
    if (route === '/install') return no('install-page');
    if (shownThisSession) return no('already-shown-this-session');
    if (dialogOpen) return no('dialog-open');
    if (isDismissalActive(dismissedAt, now)) return no('dismissal-cooldown');
    const mode = hasPrompt ? 'prompt'
      : isIOSSafari ? 'ios'
        : isIOS ? 'ios-other' : null;
    if (!mode) return no('no-install-path');
    if (!engaged) return no('not-engaged-yet');
    return { show: true, mode, reason: 'engaged' };
  }

  root.RVInstallLogic = {
    COOLDOWN_MS, DWELL_MS, REPEAT_PAGE_VIEWS,
    isDismissalActive, isEngaged, detectPlatform, installDecision,
  };
})(typeof window !== 'undefined' ? window : globalThis);
