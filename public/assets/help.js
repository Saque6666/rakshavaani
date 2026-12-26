'use strict';
/* /help — 1-minute onboarding guide. */
// SOS lives in its own script (assets/sos.js): load it for this page.
(function loadSos() {
  const s = document.createElement('script');
  s.src = '/assets/sos.js'; s.defer = true;
  document.head.appendChild(s);
})();
const { $, esc } = window.RV;
const WIZARD = [
  { title: 'What RakshaVaani does',
    body: '<p>When a WhatsApp forward, voice note or caller asks for money, an OTP or secrecy, '
      + 'you paste or type it on the <a href="/check">Check page</a> <strong>before paying</strong>. '
      + 'RakshaVaani checks it against known fraud patterns in English, Tamil, Hindi, Tanglish and '
      + 'Hinglish, and highlights the exact warning words it finds.</p><p>It does <strong>not</strong> '
      + 'read your WhatsApp chats and does <strong>not</strong> listen to calls — you choose what to '
      + 'forward or paste.</p>' },
  { title: 'How to check a message',
    body: '<p><strong>1.</strong> Paste the message on the Check page (or tap a scam-style / genuine-style example to practise).<br>'
      + '<strong>2.</strong> Tap <strong>“Check before paying”</strong>.<br>'
      + '<strong>3.</strong> Read the verdict on the Result page: <strong>“risk patterns detected”</strong> means warning signs '
      + 'were found — do not pay yet. <strong>“Risk patterns not detected”</strong> means none were found '
      + 'in this text — it is still not a guarantee, so check with family before paying.</p>' },
  { title: 'Bring family in early',
    body: '<p>Agree a <strong>family code word</strong> in person, and set it on the '
      + '<a href="/family">Family page</a> — it never leaves this device. If a caller claims to be a '
      + 'relative in trouble, ask for the code word before sending anything.</p>'
      + '<p>With the protected person’s agreement, a <strong>protector</strong> (adult child or trusted '
      + 'person) can be alerted with the verdict only — never the message text. Try the practice '
      + 'simulation on the Family page.</p>' },
  { title: 'Privacy and what to do in an emergency',
    body: '<p>History is <strong>off by default</strong>; if you save a check, only the score and pattern '
      + 'types are kept, never the message. No account is needed.</p>'
      + '<p>If money already left: call your bank to freeze first, then call '
      + '<a href="tel:1930"><strong>1930</strong></a> in India (your local fraud helpline elsewhere). '
      + 'And remember: <strong>“don’t tell anyone” means tell family first.</strong></p>' },
];
let wizardStep = 0;
function renderWizard() {
  const step = WIZARD[wizardStep];
  $('wizardStepLabel').textContent = `Step ${wizardStep + 1} of ${WIZARD.length}: ${step.title}`;
  $('wizardBody').innerHTML = `<h3>${esc(step.title)}</h3>${step.body}`;
  $('wizardDots').innerHTML = WIZARD.map((_, i) =>
    `<li${i === wizardStep ? ' aria-current="step"' : ''}></li>`).join('');
  $('wizardBack').disabled = wizardStep === 0;
  $('wizardNext').textContent = wizardStep === WIZARD.length - 1 ? 'Finish — start checking' : 'Next';
}
function finishWizard() {
  $('wizard').hidden = true;
  $('wizardDone').hidden = false;
  try { localStorage.setItem('rakshavaani.guideDone', '1'); } catch { /* ignore */ }
}
$('wizardNext').onclick = () => {
  if (wizardStep < WIZARD.length - 1) { wizardStep++; renderWizard(); $('wizardBody').focus(); }
  else { finishWizard(); location.assign('/check'); }
};
$('wizardBack').onclick = () => { if (wizardStep > 0) { wizardStep--; renderWizard(); } };
$('wizardSkip').onclick = finishWizard;
$('wizardReopen').onclick = () => {
  wizardStep = 0; $('wizard').hidden = false; $('wizardDone').hidden = true; renderWizard();
};
renderWizard();
try {
  if (localStorage.getItem('rakshavaani.guideDone') === '1') {
    $('wizard').hidden = true; $('wizardDone').hidden = false;
  }
} catch { /* defaults */ }
