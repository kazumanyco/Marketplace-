import { crud } from './crud.js';
import { esc } from '../ui.js';
export const render = (el) => crud(el, {
  title: 'Halaman Bantuan', sub: 'Artikel di Pusat Bantuan (cara beli, kebijakan, kontak, dll).', addLabel: 'Tambah halaman', noun: 'halaman',
  base: '/api/admin/help', listKey: 'articles', sort: (a, b) => a.sort_order - b.sort_order,
  fields: [{ name: 'title', label: 'Judul', required: true, full: true }, { name: 'slug', label: 'Alamat (slug)', hint: 'Dipakai di /help/slug. Kosong = otomatis.' }, { name: 'sort_order', label: 'Urutan', type: 'number', step: 1 },
    { name: 'content', label: 'Isi', type: 'textarea', rows: 9, full: true }, { name: 'is_published', label: 'Tampilkan', type: 'switch', default: true, full: true }],
  defaults: { is_published: true, sort_order: 100 },
  row: (a) => `<b>${esc(a.title)} ${a.is_published ? '' : '<span class="badge warn">Draf</span>'}</b><small>/help/${esc(a.slug)}</small>`,
});
