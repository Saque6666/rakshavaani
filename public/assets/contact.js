'use strict';
/* /contact — no backend: prepares a GitHub issue or copies the message. */
const { $, toast } = window.RV;
function composed() {
  const name = $('contactName').value.trim();
  const topic = $('contactTopic').value;
  const message = $('contactMessage').value.trim();
  return { topic, message, body: (name ? `From: ${name}\n\n` : '') + message };
}
function valid() {
  const ok = Boolean($('contactMessage').value.trim());
  $('contactError').hidden = ok;
  $('contactMessage').setAttribute('aria-invalid', String(!ok));
  if (!ok) $('contactMessage').focus();
  return ok;
}
$('contactGithub').onclick = () => {
  if (!valid()) return;
  const { topic, body } = composed();
  const url = 'https://github.com/Saque6666/rakshavaani/issues/new?title='
    + encodeURIComponent(`[${topic}] `) + '&body=' + encodeURIComponent(body);
  window.open(url, '_blank', 'noopener');
  $('contactStatus').textContent = 'GitHub opened in a new tab — review and submit there.';
};
$('contactCopy').onclick = async () => {
  if (!valid()) return;
  const { topic, body } = composed();
  try {
    await navigator.clipboard.writeText(`RakshaVaani — ${topic}\n\n${body}`);
    $('contactStatus').textContent = 'Copied. Paste it into your mail app or GitHub.';
    toast('Message copied.');
  } catch {
    $('contactStatus').textContent = 'Copy was blocked by the browser — select the text and copy manually.';
  }
};
