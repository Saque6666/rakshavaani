'use strict';
/* /family — real protector alerts (push / SMS) + practice simulation + on-device code word.
   The code word is compared against a salted hash on this device only;
   only its status (verified/mismatch/missing/not_set) may be sent. */
const { $, esc, apiOrError, setBusy, loadLastCheck, saveLastCheck, recordVisit,
  codeWordStatus, setCodeWordStatus } = window.RV;

$('useLastCheck').onclick = () => {
  const last = loadLastCheck();
  if (last && last.text) {
    $('familyInput').value = last.text;
    $('useLastStatus').textContent = 'Latest checked message loaded from this tab.';
  } else {
    $('useLastStatus').textContent = 'No check in this tab yet — paste a message, or run one on the Check page first.';
  }
};

$('simulateBtn').onclick = async () => {
  const text = $('familyInput').value;
  if (!text.trim()) {
    window.RV.showError('No message to simulate with.',
      'Paste a message above — or reuse your latest checked message — then run the simulation.', null);
    $('familyInput').focus();
    return;
  }
  setBusy($('simulateBtn'), true, 'Simulating…');
  const r = await apiOrError('/api/whatsapp-forward/simulate', {
    method: 'POST',
    body: JSON.stringify({ text, source: $('source').value,
      protectedLabel: $('protectedLabel').value, protectorLabel: $('protectorLabel').value,
      consentToAlert: $('alertConsent').checked,
      moneySent: $('moneySent').checked, otpShared: $('otpShared').checked,
      codeWordStatus: codeWordStatus() }),
  }, () => $('simulateBtn').click());
  setBusy($('simulateBtn'), false);
  if (!r) return;
  $('familyEmpty').hidden = true;
  saveLastCheck(text, r.analysis);
  recordVisit(r.analysis);
  $('familyResultLine').hidden = false;
  $('familyResultLine').innerHTML = `Verdict: <strong>${esc(r.analysis.verdictLabel)}</strong> `
    + `(${r.analysis.score}/100). <a href="/result">Open the full result with evidence</a>`;
  $('flow').innerHTML = r.flow.map((f) => `<li>${esc(f.label)}</li>`).join('')
    + `<li class="muted">${esc(r.disclaimer)}</li>`;
  if (r.familyAlert.alert) {
    const a = r.familyAlert.alert;
    $('mockAlert').innerHTML = `<div class="mockalert"><strong>Mock protector alert</strong>
      <span class="muted">(${esc(a.channel)}, to ${esc(a.to)} — verdict only, no message text)</span>
      <p>${esc(a.text)}</p><p class="muted">Why this alert: ${esc(r.familyAlert.reason)}</p>
      <p><strong>Protector, what happened?</strong></p>
      ${a.actions.map((x) => `<button type="button" data-ack="${esc(x.id)}">${esc(x.label)}</button>`).join('')}
      <p id="ackLine" aria-live="polite"></p></div>`;
    for (const b of $('mockAlert').querySelectorAll('[data-ack]')) {
      b.onclick = () => {
        $('ackLine').textContent =
          'Protector acknowledged (practice): ' + b.textContent + '. Loop closed — check with family first, every time.';
      };
    }
  } else {
    $('mockAlert').innerHTML = `<div class="mockalert"><strong>No protector alert would be sent.</strong>
      <p>${esc(r.familyAlert.reason)}</p>
      <p class="muted">Tip: alerts need both risk patterns detected <em>and</em> the protected
      person’s agreement ticked above.</p></div>`;
  }
};

