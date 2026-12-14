import { apiRequest, login, register, logout, syncProfile } from '../api.js';
import { state } from '../state.js';
import { navigate } from '../router.js';
import { icon } from '../icons.js';
import { ORDER_STATUS } from '../status.js';
import { esc, formatDate, formatRp, formatRpPlain, initials, stateBox, toast } from '../ui.js';

const notify = () => document.dispatchEvent(new Event('nyco:auth'));
const STATUS = Object.fromEntries(Object.entries(ORDER_STATUS).map(([k, v]) => [k, [v[0], v[1]]]));

export async function render(main, { params }) {
  if (!state.profile) return authScreen(main, params);
  await syncProfile();
  if (!state.profile) return authScreen(main, params);
  const tab = params.get('tab') || 'profile';
  const p = state.profile;
  const tabs = [['profile', 'Profil'], ['orders', 'Pesanan'], ['history', 'Riwayat'], ['library', 'Library']];

  main.innerHTML = `<div class="container" style="max-width:820px">
    <div class="card card-pad reveal" style="display:flex;gap:14px;align-items:center;flex-wrap:wrap">
      <span class="avatar" style="width:56px;height:56px;border-radius:19px;font-size:20px">${esc(initials(p.full_name || p.email))}</span>
      <div style="flex:1;min-width:160px"><h1 style="font-size:19px;font-weight:800">${esc(p.full_name || 'Akun Saya')}</h1><div class="muted" style="font-size:13.5px">${esc(p.email)}</div></div>
      <button class="btn btn-line btn-sm" id="btn-logout">${icon('logout', 16)} Keluar</button>
    </div>
    <div class="tabs" style="margin:18px 0 14px">${tabs.map(([k, l]) => `<a class="tab ${tab === k ? 'on' : ''}" href="/account?tab=${k}">${l}</a>`).join('')}</div>
    <div id="acc-panel"></div></div>`;
  main.querySelector('#btn-logout').onclick = () => { logout(); notify(); toast('Anda sudah keluar.', 'success'); navigate('/'); };
  const panel = main.querySelector('#acc-panel');

  if (tab === 'profile') {
    panel.innerHTML = `<form id="prof" class="card card-pad" style="display:grid;gap:14px">
      <div class="field" style="margin:0"><label>Nama</label><input id="pf-name" class="input" value="${esc(p.full_name || '')}" required /></div>
      <div class="field" style="margin:0"><label>Email</label><input class="input" value="${esc(p.email)}" disabled /></div>
      <div class="field" style="margin:0"><label>URL foto profil (opsional)</label><input id="pf-av" class="input" type="url" placeholder="https://…" value="${esc(p.avatar_url || '')}" /></div>
      <button class="btn btn-primary" style="justify-self:start">Simpan perubahan</button></form>`;
    panel.querySelector('#prof').onsubmit = async (e) => {
      e.preventDefault();
      try { await apiRequest('/api/auth/profile', { method: 'PUT', auth: true, body: { full_name: panel.querySelector('#pf-name').value.trim(), avatar_url: panel.querySelector('#pf-av').value.trim() } }); await syncProfile(); notify(); toast('Profil diperbarui.', 'success'); }
      catch (err) { toast(err.message, 'error'); }
    };
    return;
  }

  panel.innerHTML = `<div class="skeleton" style="height:110px;border-radius:20px"></div>`;
  try {
    if (tab === 'library') {
      const { library } = await apiRequest('/api/customer/library', { auth: true });
      panel.innerHTML = library.length ? `<div class="list-rows">${library.map((l) => `<div class="row-card"><span class="picon t1" style="width:44px;height:44px;border-radius:14px">${icon('download', 20)}</span>
        <div class="grow"><b>${esc(l.product_name)}</b><small>v${esc(l.version)} · ${esc(l.file_size)} · ${formatDate(l.purchased_at)}</small></div>
        ${l.private_download ? `<button class="btn btn-primary btn-sm" data-dl="${esc(l.product_id)}">Unduh</button>` : l.download_url ? `<a class="btn btn-primary btn-sm" href="${esc(l.download_url)}" target="_blank" rel="noopener">Unduh</a>` : '<span class="badge">Hubungi admin</span>'}</div>`).join('')}</div>`
        : stateBox('download', 'Library masih kosong', 'Produk yang pembayarannya sudah dikonfirmasi admin akan muncul di sini.');
      // File privat: minta tautan unduh sementara (berlaku singkat) ke server, lalu mulai unduhan.
      panel.querySelectorAll('[data-dl]').forEach((b) => b.addEventListener('click', async () => {
        b.disabled = true;
        try { const r = await apiRequest(`/api/customer/download/${b.dataset.dl}`, { auth: true }); window.location.assign(r.url); }
        catch (e) { toast(e.message, 'error'); }
        finally { setTimeout(() => { b.disabled = false; }, 1500); }
      }));
    } else {
      const { orders } = await apiRequest('/api/customer/orders', { auth: true });
      const rows = tab === 'orders' ? orders.filter((o) => o.status === 'pending' || o.status === 'processing') : orders;
      panel.innerHTML = rows.length ? `<div class="list-rows">${rows.map((o) => { const [cls, lab] = STATUS[o.status] || ['', o.status]; return `<div class="card card-pad">
        <div style="display:flex;justify-content:space-between;gap:10px;align-items:center"><b>${esc(o.ref_code)}</b><span class="badge ${cls}">${lab}</span></div>
        <div class="muted" style="font-size:13px;margin:6px 0 10px">${formatDate(o.created_at, true)} · ${esc(o.platform)}</div>
        ${(o.items || []).map((i) => `<div class="kv"><span>${esc(i.name)} × ${i.quantity}</span><span>${formatRpPlain(i.line_total)}</span></div>`).join('')}
        <div class="kv" style="font-weight:800"><span style="color:var(--text)">Total</span><span>${formatRp(o.total_amount)}</span></div></div>`; }).join('')}</div>`
        : stateBox('box', tab === 'orders' ? 'Tidak ada pesanan berjalan' : 'Belum ada transaksi', 'Pesanan yang Anda buat saat login akan tercatat di sini.', '<a href="/search" class="btn btn-primary">Mulai belanja</a>');
    }
  } catch (e) { panel.innerHTML = stateBox('refresh', 'Gagal memuat', e.message); }
}

