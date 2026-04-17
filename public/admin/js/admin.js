/* ── Shared admin utilities (loaded on every admin page) ─────────────────── */

const getToken = () => localStorage.getItem('bw_token');
const getUser  = () => { try { return JSON.parse(localStorage.getItem('bw_user')); } catch { return null; } };

function logout() {
  localStorage.removeItem('bw_token');
  localStorage.removeItem('bw_user');
  window.location.href = '/login.html';
}

// Guard: must be logged in AND admin
(function guard() {
  const token = getToken();
  const user = getUser();
  if (!token || !user) { window.location.href = '/login.html'; return; }
  if (!user.is_admin) { window.location.href = '/'; return; }

  // Populate sidebar user info
  const avatarEl = document.getElementById('adminAvatar');
  const nameEl   = document.getElementById('adminUsername');
  if (avatarEl) avatarEl.textContent = user.username[0].toUpperCase();
  if (nameEl)   nameEl.textContent = user.username;
})();

async function apiFetch(url, opts = {}) {
  const token = getToken();
  if (!token) { window.location.href = '/login.html'; return null; }

  const headers = { Authorization: `Bearer ${token}` };
  if (!(opts.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(url, { ...opts, headers: { ...headers, ...opts.headers } });
  if (res.status === 401) { logout(); return null; }
  if (res.status === 403) { window.location.href = '/'; return null; }
  return res;
}

/* ── Toast ────────────────────────────────────────────────────────────────── */
function toast(msg, type = 'info') {
  const icons = { success: '✓', error: '✕', info: 'ℹ' };
  const container = document.getElementById('toastContainer');
  if (!container) return;
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.innerHTML = `<span class="toast-icon">${icons[type]}</span><span class="toast-msg">${msg}</span>`;
  container.appendChild(el);
  setTimeout(() => {
    el.style.animation = 'fadeOut 0.35s ease forwards';
    el.addEventListener('animationend', () => el.remove());
  }, 3500);
}

/* ── Helpers ──────────────────────────────────────────────────────────────── */
function escHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatFilename(name) {
  return String(name).replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ');
}

function formatDate(isoStr) {
  if (!isoStr) return '—';
  const d = new Date(isoStr);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function formatBytes(bytes) {
  if (!bytes) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
