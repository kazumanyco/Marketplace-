import { apiRequest } from '../api.js';
import { icon } from '../icons.js';
import { esc, nl2br, formatDate, stateBox, productIcon } from '../ui.js';

export async function render(main, { params }) {
  main.innerHTML = `<div class="container"><div class="skeleton" style="height:120px;border-radius:24px"></div></div>`;
  let updates = [];
  try { updates = (await apiRequest('/api/updates')).updates || []; }
  catch (e) { main.innerHTML = `<div class="container">${stateBox('refresh', 'Gagal memuat pembaruan', e.message, '<button class="btn btn-primary" onclick="location.reload()">Muat ulang</button>')}</div>`; return; }
  const changelog = params.get('view') === 'changelog';
  main.innerHTML = `<div class="container" style="max-width:820px">
    <div class="pagehead-shape reveal"><h1>${changelog ? 'Changelog' : 'Update Center'}</h1><p>${changelog ? 'Riwayat perubahan setiap versi aplikasi.' : 'Versi terbaru aplikasi yang tersedia di NYCO STORE.'}</p></div>
    <div class="tabs" style="margin-bottom:16px"><a class="tab ${changelog ? '' : 'on'}" href="/updates">Update terbaru</a><a class="tab ${changelog ? 'on' : ''}" href="/updates?view=changelog">Changelog</a></div>
    ${updates.length ? `<div class="list-rows">${updates.map((u, i) => `<article class="card card-pad reveal" style="--d:${Math.min(i, 6) * 40}ms">
      <div style="display:flex;gap:12px;align-items:center">${productIcon({ name: u.product_name || '?', icon_url: u.products?.icon_url })}
        <div style="flex:1;min-width:0"><b>${esc(u.product_name || 'Aplikasi')}</b><div class="muted" style="font-size:12.5px">${formatDate(u.update_date)}</div></div>
        <span class="badge brand">${esc(u.old_version && u.old_version !== '-' ? `${u.old_version} → ` : '')}${esc(u.new_version)}</span></div>
      ${changelog || u.changelog ? `<div class="prose" style="margin-top:12px;font-size:14px">${nl2br(u.changelog || '')}</div>` : ''}
      ${u.download_info ? `<div class="note-box" style="margin-top:10px">${icon('download', 14, 'style="display:inline;vertical-align:-2px"')} ${nl2br(u.download_info)}</div>` : ''}
      ${u.products?.slug ? `<a href="/product/${esc(u.products.slug)}" class="link-more" style="margin-top:12px">Lihat produk ${icon('right', 15)}</a>` : ''}</article>`).join('')}</div>`
    : stateBox('bell', 'Belum ada pembaruan', 'Informasi versi terbaru akan muncul di sini.')}</div>`;
}
