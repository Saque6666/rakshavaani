'use strict';
/* /offline — reconnect only; never a guessed verdict. */
const btn = document.getElementById('reloadBtn');
if (btn) btn.onclick = () => location.reload();
window.addEventListener('online', () => location.reload());
