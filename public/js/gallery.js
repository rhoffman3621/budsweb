/* ── Auth Helpers ─────────────────────────────────────────────────────────── */
const getToken = () => localStorage.getItem('bw_token');
const getUser  = () => { try { return JSON.parse(localStorage.getItem('bw_user')); } catch { return null; } };

function logout() {
  localStorage.removeItem('bw_token');
  localStorage.removeItem('bw_user');
  window.location.href = '/login.html';
}

async function apiFetch(url, opts = {}) {
  const token = getToken();
  if (!token) { window.location.href = '/login.html'; return; }
  const res = await fetch(url, {
    ...opts,
    headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json', ...opts.headers }
  });
  if (res.status === 401) { logout(); return; }
  return res;
}

/* ── Toast ────────────────────────────────────────────────────────────────── */
function toast(msg, type = 'info') {
  const icons = { success: '✓', error: '✕', info: 'ℹ' };
  const container = document.getElementById('toastContainer');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.innerHTML = `<span class="toast-icon">${icons[type]}</span><span class="toast-msg">${msg}</span>`;
  container.appendChild(el);
  setTimeout(() => {
    el.style.animation = 'fadeOut 0.35s ease forwards';
    el.addEventListener('animationend', () => el.remove());
  }, 3500);
}

/* ── Navbar ───────────────────────────────────────────────────────────────── */
function initNavbar() {
  const user = getUser();
  if (!user) { window.location.href = '/login.html'; return; }

  document.getElementById('navAvatar').textContent = user.username[0].toUpperCase();
  document.getElementById('navUsername').textContent = user.username;
  if (user.is_admin) document.getElementById('adminLink').style.display = 'flex';

  window.addEventListener('scroll', () => {
    document.getElementById('navbar').classList.toggle('scrolled', window.scrollY > 40);
  });
}

/* ── Hero Parallax & Particles ───────────────────────────────────────────── */
function initHero() {
  const content = document.getElementById('heroContent');

  window.addEventListener('scroll', () => {
    const y = window.scrollY;
    if (y < window.innerHeight) {
      content.style.transform = `translateY(${y * 0.35}px)`;
      content.style.opacity = 1 - y / (window.innerHeight * 0.7);
    }
  }, { passive: true });

  // Spawn particles
  const container = document.getElementById('heroParticles');
  for (let i = 0; i < 18; i++) spawnParticle(container);
}

function spawnParticle(container) {
  const el = document.createElement('div');
  el.className = 'particle';
  const size = 4 + Math.random() * 12;
  const duration = 8 + Math.random() * 16;
  const delay = Math.random() * 12;
  el.style.cssText = `
    width:${size}px; height:${size}px;
    left:${Math.random() * 100}%;
    animation-duration:${duration}s;
    animation-delay:${delay}s;
    opacity:0;
  `;
  container.appendChild(el);
}

/* ── Gallery State ────────────────────────────────────────────────────────── */
let state = {
  images: [],
  page: 1,
  loading: false,
  hasMore: true,
  currentIndex: -1
};

/* ── Load Images ──────────────────────────────────────────────────────────── */
async function loadImages(page = 1) {
  if (state.loading || !state.hasMore) return;
  state.loading = true;

  const spinner = document.getElementById('loadSpinner');
  if (page > 1) spinner.style.display = 'flex';

  try {
    const res = await apiFetch(`/api/images?page=${page}&limit=12`);
    if (!res) return;
    const data = await res.json();

    if (page === 1) {
      document.getElementById('statTotal').textContent = data.total.toLocaleString();
    }

    state.hasMore = data.hasMore;
    state.page = page;

    const newImages = data.images;
    const grid = document.getElementById('galleryGrid');

    if (page === 1 && newImages.length === 0) {
      grid.innerHTML = `
        <div class="empty-state" style="grid-column:1/-1">
          <div class="empty-state-icon">🏞</div>
          <h3>No wallpapers yet</h3>
          <p>Check back soon — new images are added regularly.</p>
        </div>`;
      return;
    }

    const startIndex = state.images.length;
    state.images.push(...newImages);

    const fragment = document.createDocumentFragment();
    newImages.forEach((img, i) => {
      const card = createCard(img, startIndex + i);
      card.style.animationDelay = `${(i % 12) * 60}ms`;
      fragment.appendChild(card);
    });
    grid.appendChild(fragment);

    if (!state.hasMore) {
      spinner.style.display = 'none';
      document.getElementById('galleryEnd').style.display = 'flex';
    }
  } catch (err) {
    toast('Failed to load images', 'error');
  } finally {
    state.loading = false;
    document.getElementById('loadSpinner').style.display = 'none';
  }
}

/* ── Create Card ──────────────────────────────────────────────────────────── */
function createCard(image, index) {
  const card = document.createElement('div');
  card.className = 'image-card';
  card.dataset.index = index;

  const title = image.title || formatFilename(image.original_name);
  const downloadsText = image.downloads === 1 ? '1 download' : `${image.downloads} downloads`;

  card.innerHTML = `
    <div class="card-skeleton"></div>
    <img src="/uploads/${image.filename}" alt="${escHtml(title)}" loading="lazy" />
    <div class="card-overlay">
      <div class="card-title">${escHtml(title)}</div>
      <div class="card-meta">
        <span class="card-downloads">⬇ ${downloadsText}</span>
        <span class="card-download-hint">👁 View</span>
      </div>
    </div>
  `;

  const img = card.querySelector('img');
  img.addEventListener('load', () => {
    card.querySelector('.card-skeleton')?.remove();
  });
  img.addEventListener('error', () => {
    card.querySelector('.card-skeleton')?.remove();
    img.style.display = 'none';
    card.style.background = 'var(--bg-3)';
    card.innerHTML += `<div style="position:absolute;inset:0;display:grid;place-items:center;color:var(--text-3);font-size:2rem">🖼</div>`;
  });

  card.addEventListener('click', () => openLightbox(index));
  return card;
}

