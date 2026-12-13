import { crud } from './crud.js';
import { esc } from '../ui.js';
export const render = (el) => crud(el, {
  title: 'Kategori', sub: 'Kategori tampil sebagai teks pada beranda & pencarian.', addLabel: 'Tambah kategori', noun: 'kategori',
  base: '/api/admin/categories', listKey: 'categories',
  fields: [{ name: 'name', label: 'Nama kategori', required: true, full: true }, { name: 'description', label: 'Deskripsi', full: true }, { name: 'sort_order', label: 'Urutan', type: 'number', step: 1 }, { name: 'is_active', label: 'Aktif', type: 'switch', default: true }],
  defaults: { is_active: true, sort_order: 0 },
  row: (c) => `<b>${esc(c.name)} ${c.is_active ? '' : '<span class="badge warn">Nonaktif</span>'}</b><small>/${esc(c.slug)} · urutan ${c.sort_order}</small>`,
});
