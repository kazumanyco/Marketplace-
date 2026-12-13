import { crud, call } from './crud.js';
import { icon } from '../icons.js';
import { esc, toast } from '../ui.js';
export const render = (el) => crud(el, {
  title: 'FAQ', sub: 'Tambah, ubah, urutkan, dan hapus pertanyaan. Tampil langsung di beranda & halaman Bantuan.', addLabel: 'Tambah FAQ', noun: 'FAQ',
  base: '/api/admin/faqs', listKey: 'faqs', sort: (a, b) => a.sort_order - b.sort_order,
  fields: [
    { name: 'category', label: 'Kategori', full: true, placeholder: 'mis. Pembayaran', hint: 'Pertanyaan dengan kategori sama dikelompokkan.' },
    { name: 'question', label: 'Pertanyaan', required: true, full: true },
    { name: 'answer', label: 'Jawaban', type: 'textarea', rows: 6, full: true, required: true, hint: 'Baris yang diawali "- " tampil sebagai poin.' },
    { name: 'sort_order', label: 'Urutan (kecil = atas)', type: 'number', step: 1 }, { name: 'is_published', label: 'Tampilkan', type: 'switch', default: true },
  ],
  defaults: { category: 'Umum', is_published: true },
  row: (f) => `<b>${esc(f.question)} ${f.is_published ? '' : '<span class="badge warn">Disembunyikan</span>'}</b><small><span class="badge brand" style="height:18px;font-size:10.5px">${esc(f.category)}</span> ${esc(f.answer.slice(0, 90))}${f.answer.length > 90 ? '…' : ''}</small>`,
  extraActs: (f, i) => `<button class="mini" data-act="up" data-i="${i}">${icon('up', 17)}</button><button class="mini" data-act="down" data-i="${i}">${icon('down', 17)}</button>`,
  onAct: async (act, f, load) => {
    try {
      const all = (await call('/api/admin/faqs')).faqs.sort((a, b) => a.sort_order - b.sort_order);
      const i = all.findIndex((x) => x.id === f.id), j = act === 'up' ? i - 1 : i + 1;
      if (j < 0 || j >= all.length) return;
      [all[i], all[j]] = [all[j], all[i]];
      await Promise.all(all.map((x, k) => (x.sort_order !== (k + 1) * 10 ? call(`/api/admin/faqs/${x.id}`, { method: 'PUT', body: { sort_order: (k + 1) * 10 } }) : null)));
      await load();
    } catch (e) { toast(e.message, 'error'); }
  },
});