/* ── Infinite Scroll ──────────────────────────────────────────────────────── */
function initInfiniteScroll() {
  const sentinel = document.getElementById('scrollSentinel');
  const observer = new IntersectionObserver((entries) => {
    if (entries[0].isIntersecting && !state.loading && state.hasMore) {
      loadImages(state.page + 1);
    }
  }, { rootMargin: '300px' });
  observer.observe(sentinel);
}

/* ── Lightbox ─────────────────────────────────────────────────────────────── */
function openLightbox(index) {
  state.currentIndex = index;
  const lb = document.getElementById('lightbox');
  lb.classList.add('open');
  document.body.style.overflow = 'hidden';
  renderLightbox(state.images[index]);
  updateNavButtons();
}

function closeLightbox() {
  document.getElementById('lightbox').classList.remove('open');
  document.body.style.overflow = '';
  state.currentIndex = -1;
}

function navigateLightbox(dir) {
  const next = state.currentIndex + dir;
  if (next < 0 || next >= state.images.length) return;

  // Pre-load more if near end
  if (next >= state.images.length - 3 && state.hasMore && !state.loading) {
    loadImages(state.page + 1);
  }

  state.currentIndex = next;
  renderLightbox(state.images[next]);
  updateNavButtons();
}

function renderLightbox(image) {
  const lbImg = document.getElementById('lbImg');
  const lbLoading = document.getElementById('lbLoading');
  const title = image.title || formatFilename(image.original_name);

  document.getElementById('lbTitle').textContent = title;
  document.getElementById('lbDesc').textContent = image.description || '';
  document.getElementById('lbDownloads').textContent = image.downloads.toLocaleString();

  // Tags
  const tagsEl = document.getElementById('lbTags');
  const tags = (image.tags || '').split(',').map(t => t.trim()).filter(Boolean);
  tagsEl.innerHTML = tags.map(t => `<span class="lightbox-tag">${escHtml(t)}</span>`).join('');

  // Image with loading state
  lbLoading.style.display = 'grid';
  lbImg.style.opacity = '0';
  lbImg.src = '';

  const tempImg = new Image();
  tempImg.onload = () => {
    lbImg.src = `/uploads/${image.filename}`;
    lbImg.alt = escHtml(title);
    lbLoading.style.display = 'none';
    lbImg.style.opacity = '1';
  };
  tempImg.onerror = () => {
    lbLoading.style.display = 'none';
    lbImg.style.opacity = '0.3';
  };
  tempImg.src = `/uploads/${image.filename}`;
}

function updateNavButtons() {
  document.getElementById('lbPrev').disabled = state.currentIndex <= 0;
  document.getElementById('lbNext').disabled = state.currentIndex >= state.images.length - 1;
}

/* ── Download ─────────────────────────────────────────────────────────────── */
async function downloadCurrentImage() {
  const image = state.images[state.currentIndex];
  if (!image) return;

  const btn = document.getElementById('lbDownloadBtn');
  btn.disabled = true;
  btn.innerHTML = '<span class="spinner"></span> Preparing…';

  try {
    const res = await fetch(`/api/images/${image.id}/download`, {
      headers: { Authorization: `Bearer ${getToken()}` }
    });
    if (!res.ok) throw new Error('Download failed');

    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = image.original_name || `wallpaper-${image.id}.jpg`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    // Update local download count
    image.downloads++;
    document.getElementById('lbDownloads').textContent = image.downloads.toLocaleString();

    // Update card count in grid
    const card = document.querySelector(`.image-card[data-index="${state.currentIndex}"]`);
    if (card) {
      const countEl = card.querySelector('.card-downloads');
      if (countEl) countEl.textContent = `⬇ ${image.downloads} download${image.downloads === 1 ? '' : 's'}`;
    }

    toast('Download started!', 'success');
  } catch (err) {
    toast('Download failed — please try again', 'error');
  } finally {
    btn.disabled = false;
    btn.innerHTML = '⬇ Download Full Res';
  }
}

/* ── Keyboard Navigation ──────────────────────────────────────────────────── */
document.addEventListener('keydown', (e) => {
  if (!document.getElementById('lightbox').classList.contains('open')) return;
  if (e.key === 'Escape') closeLightbox();
  if (e.key === 'ArrowLeft') navigateLightbox(-1);
  if (e.key === 'ArrowRight') navigateLightbox(1);
});

/* ── Stats ────────────────────────────────────────────────────────────────── */
async function loadStats() {
  try {
    const res = await apiFetch('/api/admin/stats');
    if (!res || !res.ok) return;
    const data = await res.json();
    const el = document.getElementById('statDownloads');
    if (el) el.textContent = data.totalDownloads.toLocaleString();
  } catch {}
}

/* ── Utilities ────────────────────────────────────────────────────────────── */
function escHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatFilename(name) {
  return name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ');
}

/* ── Init ─────────────────────────────────────────────────────────────────── */
(async function init() {
  if (!getToken()) { window.location.href = '/login.html'; return; }

  initNavbar();
  initHero();
  initInfiniteScroll();
  await loadImages(1);

  const user = getUser();
  if (user?.is_admin) loadStats();
})();
