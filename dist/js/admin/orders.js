// Menu Pesanan: cari kode, filter status, detail, ubah status (tercatat waktu + admin), tautan invoice.
import { call, head } from './crud.js';
import { icon, stars } from '../icons.js';
import { esc, nl2br, formatRp, formatRpPlain, formatDate, toast, stateBox, openModal, closeModal, copyText, confirmDialog } from '../ui.js';
import { ORDER_STATUS, STATUS_KEYS, statusBadge } from '../status.js';

const NEXT = { pending: [['processing', 'Proses'], ['completed', 'Selesai']], processing: [['completed', 'Selesaikan']], completed: [], cancelled: [['pending', 'Buka lagi']] };
const WARN = {
  processing: 'Ubah status menjadi "Sedang diproses"?',
  completed: 'Tandai SELESAI? Stok produk berkurang dan penjualan tercatat. Pelanggan baru bisa memberi rating setelah ini.',
  cancelled: 'Batalkan pesanan ini? Jika sebelumnya selesai, stok dan catatan penjualan dikembalikan.',
  pending: 'Kembalikan status ke "Menunggu konfirmasi"?',
};

export async function render(el) {
  let items = [];
  let filter = 'all';
  el.innerHTML = head('Pesanan', 'Cari berdasarkan kode pesanan, lihat detail, dan ubah status.') +
    `<div class="fchips" id="o-chips"></div><div class="toolbar"><input id="o-q" class="input" type="search" placeholder="Cari kode pesanan (NYCO-…) atau nama" autocomplete="off" /></div><div id="o-list"></div>`;
  const list = el.querySelector('#o-list');

  const draw = () => {
    const q = el.querySelector('#o-q').value.trim().toLowerCase();
    const count = (k) => (k === 'all' ? items.length : items.filter((o) => o.status === k).length);
    el.querySelector('#o-chips').innerHTML = [['all', 'Semua'], ...STATUS_KEYS.map((k) => [k, ORDER_STATUS[k][1]])]
      .map(([k, l]) => `<button class="fchip ${filter === k ? 'active' : ''}" data-f="${k}">${l} <b>${count(k)}</b></button>`).join('');
    const rows = items.filter((o) => (filter === 'all' || o.status === filter) && (!q || `${o.ref_code} ${o.buyer_name} ${o.buyer_email}`.toLowerCase().includes(q)));
    list.innerHTML = rows.length ? rows.map((o) => `<div class="panel" style="padding:16px" data-row="${o.id}">
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><b>${esc(o.ref_code)}</b>${statusBadge(o.status)}${o.rating ? `<span>${stars(o.rating, 12)}</span>` : ''}<b style="margin-left:auto">${formatRp(o.total_amount)}</b></div>
      <small class="muted">${esc(o.buyer_name || '-')} · ${formatDate(o.created_at, true)} · ${esc(o.platform)}${o.voucher_code ? ` · voucher ${esc(o.voucher_code)}` : ''}</small>
      <div style="margin:8px 0;font-size:13.5px">${(o.items || []).map((i) => `${esc(i.name)} × ${i.quantity}`).join(', ')}</div>
      <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap">
        <button class="btn btn-soft btn-sm" data-detail="${o.id}">${icon('list', 15)} Detail</button>
        ${NEXT[o.status].map(([st, lab]) => `<button class="btn ${st === 'completed' ? 'btn-ok' : 'btn-line'} btn-sm" data-st="${st}" data-id="${o.id}">${lab}</button>`).join('')}
        ${o.status !== 'cancelled' ? `<button class="btn btn-danger btn-sm" data-st="cancelled" data-id="${o.id}">Batalkan</button>` : ''}
      </div></div>`).join('') : stateBox('users', 'Tidak ada pesanan', 'Pesanan muncul setelah pembeli menekan tombol beli di keranjang.');
  };

  const load = async () => { items = (await call('/api/admin/transactions')).transactions || []; draw(); };

  async function changeStatus(id, status, note = '') {
    await call(`/api/admin/transactions/${id}/status`, { method: 'PATCH', body: { status, note } });
    toast('Status pesanan diperbarui.', 'success');
    await load();
  }

  async function openDetail(id) {
    const d = await call(`/api/admin/transactions/${id}`);
    const o = d.transaction;
    const body = openModal(`Pesanan ${o.ref_code}`, `
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:10px">${statusBadge(o.status)}<button class="btn btn-line btn-sm" data-copy>${icon('copy', 14)} Salin kode</button><b style="margin-left:auto">${formatRp(o.total_amount)}</b></div>
      <div class="kv"><span>Pelanggan</span><span>${esc(o.buyer_name || '-')}</span></div>
      ${o.buyer_email ? `<div class="kv"><span>Email</span><span>${esc(o.buyer_email)}</span></div>` : ''}
      ${o.buyer_contact ? `<div class="kv"><span>Kontak</span><span>${esc(o.buyer_contact)}</span></div>` : ''}
      <div class="kv"><span>Tanggal</span><span>${formatDate(o.created_at, true)}</span></div>
      <div class="kv"><span>Platform</span><span>${esc(o.platform)}</span></div>
      ${o.notes ? `<div class="kv"><span>Catatan</span><span style="text-align:right">${esc(o.notes)}</span></div>` : ''}
      <h4 style="margin:14px 0 4px;font-size:14px">Produk</h4>
      ${(o.items || []).map((i) => `<div class="kv"><span>${esc(i.name)} × ${i.quantity}</span><span>${formatRpPlain(i.line_total)}</span></div>`).join('')}
      ${Number(o.voucher_discount) > 0 ? `<div class="kv"><span>Voucher ${esc(o.voucher_code)}</span><span>− ${formatRpPlain(o.voucher_discount)}</span></div>` : ''}
      ${d.rating ? `<h4 style="margin:14px 0 4px;font-size:14px">Rating pelanggan</h4><div>${stars(d.rating.rating, 15)}</div><p style="font-size:13.5px;margin-top:4px">${d.rating.comment ? nl2br(d.rating.comment) : '<span class="muted">Tanpa ulasan tertulis</span>'}</p>` : ''}
      <h4 style="margin:14px 0 6px;font-size:14px">Riwayat status</h4>
      <div id="hist">${(d.history || []).map((h) => `<div class="kv"><span>${statusBadge(h.to_status)} ${h.note ? `<small class="muted">${esc(h.note)}</small>` : ''}</span><span style="text-align:right;font-size:12.5px">${formatDate(h.created_at, true)}<br><small class="muted">${esc(h.changed_by_email || '-')}</small></span></div>`).join('')}</div>
      <h4 style="margin:14px 0 6px;font-size:14px">Ubah status</h4>
      <div style="display:grid;gap:8px"><select id="d-status" class="select">${STATUS_KEYS.map((k) => `<option value="${k}" ${k === o.status ? 'selected' : ''}>${ORDER_STATUS[k][1]}</option>`).join('')}</select>
        <input id="d-note" class="input" placeholder="Catatan perubahan (opsional)" maxlength="300" />
        <button class="btn btn-primary" id="d-save">Simpan status</button></div>
      <h4 style="margin:14px 0 6px;font-size:14px">Tautan invoice pelanggan</h4>
      <p class="muted" style="font-size:12.5px;margin-bottom:8px">${d.invoice.has_active_link ? `Aktif sampai ${formatDate(d.invoice.expires_at)}.` : 'Tidak ada tautan aktif.'} Tautan asli tidak disimpan, jadi tidak bisa ditampilkan ulang; buat yang baru bila pelanggan kehilangan tautannya (tautan lama langsung tidak berlaku).</p>
      <button class="btn btn-line" id="d-link">${icon('link', 16)} Buat tautan invoice baru</button><div id="d-link-out" style="margin-top:8px"></div>`, { wide: true });
    body.querySelector('[data-copy]').onclick = async () => toast((await copyText(o.ref_code)) ? 'Kode disalin.' : 'Gagal menyalin.', 'success');
    body.querySelector('#d-save').onclick = async (e) => {
      const st = body.querySelector('#d-status').value;
      if (st === o.status) return toast('Status tidak berubah.', 'warning');
      if (!window.confirm(WARN[st])) return;
      e.currentTarget.disabled = true;
      try { await changeStatus(o.id, st, body.querySelector('#d-note').value.trim()); closeModal(); } catch (err) { toast(err.message, 'error'); e.currentTarget.disabled = false; }
    };
    body.querySelector('#d-link').onclick = async () => {
      try {
        const r = await call(`/api/admin/transactions/${o.id}/invoice-link`, { method: 'POST', body: {} });
        const url = `${location.origin}${r.path}`;
        body.querySelector('#d-link-out').innerHTML = `<input class="input" readonly value="${esc(url)}" onclick="this.select()" /><button class="btn btn-soft btn-sm" id="d-copy-link" style="margin-top:6px">${icon('copy', 14)} Salin tautan</button>`;
        body.querySelector('#d-copy-link').onclick = async () => toast((await copyText(url)) ? 'Tautan disalin. Kirim ke pelanggan.' : 'Gagal menyalin.', 'success');
      } catch (err) { toast(err.message, 'error'); }
    };
  }

  el.querySelector('#o-q').oninput = draw;
  el.querySelector('#o-chips').onclick = (e) => { const c = e.target.closest('[data-f]'); if (c) { filter = c.dataset.f; draw(); } };
  list.onclick = async (e) => {
    const det = e.target.closest('[data-detail]');
    if (det) { try { await openDetail(det.dataset.detail); } catch (err) { toast(err.message, 'error'); } return; }
    const b = e.target.closest('[data-st]'); if (!b) return;
    if (!(await confirmDialog(WARN[b.dataset.st], { danger: b.dataset.st === 'cancelled' }))) return;
    try { await changeStatus(b.dataset.id, b.dataset.st); } catch (err) { toast(err.message, 'error'); await load().catch(() => {}); }
  };
  try { await load(); } catch (e) { list.innerHTML = stateBox('refresh', 'Gagal memuat', e.message); }
}
