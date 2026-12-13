// Halaman daftar + modal tambah/ubah generik (kategori, voucher, FAQ, garansi, dst).
import { apiRequest } from '../api.js';
import { icon } from '../icons.js';
import { esc, openModal, closeModal, toast, confirmDialog, stateBox } from '../ui.js';
import { formHtml, readForm, bindUploads } from './form.js';

export const call = (path, opt = {}) => apiRequest(path, { auth: true, ...opt });
export const head = (title, sub = '', acts = '') => `<div class="adm-head"><div><h1>${esc(title)}</h1>${sub ? `<p>${esc(sub)}</p>` : ''}</div><div class="acts">${acts}</div></div>`;

export function formModal({ title, fields, values = {}, submitText = 'Simpan', wide = true, cols = 'two', onSubmit }) {
  const body = openModal(title, `<form id="crud-form">${formHtml(fields, values, cols)}<div style="display:flex;gap:10px;justify-content:flex-end;margin-top:8px"><button type="button" class="btn btn-line" data-cancel>Batal</button><button class="btn btn-primary" type="submit">${esc(submitText)}</button></div></form>`, { wide });
  bindUploads(body);
  body.querySelector('[data-cancel]').onclick = closeModal;
  body.querySelector('#crud-form').onsubmit = async (e) => {
    e.preventDefault();
    const btn = e.submitter || body.querySelector('[type=submit]'); btn.disabled = true;
    try { await onSubmit(readForm(body, fields)); closeModal(); }
    catch (err) { toast(err.message, 'error'); btn.disabled = false; }
  };
}

export async function crud(el, o) {
  // o: title, sub, addLabel, base, listKey, fields, row(item)=>html, toForm?, toBody?, defaults?, extraActs?(item)=>html, sort?
  el.innerHTML = head(o.title, o.sub, `<button class="btn btn-primary" id="c-add">${icon('plus', 17)} ${esc(o.addLabel || 'Tambah')}</button>`) + `<div id="c-list"><div class="skeleton" style="height:70px"></div></div>`;
  const listEl = el.querySelector('#c-list');
  let items = [];
  const load = async () => {
    try { items = (await call(o.base))[o.listKey] || []; if (o.sort) items.sort(o.sort); draw(); }
    catch (e) { listEl.innerHTML = stateBox('refresh', 'Gagal memuat', e.message); }
  };
  const draw = () => {
    listEl.innerHTML = items.length ? items.map((it, i) => `<div class="adm-row" style="animation-delay:${Math.min(i, 10) * 25}ms"><div class="grow">${o.row(it)}</div>
      <div class="acts">${o.extraActs ? o.extraActs(it, i) : ''}<button class="mini" data-edit="${i}" aria-label="Ubah">${icon('edit', 17)}</button><button class="mini del" data-del="${i}" aria-label="Hapus">${icon('trash', 17)}</button></div></div>`).join('')
      : stateBox('box', 'Belum ada data', o.empty || 'Tekan tombol tambah untuk membuat data pertama.');
  };
  const openForm = (item) => formModal({
    title: item ? `Ubah ${o.noun || ''}`.trim() : (o.addLabel || 'Tambah'), fields: o.fields, values: item ? (o.toForm ? o.toForm(item) : item) : (o.defaults || {}),
    onSubmit: async (vals) => {
      const body = o.toBody ? o.toBody(vals, item) : vals;
      if (item) await call(`${o.base}/${item.id}`, { method: 'PUT', body }); else await call(o.base, { method: 'POST', body });
      toast('Tersimpan.', 'success'); await load();
    },
  });
  el.querySelector('#c-add').onclick = () => openForm(null);
  listEl.onclick = async (e) => {
    const ed = e.target.closest('[data-edit]'), dl = e.target.closest('[data-del]'), ex = e.target.closest('[data-act]');
    if (ed) openForm(items[ed.dataset.edit]);
    else if (dl) { const it = items[dl.dataset.del]; if (await confirmDialog(`Hapus ${o.noun || 'data'} ini? Tindakan tidak bisa dibatalkan.`, { danger: true, okText: 'Hapus' })) { try { await call(`${o.base}/${it.id}`, { method: 'DELETE' }); toast('Dihapus.', 'success'); await load(); } catch (err) { toast(err.message, 'error'); } } }
    else if (ex && o.onAct) { await o.onAct(ex.dataset.act, items[ex.dataset.i], load); }
  };
  await load();
}
