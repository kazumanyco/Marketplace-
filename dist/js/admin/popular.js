import { call, head } from './crud.js';
import { icon } from '../icons.js';
import { esc, toast, stateBox, productIcon, formatRp } from '../ui.js';

export async function render(el) {
  let products = [], ids = [];
  const draw = () => {
    const byId = new Map(products.map((p) => [p.id, p]));
    const chosen = ids.map((id) => byId.get(id)).filter(Boolean);
    const rest = products.filter((p) => p.status === 'active' && !ids.includes(p.id));
    el.innerHTML = head('Produk Populer', 'Pilih & urutkan produk yang tampil di bagian "Produk Populer" beranda. Jika kosong, toko otomatis memakai produk terlaris.', `<button class="btn btn-primary" id="pp-save">${icon('save', 17)} Simpan urutan</button>`) +
      `<div class="cols two"><div class="panel"><h3>Tampil di beranda (${chosen.length})</h3>${chosen.length ? chosen.map((p, i) => `<div class="adm-row"><span class="badge brand">${i + 1}</span>${productIcon(p)}<div class="grow"><b>${esc(p.name)}</b><small>${formatRp(p.effective_price)}</small></div>
        <div class="acts"><button class="mini" data-up="${i}" ${i === 0 ? 'disabled' : ''}>${icon('up', 17)}</button><button class="mini" data-down="${i}" ${i === chosen.length - 1 ? 'disabled' : ''}>${icon('down', 17)}</button><button class="mini del" data-rm="${p.id}">${icon('x', 17)}</button></div></div>`).join('') : '<p class="muted">Belum ada pilihan manual — memakai terlaris otomatis.</p>'}</div>
      <div class="panel"><h3>Tambahkan produk</h3>${rest.length ? rest.map((p) => `<div class="adm-row">${productIcon(p)}<div class="grow"><b>${esc(p.name)}</b><small>${esc(p.category_name)}</small></div><button class="btn btn-soft btn-sm" data-add="${p.id}">${icon('plus', 15)} Tambah</button></div>`).join('') : '<p class="muted">Semua produk aktif sudah dipilih.</p>'}</div></div>`;
    el.querySelector('#pp-save').onclick = async () => { try { await call('/api/admin/settings', { method: 'PUT', body: { popular_product_ids: ids } }); toast('Produk populer disimpan.', 'success'); } catch (e) { toast(e.message, 'error'); } };
  };
  el.onclick = (e) => {
    const b = e.target.closest('button'); if (!b || b.disabled) return; const d = b.dataset;
    if (d.add) ids.push(d.add);
    else if (d.rm) ids = ids.filter((x) => x !== d.rm);
    else if (d.up !== undefined) { const i = Number(d.up); [ids[i - 1], ids[i]] = [ids[i], ids[i - 1]]; }
    else if (d.down !== undefined) { const i = Number(d.down); [ids[i + 1], ids[i]] = [ids[i], ids[i + 1]]; }
    else return;
    draw();
  };
  try {
    const [pr, st] = await Promise.all([call('/api/admin/products'), call('/api/admin/settings')]);
    products = pr.products; ids = (st.settings.popular_product_ids || []).filter((id) => products.some((p) => p.id === id)); draw();
  } catch (e) { el.innerHTML = stateBox('refresh', 'Gagal memuat', e.message); }
}
