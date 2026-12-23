'use strict';
/* /family — protector-alert practice simulation + on-device code word.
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
