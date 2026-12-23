'use strict';
/* RakshaVaani shared shell: preferences, API client, install prompt,
   service-worker registration, legacy hash-route redirects.
   Privacy: no check payload is stored here; the latest check lives only in
   sessionStorage (this tab) so /result can render it, and the code word
   itself is never stored or transmitted — only a salted hash on-device. */
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Legacy single-page hash routes (#check etc.) → real pages.
const LEGACY_HASH = { home: '/', check: '/check', history: '/history', dashboard: '/dashboard',
  family: '/family', codeword: '/family', help: '/help', guide: '/help', account: '/settings' };
if (location.hash && LEGACY_HASH[location.hash.slice(1)]
    && LEGACY_HASH[location.hash.slice(1)] !== location.pathname) {
  location.replace(LEGACY_HASH[location.hash.slice(1)]);
}

// ---------- preferences (UI only, no personal data) ----------
function applyTextSize() {
  let on = false;
  try { on = localStorage.getItem('rakshavaani.largeText') === '1'; } catch { /* defaults */ }
  document.documentElement.classList.toggle('large-text', on);
  const btn = $('textSize');
  if (btn) {
    btn.setAttribute('aria-pressed', String(on));
    btn.textContent = on ? 'Normal text' : 'Bigger text';
  }
  const toggle = $('largeTextToggle');
  if (toggle) toggle.checked = on;
  return on;
}
function setTextSize(on) {
  try { localStorage.setItem('rakshavaani.largeText', on ? '1' : '0'); } catch { /* ignore */ }
  applyTextSize();
}
applyTextSize();
if ($('textSize')) $('textSize').onclick = () =>
  setTextSize(!document.documentElement.classList.contains('large-text'));

// ---------- API with timeout + friendly errors ----------
const authHeaders = () => {
  try {
    const t = sessionStorage.getItem('rakshavaani.token');
    return t ? { authorization: 'Bearer ' + t } : {};
  } catch { return {}; }
};
let lastRetry = null;
function showError(title, text, retry) {
  if (!$('errorBanner')) return;
  $('errorTitle').textContent = title;
  $('errorText').textContent = text;
  $('errorBanner').hidden = false;
  lastRetry = retry || null;
  $('errorRetry').hidden = !retry;
  $('errorBanner').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}
function hideError() { if ($('errorBanner')) $('errorBanner').hidden = true; }
if ($('errorDismiss')) $('errorDismiss').onclick = hideError;
if ($('errorRetry')) $('errorRetry').onclick = () => { hideError(); if (lastRetry) lastRetry(); };

async function api(path, opts = {}) {
  const ctrl = new AbortController();
  const timeout = setTimeout(() => ctrl.abort(), 12000);
  try {
    const res = await fetch(path, {
      ...opts,
      signal: ctrl.signal,
      headers: { 'content-type': 'application/json', ...authHeaders(), ...(opts.headers || {}) },
    });
    let body = null;
    try { body = await res.json(); } catch { /* non-JSON error page */ }
    return { res, body };
  } finally { clearTimeout(timeout); }
}
function describeFailure(res, body) {
  if (res && res.status === 401) return ['This deployment needs an access token.',
    'Paste the operator token on the Settings page, then try again.'];
  if (res && res.status === 429) return ['Too many checks in a short time.',
    'Wait a minute, then try again. If someone is pressuring you to pay now, hang up and call family or 1930.'];
  if (res && res.status === 413) return ['That message is too long to check.',
    'Paste just the suspicious part (a few paragraphs is plenty) and try again.'];
  if (body && body.error) return ['The check could not be completed.', String(body.error)];
  return ['The check could not be completed.',
    'Please try again. If it keeps failing, pause before paying and check with family first.'];
}
async function apiOrError(path, opts, retry) {
  try {
    const { res, body } = await api(path, opts);
    if (!res.ok) {
      const [title, text] = describeFailure(res, body);
      showError(title, text, retry);
      return null;
    }
    hideError();
    return body;
  } catch (err) {
    if (err && err.name === 'AbortError') {
      showError('The check timed out.', 'Your connection may be slow. Try again — and do not pay while you wait.', retry);
    } else {
      showError('Could not reach the checking service.',
        'Check your connection and try again. If someone is pressuring you to pay now, hang up and call family or 1930.', retry);
    }
    return null;
  }
}
const updateOffline = () => { if ($('offlineBanner')) $('offlineBanner').hidden = navigator.onLine; };
window.addEventListener('online', updateOffline);
window.addEventListener('offline', updateOffline);
updateOffline();

function setBusy(btn, busy, busyText) {
  if (!btn) return;
  if (busy) { btn.dataset.label = btn.textContent; btn.textContent = busyText; }
  else if (btn.dataset.label) btn.textContent = btn.dataset.label;
  btn.disabled = busy;
  btn.setAttribute('aria-busy', String(busy));
}

// Latest check: sessionStorage only (this tab, gone when the tab closes),
// so /check can hand off to /result without putting message text in a URL,
// in history, or in any cache.
function saveLastCheck(text, result) {
  try {
    sessionStorage.setItem('rakshavaani.lastCheck',
      JSON.stringify({ text, result, at: new Date().toISOString() }));
  } catch { /* result page will show its empty state */ }
}
function loadLastCheck() {
  try { return JSON.parse(sessionStorage.getItem('rakshavaani.lastCheck') || 'null'); }
  catch { return null; }
}
function clearLastCheck() {
  try { sessionStorage.removeItem('rakshavaani.lastCheck'); } catch { /* ignore */ }
}
// This-visit counts: metadata only (counts + last score), session-scoped.
function recordVisit(result) {
  try {
    const v = JSON.parse(sessionStorage.getItem('rakshavaani.visit')
      || '{"total":0,"detected":0,"notDetected":0,"lastScore":null}');
    v.total++;
    if (result.verdict === 'risk_patterns_detected') v.detected++; else v.notDetected++;
    v.lastScore = result.score;
    sessionStorage.setItem('rakshavaani.visit', JSON.stringify(v));
    return v;
  } catch { return null; }
}
function loadVisit() {
  try {
    return JSON.parse(sessionStorage.getItem('rakshavaani.visit')
      || '{"total":0,"detected":0,"notDetected":0,"lastScore":null}');
  } catch { return { total: 0, detected: 0, notDetected: 0, lastScore: null }; }
}
// Only the on-device code-word STATUS may accompany a check.
function codeWordStatus() {
  try { return sessionStorage.getItem('rakshavaani.codeWordStatus') || undefined; }
  catch { return undefined; }
}
function setCodeWordStatus(status) {
  try {
    if (status) sessionStorage.setItem('rakshavaani.codeWordStatus', status);
    else sessionStorage.removeItem('rakshavaani.codeWordStatus');
  } catch { /* ignore */ }
}

async function loadHistoryInto({ limit = 20 } = {}) {
  const data = await apiOrError(`/api/history?limit=${limit}`, {}, () => loadHistoryInto({ limit }));
  if (!data) {
    if ($('histStats')) $('histStats').textContent =
      'Saved history could not be loaded (see the message above). Your checks still work.';
    return null;
  }
  const { entries, stats } = data;
  if ($('histStats')) $('histStats').textContent =
    `${stats.total} saved check(s) · expires after ${stats.ttlDays} days · metadata only, no message text`;
  if ($('statHistTotal')) $('statHistTotal').textContent = stats.total;
  if ($('statHistHigh')) $('statHistHigh').textContent = stats.byLevel.critical + stats.byLevel.high;
  if ($('statHistMed')) $('statHistMed').textContent = stats.byLevel.medium;
  if ($('statHistLow')) $('statHistLow').textContent = stats.byLevel.low;
  if ($('histEmpty')) $('histEmpty').hidden = entries.length > 0;
  if ($('history')) $('history').innerHTML = entries.map((e) =>
    `<li><span class="lvl-${esc(e.level)}">${e.score}/100 ${esc(e.level)}</span> · ` +
    `${e.verdict === 'risk_patterns_detected' ? 'risk patterns detected' : 'risk patterns not detected'} · ` +
    `${esc((e.categories || []).join(', ') || 'no patterns')} · ${esc(e.language || '')} · ` +
    `${esc(new Date(e.ts).toLocaleString())}</li>`).join('');
  return data;
}

window.RV = { $, esc, api, apiOrError, showError, hideError, setBusy, applyTextSize, setTextSize,
  saveLastCheck, loadLastCheck, clearLastCheck, recordVisit, loadVisit,
  codeWordStatus, setCodeWordStatus, loadHistoryInto };

// ---------- install prompt (beforeinstallprompt + iOS guidance) ----------
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches
  || window.navigator.standalone === true;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
let deferredInstall = null;
function refreshInstallCard() {
  const card = $('installCard');
  const state = $('installHelpState');
  if (isStandalone()) {
    if (card) card.hidden = true;
    if (state) state.textContent = 'RakshaVaani is installed on this device and running as an app.';
    return;
  }
  if (!card) return;
  const dismissed = (() => {
    try { return localStorage.getItem('rakshavaani.installDismissed') === '1'; } catch { return false; }
  })();
  // The dedicated /install page always shows the card; teasers elsewhere
  // respect an earlier dismissal unless a real install prompt is ready.
  card.hidden = document.body.dataset.route !== '/install' && dismissed && !deferredInstall;
  if ($('installBtn')) $('installBtn').hidden = !deferredInstall;
  if ($('iosInstall')) $('iosInstall').hidden = !isIOS();
  if ($('genericInstall')) $('genericInstall').hidden = Boolean(deferredInstall) || isIOS();
}
window.addEventListener('beforeinstallprompt', (ev) => {
  ev.preventDefault(); // show our own plain-language prompt instead
  deferredInstall = ev;
  refreshInstallCard();
});
if ($('installBtn')) $('installBtn').onclick = async () => {
  if (!deferredInstall) return;
  deferredInstall.prompt();
  const choice = await deferredInstall.userChoice.catch(() => null);
  if ($('installStatus')) $('installStatus').textContent = choice && choice.outcome === 'accepted'
    ? 'Installing — look for RakshaVaani on your home screen.'
    : 'Install cancelled. You can install any time from the Install page.';
  deferredInstall = null;
  refreshInstallCard();
};
if ($('installDismiss')) $('installDismiss').onclick = () => {
  try { localStorage.setItem('rakshavaani.installDismissed', '1'); } catch { /* ignore */ }
  if ($('installCard')) $('installCard').hidden = true;
};
window.addEventListener('appinstalled', () => {
  deferredInstall = null;
  if ($('installStatus')) $('installStatus').textContent = 'Installed. RakshaVaani is now on your home screen.';
  refreshInstallCard();
});
refreshInstallCard();

// ---------- service worker: offline shell + update prompt ----------
// The worker precaches only page shells/assets; /api/* is network-only
// there, so check payloads and history are never stored by it.
if ('serviceWorker' in navigator) {
  let refreshing = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (refreshing) return;
    refreshing = true;
    location.reload();
  });
  window.addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      const offerUpdate = (worker) => {
        if (!worker || !$('updateBanner')) return;
        $('updateBanner').hidden = false;
        $('updateRefresh').onclick = () => worker.postMessage({ type: 'SKIP_WAITING' });
        $('updateDismiss').onclick = () => { $('updateBanner').hidden = true; };
      };
      if (reg.waiting && navigator.serviceWorker.controller) offerUpdate(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const worker = reg.installing;
        if (!worker) return;
        worker.addEventListener('statechange', () => {
          if (worker.state === 'installed' && navigator.serviceWorker.controller) offerUpdate(worker);
        });
      });
    } catch { /* offline shell is an enhancement; the app still works online */ }
  });
}
