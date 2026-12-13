import { call, head, formModal } from './crud.js';
import { icon } from '../icons.js';
import { esc, toast, confirmDialog, stateBox } from '../ui.js';

const FIELDS = [
  { name: 'title', label: 'Judul banner', full: true }, { name: 'subtitle', label: 'Sub-judul', type: 'textarea', rows: 2, full: true },
  { name: 'image_url', label: 'Gambar (opsional)', type: 'image', folder: 'banners', full: true, hint: 'Rasio ideal 21:8 (mis. 1400×520). Kosongkan untuk banner berwarna dengan bentuk.' },
  { name: 'link_url', label: 'Tautan tujuan', placeholder: '/search?promo=1 atau https://…' }, { name: 'cta_text', label: 'Teks tombol', placeholder: 'Lihat promo' },
  { name: 'enabled', label: 'Tampilkan banner ini', type: 'switch', full: true, default: true },
];

export async function render(el) {
  let banners = [];
  const save = async () => { await call('/api/admin/settings', { method: 'PUT', body: { banners } }); };
  const draw = () => {
    el.innerHTML = head('Banner Beranda', 'Atur slide banner yang tampil paling atas di beranda (maks. 10).', `<button class="btn btn-primary" id="b-add">${icon('plus', 17)} Tambah banner</button>`) +
      (banners.length ? banners.map((b, i) => `<div class="adm-row">
        ${b.image_url ? `<img src="${esc(b.image_url)}" alt="" style="width:84px;height:48px;object-fit:cover;border-radius:12px;flex:none" />` : `<span class="picon t${i % 5}" style="width:84px;height:48px;border-radius:12px">${icon('image', 20)}</span>`}
        <div class="grow"><b>${esc(b.title || '(tanpa judul)')}</b><small>${esc(b.subtitle || '')}</small>${b.enabled === false ? '<span class="badge warn">Disembunyikan</span>' : ''}</div>
        <div class="acts"><button class="mini" data-up="${i}" ${i === 0 ? 'disabled' : ''}>${icon('up', 17)}</button><button class="mini" data-down="${i}" ${i === banners.length - 1 ? 'disabled' : ''}>${icon('down', 17)}</button><button class="mini" data-edit="${i}">${icon('edit', 17)}</button><button class="mini del" data-del="${i}">${icon('trash', 17)}</button></div></div>`).join('')
        : stateBox('image', 'Belum ada banner', 'Tanpa banner, beranda memakai 3 banner bawaan bergaya bentuk. Tambahkan banner Anda sendiri di sini.'));
    el.querySelector('#b-add').onclick = () => edit(null);
  };
  const edit = (i) => formModal({ title: i === null ? 'Tambah banner' : 'Ubah banner', fields: FIELDS, values: i === null ? { enabled: true } : banners[i],
    onSubmit: async (v) => { if (!v.title && !v.image_url) throw new Error('Isi judul atau gambar.'); if (i === null) banners.push(v); else banners[i] = { ...banners[i], ...v }; await save(); toast('Banner tersimpan.', 'success'); draw(); } });
  el.onclick = async (e) => {
    const b = e.target.closest('button[data-up],button[data-down],button[data-edit],button[data-del]'); if (!b || b.disabled) return;
    const d = b.dataset;
    try {
      if (d.edit !== undefined) return edit(Number(d.edit));
      if (d.up !== undefined) { const i = Number(d.up); [banners[i - 1], banners[i]] = [banners[i], banners[i - 1]]; }
      if (d.down !== undefined) { const i = Number(d.down); [banners[i + 1], banners[i]] = [banners[i], banners[i + 1]]; }
      if (d.del !== undefined) { if (!(await confirmDialog('Hapus banner ini?', { danger: true, okText: 'Hapus' }))) return; banners.splice(Number(d.del), 1); }
      await save(); draw();
    } catch (err) { toast(err.message, 'error'); }
  };
  try { banners = (await call('/api/admin/settings')).settings.banners || []; draw(); } catch (err) { el.innerHTML = stateBox('refresh', 'Gagal memuat', err.message); }
}
