import { call, head } from './crud.js';
import { icon } from '../icons.js';
import { esc, formatRp, formatRpPlain, formatDate, stateBox } from '../ui.js';

import { ORDER_STATUS } from '../status.js';
const ST = Object.fromEntries(Object.entries(ORDER_STATUS).map(([k, v]) => [k, [v[0], v[1]]]));

export async function render(el) {
  let period = 'daily';
  const load = async () => {
    const d = await call(`/api/admin/overview?period=${period}`);
    const s = d.stats;
    const chart = d.chart.slice(-14);
    const max = Math.max(1, ...chart.map((c) => c.revenue));
    const lowCount = d.out_of_stock_products.length + d.low_stock_products.length;
    const items = [];
    if (s.pending_orders) items.push(`<a href="/admin/orders"><b>${s.pending_orders}</b> pesanan menunggu konfirmasi<span>Buka pesanan ›</span></a>`);
    if (s.processing_orders) items.push(`<a href="/admin/orders"><b>${s.processing_orders}</b> pesanan sedang diproses<span>Buka pesanan ›</span></a>`);
    if (lowCount) items.push(`<a href="/admin/products"><b>${lowCount}</b> produk stoknya habis / menipis<span>Cek produk ›</span></a>`);
    const todo = items.length ? `<div class="todo">${items.join('')}</div>` : '<div class="todo ok">Semua beres — tidak ada yang perlu ditangani sekarang 👍</div>';
    el.innerHTML = head('Beranda', 'Ringkasan toko Anda hari ini.', `<a href="/admin/products/new" class="btn btn-primary">${icon('plus', 17)} Tambah produk</a>`) + todo + `
      <div class="stat-grid">
        <div class="stat" style="--tint:var(--brand-soft)"><small>Pendapatan</small><b>${formatRpPlain(s.total_revenue)}</b></div>
        <div class="stat" style="--tint:var(--mint-soft)"><small>Produk terjual</small><b>${s.total_sold}</b></div>
        <div class="stat" style="--tint:var(--sun-soft)"><small>Pesanan menunggu</small><b>${s.pending_orders}</b></div>
        <div class="stat" style="--tint:var(--rose-soft)"><small>Rating rata-rata</small><b>${s.rating_average ?? '–'} <span class="muted" style="font-size:13px;font-weight:600">(${s.reviews_total})</span></b></div>
      </div>
      <div class="cols two">
        <div>
          <div class="panel"><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px"><h3 style="margin:0">Penjualan</h3>
            <select class="select" id="period" style="width:auto;height:36px;font-size:13px"><option value="daily">Harian</option><option value="weekly">Mingguan</option><option value="monthly">Bulanan</option></select></div>
            ${chart.length ? `<div class="chart">${chart.map((c) => `<div class="bar" style="height:${Math.max(2, (c.revenue / max) * 100)}%"><span>${esc(c.label)} · ${formatRpPlain(c.revenue)}</span></div>`).join('')}</div>` : '<p class="muted" style="padding:30px 0;text-align:center">Belum ada data penjualan.</p>'}</div>
          <div class="panel"><h3>Pesanan terbaru</h3>${d.recent_orders.length ? d.recent_orders.map((o) => { const [c, l] = ST[o.status] || ['', o.status]; return `<div class="adm-row"><div class="grow"><b>${esc(o.ref_code)}</b><small>${esc(o.buyer_name)} · ${formatDate(o.created_at)}</small></div><b style="flex:none">${formatRp(o.total_amount)}</b><span class="badge ${c}">${l}</span></div>`; }).join('') : '<p class="muted">Belum ada pesanan.</p>'}
            <a href="/admin/orders" class="link-more" style="margin-top:12px">Kelola pesanan ${icon('right', 15)}</a></div>
        </div>
        <div>
          <div class="panel"><h3>Stok menipis / habis</h3>${[...d.out_of_stock_products, ...d.low_stock_products].slice(0, 6).map((p) => `<div class="adm-row"><div class="grow"><b>${esc(p.name)}</b></div><span class="badge ${p.stock === 0 ? 'danger' : 'warn'}">${p.stock === 0 ? 'Habis' : `Sisa ${p.stock}`}</span></div>`).join('') || '<p class="muted">Semua stok aman 👍</p>'}</div>
          <div class="panel"><h3>Terlaris</h3>${d.popular_products.map((p, i) => `<div class="adm-row"><span class="badge brand">${i + 1}</span><div class="grow"><b>${esc(p.name)}</b></div><small style="flex:none">${p.sold_count} terjual</small></div>`).join('') || '<p class="muted">Belum ada data.</p>'}</div>
        </div></div>`;
    el.querySelector('#period').value = period;
    el.querySelector('#period').onchange = (e) => { period = e.target.value; load(); };
  };
  try { await load(); } catch (e) { el.innerHTML = stateBox('refresh', 'Gagal memuat dashboard', e.message); }
}
