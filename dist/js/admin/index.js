// Panel admin di /admin — login (daftar admin dari Cloudflare) + shell + router sub-halaman.
import { state } from '../state.js';
import { login, logout, syncProfile } from '../api.js';
import { navigate } from '../router.js';
import { icon } from '../icons.js';
import { esc, initials, toast, stateBox } from '../ui.js';

// Menu utama: 7 saja. Halaman yang berkaitan digabung jadi tab di dalam satu menu.
const NAV = [
  ['chart', 'Beranda', '', ''],
  ['users', 'Pesanan', 'orders', 'Cari kode, ubah status, lihat detail'],
  ['box', 'Produk', 'products', 'Tambah produk, harga, stok'],
  ['star', 'Ulasan', 'reviews', 'Rating pelanggan: balas atau sembunyikan'],
  ['image', 'Tampilan Toko', 'store', 'Banner, populer, kategori, FAQ, bantuan'],
  ['ticket', 'Promo & Info', 'promo', 'Voucher, update, garansi'],
  ['settings', 'Pengaturan', 'config', 'Toko, checkout, admin, backup'],
];
// Tab di dalam menu gabungan. Alamat lama (/admin/banners dst.) tetap berfungsi.
const GROUPS = {
  store: [['banners', 'Banner'], ['popular', 'Produk Populer'], ['categories', 'Kategori'], ['faq', 'FAQ'], ['pages', 'Halaman Bantuan']],
  promo: [['vouchers', 'Voucher'], ['updates', 'Update & Changelog'], ['warranties', 'Garansi']],
  config: [['settings', 'Toko & Checkout'], ['admins', 'Admin & Koneksi'], ['backup', 'Backup']],
};
const PAGES = { '': 'dashboard', products: 'products', banners: 'banners', popular: 'popular', categories: 'categories', vouchers: 'vouchers', faq: 'faq', reviews: 'reviews', orders: 'orders', updates: 'updates', pages: 'pages', warranties: 'warranties', settings: 'settings', admins: 'admins', backup: 'backup' };
const groupOf = (key) => Object.keys(GROUPS).find((g) => GROUPS[g].some(([k]) => k === key)) || key;
// Menu "store"/"promo"/"config" membuka tab pertamanya.
const hrefOf = (nav) => (GROUPS[nav] ? `/admin/${GROUPS[nav][0][0]}` : `/admin${nav ? `/${nav}` : ''}`);

function ensureCss() {
  if (document.getElementById('admin-css')) return;
  const l = document.createElement('link'); l.id = 'admin-css'; l.rel = 'stylesheet'; l.href = '/css/admin.css?v=3'; document.head.appendChild(l);
}

function loginScreen(main, msg = '') {
  main.innerHTML = `<div class="login-wrap"><div class="login-card">
    <span class="brand-logo-img" data-brand-logo></span>
    <span class="eyebrow">Area admin</span>
    <h1 class="h1" style="margin-bottom:4px">Masuk sebagai admin</h1>
    <p class="muted" style="font-size:14px;margin-bottom:18px">Masuk dengan email &amp; password admin Anda.</p>
    ${msg ? `<div class="note-box" style="background:var(--danger-soft);color:var(--danger);margin:0 0 14px">${esc(msg)}</div>` : ''}
    <form id="adm-login"><div class="field"><label>Email admin</label><input id="al-email" class="input" type="email" required autocomplete="username" /></div>
      <div class="field"><label>Password</label><input id="al-pass" class="input" type="password" required autocomplete="current-password" /></div>
      <button class="btn btn-primary btn-lg btn-full" id="al-btn">Masuk</button></form></div></div>`;
  main.querySelector('#adm-login').onsubmit = async (e) => {
    e.preventDefault();
    const btn = main.querySelector('#al-btn'); btn.disabled = true;
    try {
      const p = await login(main.querySelector('#al-email').value.trim(), main.querySelector('#al-pass').value);
      if (p?.role !== 'admin') { logout(); document.dispatchEvent(new Event('nyco:auth')); btn.disabled = false; return loginScreen(main, 'Akun ini tidak terdaftar sebagai admin (cek variabel ADMIN_EMAILS di Cloudflare).'); }
      document.dispatchEvent(new Event('nyco:auth'));
      toast('Selamat datang, admin.', 'success');
      shell = null; navigate('/admin', { replace: true });
    } catch (err) { btn.disabled = false; loginScreen(main, err.message); }
  };
}

