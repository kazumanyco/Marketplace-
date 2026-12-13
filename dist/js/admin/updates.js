import { crud, call } from './crud.js';
import { esc, formatDate } from '../ui.js';

export async function render(el) {
  const prods = (await call('/api/admin/products')).products;
  return crud(el, {
    title: 'Update & Changelog', sub: 'Umumkan versi baru aplikasi. Muncul di Update Center.', addLabel: 'Tambah update', noun: 'update',
    base: '/api/admin/updates', listKey: 'updates',
    fields: [
      { name: 'product_id', label: 'Produk', type: 'select', full: true, options: [['', '— Pilih produk —'], ...prods.map((p) => [p.id, p.name])] },
      { name: 'old_version', label: 'Versi lama' }, { name: 'new_version', label: 'Versi baru', required: true },
      { name: 'update_date', label: 'Tanggal', type: 'date' },
      { name: 'changelog', label: 'Catatan perubahan', type: 'textarea', rows: 5, full: true },
      { name: 'download_info', label: 'Info download', type: 'textarea', rows: 2, full: true },
    ],
    defaults: { new_version: '1.0.1', update_date: new Date().toISOString().slice(0, 10) },
    toBody: (v) => ({ ...v, product_name: prods.find((p) => p.id === v.product_id)?.name || '' }),
    row: (u) => `<b>${esc(u.product_name)} <span class="badge brand">${esc(u.new_version)}</span></b><small>${formatDate(u.update_date)} · ${esc((u.changelog || '').slice(0, 80))}</small>`,
    noEdit: true,
  });
}
