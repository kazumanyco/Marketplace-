// NYCO STORE — pintu masuk aplikasi: shell, sidebar, router, transisi halaman.
import { state, session, applyTheme, updateCartBadges } from './state.js';
import { loadStorefront, syncProfile } from './api.js';
import { icon } from './icons.js';
import { esc, initReveal, initials, stateBox, toast } from './ui.js';
import { navigate, setRouteHandler, currentPath, currentParams } from './router.js';

const routes = [
  { re: /^\/$/, load: () => import('./pages/home.js') },
  { re: /^\/search$/, load: () => import('./pages/search.js') },
  { re: /^\/product\/(.+)$/, load: () => import('./pages/product.js') },
  { re: /^\/cart$/, load: () => import('./pages/cart.js') },
  { re: /^\/help(?:\/(.+))?$/, load: () => import('./pages/help.js') },
  { re: /^\/account$/, load: () => import('./pages/account.js') },
  { re: /^\/orders$/, load: () => import('./pages/orders.js') },
  { re: /^\/invoice$/, load: () => import('./pages/invoice.js') },
  { re: /^\/updates$/, load: () => import('./pages/updates.js') },
  { re: /^\/settings$/, load: () => import('./pages/settings.js') },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const $ = (id) => document.getElementById(id);

// ---------- Ikon statis di HTML ----------
function hydrateIcons(root = document) {
  root.querySelectorAll('[data-ico]').forEach((el) => {
    if (el.dataset.done) return;
    el.innerHTML = icon(el.dataset.ico, Number(el.dataset.size || 22));
    el.dataset.done = '1';
  });
}

// ---------- Sidebar ----------
const MENU = [
  { title: 'Menu Utama', items: [
    ['home', 'Beranda', '/'], ['flame', 'Produk Populer', '/search?sort=popular'], ['grid', 'Semua Kategori', '/search'],
    ['sparkle', 'Produk Terbaru', '/search?sort=newest'], ['percent', 'Promo & Diskon', '/search?promo=1'] ] },
  { title: 'Akun & Transaksi', items: [
    ['user', 'Akun Saya', '/account'], ['box', 'Pesanan Saya', '/orders'],
    ['history', 'Riwayat Transaksi', '/account?tab=history'], ['download', 'Library / Download', '/account?tab=library'] ] },
  { title: 'Informasi', items: [
    ['bell', 'Update Center', '/updates'], ['list', 'Changelog', '/updates?view=changelog'], ['help', 'FAQ', '/help'],
    ['chat', 'Hubungi Admin', '/help/hubungi-admin'], ['info', 'Tentang Kami', '/help/tentang-kami'] ] },
  { title: 'Pengaturan', items: [['settings', 'Pengaturan', '/settings']] },
];

function renderSidebar() {
  const p = state.profile;
  let i = 0;
  $('app-sidebar').innerHTML = `
    <div class="sb-head">
      <a href="/" class="brand-logo" aria-label="NYCO STORE"><span class="brand-logo-img" data-brand-logo></span></a>
      <button id="btn-close-sidebar" class="icon-btn" type="button" aria-label="Tutup menu">${icon('x')}</button>
    </div>
    <a href="/account" class="sb-user">
      <span class="avatar">${p ? esc(initials(p.full_name || p.email)) : icon('user', 20)}</span>
      <span><b>${p ? esc(p.full_name || 'Akun Saya') : 'Masuk / Daftar'}</b><small>${p ? esc(p.email) : 'Opsional: riwayat & library'}</small></span>
    </a>
    <nav class="sb-scroll">
      ${MENU.map((g) => `<div class="sb-title">${g.title}</div>${g.items.map(([ic, label, href]) => `<a href="${href}" class="sb-link" data-href="${href}" style="--i:${i++}">${icon(ic, 19)}<span>${label}</span></a>`).join('')}`).join('')}
    </nav>
    <div class="sb-foot">
      <div class="seg" role="group" aria-label="Tema">
        <button type="button" data-theme-btn="light" aria-label="Terang">${icon('sun', 17)}</button>
        <button type="button" data-theme-btn="dark" aria-label="Gelap">${icon('moon', 17)}</button>
        <button type="button" data-theme-btn="system" aria-label="Otomatis">${icon('monitor', 17)}</button>
      </div>
      <small>NYCO STORE v4</small>
    </div>`;
  $('btn-close-sidebar').onclick = closeSidebar;
  document.querySelectorAll('[data-theme-btn]').forEach((b) => (b.onclick = () => applyTheme(b.dataset.themeBtn)));
  applyTheme(state.themePref);
  applyBranding();
  markActiveLinks();
}
function openSidebar() { $('app-sidebar').classList.add('open'); $('sidebar-backdrop').classList.add('open'); $('btn-open-sidebar').setAttribute('aria-expanded', 'true'); document.body.style.overflow = 'hidden'; }
function closeSidebar() { $('app-sidebar').classList.remove('open'); $('sidebar-backdrop').classList.remove('open'); $('btn-open-sidebar').setAttribute('aria-expanded', 'false'); document.body.style.overflow = ''; }

function markActiveLinks() {
  const full = location.pathname + location.search;
  const path = currentPath();
  document.querySelectorAll('.sb-link').forEach((a) => {
    const href = a.dataset.href;
    const hasQ = href.includes('?');
    a.classList.toggle('active', hasQ ? href === full : (href === path && !location.search));
  });
  const key = path === '/' ? 'home' : path.startsWith('/search') ? 'search' : path.startsWith('/cart') ? 'cart' : path.startsWith('/help') ? 'help' : '';
  document.querySelectorAll('.bn-item').forEach((a) => a.classList.toggle('active', a.dataset.nav === key));
}

// ---------- Brand & footer ----------
export function applyBranding() {
  const s = state.storefront?.settings || {};
  const name = s.store_name || 'NYCO STORE';
  document.querySelectorAll('[data-brand-logo]').forEach((el) => {
    el.setAttribute('aria-label', name);
    if (s.logo_url) { el.classList.add('is-custom'); el.innerHTML = `<img src="${esc(s.logo_url)}" alt="${esc(name)}" />`; }
    else { el.classList.remove('is-custom'); el.innerHTML = ''; }
  });
  if (s.store_description) $('footer-store-desc').textContent = s.store_description;
  if (s.contact_email) $('footer-email-text').textContent = s.contact_email;
  if (s.footer_text) $('footer-copyright').textContent = s.footer_text;
}

function updateAccountLabel() {
  const p = state.profile;
  const label = $('header-account-label');
  if (label) label.textContent = p ? (p.full_name || 'Akun').split(' ')[0] : 'Masuk';
}

// ---------- Router ----------
let navToken = 0;
let firstRender = true;
let lastPathKey = '';

async function handleRoute() {
  const token = ++navToken;
  const main = $('main-content');
  const path = currentPath();
  const isAdmin = path === '/admin' || path.startsWith('/admin/');
  document.body.classList.toggle('is-admin', isAdmin);
  closeSidebar();
  markActiveLinks();

  // transisi keluar halus (kecuali render pertama & perubahan query saja di admin)
  const pathKey = path;
  if (!firstRender && main.innerHTML.trim()) {
    main.classList.add('route-leave');
    await sleep(130);
    if (token !== navToken) return;
    main.classList.remove('route-leave');
  }

  try {
    if (isAdmin) {
      const mod = await import('./admin/index.js');
      if (token !== navToken) return;
      await mod.renderAdmin(main, path, currentParams());
    } else {
      const route = routes.find((r) => r.re.test(path));
      if (!route) { main.innerHTML = notFoundHtml(); }
      else {
        main.innerHTML = '';
        const mod = await route.load();
        if (token !== navToken) return;
        const m = path.match(route.re);
        await mod.render(main, { params: currentParams(), args: (m || []).slice(1).map((x) => (x ? decodeURIComponent(x) : x)), path });
      }
    }
  } catch (err) {
    console.error(err);
    main.innerHTML = `<div class="container">${stateBox('refresh', 'Terjadi kendala', err.message || 'Halaman gagal dimuat.', `<button class="btn btn-primary" onclick="location.reload()">Muat ulang</button>`)}</div>`;
  }
  if (token !== navToken) return;
  hydrateIcons(main);
  main.classList.remove('route-enter'); void main.offsetWidth; main.classList.add('route-enter');
  initReveal(main);
  if (!firstRender && pathKey !== lastPathKey) window.scrollTo({ top: 0, behavior: 'auto' });
  lastPathKey = pathKey; firstRender = false;
  document.title = isAdmin ? 'Admin — NYCO STORE' : path === '/invoice' ? 'Invoice — NYCO STORE' : 'NYCO STORE — Aplikasi Digital & APK Premium';
}

function notFoundHtml() {
  return `<div class="container">${stateBox('search', 'Halaman tidak ditemukan', 'Alamat yang Anda buka tidak tersedia di NYCO STORE.', '<a href="/" class="btn btn-primary">Kembali ke beranda</a>')}</div>`;
}

// Cegat klik tautan internal → navigasi tanpa reload
document.addEventListener('click', (e) => {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const a = e.target.closest('a[href]');
  if (!a || a.target === '_blank' || a.hasAttribute('download')) return;
  const href = a.getAttribute('href');
  if (!href || href.startsWith('#') || /^(mailto:|tel:|https?:|\/\/)/i.test(href)) return;
  e.preventDefault();
  navigate(href);
});

async function boot() {
  // Tautan lama berbasis hash (#/product/x) → URL bersih
  if (location.hash.startsWith('#/')) history.replaceState({}, '', location.hash.slice(1));

  hydrateIcons();
  applyTheme(state.themePref);
  updateCartBadges();
  renderSidebar();
  updateAccountLabel();

  $('btn-open-sidebar').onclick = openSidebar;
  $('sidebar-backdrop').onclick = closeSidebar;
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSidebar(); });
  $('header-search-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const q = $('header-search-input').value.trim();
    navigate(q ? `/search?q=${encodeURIComponent(q)}` : '/search');
  });
  window.addEventListener('popstate', () => handleRoute());
  setRouteHandler(() => handleRoute());

  const isAdmin = currentPath().startsWith('/admin');
  if (!isAdmin) loadStorefront().then(() => { applyBranding(); });
  syncProfile().then(() => { renderSidebar(); updateAccountLabel(); });
  document.addEventListener('nyco:auth', () => { renderSidebar(); updateAccountLabel(); });
  document.addEventListener('nyco:storefront', () => applyBranding());

  await handleRoute();
}

boot();
