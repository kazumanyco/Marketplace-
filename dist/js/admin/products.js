import { call, head, formModal } from './crud.js';
import { fieldHtml, formHtml, readForm, bindUploads } from './form.js';
import { navigate } from '../router.js';
import { icon } from '../icons.js';
import { esc, formatRp, formatRpPlain, toast, confirmDialog, productIcon, stateBox } from '../ui.js';

const STATUS = { active: ['ok', 'Aktif'], draft: ['warn', 'Draf'], inactive: ['', 'Nonaktif'] };

export async function render(el, { args }) {
  if (args[0]) return renderForm(el, args[0]);
  return renderList(el);
}

async function renderList(el) {
  el.innerHTML = head('Produk', 'Tambah, ubah harga, stok, dan status produk.', `<a href="/admin/products/new" class="btn btn-primary">${icon('plus', 17)} Tambah produk</a>`) +
    `<div class="toolbar"><input id="p-q" class="input" type="search" placeholder="Cari produk…" /><select id="p-st" class="select" style="max-width:170px"><option value="all">Semua status</option><option value="active">Aktif</option><option value="draft">Draf</option><option value="inactive">Nonaktif</option></select></div><div id="p-list"></div>`;
  let items = [];
  const listEl = el.querySelector('#p-list');
  const draw = () => {
    const q = el.querySelector('#p-q').value.trim().toLowerCase(), st = el.querySelector('#p-st').value;
    const rows = items.filter((p) => (st === 'all' || p.status === st) && (!q || `${p.name} ${p.category_name}`.toLowerCase().includes(q)));
    listEl.innerHTML = rows.length ? rows.map((p) => { const [c, l] = STATUS[p.status] || ['', p.status]; return `<div class="adm-row">${productIcon(p)}
      <div class="grow"><b>${esc(p.name)}</b><small>${esc(p.category_name)} · Stok ${p.stock} · Terjual ${p.sold_count}</small>
        <div style="margin-top:4px;display:flex;gap:6px;align-items:center;flex-wrap:wrap"><span class="badge ${c}">${l}</span>${p.is_featured ? '<span class="badge brand">Unggulan</span>' : ''}${p.has_active_discount ? '<span class="badge danger">Diskon</span>' : ''}
        <b style="font-size:14px">${formatRp(p.effective_price)}</b>${p.has_active_discount ? `<small style="display:inline;text-decoration:line-through">${formatRpPlain(p.price)}</small>` : ''}</div></div>
      <div class="acts"><a class="txt-btn" href="/admin/products/${p.id}">Ubah</a><button class="txt-btn" data-price="${p.id}">Harga</button><button class="txt-btn" data-stock="${p.id}">Stok</button><button class="txt-btn" data-toggle="${p.id}">${p.status === 'active' ? 'Sembunyikan' : 'Tampilkan'}</button>
        <button class="mini" data-dup="${p.id}" title="Duplikat produk" aria-label="Duplikat">${icon('copy', 17)}</button><button class="mini del" data-del="${p.id}" title="Hapus produk" aria-label="Hapus">${icon('trash', 17)}</button></div></div>`; }).join('')
      : stateBox('box', 'Produk tidak ditemukan', 'Tambahkan produk pertama Anda.', '<a href="/admin/products/new" class="btn btn-primary">Tambah produk</a>');
  };
  const load = async () => { items = (await call('/api/admin/products')).products; draw(); };
  el.querySelector('#p-q').oninput = draw; el.querySelector('#p-st').onchange = draw;
  listEl.onclick = async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const id = b.dataset.price || b.dataset.stock || b.dataset.toggle || b.dataset.dup || b.dataset.del;
    const p = items.find((x) => x.id === id); if (!p) return;
    try {
      if (b.dataset.price) priceModal(p, load);
      else if (b.dataset.stock) stockModal(p, load);
      else if (b.dataset.toggle) { await call(`/api/admin/products/${id}`, { method: 'PUT', body: { status: p.status === 'active' ? 'inactive' : 'active' } }); toast('Status diubah.', 'success'); await load(); }
      else if (b.dataset.dup) { await call(`/api/admin/products/${id}/duplicate`, { method: 'POST' }); toast('Produk diduplikasi sebagai draf.', 'success'); await load(); }
      else if (b.dataset.del && (await confirmDialog(`Hapus produk "${p.name}" permanen?`, { danger: true, okText: 'Hapus' }))) { await call(`/api/admin/products/${id}`, { method: 'DELETE' }); toast('Produk dihapus.', 'success'); await load(); }
    } catch (err) { toast(err.message, 'error'); }
  };
  try { await load(); } catch (e) { listEl.innerHTML = stateBox('refresh', 'Gagal memuat', e.message); }
}

function priceModal(p, reload) {
  formModal({ title: `Edit harga — ${p.name}`, cols: 'two', wide: false,
    fields: [
      { name: 'price', label: 'Harga normal (Rp)', type: 'number', full: true },
      { name: 'discount_active', label: 'Aktifkan diskon', type: 'switch', full: true },
      { name: 'discount_type', label: 'Jenis diskon', type: 'select', options: [['percent', 'Persen (%)'], ['fixed', 'Potongan (Rp)']] },
      { name: 'discount_value', label: 'Nilai diskon', type: 'number' },
      { name: 'discount_price', label: 'ATAU harga akhir (Rp)', type: 'number', nullable: true, full: true, hint: 'Kosongkan bila memakai persen/potongan.' },
      { name: 'discount_starts_at', label: 'Mulai', type: 'datetime' }, { name: 'discount_ends_at', label: 'Berakhir', type: 'datetime' },
    ],
    values: { ...p, discount_price: p.discount_price ?? '' },
    onSubmit: async (v) => { await call(`/api/admin/products/${p.id}`, { method: 'PUT', body: v }); toast('Harga diperbarui.', 'success'); await reload(); },
  });
}
function stockModal(p, reload) {
  formModal({ title: `Stok — ${p.name}`, wide: false, cols: 'one', fields: [{ name: 'stock', label: 'Jumlah stok', type: 'number', step: 1 }], values: { stock: p.stock },
    onSubmit: async (v) => { await call(`/api/admin/products/${p.id}`, { method: 'PUT', body: { stock: v.stock } }); toast('Stok diperbarui.', 'success'); await reload(); } });
}

