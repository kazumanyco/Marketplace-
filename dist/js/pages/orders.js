// "Pesanan Saya": daftar pesanan yang dibuat dari perangkat ini (tanpa login) + buka invoice dari tautan.
import { apiRequest } from '../api.js';
import { savedOrders, removeSavedOrder } from '../state.js';
import { navigate } from '../router.js';
import { icon } from '../icons.js';
import { esc, formatRp, formatDate, stateBox, toast, confirmDialog } from '../ui.js';
import { statusBadge } from '../status.js';

function tokenFrom(input) {
  const v = String(input || '').trim();
  const m = v.match(/#([A-Za-z0-9_-]{43})\b/) || v.match(/^([A-Za-z0-9_-]{43})$/);
  return m ? m[1] : '';
}

export async function render(main) {
  document.title = 'Pesanan Saya — NYCO STORE';
  const saved = savedOrders();
  main.innerHTML = `<div class="container" style="max-width:720px">
    <div class="page-title"><span class="eyebrow">Tanpa login</span><h1 class="h1">Pesanan Saya</h1></div>
    <div id="ord-list">${saved.length ? '<div class="skeleton" style="height:100px;border-radius:22px"></div>' : ''}</div>
    <div class="card card-pad inv-sec" style="margin-top:14px"><h2 class="h2">Punya tautan invoice?</h2>
      <p class="muted" style="font-size:13.5px;margin-bottom:10px">Tempel tautan invoice dari saat checkout. Kode pesanan saja tidak bisa membuka invoice, demi keamanan.</p>
      <form id="open-form" style="display:flex;gap:8px"><input id="open-in" class="input" placeholder="https://…/invoice#…" autocomplete="off" /><button class="btn btn-primary">Buka</button></form></div>
  </div>`;
  main.querySelector('#open-form').onsubmit = (e) => {
    e.preventDefault();
    const t = tokenFrom(main.querySelector('#open-in').value);
    if (!t) return toast('Tautan invoice tidak valid.', 'warning');
    navigate(`/invoice#${t}`);
  };
  const list = main.querySelector('#ord-list');
  if (!saved.length) { list.innerHTML = stateBox('box', 'Belum ada pesanan di perangkat ini', 'Pesanan yang Anda buat lewat keranjang akan muncul di sini beserta statusnya.', '<a href="/search" class="btn btn-primary">Mulai belanja</a>'); return; }

  let results;
  try { results = (await apiRequest('/api/invoices/batch', { method: 'POST', body: { tokens: saved.map((o) => o.token) } })).results; }
  catch (e) { list.innerHTML = stateBox('refresh', 'Gagal memuat pesanan', e.message, '<button class="btn btn-primary" onclick="location.reload()">Coba lagi</button>'); return; }
  const byToken = new Map(results.map((r) => [r.token, r]));

  list.innerHTML = `<div class="list-rows">${saved.map((o) => {
    const r = byToken.get(o.token);
    if (!r?.ok) return `<div class="card card-pad"><div style="display:flex;justify-content:space-between;align-items:center;gap:10px"><b>${esc(o.code)}</b><span class="badge danger">${r?.reason === 'expired' ? 'Tautan kedaluwarsa' : 'Tidak valid'}</span></div><p class="muted" style="font-size:13px;margin:8px 0">Hubungi admin dengan menyebut kode ini untuk meminta tautan baru.</p><button class="btn btn-line btn-sm" data-rm="${esc(o.token)}">${icon('trash', 14)} Hapus dari daftar</button></div>`;
    return `<a class="card card-pad ord-card" href="/invoice#${esc(o.token)}">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px"><b>${esc(r.order_code)}</b>${statusBadge(r.status)}</div>
      <div class="muted" style="font-size:13px;margin:6px 0">${esc(r.item_names.join(', '))}</div>
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px"><small class="muted">${formatDate(r.created_at, true)}</small><b>${formatRp(r.total_amount)}</b></div>
      ${r.can_rate ? `<div class="badge brand" style="margin-top:8px">${icon('star', 12)} Beri rating</div>` : ''}</a>`;
  }).join('')}</div>`;
  list.onclick = async (e) => {
    const b = e.target.closest('[data-rm]'); if (!b) return;
    if (await confirmDialog('Hapus dari daftar di perangkat ini? Invoice tidak dihapus; Anda tetap bisa membukanya dengan tautan.', { okText: 'Hapus' })) { removeSavedOrder(b.dataset.rm); render(main); }
  };
}
