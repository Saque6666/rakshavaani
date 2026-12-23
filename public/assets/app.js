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
    addNotification(result.verdict === 'risk_patterns_detected'
      ? 'Risk patterns detected' : 'Risk patterns not detected',
      `Score ${result.score}/100 (${result.level}). Pause before you pay and check with family first.`, '/result');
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
Object.assign(window.RV, { toast, confirmAction, loadProfile, saveProfile, initials,
  refreshProfileUI, loadNotifications, saveNotifications, addNotification, refreshBell,
  applyTheme, setTheme, loadPrefs, savePrefs, exportLocalData, deleteLocalData });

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

// ---------- product shell: theme, local profile, notifications, menus,
// onboarding, toasts, confirm dialog (all on-device, no account) ----------
function loadPrefs() {
  try { return JSON.parse(localStorage.getItem('rakshavaani.prefs') || '{}'); } catch { return {}; }
}
function savePrefs(patch) {
  const next = { ...loadPrefs(), ...patch };
  try { localStorage.setItem('rakshavaani.prefs', JSON.stringify(next)); } catch { /* ignore */ }
  return next;
}
function applyTheme() {
  const theme = loadPrefs().theme || 'system';
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
  else delete document.documentElement.dataset.theme;
  document.querySelectorAll('input[name="themeChoice"]').forEach((r) => { r.checked = r.value === theme; });
  return theme;
}
function setTheme(theme) { savePrefs({ theme }); applyTheme(); }
applyTheme();

function loadProfile() {
  try { return JSON.parse(localStorage.getItem('rakshavaani.profile') || '{}'); } catch { return {}; }
}
function saveProfile(p) {
  try { localStorage.setItem('rakshavaani.profile', JSON.stringify(p)); } catch { /* ignore */ }
  return p;
}
function initials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'G';
  return (parts[0][0] + (parts[1] ? parts[1][0] : '')).toUpperCase();
}
function refreshProfileUI() {
  const p = loadProfile();
  if ($('avatarInitials')) $('avatarInitials').textContent = initials(p.name);
  if ($('menuProfileName')) $('menuProfileName').textContent = p.name || 'Guest on this device';
}
refreshProfileUI();

function loadNotifications() {
  try { return JSON.parse(localStorage.getItem('rakshavaani.notifications') || '[]'); } catch { return []; }
}
function saveNotifications(list) {
  try { localStorage.setItem('rakshavaani.notifications', JSON.stringify(list.slice(0, 50))); } catch { /* ignore */ }
  refreshBell();
}
function addNotification(title, body, href) {
  if (loadPrefs().notifyChecks === false) return null;
  const item = { id: Date.now(), title, body, href: href || null,
    at: new Date().toISOString(), read: false };
  saveNotifications([item, ...loadNotifications()]);
  return item;
}
function refreshBell() {
  const list = loadNotifications();
  const unread = list.filter((n) => !n.read).length;
  for (const id of ['bellBadge', 'sideBellBadge']) {
    if ($(id)) { $(id).hidden = unread === 0; $(id).textContent = unread > 9 ? '9+' : String(unread); }
  }
  if ($('bellBtn')) $('bellBtn').setAttribute('aria-label',
    unread ? `Notifications, ${unread} unread` : 'Notifications');
  if ($('bellList')) {
    $('bellList').innerHTML = list.length ? list.slice(0, 5).map((n) =>
      `<a class="menu-item${n.read ? '' : ' unread'}" href="${esc(n.href || '/notifications')}">
       <strong>${esc(n.title)}</strong><span>${esc(n.body)}</span></a>`).join('')
      : '<p class="menu-empty">No notifications yet. Check results on this device will appear here.</p>';
  }
}
refreshBell();

// Header menus (bell + avatar): toggle, outside-click and Escape close.
function wireMenu(btnId, panelId) {
  const btn = $(btnId), panel = $(panelId);
  if (!btn || !panel) return;
  btn.onclick = (ev) => {
    ev.stopPropagation();
    const open = panel.hidden;
    document.querySelectorAll('.menu-panel').forEach((p) => { p.hidden = true; });
    document.querySelectorAll('[aria-haspopup="true"]').forEach((b) => b.setAttribute('aria-expanded', 'false'));
    panel.hidden = !open;
    btn.setAttribute('aria-expanded', String(open));
    if (open && btnId === 'bellBtn') refreshBell();
  };
  panel.addEventListener('click', (ev) => ev.stopPropagation());
}
wireMenu('bellBtn', 'bellPanel');
wireMenu('avatarBtn', 'avatarPanel');
document.addEventListener('click', () => {
  document.querySelectorAll('.menu-panel').forEach((p) => { p.hidden = true; });
});
document.addEventListener('keydown', (ev) => {
  if (ev.key !== 'Escape') return;
  document.querySelectorAll('.menu-panel').forEach((p) => { p.hidden = true; });
  document.querySelectorAll('[aria-haspopup="true"]').forEach((b) => b.setAttribute('aria-expanded', 'false'));
});

