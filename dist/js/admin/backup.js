import { call, head } from './crud.js';
import { icon } from '../icons.js';
import { toast, confirmDialog } from '../ui.js';
export async function render(el) {
  el.innerHTML = head('Backup & Impor', 'Unduh cadangan katalog produk atau pulihkan dari file.') +
    `<div class="cols two"><div class="panel"><h3>Unduh backup</h3><p class="muted" style="margin-bottom:14px;font-size:14px">Berisi kategori, garansi, produk, dan gambar produk (JSON).</p><button class="btn btn-primary" id="bk-dl">${icon('download', 17)} Unduh backup</button></div>
    <div class="panel"><h3>Impor backup</h3><div class="field"><input id="bk-file" class="input" type="file" accept="application/json" style="padding-top:10px"></div>
      <div class="field"><select id="bk-mode" class="select"><option value="merge">Gabungkan (aman)</option><option value="replace">Timpa semua produk</option></select></div><button class="btn btn-line" id="bk-up">${icon('upload', 17)} Impor</button></div></div>`;
  el.querySelector('#bk-dl').onclick = async () => {
    try { const d = await call('/api/admin/backup'); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(d, null, 2)], { type: 'application/json' })); a.download = `nyco-backup-${new Date().toISOString().slice(0, 10)}.json`; a.click(); toast('Backup diunduh.', 'success'); } catch (e) { toast(e.message, 'error'); }
  };
  el.querySelector('#bk-up').onclick = async () => {
    const f = el.querySelector('#bk-file').files[0]; if (!f) return toast('Pilih file backup dulu.', 'warning');
    const mode = el.querySelector('#bk-mode').value;
    if (mode === 'replace' && !(await confirmDialog('Semua produk lama akan DIHAPUS lalu diganti isi file. Lanjutkan?', { danger: true, okText: 'Timpa' }))) return;
    try { const backup = JSON.parse(await f.text()); const r = await call('/api/admin/import', { method: 'POST', body: { backup, mode, confirmReplace: mode === 'replace' } }); toast(`${r.imported_products} produk diimpor.`, 'success'); } catch (e) { toast(e.message, 'error'); }
  };
}
