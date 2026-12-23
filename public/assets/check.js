'use strict';
/* /check — paste/share/dictate, analyze, hand off to /result.
   The message + verdict travel via sessionStorage only (never a URL). */
const { $, esc, apiOrError, setBusy, saveLastCheck, recordVisit, codeWordStatus } = window.RV;
const input = $('input');

const status = codeWordStatus();
if (status) {
  $('codeWordLine').hidden = false;
  $('codeWordLine').textContent = `Family code word status from this device: ${status}. `
    + 'Only this status accompanies the check — never the word itself.';
}

async function analyze({ save = false } = {}) {
  const text = input.value;
  if (!text.trim()) {
    $('inputError').textContent = 'Paste a message first — or tap one of the examples above to practise.';
    $('inputError').hidden = false;
    input.setAttribute('aria-invalid', 'true');
    input.focus();
    return;
  }
  $('inputError').hidden = true;
  input.removeAttribute('aria-invalid');
  setBusy($('analyzeBtn'), true, 'Checking…');
  $('analyzeStatus').textContent = 'Checking…';
  const r = await apiOrError('/api/analyze', {
    method: 'POST',
    body: JSON.stringify({ text, save: save && $('saveHistory').checked,
      moneySent: $('moneySent').checked, otpShared: $('otpShared').checked,
      codeWordStatus: codeWordStatus() }),
  }, () => analyze({ save }));
  setBusy($('analyzeBtn'), false);
  if (!r) {
    $('analyzeStatus').textContent = 'Check failed — see the message above. Do not pay while unsure.';
    return;
  }
  saveLastCheck(text, r);
  recordVisit(r);
  location.assign('/result');
}
input.addEventListener('input', () => {
  $('inputCount').textContent = `${input.value.length} characters`;
  $('inputError').hidden = true;
  input.removeAttribute('aria-invalid');
});
$('analyzeBtn').onclick = () => analyze({ save: true });
$('clearInput').onclick = () => {
  input.value = ''; $('inputCount').textContent = '0 characters'; input.focus();
};

// Examples: scam-style vs genuine-style.
(async () => {
  const data = await apiOrError('/api/samples', {}, null);
  const wrap = $('samples');
  if (!data || !Array.isArray(data.samples) || !data.samples.length) {
    wrap.innerHTML = '<p class="muted">Examples could not be loaded. You can still paste a message below and check it.</p>';
    return;
  }
  const kindOf = (s) => s.kind || (String(s.id).startsWith('legit') ? 'genuine-style' : 'scam-style');
  const groups = [
    ['scam-style', 'Scam-style examples — expect “risk patterns detected”'],
    ['genuine-style', 'Genuine-style examples — expect “risk patterns not detected”'],
  ];
  wrap.innerHTML = '';
  for (const [kind, label] of groups) {
    const items = data.samples.filter((s) => kindOf(s) === kind);
    if (!items.length) continue;
    const div = document.createElement('div');
    div.className = 'sample-group';
    div.innerHTML = `<p>${esc(label)}</p>`;
    for (const s of items) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = s.title;
      b.onclick = () => {
        input.value = s.text;
        $('inputCount').textContent = `${s.text.length} characters`;
        analyze({ save: true });
      };
      div.appendChild(b);
    }
    wrap.appendChild(div);
  }
})();

// Share-to-check (Web Share Target → /check): a message shared into the
// installed app arrives as query params. It is placed in the check box,
// removed from the URL immediately, and checked only because the user
// explicitly shared it here for that purpose.
(() => {
  const params = new URLSearchParams(location.search);
  const shared = [params.get('shared_title'), params.get('shared_text'), params.get('shared_url')]
    .filter(Boolean).join('\n').trim();
  if (!shared) return;
  history.replaceState(null, '', '/check');
  input.value = shared.slice(0, 20000);
  $('inputCount').textContent = `${input.value.length} characters`;
  $('source').value = 'share_to_check';
  analyze({ save: false });
})();

// Dictation (Web Speech) — explicit consent first.
// Note: browser speech recognition may send audio to the browser vendor.
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
$('micConsent').onchange = () => { $('mic').disabled = !$('micConsent').checked || !SR; };
if (!SR) {
  $('micStatus').textContent = 'Dictation is not available in this browser — paste or type the forwarded message instead.';
} else {
  const rec = new SR();
  rec.continuous = true; rec.interimResults = true;
  let listening = false, base = '';
  rec.onresult = (ev) => {
    let interim = '', final = '';
    for (const result of ev.results) {
      if (result.isFinal) final += result[0].transcript;
      else interim += result[0].transcript;
    }
    input.value = (base + ' ' + final + ' ' + interim).trim();
    $('inputCount').textContent = `${input.value.length} characters`;
  };
  rec.onend = () => { listening = false; $('mic').textContent = 'Start dictating'; };
  rec.onerror = (e) => { $('micStatus').textContent = 'Mic problem: ' + e.error + '. You can type or paste instead.'; };
  $('mic').onclick = () => {
    if (!$('micConsent').checked) { $('micStatus').textContent = 'Tick mic consent first.'; return; }
    if (listening) { rec.stop(); return; }
    base = input.value; rec.lang = $('lang').value; listening = true;
    $('mic').textContent = 'Stop dictating';
    try { rec.start(); } catch { $('micStatus').textContent = 'Could not start the mic. You can type or paste instead.'; }
  };
}
