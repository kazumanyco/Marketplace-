import { call, head } from './crud.js';
import { icon, stars } from '../icons.js';
import { esc, nl2br, formatDate, toast, confirmDialog, stateBox, openModal, closeModal } from '../ui.js';

export async function render(el) {
  let items = [];
  el.innerHTML = head('Ulasan & Rating', 'Rating dari pesanan selesai (tanpa akun) dan ulasan lama. Balas, sembunyikan, atau hapus.') +
    `<div id="rv-stats"></div><div class="toolbar"><input id="rv-q" class="input" type="search" placeholder="Cari komentar / produk / kode pesanan…" />
    <select id="rv-r" class="select" style="max-width:150px"><option value="0">Semua bintang</option>${[5, 4, 3, 2, 1].map((n) => `<option value="${n}">${n} bintang</option>`).join('')}</select>
    <select id="rv-s" class="select" style="max-width:170px"><option value="all">Semua status</option><option value="visible">Tampil</option><option value="hidden">Disembunyikan</option><option value="noreply">Belum dibalas</option></select></div><div id="rv-list"></div>`;
  const list = el.querySelector('#rv-list');
  const draw = () => {
    const q = el.querySelector('#rv-q').value.trim().toLowerCase(), r = Number(el.querySelector('#rv-r').value), s = el.querySelector('#rv-s').value;
    const rows = items.filter((t) => (!r || t.rating === r) && (s === 'all' || (s === 'visible' && !t.is_hidden) || (s === 'hidden' && t.is_hidden) || (s === 'noreply' && !t.admin_reply)) &&
      (!q || `${t.comment} ${t.product_names} ${t.reviewer_name} ${t.order_code}`.toLowerCase().includes(q)));
    const vis = items.filter((t) => !t.is_hidden);
    el.querySelector('#rv-stats').innerHTML = `<div class="stat-grid"><div class="stat"><small>Total ulasan</small><b>${items.length}</b></div><div class="stat" style="--tint:var(--sun-soft)"><small>Rata-rata</small><b>${vis.length ? (vis.reduce((a, t) => a + t.rating, 0) / vis.length).toFixed(1) : '–'}</b></div><div class="stat" style="--tint:var(--rose-soft)"><small>Disembunyikan</small><b>${items.length - vis.length}</b></div><div class="stat" style="--tint:var(--mint-soft)"><small>Belum dibalas</small><b>${items.filter((t) => !t.admin_reply).length}</b></div></div>`;
    list.innerHTML = rows.length ? rows.map((t) => `<div class="panel" style="padding:16px">
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><b style="font-size:14px">${esc(t.reviewer_name || 'Pelanggan')}</b>${t.kind === 'legacy' ? '<span class="badge">Ulasan lama</span>' : '<span class="badge ok">Pesanan selesai</span>'}${t.is_hidden ? '<span class="badge warn">Disembunyikan</span>' : ''}<span style="margin-left:auto">${stars(t.rating, 14)}</span></div>
      <small class="muted">${esc(t.product_names || '-')} · ${t.order_code ? `<b>${esc(t.order_code)}</b> · ` : ''}${formatDate(t.created_at, true)}</small>
      <p style="margin:8px 0;font-size:14px">${t.comment ? nl2br(t.comment) : '<span class="muted">Tanpa ulasan tertulis</span>'}</p>
      ${t.admin_reply ? `<div class="reply"><b>Balasan:</b> ${nl2br(t.admin_reply)}</div>` : ''}
      <div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap"><button class="btn btn-soft btn-sm" data-reply="${t.id}">${icon('chat', 15)} ${t.admin_reply ? 'Ubah balasan' : 'Balas'}</button>
        <button class="btn btn-line btn-sm" data-hide="${t.id}">${icon(t.is_hidden ? 'eye' : 'eyeoff', 15)} ${t.is_hidden ? 'Tampilkan' : 'Sembunyikan'}</button><button class="btn btn-danger btn-sm" data-del="${t.id}">${icon('trash', 15)} Hapus</button></div></div>`).join('')
      : stateBox('star', 'Tidak ada ulasan', 'Rating dari pelanggan yang pesanannya selesai akan muncul di sini.');
  };
  const load = async () => { items = (await call('/api/admin/reviews')).reviews || []; draw(); };
  ['#rv-q', '#rv-r', '#rv-s'].forEach((s) => { el.querySelector(s).oninput = draw; el.querySelector(s).onchange = draw; });
  list.onclick = async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const id = b.dataset.reply || b.dataset.hide || b.dataset.del; const t = items.find((x) => x.id === id); if (!t) return;
    const ep = t.kind === 'order' ? `/api/admin/ratings/${id}` : `/api/admin/testimonials/${id}`;
    try {
      if (b.dataset.hide) { await call(ep, { method: 'PATCH', body: { is_hidden: !t.is_hidden } }); toast(t.is_hidden ? 'Ulasan ditampilkan.' : 'Ulasan disembunyikan.', 'success'); await load(); }
      else if (b.dataset.del) { if (await confirmDialog('Hapus ulasan ini permanen?', { danger: true, okText: 'Hapus' })) { await call(ep, { method: 'DELETE' }); toast('Ulasan dihapus.', 'success'); await load(); } }
      else {
        const body = openModal('Balas ulasan', `<p class="muted" style="margin-bottom:10px">“${esc((t.comment || '(tanpa ulasan)').slice(0, 160))}”</p><textarea id="rp" class="textarea" rows="4" placeholder="Tulis balasan admin…">${esc(t.admin_reply || '')}</textarea><div style="display:flex;justify-content:flex-end;gap:10px;margin-top:12px"><button class="btn btn-line" data-c>Batal</button><button class="btn btn-primary" data-s>Kirim balasan</button></div>`);
        body.querySelector('[data-c]').onclick = closeModal;
        body.querySelector('[data-s]').onclick = async () => { try { await call(ep, { method: 'PATCH', body: { admin_reply: body.querySelector('#rp').value } }); closeModal(); toast('Balasan tersimpan.', 'success'); await load(); } catch (err) { toast(err.message, 'error'); } };
      }
    } catch (err) { toast(err.message, 'error'); }
  };
  try { await load(); } catch (e) { list.innerHTML = stateBox('refresh', 'Gagal memuat', e.message); }
}