// ---------- family code word: on-device only, salted hash, masked ----------
const normalize = (v) => String(v).toLowerCase().normalize('NFKD')
  .replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const storedCode = () => {
  try { return JSON.parse(localStorage.getItem('rakshavaani.codeWordHash') || 'null'); }
  catch { return null; }
};
function showStored() {
  $('codeStored').textContent = storedCode()
    ? 'A code word hash is stored on this device (the word itself is not stored or shown).'
    : 'No code word set on this device yet — agree one in person with family.';
}
try { localStorage.removeItem('rakshavaani.codeWord'); } catch { /* purge legacy plaintext */ }
showStored();
$('codeSave').onclick = async () => {
  const phrase = normalize($('codeWord').value);
  if (!phrase) { $('codeResult').textContent = 'Type a code word first.'; $('codeWord').focus(); return; }
  const salt = [...crypto.getRandomValues(new Uint8Array(16))]
    .map((b) => b.toString(16).padStart(2, '0')).join('');
  try {
    localStorage.setItem('rakshavaani.codeWordHash', JSON.stringify({
      salt, hash: await sha256(salt + ':' + phrase), words: phrase.split(' ').length,
    }));
  } catch {
    $('codeResult').textContent = 'This browser would not store the hash (private mode?). The word was not sent anywhere.';
    return;
  }
  $('codeWord').value = '';
  showStored();
  $('codeResult').textContent = 'Saved as a salted hash on this device only. It was not transmitted anywhere.';
};
$('codeClear').onclick = () => {
  try { localStorage.removeItem('rakshavaani.codeWordHash'); } catch { /* ignore */ }
  setCodeWordStatus('not_set');
  showStored();
  $('codeResult').textContent = 'Removed from this device.';
};
const FORGOT = /\b(forgot|don'?t remember|marandhuten|marandhutten|nyabagam illa|theriyala|bhool gaya|bhool gayi|yaad nahi|nahi pata)\b|மறந்துட்டேன்|भूल गया|भूल गई/i;
$('codeCheck').onclick = async () => {
  const stored = storedCode();
  const answer = normalize($('codeResponse').value);
  let status, message;
  if (!stored) { status = 'not_set'; message = 'NOT SET — agree a code word in person with your family today.'; }
  else if (!answer) { status = 'missing'; message = 'ASK THE CALLER: “What is our family code word?” Do not send money until they answer correctly.'; }
  else {
    const words = answer.split(' ');
    let matched = false;
    for (let i = 0; i + stored.words <= words.length && !matched; i++) {
      matched = (await sha256(stored.salt + ':' + words.slice(i, i + stored.words).join(' '))) === stored.hash;
    }
    status = matched ? 'verified' : 'mismatch';
    message = matched
      ? 'Code word matched on this device. Still call the relative back on their known number before sending money.'
      : (FORGOT.test($('codeResponse').value)
        ? 'Caller could not recall the code word. Treat as unverified: hang up, call the relative on their known number, pause before you pay.'
        : 'Code word did NOT match. Treat the caller as an impersonator: hang up, call the relative on their known number. If money left, call 1930.');
  }
  setCodeWordStatus(status);
  $('codeResult').textContent = message
    + ' This status will accompany your next check — the word itself never leaves this device.';
};

// ---------- Round 3 — real alert delivery, push, contacts, delivery log ----------
const { api, accountMe } = window.RV;

function urlB64ToUint8Array(b64) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const b64p = (b64 + pad).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(b64p);
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

async function refreshPushStatus() {
  const el = $('pushStatus');
  if (!el) return;
  if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) {
    el.textContent = 'Push alerts are not supported in this browser — use SMS from your phone below.';
    return;
  }
  try {
    const { res, body } = await api('/api/push/vapid-public-key');
    if (!res.ok || !body) { el.textContent = 'Could not check push setup.'; return; }
    if (!body.configured) {
      el.textContent = 'Push is not set up on this deployment yet (no push keys configured). SMS from your phone still works.';
      return;
    }
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    el.textContent = sub
      ? 'Push alerts are ON for this device — your protector will get a real notification here.'
      : `Push is ready on this deployment. Tap “Enable push alerts” (permission: ${Notification.permission}).`;
  } catch { el.textContent = 'Could not check push setup.'; }
}

$('pushEnableBtn').onclick = async () => {
  const el = $('pushStatus');
  try {
    const { res, body } = await api('/api/push/vapid-public-key');
    if (!res.ok || !body || !body.configured) {
      el.textContent = 'Push is not set up on this deployment yet (no push keys configured). Use SMS from your phone instead.';
      return;
    }
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      el.textContent = 'Notification permission was not granted — push alerts stay off. SMS from your phone still works.';
      return;
    }
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlB64ToUint8Array(body.publicKey),
    });
    const r = await api('/api/push/subscribe', { method: 'POST', body: JSON.stringify({ subscription: sub.toJSON() }) });
    el.textContent = r.res.ok
      ? 'Push alerts enabled on this device. A test alert will arrive as a real notification.'
      : 'Could not save the push subscription — try again.';
  } catch (err) {
    el.textContent = 'Push could not be enabled in this browser: ' + err.message;
  }
  refreshPushStatus();
};

