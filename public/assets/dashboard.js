'use strict';
/* /dashboard — this-visit counts (session metadata) + saved summary. */
const { $, loadVisit, loadLastCheck, loadHistoryInto } = window.RV;
const v = loadVisit();
$('statVisitTotal').textContent = v.total;
$('statVisitDetected').textContent = v.detected;
$('statVisitNot').textContent = v.notDetected;
$('statVisitLast').textContent = v.lastScore === null ? '—' : v.lastScore;
$('visitEmpty').hidden = v.total > 0;
const last = loadLastCheck();
if (last && last.result) {
  $('lastCheckLine').hidden = false;
  $('lastCheckLine').innerHTML = `Latest check in this tab: <strong>${last.result.score}/100 `
    + `(${last.result.level})</strong> — ${last.result.verdictLabel}. `
    + '<a href="/result">Open the result</a>';
}
$('histRefresh').onclick = () => loadHistoryInto({ limit: 5 });
loadHistoryInto({ limit: 5 });
