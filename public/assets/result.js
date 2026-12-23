'use strict';
/* /result — renders the latest check from sessionStorage (this tab only).
   No verdict is ever guessed here: with no stored check, the empty state
   sends the user to /check. */
const { $, esc, loadLastCheck, clearLastCheck } = window.RV;

function plainVerdict(r) {
  if (r.verdict === 'risk_patterns_detected') {
    return 'Warning signs of fraud were found in this message. Do not pay, do not share OTP/PIN, '
      + 'and check with family first.' + (r.secrecyTell
        ? ' It also asks for secrecy — “don’t tell anyone” means tell family first.' : '');
  }
  return 'No known warning signs were found in this text. That does not prove the message is genuine — '
    + 'pause before you pay and check with family first, especially if money or OTP is being asked for.';
}

const stored = loadLastCheck();
if (stored && stored.result) {
  const r = stored.result;
  const text = stored.text || '';
  $('resultEmpty').hidden = true;
  $('resultWrap').hidden = false;
  const detected = r.verdict === 'risk_patterns_detected';
  const box = $('verdictBox');
  box.className = detected ? 'detected' : 'not-detected';
  $('verdict').textContent = (detected ? '⚠️ ' : '✓ ') + r.verdictLabel;
  $('verdictPlain').textContent = plainVerdict(r);
  $('scoreLine').textContent = `Score: ${r.score}/100 (${r.level})`
    + (r.safeContext ? ' · awareness-warning phrasing in a sentence' : '')
    + (r.historySaved ? ' · saved to history as metadata only' : ' · nothing was saved');
  $('summaryLine').textContent = r.summary || '';
  $('langLine').textContent = text.trim() && r.language ? `· language detected: ${r.language.label}` : '';
  const fill = $('fill');
  fill.style.width = r.score + '%';
  fill.style.background = r.score >= 50 ? 'var(--bad)' : r.score >= 25 ? 'var(--warn)' : 'var(--ok)';
  $('meter').setAttribute('aria-valuenow', String(r.score));

  let html = '', pos = 0;
  for (const e of r.evidence || []) {
    if (e.start < pos) continue;
    html += esc(text.slice(pos, e.start));
    html += `<mark class="${e.suppressed ? 'suppressed' : ''}" title="${esc(e.label)}">${esc(text.slice(e.start, e.end))}</mark>`;
    pos = e.end;
  }
  html += esc(text.slice(pos));
  $('highlight').innerHTML = html || '<em>Nothing checked yet.</em>';
  $('evidence').innerHTML =
    (r.evidence || []).map((e) => `<li><span class="cat">${esc(e.label)}</span> [${esc(e.lang)}] “${esc(e.text)}” (+${e.weight}) — ${esc(e.why)}</li>`).join('')
    + (r.combos || []).map((c) => `<li><span class="cat">Combination</span> (+${c.boost}) — ${esc(c.note)}</li>`).join('')
    || '<li class="muted">Risk patterns not detected in this text. That is not a guarantee — pause before you pay and check with family first.</li>';
  $('plan').innerHTML = (r.actionPlan || []).map((s) =>
    `<li><label class="check"><input type="checkbox">
     <span><strong>${esc(s.title)}</strong> — ${esc(s.detail)}${s.contact ? ` <strong>${esc(s.contact)}</strong>` : ''}</span></label></li>`).join('');
  $('evidenceWrap').hidden = false;

  // Copy/share a verdict-only summary (never the message text).
  $('shareSummary').onclick = async () => {
    const patterns = (r.categories || []).join(', ') || 'none found';
    const summary = `RakshaVaani check: ${r.verdictLabel} (score ${r.score}/100, ${r.level}). `
      + `Patterns: ${patterns}. Pause before you pay and check with family first. `
      + 'If money already left, call the bank to freeze, then 1930.';
    try {
      if (navigator.share) await navigator.share({ title: 'RakshaVaani check', text: summary });
      else await navigator.clipboard.writeText(summary);
      $('shareStatus').textContent = 'Summary ready to share — it contains the verdict only, not the message text.';
    } catch {
      $('shareStatus').textContent = 'Sharing was cancelled or is not available in this browser.';
    }
  };
  $('clearResult').onclick = () => {
    clearLastCheck();
    $('resultWrap').hidden = true;
    $('resultEmpty').hidden = false;
  };
}
