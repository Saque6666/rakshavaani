'use strict';
/* /history — opt-in, metadata-only saved checks. */
const { $, apiOrError, loadHistoryInto, confirmAction, toast } = window.RV;
$('histRefresh').onclick = () => loadHistoryInto({ limit: 50 });
$('histClear').onclick = async () => {
  if (!await confirmAction('Clear saved history?', 'All saved history on this deployment will be cleared. This cannot be undone.', 'Clear history')) return;
  const data = await apiOrError('/api/history', { method: 'DELETE' }, () => $('histClear').click());
  if (data) { $('histStatus').textContent = 'Saved history cleared.'; toast('Saved history cleared.'); loadHistoryInto({ limit: 50 }); }
};
loadHistoryInto({ limit: 50 });
