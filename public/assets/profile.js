'use strict';
/* /profile — local profile + optional pilot account (pairing-code sign-in). */
const { $, loadProfile, saveProfile, refreshProfileUI, loadVisit, loadNotifications, toast, confirmAction } = window.RV;
function render() {
  const p = loadProfile();
  $('profileName').value = p.name || '';
  $('profileRole').value = p.role || 'protected';
  $('profileLang').value = p.lang || 'en';
  $('profileNameTitle').textContent = p.name || 'Guest';
  $('profileRoleLine').textContent = ({ protected: 'Checking messages for myself',
    protector: 'Family protector', both: 'Protected person and family protector' })[p.role || 'protected']
    + ' · local profile, this device only';
  $('profileAvatar').textContent = window.RV.initials(p.name);
  const v = loadVisit();
  $('profileVisitTotal').textContent = v.total;
  $('profileVisitDetected').textContent = v.detected;
  $('profileUnread').textContent = loadNotifications().filter((n) => !n.read).length;
  let hasCode = false;
  try { hasCode = Boolean(localStorage.getItem('rakshavaani.codeWordHash')); } catch { /* ignore */ }
  $('profileCodeWord').textContent = hasCode ? 'Set' : 'Not set';
}
render();
$('profileSave').onclick = () => {
  saveProfile({ name: $('profileName').value.trim().slice(0, 60),
    role: $('profileRole').value, lang: $('profileLang').value });
  refreshProfileUI(); render();
  $('profileStatus').textContent = 'Saved on this device.';
  toast('Profile saved on this device.');
};
$('profileClear').onclick = async () => {
  if (!await confirmAction('Remove local profile?', 'Your display name, role and language preference will be removed from this device. Checks and settings are not affected.')) return;
  saveProfile({ name: '', role: 'protected', lang: 'en' });
  refreshProfileUI(); render();
  $('profileStatus').textContent = 'Local profile removed.';
  toast('Local profile removed.');
};

// ---------- Round 3 — pilot accounts ----------
const { api, accountMe, setAccountToken } = window.RV;

async function refreshAccountUI() {
  const me = await accountMe();
  const state = $('accountState');
  $('accountSignedOut').hidden = Boolean(me);
  $('accountSignedIn').hidden = !me;
  if (me) {
    state.textContent = `Signed in as ${me.displayName} (${me.role}). Your contacts, alert history and settings sync to this account.`;
    $('accountIdPill').textContent = `Account ID: ${me.id}`;
  } else {
    state.textContent = 'Not signed in. Create an account or sign in with your account ID + pairing code.';
  }
  return me;
}

$('accountCreateBtn').onclick = async () => {
  const name = $('accountName').value.trim();
  if (!name) { $('accountCreateResult').textContent = 'Type a display name first.'; return; }
  const { res, body } = await api('/api/account/create', {
    method: 'POST', body: JSON.stringify({ displayName: name, role: $('accountRole').value }),
  });
  if (!res.ok || !body) {
    $('accountCreateResult').textContent = 'Could not create the account: ' + (body?.error || 'try again.');
    return;
  }
  setAccountToken(body.token);
  $('accountCreateResult').innerHTML = `Account created. <strong>Your pairing code (shown once — save it now): ${body.pairingCode}</strong><br>`
    + `Account ID: <strong>${body.account.id}</strong>. ${body.warning || ''}`;
  refreshAccountUI();
};

$('accountLoginBtn').onclick = async () => {
  const { res, body } = await api('/api/account/login', {
    method: 'POST', body: JSON.stringify({ accountId: $('accountId').value.trim(), pairingCode: $('accountCode').value.trim() }),
  });
  if (!res.ok || !body) {
    $('accountLoginResult').textContent = 'Sign-in failed: ' + (body?.error || 'try again.');
    return;
  }
  setAccountToken(body.token);
  $('accountLoginResult').textContent = `Signed in as ${body.account.displayName}.`;
  $('accountCode').value = '';
  refreshAccountUI();
};

$('accountSignOutBtn').onclick = async () => {
  await api('/api/account/logout', { method: 'POST' });
  setAccountToken(null);
  $('accountActionResult').textContent = 'Signed out on this device.';
  refreshAccountUI();
};

$('accountSyncBtn').onclick = async () => {
  const { res, body } = await api('/api/account/data');
  if (!res.ok || !body) { $('accountActionResult').textContent = 'Sync failed — try again.'; return; }
  // Pull server contacts/settings into this device, then push local ones up.
  let localContacts = [];
  try { localContacts = JSON.parse(localStorage.getItem('rakshavaani.contacts') || '[]'); } catch { localContacts = []; }
  const merged = [...(body.data.contacts || [])];
  for (const c of localContacts) if (!merged.some((m) => m.name === c.name)) merged.push(c);
  const prefs = (() => { try { return JSON.parse(localStorage.getItem('rakshavaani.prefs') || '{}'); } catch { return {}; } })();
  const put = await api('/api/account/data', { method: 'PUT',
    body: JSON.stringify({ contacts: merged, settings: { theme: prefs.theme, lang: prefs.lang, notifyChecks: prefs.notifyChecks } }) });
  if (put.res.ok) {
    try { localStorage.setItem('rakshavaani.contacts', JSON.stringify(merged)); } catch { /* ignore */ }
    $('accountActionResult').textContent = `Synced — ${merged.length} protector contact(s) on this account.`;
  } else {
    $('accountActionResult').textContent = 'Sync failed — try again.';
  }
};

$('accountExportBtn').onclick = async () => {
  const { res, body } = await api('/api/account/data');
  if (!res.ok || !body) { $('accountActionResult').textContent = 'Export failed — try again.'; return; }
  const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), product: 'RakshaVaani', accountData: body.data }, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'rakshavaani-account-data.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  $('accountActionResult').textContent = 'Account data exported.';
};

$('accountDeleteBtn').onclick = async () => {
  if (!await confirmAction('Delete my account?', 'Your account, contacts, settings and alert history will be permanently deleted. This cannot be undone.', 'Delete account')) return;
  const { res } = await api('/api/account', { method: 'DELETE' });
  if (res.ok) {
    setAccountToken(null);
    $('accountActionResult').textContent = 'Account deleted.';
    refreshAccountUI();
  } else {
    $('accountActionResult').textContent = 'Could not delete the account — try again.';
  }
};

refreshAccountUI();
