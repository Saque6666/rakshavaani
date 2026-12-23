'use strict';
/* /notifications — on-device notices only, verdict/score, never message text. */
const { $, esc, loadNotifications, saveNotifications, refreshBell, toast, confirmAction } = window.RV;
function render() {
  const list = loadNotifications();
  $('notifEmpty').hidden = list.length > 0;
  $('notifList').innerHTML = list.map((n) =>
    `<li class="notif-item${n.read ? '' : ' unread'}"><span class="notif-dot" aria-hidden="true"></span>
     <div><strong>${esc(n.title)}</strong><p>${esc(n.body)}</p>
     <p class="muted">${esc(new Date(n.at).toLocaleString())}${n.read ? '' : ' · unread'}</p></div>
     ${n.href ? `<a class="btnlink" href="${esc(n.href)}">Open</a>` : ''}</li>`).join('');
  refreshBell();
}
render();
$('notifMarkRead').onclick = () => {
  saveNotifications(loadNotifications().map((n) => ({ ...n, read: true })));
  render(); $('notifStatus').textContent = 'All notifications marked as read.';
  toast('All caught up.');
};
$('notifClear').onclick = async () => {
  if (!loadNotifications().length) { $('notifStatus').textContent = 'Nothing to clear.'; return; }
  if (!await confirmAction('Clear all notifications?', 'On-device notifications will be removed from this browser. This cannot be undone.')) return;
  saveNotifications([]); render();
  $('notifStatus').textContent = 'Notifications cleared.';
  toast('Notifications cleared.');
};
