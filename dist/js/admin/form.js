// Pembuat form admin: field → HTML → nilai. Dipakai modal & halaman form.
import { esc } from '../ui.js';
import { icon } from '../icons.js';
import { apiRequest } from '../api.js';
import { toast } from '../ui.js';

const toLocalInput = (v) => { if (!v) return ''; const d = new Date(v); if (Number.isNaN(d)) return ''; d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };

export function fieldHtml(f, v) {
  const id = `f_${f.name}`;
  const val = v === undefined || v === null ? (f.default ?? '') : v;
  const cls = f.full ? 'field full' : 'field';
  const hint = f.hint ? `<div class="hint">${esc(f.hint)}</div>` : '';
  const req = f.required ? 'required' : '';
  const ph = f.placeholder ? `placeholder="${esc(f.placeholder)}"` : '';
  switch (f.type) {
    case 'textarea': return `<div class="${cls}"><label for="${id}">${esc(f.label)}</label><textarea id="${id}" name="${f.name}" class="textarea" rows="${f.rows || 4}" ${ph} ${req}>${esc(val)}</textarea>${hint}</div>`;
    case 'lines': return `<div class="${cls}"><label for="${id}">${esc(f.label)}</label><textarea id="${id}" name="${f.name}" class="textarea" rows="${f.rows || 4}" ${ph}>${esc(Array.isArray(val) ? val.join('\n') : val)}</textarea>${hint || '<div class="hint">Satu baris = satu item.</div>'}</div>`;
    case 'select': return `<div class="${cls}"><label for="${id}">${esc(f.label)}</label><select id="${id}" name="${f.name}" class="select">${(f.options || []).map(([k, l]) => `<option value="${esc(k)}" ${String(k) === String(val) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>${hint}</div>`;
    case 'switch': return `<div class="${cls}"><label class="switch"><span><b style="font-size:14px">${esc(f.label)}</b>${f.hint ? `<small class="muted" style="display:block;font-size:12.5px">${esc(f.hint)}</small>` : ''}</span><input type="checkbox" id="${id}" name="${f.name}" ${val === true || val === 'true' || (f.default === true && v === undefined) ? 'checked' : ''} /></label></div>`;
    case 'datetime': return `<div class="${cls}"><label for="${id}">${esc(f.label)}</label><input id="${id}" name="${f.name}" class="input" type="datetime-local" value="${esc(toLocalInput(val))}" />${hint}</div>`;
    case 'date': return `<div class="${cls}"><label for="${id}">${esc(f.label)}</label><input id="${id}" name="${f.name}" class="input" type="date" value="${esc(String(val).slice(0, 10))}" />${hint}</div>`;
    case 'image': return `<div class="${cls}"><label for="${id}">${esc(f.label)}</label><div class="up-row"><input id="${id}" name="${f.name}" class="input" type="text" placeholder="https://… atau unggah" value="${esc(val)}" /><button type="button" class="btn btn-line" data-upload="${f.name}" data-folder="${f.folder || 'products'}">${icon('upload', 16)} Unggah</button></div><div class="up-prev" data-prev="${f.name}">${val ? `<img src="${esc(val)}" alt="" />` : ''}</div>${hint}</div>`;
    case 'privatefile': return `<div class="${cls}"><label for="${id}">${esc(f.label)}</label><div class="up-row"><input id="${id}" name="${f.name}" class="input" type="text" placeholder="https://… (tautan lama) atau unggah APK" value="${esc(val)}" /><button type="button" class="btn btn-line" data-upload-private="${f.name}">${icon('upload', 16)} Unggah APK</button></div><div class="hint">${esc(f.hint || 'File disimpan privat di Supabase Storage dan hanya bisa diunduh pembeli yang pesanannya selesai.')}</div></div>`;
    case 'images': return `<div class="${cls}"><label for="${id}">${esc(f.label)}</label><textarea id="${id}" name="${f.name}" class="textarea" rows="3" placeholder="Satu URL gambar per baris">${esc(Array.isArray(val) ? val.join('\n') : val)}</textarea><div style="margin-top:8px"><button type="button" class="btn btn-line btn-sm" data-upload-multi="${f.name}" data-folder="${f.folder || 'products'}">${icon('upload', 15)} Unggah gambar</button></div><div class="up-prev" data-prev="${f.name}">${(Array.isArray(val) ? val : []).map((u) => `<img src="${esc(u)}" alt="" />`).join('')}</div></div>`;
    default: return `<div class="${cls}"><label for="${id}">${esc(f.label)}</label><input id="${id}" name="${f.name}" class="input" type="${f.type === 'number' ? 'number' : f.type || 'text'}" ${f.type === 'number' ? `step="${f.step || 'any'}" min="${f.min ?? 0}"` : ''} ${ph} ${req} value="${esc(val)}" />${hint}</div>`;
  }
}

export function formHtml(fields, values = {}, cols = 'two') {
  return `<div class="form-grid ${cols}">${fields.map((f) => (f.section ? `<div class="sect-title full">${esc(f.section)}</div>` : fieldHtml(f, values[f.name]))).join('')}</div>`;
}

export function readForm(root, fields) {
  const out = {};
  for (const f of fields) {
    if (f.section) continue;
    const el = root.querySelector(`[name="${f.name}"]`);
    if (!el) continue;
    if (f.type === 'switch') out[f.name] = el.checked;
    else if (f.type === 'number') out[f.name] = el.value === '' ? (f.nullable ? null : 0) : Number(el.value);
    else if (f.type === 'lines' || f.type === 'images') out[f.name] = el.value.split('\n').map((s) => s.trim()).filter(Boolean);
    else if (f.type === 'datetime') out[f.name] = el.value ? new Date(el.value).toISOString() : null;
    else if (f.type === 'date') out[f.name] = el.value || null;
    else out[f.name] = el.value.trim();
  }
  return out;
}

async function uploadFile(file, folder) {
  const fd = new FormData(); fd.append('file', file); fd.append('folder', folder);
  const r = await apiRequest('/api/admin/upload', { method: 'POST', auth: true, body: fd, isFormData: true });
  return r.url;
}

async function uploadPrivateFile(file) {
  const fd = new FormData(); fd.append('file', file);
  return apiRequest('/api/admin/upload-file', { method: 'POST', auth: true, body: fd, isFormData: true });
}

export function bindUploads(root) {
  root.querySelectorAll('[data-upload-private]').forEach((btn) => btn.addEventListener('click', () => {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.apk,.xapk,.apks,.zip,.pdf';
    inp.onchange = async () => {
      if (!inp.files[0]) return; btn.disabled = true;
      try {
        const r = await uploadPrivateFile(inp.files[0]);
        root.querySelector(`[name="${btn.dataset.uploadPrivate}"]`).value = r.ref;
        const size = root.querySelector('[name="file_size"]'); if (size && (!size.value.trim() || size.value.trim() === '-')) size.value = r.size_label;
        toast('File terunggah (privat). Simpan produk agar berlaku.', 'success');
      } catch (e) { toast(e.message, 'error'); } finally { btn.disabled = false; }
    }; inp.click();
  }));
  root.querySelectorAll('[data-upload]').forEach((btn) => btn.addEventListener('click', () => {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
    inp.onchange = async () => {
      if (!inp.files[0]) return; btn.disabled = true;
      try { const url = await uploadFile(inp.files[0], btn.dataset.folder); root.querySelector(`[name="${btn.dataset.upload}"]`).value = url; root.querySelector(`[data-prev="${btn.dataset.upload}"]`).innerHTML = `<img src="${esc(url)}" alt="" />`; toast('Gambar terunggah.', 'success'); }
      catch (e) { toast(e.message, 'error'); } finally { btn.disabled = false; }
    }; inp.click();
  }));
  root.querySelectorAll('[data-upload-multi]').forEach((btn) => btn.addEventListener('click', () => {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*'; inp.multiple = true;
    inp.onchange = async () => {
      btn.disabled = true; const ta = root.querySelector(`[name="${btn.dataset.uploadMulti}"]`);
      try { for (const file of inp.files) { const url = await uploadFile(file, btn.dataset.folder); ta.value = (ta.value.trim() ? `${ta.value.trim()}\n` : '') + url; }
        root.querySelector(`[data-prev="${btn.dataset.uploadMulti}"]`).innerHTML = ta.value.split('\n').filter(Boolean).map((u) => `<img src="${esc(u)}" alt="" />`).join(''); toast('Gambar terunggah.', 'success'); }
      catch (e) { toast(e.message, 'error'); } finally { btn.disabled = false; }
    }; inp.click();
  }));
}
