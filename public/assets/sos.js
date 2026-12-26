'use strict';
/* /help — offline / low-signal SOS (Round 3, improvement 3).
   Captures the device's location (last-known fix if GPS is slow), queues the
   SOS on this device when offline, and auto-sends it the moment connectivity
   returns (online event + Background Sync via the service worker).
   No message text is ever sent with an SOS — location + time + verdict
   reference only. */
const { $, esc, api, toast } = window.RV;

const QUEUE_KEY = 'rakshavaani.sosQueue';
const LAST_LOC_KEY = 'rakshavaani.lastLocation';

function loadQueue() {
  try { return JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]'); } catch { return []; }
}
function saveQueue(q) {
  try { localStorage.setItem(QUEUE_KEY, JSON.stringify(q.slice(0, 20))); } catch { /* ignore */ }
}
function loadLastLoc() {
  try { return JSON.parse(localStorage.getItem(LAST_LOC_KEY) || 'null'); } catch { return null; }
}
function saveLastLoc(loc) {
  try { localStorage.setItem(LAST_LOC_KEY, JSON.stringify(loc)); } catch { /* ignore */ }
}

function accuracyBand(accuracy) {
  if (accuracy === null || accuracy === undefined || !Number.isFinite(accuracy) || accuracy < 0) return 'unknown';
  if (accuracy <= 50) return 'high';
  if (accuracy <= 150) return 'medium';
  return 'low';
}
function accuracyText(loc) {
  if (!loc) return 'Location unknown — the SOS will go with your last-known location, if any.';
  const band = accuracyBand(loc.accuracy);
  const label = { high: 'High accuracy', medium: 'Medium accuracy', low: 'Low accuracy', unknown: 'Location unknown' }[band];
  const acc = Number.isFinite(loc.accuracy) ? ` (±${Math.round(loc.accuracy)} m)` : '';
  const age = loc.fixAt ? ` · fix from ${new Date(loc.fixAt).toLocaleTimeString()}` : '';
  return `${label}${acc}${age}`;
}

function getPosition() {
  return new Promise((resolve) => {
    if (!('geolocation' in navigator)) return resolve(null);
    let done = false;
    const finish = (loc) => { if (!done) { done = true; resolve(loc); } };
    navigator.geolocation.getCurrentPosition(
      (pos) => finish({ latitude: pos.coords.latitude, longitude: pos.coords.longitude,
        accuracy: pos.coords.accuracy, fixAt: new Date().toISOString() }),
      () => finish(null),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 600000 });
    setTimeout(() => finish(null), 11000);
  });
}

async function sendSos(record) {
  const { res } = await api('/api/sos', { method: 'POST', body: JSON.stringify(record) });
  return res.ok;
}

async function flushQueue() {
  const queue = loadQueue();
  if (!queue.length) return;
  const remaining = [];
  for (const record of queue) {
    let ok = false;
    try { ok = await sendSos(record); } catch { ok = false; }
    if (!ok) remaining.push({ ...record, attempts: (record.attempts || 0) + 1 });
  }
  saveQueue(remaining);
  renderQueue();
  if (remaining.length < queue.length) toast('Queued SOS sent now that you are back online.');
  return remaining;
}

function renderQueue() {
  const list = $('sosQueue');
  const empty = $('sosQueueEmpty');
  if (!list) return;
  const queue = loadQueue();
  if (empty) empty.hidden = queue.length > 0;
  list.innerHTML = queue.map((q) => `<li><strong>Queued SOS</strong> — ${esc(new Date(q.ts).toLocaleString())} · `
    + `location ${q.location ? `${q.location.latitude.toFixed(4)}, ${q.location.longitude.toFixed(4)} (${accuracyBand(q.location.accuracy)})` : 'unknown'} · `
    + `attempts: ${q.attempts || 0} · will auto-send when you are back online.</li>`).join('');
}

async function registerSync() {
  try {
    const reg = await navigator.serviceWorker.ready;
    if (reg.sync) await reg.sync.register('rakshavaani-sos-sync');
  } catch { /* Background Sync is an enhancement; the online event covers it */ }
}

async function raiseSos() {
  const btn = $('sosBtn');
  const status = $('sosStatus');
  if (btn) { btn.disabled = true; btn.textContent = 'Getting your location…'; }
  if (status) status.textContent = 'Getting your location…';
  const live = await getPosition();
  const loc = live || loadLastLoc();
  if (live) saveLastLoc(live);
  if ($('sosAccuracy')) $('sosAccuracy').textContent = accuracyText(loc);
  const record = {
    location: loc ? { latitude: loc.latitude, longitude: loc.longitude, accuracy: loc.accuracy ?? null, fixAt: loc.fixAt ?? null } : null,
    verdictRef: (() => { try { const last = JSON.parse(sessionStorage.getItem('rakshavaani.lastCheck') || 'null'); return last?.result ? `${last.result.score}/100 ${last.result.level}` : null; } catch { return null; } })(),
    consentToAlert: true,
  };
  if (!record.location) {
    if (status) status.textContent = 'No location available on this device yet — turn on location and try again. You can still call 1930.';
    if (btn) { btn.disabled = false; btn.textContent = 'Send SOS to my protector'; }
    return;
  }
  const online = navigator.onLine !== false;
  if (online) {
    if (status) status.textContent = 'Sending SOS…';
    let ok = false;
    try { ok = await sendSos(record); } catch { ok = false; }
    if (ok) {
      if (status) status.textContent = 'SOS sent to your protector with your location. They have been asked to call you now.';
      toast('SOS sent.');
    } else {
      const q = loadQueue();
      q.push({ ...record, id: `sos-${Date.now()}`, ts: new Date().toISOString(), attempts: 1 });
      saveQueue(q); renderQueue(); registerSync();
      if (status) status.textContent = 'Could not reach the server — SOS queued on this device. It will auto-send when you are back online.';
    }
  } else {
    const q = loadQueue();
    q.push({ ...record, id: `sos-${Date.now()}`, ts: new Date().toISOString(), attempts: 0 });
    saveQueue(q); renderQueue(); registerSync();
    if (status) status.textContent = 'You are offline — SOS queued on this device with your last-known location. It will auto-send when you are back online.';
  }
  if (btn) { btn.disabled = false; btn.textContent = 'Send SOS to my protector'; }
}

if ($('sosBtn')) $('sosBtn').onclick = () => raiseSos();
if ($('sosAccuracy')) $('sosAccuracy').textContent = accuracyText(loadLastLoc());
renderQueue();
window.addEventListener('online', () => flushQueue());
window.addEventListener('rv:flush-sos', () => flushQueue());
flushQueue();
