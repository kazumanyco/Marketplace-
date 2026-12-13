import { crud } from './crud.js';
import { esc } from '../ui.js';
export const render = (el) => crud(el, {
  title: 'Garansi', sub: 'Kebijakan garansi yang bisa dipilih per produk.', addLabel: 'Tambah garansi', noun: 'garansi',
  base: '/api/admin/warranties', listKey: 'warranties',
  fields: [{ name: 'title', label: 'Nama garansi', required: true }, { name: 'duration_days', label: 'Durasi (hari)', type: 'number', step: 1 },
    { name: 'terms', label: 'Syarat & ketentuan', type: 'textarea', rows: 3, full: true }, { name: 'claim_info', label: 'Info klaim', type: 'textarea', rows: 2, full: true }, { name: 'claim_guide', label: 'Cara klaim', type: 'textarea', rows: 2, full: true },
    { name: 'is_default', label: 'Jadikan default', type: 'switch' }, { name: 'is_active', label: 'Aktif', type: 'switch', default: true }],
  defaults: { duration_days: 30, is_active: true },
  row: (w) => `<b>${esc(w.title)} ${w.is_default ? '<span class="badge brand">Default</span>' : ''}</b><small>${w.duration_days} hari</small>`,
});