const FIELDS = (cats, warranties) => [
  { section: 'Informasi utama' },
  { name: 'name', label: 'Judul produk', required: true, full: true, placeholder: 'mis. Editor Video Pro' },
  { name: 'short_description', label: 'Deskripsi singkat', full: true, hint: 'Tampil di kartu produk (maks 300 karakter).' },
  { name: 'description', label: 'Deskripsi lengkap', type: 'textarea', rows: 7, full: true },
  { name: 'features', label: 'Fitur unggulan', type: 'lines', full: true, rows: 4 },
  { name: 'category_id', label: 'Kategori', type: 'select', options: [['', '— Tanpa kategori —'], ...cats.map((c) => [c.id, c.name])] },
  { name: 'status', label: 'Status', type: 'select', options: [['active', 'Aktif (tampil di toko)'], ['draft', 'Draf'], ['inactive', 'Nonaktif']] },
  { section: 'Harga & stok' },
  { name: 'price', label: 'Harga (Rp)', type: 'number', hint: '0 = gratis' }, { name: 'stock', label: 'Stok', type: 'number', step: 1 },
  { name: 'discount_active', label: 'Aktifkan diskon', type: 'switch', full: true },
  { name: 'discount_type', label: 'Jenis diskon', type: 'select', options: [['percent', 'Persen (%)'], ['fixed', 'Potongan (Rp)']] }, { name: 'discount_value', label: 'Nilai diskon', type: 'number' },
  { name: 'max_qty_per_order', label: 'Maks. beli per pesanan', type: 'number', step: 1, min: 1 },
  { name: 'license_type', label: 'Lisensi', type: 'select', options: [['personal', 'Personal'], ['multi_device', 'Multi perangkat'], ['unlimited', 'Tanpa batas']] },
  { section: 'Gambar' },
  { name: 'icon_url', label: 'Ikon / logo aplikasi', type: 'image', folder: 'icons', full: true },
  { name: 'screenshots', label: 'Tangkapan layar', type: 'images', folder: 'screens', full: true },
  { section: 'Detail teknis' },
  { name: 'version', label: 'Versi' }, { name: 'file_size', label: 'Ukuran file', placeholder: '45 MB' },
  { name: 'min_android', label: 'Minimal Android' }, { name: 'compatibility', label: 'Kompatibilitas' },
  { name: 'download_url', label: 'File / tautan download (untuk Library pembeli)', type: 'privatefile', full: true },
  { name: 'usage_guide', label: 'Panduan penggunaan', type: 'textarea', full: true, rows: 4 },
  { name: 'warranty_id', label: 'Garansi', type: 'select', options: [['', '— Garansi default —'], ...warranties.map((w) => [w.id, w.title])] },
  { name: 'warranty_custom_text', label: 'Teks garansi khusus', type: 'textarea', rows: 2, full: true },
  { section: 'Lainnya' },
  { name: 'is_featured', label: 'Tandai unggulan', type: 'switch', hint: 'Untuk atur tampil di Populer, gunakan menu Produk Populer.' },
  { name: 'is_exclusive', label: 'Produk eksklusif', type: 'switch' },
];

async function renderForm(el, idArg) {
  const isNew = idArg === 'new';
  const [cats, wars, prods] = await Promise.all([call('/api/admin/categories'), call('/api/admin/warranties'), isNew ? null : call('/api/admin/products')]);
  const p = isNew ? { status: 'active', stock: 10, price: 0, version: '1.0.0', license_type: 'personal', max_qty_per_order: 1, discount_type: 'percent' } : prods.products.find((x) => x.id === idArg);
  if (!p) { el.innerHTML = stateBox('box', 'Produk tidak ditemukan', '', '<a class="btn btn-primary" href="/admin/products">Kembali</a>'); return; }
  const fields = FIELDS(cats.categories, wars.warranties);
  const values = { ...p, screenshots: (p.screenshots || []).map((s) => s.image_url) };
  el.innerHTML = head(isNew ? 'Tambah produk' : `Ubah: ${p.name}`, 'Isi judul, deskripsi, harga, dan gambar produk.', `<a href="/admin/products" class="btn btn-line">${icon('left', 16)} Kembali</a>`) +
    `<form class="panel" id="pform">${formHtml(fields, values, 'two')}<div style="display:flex;gap:10px;justify-content:flex-end;margin-top:12px;position:sticky;bottom:12px"><button class="btn btn-primary btn-lg" type="submit">${icon('save', 18)} ${isNew ? 'Simpan produk' : 'Simpan perubahan'}</button></div></form>`;
  bindUploads(el);
  el.querySelector('#pform').onsubmit = async (e) => {
    e.preventDefault();
    const btn = e.submitter; btn.disabled = true;
    const body = readForm(el, fields);
    if (!body.name) { toast('Judul produk wajib diisi.', 'warning'); btn.disabled = false; return; }
    try {
      if (isNew) await call('/api/admin/products', { method: 'POST', body }); else await call(`/api/admin/products/${p.id}`, { method: 'PUT', body });
      toast('Produk tersimpan.', 'success'); navigate('/admin/products');
    } catch (err) { toast(err.message, 'error'); btn.disabled = false; }
  };
}
