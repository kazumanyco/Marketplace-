import { call, head, formModal } from './crud.js';
import { formHtml, readForm, bindUploads } from './form.js';
import { icon, brandIcon } from '../icons.js';
import { esc, toast, stateBox, confirmDialog } from '../ui.js';
import { loadStorefront } from '../api.js';

const FIELDS = [
  { section: 'Identitas toko' },
  { name: 'store_name', label: 'Nama toko', full: true }, { name: 'logo_url', label: 'Logo (opsional)', type: 'image', folder: 'brand', full: true, hint: 'PNG transparan. Kosong = logo NYCO STORE bawaan.' },
  { name: 'store_description', label: 'Deskripsi toko (footer)', type: 'textarea', rows: 3, full: true },
  { name: 'contact_email', label: 'Email kontak' }, { name: 'footer_text', label: 'Teks hak cipta' },
  { section: 'Pesanan' },
  { name: 'default_product_status', label: 'Status produk baru', type: 'select', options: [['draft', 'Draf'], ['active', 'Aktif langsung']] },
  { name: 'payment_info', label: 'Info pembayaran', type: 'textarea', rows: 3, full: true }, { name: 'refund_policy', label: 'Kebijakan refund', type: 'textarea', rows: 3, full: true },
];
const TYPES = [['whatsapp', 'WhatsApp (isi nomor 62812…)'], ['telegram', 'Telegram (username tanpa @)'], ['discord', 'Discord (link invite)'], ['link', 'Tautan lain (boleh {message} / {ref})']];

export async function render(el) {
  let s, links;
  const load = async () => { s = (await call('/api/admin/settings')).settings; links = Array.isArray(s.checkout_links) ? [...s.checkout_links] : []; draw(); };
  const saveLinks = async () => { await call('/api/admin/settings', { method: 'PUT', body: { checkout_links: links } }); await loadStorefront(true); };
  const draw = () => {
    el.innerHTML = head('Pengaturan Toko', 'Identitas, kontak, dan platform checkout.') +
      `<form class="panel" id="s-form">${formHtml(FIELDS, s, 'two')}<div style="display:flex;justify-content:flex-end;margin-top:12px"><button class="btn btn-primary" type="submit">${icon('save', 17)} Simpan pengaturan</button></div></form>
      <div class="panel"><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px"><div><h3 style="margin:0">Platform checkout</h3><small class="muted">Tombol "Beli" di keranjang mengarah ke sini.</small></div><button class="btn btn-soft btn-sm" id="l-add">${icon('plus', 15)} Tambah</button></div>
      ${links.length ? links.map((l, i) => `<div class="adm-row"><span class="picon t${i % 5}" style="width:40px;height:40px;border-radius:13px">${brandIcon(l.type, 20)}</span><div class="grow"><b>${esc(l.label)} ${l.enabled === false ? '<span class="badge warn">Nonaktif</span>' : ''}</b><small>${esc(l.value)}</small></div><div class="acts"><button class="mini" data-le="${i}">${icon('edit', 17)}</button><button class="mini del" data-ld="${i}">${icon('trash', 17)}</button></div></div>`).join('')
        : '<p class="muted">Belum ada platform. Tambahkan minimal satu agar tombol beli bekerja (WhatsApp/Telegram).</p>'}</div>`;
    bindUploads(el);
    el.querySelector('#s-form').onsubmit = async (e) => {
      e.preventDefault(); const b = e.submitter; b.disabled = true;
      try { await call('/api/admin/settings', { method: 'PUT', body: readForm(el.querySelector('#s-form'), FIELDS) }); await loadStorefront(true); toast('Pengaturan disimpan.', 'success'); } catch (err) { toast(err.message, 'error'); }
      b.disabled = false;
    };
    el.querySelector('#l-add').onclick = () => editLink(null);
  };
  const editLink = (i) => formModal({ title: i === null ? 'Tambah platform' : 'Ubah platform', cols: 'one', wide: false,
    fields: [{ name: 'type', label: 'Jenis', type: 'select', options: TYPES }, { name: 'label', label: 'Nama tombol', placeholder: 'WhatsApp Admin' }, { name: 'value', label: 'Nomor / username / link', required: true }, { name: 'description', label: 'Keterangan singkat' }, { name: 'enabled', label: 'Aktif', type: 'switch', default: true }],
    values: i === null ? { type: 'whatsapp', enabled: true } : links[i],
    onSubmit: async (v) => { const item = { ...(i === null ? {} : links[i]), ...v, id: i === null ? undefined : links[i].id }; if (i === null) links.push(item); else links[i] = item; await saveLinks(); toast('Platform tersimpan.', 'success'); await load(); } });
  el.onclick = async (e) => {
    const b = e.target.closest('[data-le],[data-ld]'); if (!b) return;
    if (b.dataset.le !== undefined) editLink(Number(b.dataset.le));
    else if (await confirmDialog('Hapus platform ini?', { danger: true, okText: 'Hapus' })) { links.splice(Number(b.dataset.ld), 1); try { await saveLinks(); await load(); } catch (err) { toast(err.message, 'error'); } }
  };
  try { await load(); } catch (e) { el.innerHTML = stateBox('refresh', 'Gagal memuat', e.message); }
}
