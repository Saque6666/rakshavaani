'use strict';
/* /settings — display, on-device data controls, history wipe, session stub. */
const { $, api, apiOrError, setTextSize, applyTextSize, clearLastCheck, loadHistoryInto,
  loadProfile, loadPrefs, savePrefs, applyTheme, setTheme, toast, confirmAction,
  exportLocalData, deleteLocalData } = window.RV;

applyTextSize();
$('largeTextToggle').onchange = () => setTextSize($('largeTextToggle').checked);

function refreshDeviceState() {
  let hasCode = false, guideDone = false, installDismissed = false;
  try {
    hasCode = Boolean(localStorage.getItem('rakshavaani.codeWordHash'));
    guideDone = localStorage.getItem('rakshavaani.guideDone') === '1';
    installDismissed = localStorage.getItem('rakshavaani.installDismissed') === '1';
  } catch { /* storage unavailable */ }
  $('codeWordState').textContent = hasCode
    ? 'Family code word: a salted hash is stored on this device (the word itself is not).'
    : 'Family code word: not set on this device yet.';
  $('guideState').textContent = guideDone
    ? '1-minute guide: finished (reopen it on the Help page).'
    : '1-minute guide: not finished yet (on the Help page).';
  $('installState').textContent = installDismissed
    ? 'Install prompt: dismissed on this device.'
    : 'Install prompt: will be offered when the browser allows it.';
}
refreshDeviceState();
$('clearResultBtn').onclick = () => {
  clearLastCheck();
  $('deviceStatus').textContent = 'Latest result cleared from this tab.';
};
$('resetGuideBtn').onclick = () => {
  try { localStorage.removeItem('rakshavaani.guideDone'); } catch { /* ignore */ }
  refreshDeviceState();
  $('deviceStatus').textContent = 'Guide reset — it will show in full on the Help page.';
};
$('resetInstallBtn').onclick = () => {
  try { localStorage.removeItem('rakshavaani.installDismissed'); } catch { /* ignore */ }
  refreshDeviceState();
  $('deviceStatus').textContent = 'Install prompt reset — see the Install page.';
};

$('histClear').onclick = async () => {
  if (!await confirmAction('Clear saved history?', 'All saved history on this deployment will be cleared. This cannot be undone.', 'Clear history')) return;
  const data = await apiOrError('/api/history', { method: 'DELETE' }, () => $('histClear').click());
  if (data) { $('histStatus').textContent = 'Saved history cleared.'; loadHistoryInto({ limit: 1 }); }
};
loadHistoryInto({ limit: 1 });

// Session / auth-ready stub: no fake accounts.
async function loadSession() {
  try {
    const { res, body } = await api('/api/session');
    if (!res.ok || !body) throw new Error('session check failed');
    if (body.mode === 'token' && body.authenticated) {
      $('sessionPill').textContent = 'Operator token accepted';
      $('sessionText').textContent = 'This deployment is protected by an operator token and yours was accepted. '
        + 'There are still no personal accounts — this token only unlocks the checking service.';
    } else if (body.mode === 'token') {
      $('sessionPill').textContent = 'Access token needed';
      $('sessionText').textContent = 'This deployment is protected by an operator token. Paste it below to use '
        + 'the checker. Personal accounts are separate — create or sign in on the Profile page.';
      $('tokenDetails').open = true;
    } else {
      $('sessionPill').textContent = 'No sign-in needed';
      $('sessionText').textContent = 'This deployment is open (no token set by the operator) and works without '
        + 'an account. You can still create an optional account on the Profile page to sync contacts and settings — checks, history and the code word work without signing up.';
    }
  } catch {
    $('sessionPill').textContent = 'Session unknown';
    $('sessionText').textContent = 'Could not check the session status. You can still try a check; '
      + 'if this deployment needs a token, you will be told.';
  }
}
try { $('apiToken').value = sessionStorage.getItem('rakshavaani.token') || ''; } catch { /* ignore */ }
$('tokenSave').onclick = () => {
  const t = $('apiToken').value.trim();
  try {
    if (t) sessionStorage.setItem('rakshavaani.token', t);
    else sessionStorage.removeItem('rakshavaani.token');
  } catch { /* ignore */ }
  loadSession().then(() => loadHistoryInto({ limit: 1 }));
};
$('tokenClear').onclick = () => {
  try { sessionStorage.removeItem('rakshavaani.token'); } catch { /* ignore */ }
  $('apiToken').value = '';
  loadSession();
};
loadSession();

// Profile summary, appearance, notifications, data controls.
(function productSettings() {
  const p = loadProfile();
  $('settingsProfileLine').textContent = p.name
    ? `Signed in locally as ${p.name} — a local profile on this device only (an optional account on the Profile page syncs contacts and settings).`
    : 'Guest on this device — add a display name on the Profile page. An optional account syncs contacts and settings.';
  applyTheme();
  document.querySelectorAll('input[name="themeChoice"]').forEach((r) => {
    r.onchange = () => { setTheme(r.value); syncSettingsToAccount(); toast(`Theme: ${r.value === 'system' ? 'match this device' : r.value}.`); };
  });
  const toggle = $('notifyChecksToggle');
  toggle.checked = loadPrefs().notifyChecks !== false;
  toggle.onchange = () => {
    savePrefs({ notifyChecks: toggle.checked });
    syncSettingsToAccount();
    toast(toggle.checked ? 'On-device check notices on.' : 'On-device check notices off.');
  };
  // Round 3 — if signed in, preferences follow the account to other devices.
  async function syncSettingsToAccount() {
    try {
      if (!window.RV.accountToken()) return;
      const prefs = loadPrefs();
      await window.RV.api('/api/account/data', { method: 'PUT',
        body: JSON.stringify({ settings: { theme: prefs.theme, lang: prefs.lang, notifyChecks: prefs.notifyChecks } }) });
    } catch { /* settings still work locally; sync is best-effort */ }
  }
  $('exportDataBtn').onclick = async () => {
    await exportLocalData();
    $('dataStatus').textContent = 'Export downloaded as rakshavaani-my-data.json.';
    toast('Your data export is ready.');
  };
  $('deleteLocalBtn').onclick = async () => {
    if (!await confirmAction('Delete all local data?',
      'Profile, preferences, notifications, onboarding state and the family code-word hash will be removed from this browser. Saved history on the deployment is separate — clear it above. This cannot be undone.',
      'Delete local data')) return;
    const n = deleteLocalData();
    refreshDeviceState();
    $('dataStatus').textContent = `Deleted ${n} local item(s) from this browser.`;
    toast('Local data deleted from this browser.');
  };
})();