$('pushDisableBtn').onclick = async () => {
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) {
      await api('/api/push/unsubscribe', { method: 'POST', body: JSON.stringify({ endpoint: sub.endpoint }) });
      await sub.unsubscribe();
    }
    $('pushStatus').textContent = 'Push alerts turned off on this device.';
  } catch { $('pushStatus').textContent = 'Could not turn off push — try again.'; }
  refreshPushStatus();
};

function statusPill(status) {
  return `<span class="pill">${esc(status)}</span>`;
}

function renderAlertLog(alerts) {
  const list = $('alertLog');
  const empty = $('alertLogEmpty');
  if (!list) return;
  if (empty) empty.hidden = alerts.length > 0;
  list.innerHTML = alerts.map((a) => {
    const attempts = (a.attempts || []).map((t) =>
      `<li>${esc(t.channel)} — ${esc(t.status)}${t.detail ? ` — ${esc(t.detail)}` : ''}</li>`).join('');
    const smsBody = encodeURIComponent(
      `RakshaVaani alert: ${a.protectedLabel} just checked a forwarded message. Verdict: ${a.verdictLabel} (${a.score}/100, ${a.level}). Patterns: ${(a.categories || []).join(', ') || 'none'}. Please call them now and ask them to pause before paying or sharing any OTP/PIN. If money already left, call 1930 immediately.`);
    const phone = (loadContacts()[0] && loadContacts()[0].phone) || '';
    return `<li><strong>${esc(a.kind === 'sos' ? 'SOS' : 'Family alert')}</strong> ${statusPill(a.status)} · `
      + `${esc(a.verdictLabel)} (${a.score}/100, ${a.level}) · ${esc(new Date(a.ts).toLocaleString())}`
      + (a.receivedAt ? ` · delivered ${esc(new Date(a.receivedAt).toLocaleString())}` : '')
      + (a.acknowledgedAt ? ` · acknowledged (${esc(a.ackAction || '')})` : '')
      + (attempts ? `<ul>${attempts}</ul>` : '')
      + `<div class="row"><a class="btnlink" href="sms:${esc(phone)}?body=${smsBody}">Send as SMS from my phone</a>`
      + `<button type="button" data-sms-sent="${esc(a.id)}">I sent the SMS</button>`
      + `<button type="button" data-ack="${esc(a.id)}">Protector acknowledged</button></div></li>`;
  }).join('');
  for (const b of list.querySelectorAll('[data-sms-sent]')) {
    b.onclick = async () => {
      await api(`/api/alerts/${b.dataset.smsSent}/channel-sent`, {
        method: 'POST', body: JSON.stringify({ channel: 'sms-phone', detail: 'SMS sent from the family phone (confirmed in-app).' }),
      });
      loadAlertLog();
    };
  }
  for (const b of list.querySelectorAll('[data-ack]')) {
    b.onclick = async () => {
      await api(`/api/alerts/${b.dataset.ack}/ack`, {
        method: 'POST', body: JSON.stringify({ action: 'acknowledged_in_app' }),
      });
      loadAlertLog();
    };
  }
}

async function loadAlertLog() {
  try {
    const { res, body } = await api('/api/alerts?limit=20');
    if (res.ok && body) renderAlertLog(body.alerts || []);
  } catch { /* delivery log is an enhancement; the alert itself already went out */ }
}
$('alertRefreshBtn').onclick = () => loadAlertLog();