// Toasts.
function toast(message) {
  const region = $('toastRegion');
  if (!region) return;
  const el = document.createElement('div');
  el.className = 'toast'; el.setAttribute('role', 'status'); el.textContent = message;
  region.appendChild(el);
  setTimeout(() => el.classList.add('show'), 10);
  setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 300); }, 4200);
}

// Confirm dialog (falls back to window.confirm where <dialog> is missing).
function confirmAction(title, text, okLabel = 'Confirm') {
  const dlg = $('confirmDialog');
  if (!dlg || typeof dlg.showModal !== 'function') return Promise.resolve(window.confirm(text));
  $('confirmTitle').textContent = title;
  $('confirmText').textContent = text;
  $('confirmOk').textContent = okLabel;
  return new Promise((resolve) => {
    const done = (v) => { dlg.close(); resolve(v); };
    $('confirmOk').onclick = () => done(true);
    $('confirmCancel').onclick = () => done(false);
    dlg.oncancel = () => resolve(false);
    dlg.showModal();
  });
}

// Data export / delete (on-device data only; history metadata via API).
async function exportLocalData() {
  let history = null;
  try { const { res, body } = await api('/api/history?limit=200'); if (res.ok) history = body; } catch { /* offline */ }
  const data = { exportedAt: new Date().toISOString(), product: 'RakshaVaani',
    profile: loadProfile(), preferences: loadPrefs(),
    notifications: loadNotifications(), savedHistoryMetadata: history,
    note: 'On-device export. The family code word itself is never stored or exported.' };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'rakshavaani-my-data.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  return data;
}
function deleteLocalData() {
  const keys = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith('rakshavaani.')) keys.push(k);
    }
    keys.forEach((k) => localStorage.removeItem(k));
    sessionStorage.removeItem('rakshavaani.lastCheck');
    sessionStorage.removeItem('rakshavaani.visit');
    sessionStorage.removeItem('rakshavaani.codeWordStatus');
  } catch { /* ignore */ }
  applyTextSize(); applyTheme(); refreshProfileUI(); refreshBell();
  return keys.length;
}

// First-run onboarding: welcome steps, dismissible, remembered on device.
const ONBOARD_STEPS = [
  ['Welcome to RakshaVaani', 'Got a message asking for money or a one-time code? Forward or paste it here first — RakshaVaani looks for known fraud patterns before you pay, wherever you are.'],
  ['You choose what to share', 'RakshaVaani does not read your chats and does not listen to calls. Verdicts say “risk patterns detected” or “risk patterns not detected”, with the exact evidence highlighted. Not detected never proves a message is genuine.'],
  ['Bring family in early', 'Agree a family code word in person, practise the protector alert (verdict only, never message text), and remember: if they say “don’t tell anyone”, tell family first.'],
];
(function onboarding() {
  const dlg = $('onboardDialog');
  if (!dlg || typeof dlg.showModal !== 'function') return;
  let done = false;
  try { done = localStorage.getItem('rakshavaani.onboarded') === '1'; } catch { /* ignore */ }
  const route = document.body.dataset.route;
  if (done || !['/', '/dashboard'].includes(route)) return;
  let step = 0;
  const render = () => {
    $('onboardStepLabel').textContent = `Welcome · Step ${step + 1} of ${ONBOARD_STEPS.length}`;
    $('onboardTitle').textContent = ONBOARD_STEPS[step][0];
    $('onboardBody').innerHTML = `<p>${esc(ONBOARD_STEPS[step][1])}</p>`;
    $('onboardDots').innerHTML = ONBOARD_STEPS.map((_, i) =>
      `<li${i === step ? ' aria-current="step"' : ''}></li>`).join('');
    $('onboardBack').hidden = step === 0;
    $('onboardNext').textContent = step === ONBOARD_STEPS.length - 1 ? 'Start checking' : 'Next';
  };
  const finish = (goCheck) => {
    try { localStorage.setItem('rakshavaani.onboarded', '1'); } catch { /* ignore */ }
    dlg.close();
    if (goCheck) location.href = '/check';
  };
  $('onboardNext').onclick = () => { if (step < ONBOARD_STEPS.length - 1) { step++; render(); } else finish(true); };
  $('onboardBack').onclick = () => { if (step > 0) { step--; render(); } };
  $('onboardSkip').onclick = () => finish(false);
  dlg.addEventListener('cancel', () => {
    try { localStorage.setItem('rakshavaani.onboarded', '1'); } catch { /* ignore */ }
  });
  render();
  setTimeout(() => { try { dlg.showModal(); } catch { /* already open */ } }, 350);
})();