let shell = null;

export async function renderAdmin(main, path, params) {
  ensureCss();
  if (state.profile?.role !== 'admin') await syncProfile();
  if (state.profile?.role !== 'admin') { shell = null; loginScreen(main, state.profile ? 'Akun yang sedang masuk bukan admin.' : ''); if (state.profile) { logout(); } return; }

  const sub = path.replace(/^\/admin/, '');
  const [, key = '', ...rest] = sub.split('/');
  const pageName = PAGES[key];

  if (!shell || !main.querySelector('.adm')) {
    main.innerHTML = `<div class="adm"><aside class="adm-side" id="adm-side">
      <div class="adm-brand"><span class="brand-logo-img" data-brand-logo></span><span class="badge brand">Admin</span></div>
      <nav class="adm-nav">${NAV.map(([ic, l, k, tip]) => `<a href="${hrefOf(k)}" data-key="${k}" title="${esc(tip)}">${icon(ic, 18)}<span>${l}</span></a>`).join('')}
        <a href="/" target="_blank" class="ext">${icon('external', 18)}<span>Lihat website</span></a></nav>
      <div class="adm-user"><span class="avatar">${esc(initials(state.profile.full_name || state.profile.email))}</span><div><b>${esc(state.profile.full_name || 'Admin')}</b><small>${esc(state.profile.email)}</small></div><button class="mini" id="adm-logout" aria-label="Keluar">${icon('logout', 18)}</button></div></aside>
      <div class="adm-scrim" id="adm-scrim"></div>
      <div class="adm-main"><div class="adm-top"><button class="icon-btn menu" id="adm-menu" aria-label="Menu">${icon('menu')}</button><h2 id="adm-title">Beranda</h2></div><div class="adm-tabs" id="adm-tabs" hidden></div><div class="adm-content" id="adm-content"></div></div></div>`;
    const side = main.querySelector('#adm-side'), scrim = main.querySelector('#adm-scrim');
    const toggle = (o) => { side.classList.toggle('open', o); scrim.classList.toggle('open', o); };
    main.querySelector('#adm-menu').onclick = () => toggle(true);
    scrim.onclick = () => toggle(false);
    side.addEventListener('click', (e) => { if (e.target.closest('a')) toggle(false); });
    main.querySelector('#adm-logout').onclick = () => { logout(); shell = null; document.dispatchEvent(new Event('nyco:auth')); toast('Anda keluar dari admin.', 'success'); navigate('/admin'); };
    shell = true;
  }

  const nav = groupOf(key);
  main.querySelectorAll('.adm-nav a[data-key]').forEach((a) => a.classList.toggle('active', a.dataset.key === nav));
  main.querySelector('#adm-title').textContent = NAV.find((n) => n[2] === nav)?.[1] || 'Admin';
  const tabs = main.querySelector('#adm-tabs');
  tabs.hidden = !GROUPS[nav];
  tabs.innerHTML = GROUPS[nav] ? GROUPS[nav].map(([k, l]) => `<a href="/admin/${k}" class="${k === key ? 'active' : ''}">${l}</a>`).join('') : '';
  const content = main.querySelector('#adm-content');
  if (pageName === undefined) { content.innerHTML = stateBox('search', 'Halaman admin tidak ada', '', '<a href="/admin" class="btn btn-primary">Ke dashboard</a>'); return; }
  content.innerHTML = '<div class="skeleton" style="height:120px;border-radius:22px"></div>';
  content.classList.remove('route-enter'); void content.offsetWidth; content.classList.add('route-enter');
  window.scrollTo({ top: 0 });
  try {
    const mod = await import(`./${pageName}.js`);
    await mod.render(content, { args: rest, params });
  } catch (err) {
    console.error(err);
    content.innerHTML = stateBox('refresh', 'Gagal memuat halaman', err.message);
    if (err.status === 401 || err.status === 403) { logout(); shell = null; document.dispatchEvent(new Event('nyco:auth')); loginScreen(main, err.message); }
  }
}