// ---------- real alert send (not a simulation) ----------
$('sendRealBtn').onclick = async () => {
  const text = $('familyInput').value;
  if (!text.trim()) {
    window.RV.showError('No message to send an alert about.',
      'Paste a message above — or reuse your latest checked message — then send the real alert.', null);
    $('familyInput').focus();
    return;
  }
  if (!$('alertConsent').checked) {
    window.RV.showError('Agreement needed first.',
      'The protected person must agree to protector alerts before a real alert can go out — tick the agreement box above.', null);
    return;
  }
  setBusy($('sendRealBtn'), true, 'Sending real alert…');
  const contacts = loadContacts();
  const phone = contacts.find((c) => c.phone && (c.channel === 'sms' || c.channel === 'both'))?.phone || '';
  const r = await apiOrError('/api/family-alert/send', {
    method: 'POST',
    body: JSON.stringify({ text, source: $('source').value,
      protectedLabel: $('protectedLabel').value, protectorLabel: $('protectorLabel').value,
      consentToAlert: true, moneySent: $('moneySent').checked, otpShared: $('otpShared').checked,
      codeWordStatus: codeWordStatus(), protectorPhone: phone || undefined }),
  }, () => $('sendRealBtn').click());
  setBusy($('sendRealBtn'), false);
  if (!r) return;
  $('familyEmpty').hidden = true;
  saveLastCheck(text, r.analysis);
  recordVisit(r.analysis);
  $('familyResultLine').hidden = false;
  $('familyResultLine').innerHTML = `Verdict: <strong>${esc(r.analysis.verdictLabel)}</strong> `
    + `(${r.analysis.score}/100). <a href="/result">Open the full result with evidence</a>`;
  $('flow').innerHTML = r.flow.map((f) => `<li>${esc(f.label)}</li>`).join('')
    + `<li class="muted">${esc(r.disclaimer)}</li>`;
  if (r.alert) {
    const a = r.alert;
    $('mockAlert').innerHTML = `<div class="mockalert"><strong>Real alert sent — delivery status: ${esc(a.status)}</strong>`
      + `<p>${esc(r.alertText || '')}</p>`
      + `<ul>${(a.attempts || []).map((t) => `<li>${esc(t.channel)} — ${esc(t.status)}${t.detail ? ` — ${esc(t.detail)}` : ''}</li>`).join('')}</ul>`
      + `<p class="muted">The protector's device reports back when the notification is shown, so “delivered” appears here. They can acknowledge from the notification itself.</p></div>`;
  } else {
    $('mockAlert').innerHTML = `<div class="mockalert"><strong>No real alert was sent.</strong>`
      + `<p>${esc(r.familyAlert.reason)}</p></div>`;
  }
  loadAlertLog();
};

// ---------- protector contacts (account-synced when signed in) ----------
function loadLocalContacts() {
  try { return JSON.parse(localStorage.getItem('rakshavaani.contacts') || '[]'); } catch { return []; }
}
function saveLocalContacts(list) {
  try { localStorage.setItem('rakshavaani.contacts', JSON.stringify(list)); } catch { /* ignore */ }
}
let contactsCache = null;
function loadContacts() {
  return contactsCache ?? loadLocalContacts();
}
async function refreshContacts() {
  const me = await accountMe();
  if (me) {
    try {
      const { res, body } = await api('/api/account/data');
      if (res.ok && body) contactsCache = body.data.contacts || [];
    } catch { contactsCache = loadLocalContacts(); }
  } else {
    contactsCache = loadLocalContacts();
  }
  renderContacts();
}
function renderContacts() {
  const list = $('contactList');
  const empty = $('contactEmpty');
  if (!list) return;
  const contacts = loadContacts();
  if (empty) empty.hidden = contacts.length > 0;
  list.innerHTML = contacts.map((c, i) => `<li><strong>${esc(c.name)}</strong>`
    + (c.phone ? ` · ${esc(c.phone)}` : '') + ` · alerts by ${esc(c.channel || 'push')}`
    + ` <button type="button" data-remove-contact="${i}">Remove</button></li>`).join('');
  for (const b of list.querySelectorAll('[data-remove-contact]')) {
    b.onclick = async () => {
      const next = loadContacts().filter((_, i) => i !== Number(b.dataset.removeContact));
      await saveContacts(next);
    };
  }
}
async function saveContacts(next) {
  contactsCache = next;
  const me = await accountMe();
  if (me) {
    try {
      const { res } = await api('/api/account/data', { method: 'PUT', body: JSON.stringify({ contacts: next }) });
      if (!res.ok) saveLocalContacts(next);
    } catch { saveLocalContacts(next); }
  } else {
    saveLocalContacts(next);
  }
  renderContacts();
}
$('contactAddBtn').onclick = async () => {
  const name = $('contactName').value.trim();
  const phone = $('contactPhone').value.trim();
  if (!name) { $('contactStatus').textContent = 'Type the protector’s name first.'; return; }
  const next = [...loadContacts(), { id: `c_${Date.now()}`, name, phone: phone || undefined, channel: $('contactChannel').value }];
  await saveContacts(next);
  $('contactName').value = ''; $('contactPhone').value = '';
  $('contactStatus').textContent = 'Protector contact saved' + (await accountMe() ? ' to your account (synced across devices).' : ' on this device only — sign in on the Profile page to sync it.');
};

refreshPushStatus();
refreshContacts();
loadAlertLog();
