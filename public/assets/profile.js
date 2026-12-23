'use strict';
/* /profile — local profile only, no account. */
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
