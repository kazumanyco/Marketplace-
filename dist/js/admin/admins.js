import { call, head } from './crud.js';
import { esc, stateBox } from '../ui.js';
import { icon } from '../icons.js';

const KEYS = [
  ['SUPABASE_URL', 'Alamat database (SUPABASE_URL)'], ['SUPABASE_ANON_KEY', 'Kunci login (SUPABASE_ANON_KEY)'],
  ['SUPABASE_SERVICE_ROLE_KEY', 'Kunci server (SUPABASE_SERVICE_ROLE_KEY)'], ['ADMIN_EMAILS', 'Daftar admin (ADMIN_EMAILS)'],
];

export async function render(el) {
  try {
    const [{ admins, me }, health] = await Promise.all([call('/api/admin/admins'), call('/api/health')]);
    const cfg = health.config || {};
    const row = (ok, label, note = '') => `<div class="check ${ok ? 'ok' : 'no'}"><i>${ok ? '✓' : '!'}</i>${esc(label)}<small>${esc(note || (ok ? 'Terisi' : 'Belum diisi'))}</small></div>`;
    el.innerHTML = head('Admin & Koneksi', 'Siapa yang boleh masuk, dan apakah semua kunci di Cloudflare sudah terisi.') +
      `<div class="cols two"><div>
        <div class="panel"><h3>Admin terdaftar (${admins.length})</h3>${admins.map((a) => `<div class="adm-row"><span class="picon t0" style="width:38px;height:38px;border-radius:13px">${icon('user', 18)}</span><div class="grow"><b>${esc(a)}</b></div>${a === String(me).toLowerCase() ? '<span class="badge ok">Anda</span>' : ''}</div>`).join('')}</div>
        <div class="panel"><h3>Cara menambah / menghapus admin</h3><ol class="prose" style="padding-left:18px;margin:0">
          <li>Buka <b>Cloudflare → Workers &amp; Pages → nyco → Settings → Variables and Secrets</b>.</li>
          <li>Ubah <code>ADMIN_EMAILS</code>: isi email dipisah koma, mis. <code>admin@toko.com,staf@toko.com</code>.</li>
          <li>Buat akun email itu di <b>Supabase → Authentication → Users → Add user</b> (centang <i>Auto confirm</i>).</li>
          <li>Tekan <b>Deploy</b> agar berlaku.</li></ol></div></div>
      <div class="panel"><h3>Status koneksi</h3>${KEYS.map(([k, l]) => row(!!cfg[k], l)).join('')}${row(!!cfg.SUPABASE_STORAGE, 'Penyimpanan file (Supabase Storage)', cfg.SUPABASE_STORAGE ? 'Terhubung — cek bucket di /api/health?deep=1' : 'Belum siap — isi SUPABASE_URL & service role')}
        <p class="muted" style="font-size:13px;margin:12px 0 0">Isi nilai lewat Cloudflare Dashboard. Nilai kunci tidak pernah ditampilkan di sini.</p></div></div>`;
  } catch (e) { el.innerHTML = stateBox('refresh', 'Gagal memuat', e.message); }
}
