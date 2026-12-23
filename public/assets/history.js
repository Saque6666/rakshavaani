'use strict';
/* /history — opt-in, metadata-only saved checks. */
const { $, apiOrError, loadHistoryInto } = window.RV;
$('histRefresh').onclick = () => loadHistoryInto({ limit: 50 });
$('histClear').onclick = async () => {
  if (!window.confirm('Clear all saved history on this machine? This cannot be undone.')) return;
  const data = await apiOrError('/api/history', { method: 'DELETE' }, () => $('histClear').click());
  if (data) { $('histStatus').textContent = 'Saved history cleared.'; loadHistoryInto({ limit: 50 }); }
};
loadHistoryInto({ limit: 50 });
