import { crud, call } from './crud.js';
import { esc, formatDate, formatRpPlain, toast } from '../ui.js';
import { icon } from '../icons.js';
export const render = (el) => crud(el, {
  title: 'Voucher', sub: 'Buat kode diskon untuk pembeli. Hapus kapan saja.', addLabel: 'Tambah voucher', noun: 'voucher',
  base: '/api/admin/vouchers', listKey: 'vouchers',
  fields: [
    { name: 'code', label: 'Kode voucher', required: true, placeholder: 'HEMAT10', hint: 'Huruf besar otomatis.' },
    { name: 'discount_type', label: 'Jenis', type: 'select', options: [['percent', 'Persen (%)'], ['fixed', 'Potongan (Rp)']] },
    { name: 'discount_value', label: 'Nilai diskon', type: 'number' }, { name: 'max_discount', label: 'Maks. potongan (Rp, untuk persen)', type: 'number', nullable: true },
    { name: 'min_purchase', label: 'Minimal belanja (Rp)', type: 'number' }, { name: 'usage_limit', label: 'Batas pemakaian', type: 'number', nullable: true, step: 1, hint: 'Kosong = tanpa batas.' },
    { name: 'starts_at', label: 'Mulai berlaku', type: 'datetime' }, { name: 'ends_at', label: 'Berakhir', type: 'datetime' },
    { name: 'is_active', label: 'Aktif', type: 'switch', default: true, full: true },
  ],
  defaults: { is_active: true, discount_type: 'percent', discount_value: 10 },
  toForm: (v) => ({ ...v, max_discount: v.max_discount ?? '', usage_limit: v.usage_limit ?? '' }),
  row: (v) => `<b style="letter-spacing:.04em">${esc(v.code)} ${v.is_active ? '<span class="badge ok">Aktif</span>' : '<span class="badge warn">Nonaktif</span>'}</b>
    <small>${v.discount_type === 'percent' ? `${v.discount_value}%` : formatRpPlain(v.discount_value)}${v.max_discount ? ` (maks ${formatRpPlain(v.max_discount)})` : ''} · min ${formatRpPlain(v.min_purchase)} · dipakai ${v.used_count}${v.usage_limit ? `/${v.usage_limit}` : ''}${v.ends_at ? ` · s.d. ${formatDate(v.ends_at)}` : ''}</small>`,
  extraActs: (v, i) => `<button class="mini" data-act="toggle" data-i="${i}" title="Aktif/nonaktif">${icon(v.is_active ? 'eye' : 'eyeoff', 17)}</button>`,
  onAct: async (act, v, load) => {
    try { await call(`/api/admin/vouchers/${v.id}`, { method: 'PUT', body: { ...v, is_active: !v.is_active } }); toast('Status voucher diubah.', 'success'); await load(); } catch (e) { toast(e.message, 'error'); }
  },
});