function authScreen(main, params) {
  const next = params.get('next') || '/account';
  let mode = params.get('mode') === 'register' ? 'register' : 'login';
  const draw = () => {
    main.innerHTML = `<div class="container"><div class="card auth-card reveal in">
      <span class="eyebrow">Akun NYCO</span>
      <h1 class="h1" style="margin-bottom:4px">${mode === 'login' ? 'Selamat datang' : 'Buat akun'}</h1>
      <p class="muted" style="font-size:14px;margin-bottom:18px">Belanja dan memberi rating <b>tidak perlu akun</b> (lihat menu Pesanan Saya). Akun bersifat opsional untuk riwayat dan library.</p>
      <div class="tabs" style="margin-bottom:16px;width:100%"><button class="tab ${mode === 'login' ? 'on' : ''}" data-m="login" style="flex:1">Masuk</button><button class="tab ${mode === 'register' ? 'on' : ''}" data-m="register" style="flex:1">Daftar</button></div>
      <form id="auth-form">
        ${mode === 'register' ? '<div class="field"><label>Nama</label><input id="a-name" class="input" required autocomplete="name" /></div>' : ''}
        <div class="field"><label>Email</label><input id="a-email" class="input" type="email" required autocomplete="email" /></div>
        <div class="field"><label>Password</label><input id="a-pass" class="input" type="password" required minlength="6" autocomplete="${mode === 'login' ? 'current-password' : 'new-password'}" /></div>
        <button class="btn btn-primary btn-lg btn-full" id="a-submit">${mode === 'login' ? 'Masuk' : 'Daftar sekarang'}</button>
      </form></div></div>`;
    main.querySelectorAll('[data-m]').forEach((b) => (b.onclick = () => { mode = b.dataset.m; draw(); }));
    main.querySelector('#auth-form').onsubmit = async (e) => {
      e.preventDefault();
      const btn = main.querySelector('#a-submit'); btn.disabled = true;
      const email = main.querySelector('#a-email').value.trim(), pass = main.querySelector('#a-pass').value;
      try {
        if (mode === 'login') await login(email, pass);
        else {
          const r = await register(email, pass, main.querySelector('#a-name').value.trim());
          if (r.needs_confirmation) { toast('Pendaftaran berhasil. Cek email Anda untuk konfirmasi, lalu masuk.', 'success'); mode = 'login'; draw(); return; }
        }
        notify(); toast('Berhasil masuk.', 'success');
        navigate(next.startsWith('/') ? next : '/account');
      } catch (err) { toast(err.message, 'error'); btn.disabled = false; }
    };
  };
  draw();
}
