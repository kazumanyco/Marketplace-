// Halaman Invoice pelanggan: dibuka dengan token rahasia di URL (#token). Tanpa login.
import { apiRequest } from '../api.js';
import { saveOrderRef } from '../state.js';
import { icon, stars } from '../icons.js';
import { esc, nl2br, formatRp, formatRpPlain, formatDate, stateBox, toast, copyText } from '../ui.js';
import { ORDER_STATUS, statusBadge } from '../status.js';

const tokenFromHash = () => decodeURIComponent((location.hash || '').replace(/^#/, '')).trim();

export async function render(main) {
  document.title = 'Invoice — NYCO STORE';
  setMeta('robots', 'noindex, nofollow'); setMeta('referrer', 'no-referrer');
  const token = tokenFromHash();
  if (!token) {
    main.innerHTML = `<div class="container" style="max-width:720px">${stateBox('box', 'Buka invoice dari tautan pesanan Anda', 'Invoice hanya bisa dibuka dengan tautan rahasia yang Anda terima saat checkout. Kode pesanan saja tidak cukup.', '<a href="/orders" class="btn btn-primary">Pesanan Saya</a>')}</div>`;
    return;
  }
  main.innerHTML = `<div class="container" style="max-width:720px"><div class="skeleton" style="height:180px;border-radius:24px"></div><div class="skeleton" style="height:240px;margin-top:14px;border-radius:24px"></div></div>`;

  const onHash = () => { if (document.body.contains(main) && location.pathname === '/invoice') render(main); else window.removeEventListener('hashchange', onHash); };
  window.removeEventListener('hashchange', window.__nycoInvHash || (() => {}));
  window.__nycoInvHash = onHash; window.addEventListener('hashchange', onHash);

  let inv;
  try { inv = (await apiRequest('/api/invoice', { method: 'POST', body: { token } })).invoice; }
  catch (e) {
    main.innerHTML = `<div class="container" style="max-width:720px">${stateBox('lock', e.status === 410 ? 'Tautan invoice kedaluwarsa' : 'Invoice tidak ditemukan', e.status === 410 || e.status === 404 ? e.message : (e.message || 'Gagal memuat invoice.'), '<a href="/orders" class="btn btn-primary">Pesanan Saya</a>')}</div>`;
    return;
  }
  saveOrderRef({ code: inv.order_code, token, total: inv.total_amount, created_at: inv.created_at });
  draw(main, inv, token);
}

function setMeta(name, content) {
  let m = document.querySelector(`meta[name="${name}"]`);
  if (!m) { m = document.createElement('meta'); m.name = name; document.head.appendChild(m); }
  m.content = content;
}

function draw(main, inv, token) {
  const info = ORDER_STATUS[inv.status] || ['', inv.status, ''];
  const steps = ['pending', 'processing', 'completed'];
  const stepIdx = steps.indexOf(inv.status);
  const reached = new Map((inv.timeline || []).map((t) => [t.status, t.at]));

  const tracker = inv.status === 'cancelled'
    ? `<div class="note-box" style="background:var(--danger-soft);color:var(--danger)">${icon('x', 15)} Pesanan dibatalkan${reached.get('cancelled') ? ` pada ${formatDate(reached.get('cancelled'), true)}` : ''}. Hubungi admin bila ini tidak sesuai.</div>`
    : `<ol class="inv-steps">${steps.map((s, i) => `<li class="${i <= stepIdx ? 'done' : ''} ${i === stepIdx ? 'now' : ''}"><i>${i < stepIdx || inv.status === 'completed' ? icon('check', 14) : i + 1}</i><b>${ORDER_STATUS[s][1]}</b><small>${reached.get(s) ? formatDate(reached.get(s), true) : '—'}</small></li>`).join('')}</ol>`;

  const ratingBlock = (() => {
    if (inv.rating) return `<div class="card card-pad inv-sec" id="rating-box"><h2 class="h2">Rating Anda</h2><div style="margin:8px 0">${stars(inv.rating.rating, 22)}</div>${inv.rating.comment ? `<p class="muted" style="font-size:14px">${nl2br(inv.rating.comment)}</p>` : '<p class="muted" style="font-size:13.5px">Tanpa ulasan tertulis.</p>'}${inv.rating.admin_reply ? `<div class="reply"><b>Balasan admin:</b> ${nl2br(inv.rating.admin_reply)}</div>` : ''}<p class="muted" style="font-size:12.5px;margin-top:8px">Terima kasih! Satu pesanan hanya dapat memberi satu rating.</p></div>`;
    if (inv.can_rate) return `<div class="card card-pad inv-sec" id="rating-box"><h2 class="h2">Beri rating</h2><p class="muted" style="font-size:13.5px;margin-bottom:10px">Pesanan selesai. Bagaimana pengalaman Anda? Tanpa akun, cukup beberapa detik.</p>
      <div class="star-input" id="star-input" role="radiogroup" aria-label="Rating 1 sampai 5 bintang">${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-star="${n}" aria-label="${n} bintang" aria-checked="false" role="radio">${icon('star', 34).replace('fill="none"', 'fill="currentColor"')}</button>`).join('')}</div>
      <textarea id="rev-text" class="textarea" style="margin-top:12px" placeholder="Ulasan (opsional)…" maxlength="1000"></textarea>
      <input id="rev-hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true" style="position:absolute;left:-9999px;width:1px;height:1px;opacity:0" />
      <button class="btn btn-primary btn-lg btn-full" id="rev-send" style="margin-top:12px">Kirim rating</button></div>`;
    return `<div class="card card-pad inv-sec"><h2 class="h2">Rating</h2><p class="muted" style="font-size:13.5px">${inv.status === 'cancelled' ? 'Pesanan dibatalkan, rating tidak tersedia.' : 'Rating bisa diberikan setelah pesanan berstatus <b>Selesai</b>. Halaman ini akan menampilkan tombolnya otomatis.'}</p></div>`;
  })();

  main.innerHTML = `<div class="container" style="max-width:720px">
    <nav class="muted" style="font-size:13px;margin-bottom:12px"><a href="/orders" style="color:var(--brand)">Pesanan Saya</a> / Invoice</nav>
    <div class="card card-pad inv-head">
      <div style="display:flex;justify-content:space-between;gap:10px;align-items:flex-start;flex-wrap:wrap">
        <div><span class="eyebrow">Kode pesanan</span><div class="inv-code" id="inv-code">${esc(inv.order_code)}</div></div>
        ${statusBadge(inv.status)}
      </div>
      <p class="muted" style="font-size:13.5px;margin:8px 0 14px">${esc(info[2])}</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn btn-line btn-sm" id="copy-code">${icon('copy', 15)} Salin kode</button>
        <button class="btn btn-line btn-sm" id="copy-link">${icon('link', 15)} Salin tautan invoice</button>
        <button class="btn btn-line btn-sm" id="refresh">${icon('refresh', 15)} Perbarui status</button>
      </div>
    </div>

    <div class="card card-pad inv-sec">${tracker}</div>

    <div class="card card-pad inv-sec"><h2 class="h2">Detail pesanan</h2>
      ${inv.items.map((i) => `<div class="inv-item"><div><b>${esc(i.name)}</b><small>${i.version ? `v${esc(i.version)} · ` : ''}${i.quantity} × ${formatRp(i.effective_unit_price)}</small></div><b>${formatRp(i.line_total)}</b></div>`).join('')}
      <div class="kv" style="margin-top:6px"><span>Subtotal</span><span>${formatRpPlain(inv.subtotal)}</span></div>
      ${inv.discount_total > 0 ? `<div class="kv"><span>Diskon produk</span><span style="color:var(--ok)">− ${formatRpPlain(inv.discount_total)}</span></div>` : ''}
      ${inv.voucher_discount > 0 ? `<div class="kv"><span>Voucher ${esc(inv.voucher_code)}</span><span style="color:var(--ok)">− ${formatRpPlain(inv.voucher_discount)}</span></div>` : ''}
      <div class="kv" style="font-weight:800;font-size:16px"><span style="color:var(--text)">Total</span><span>${formatRp(inv.total_amount)}</span></div>
    </div>

    <div class="card card-pad inv-sec"><h2 class="h2">Informasi invoice</h2>
      <div class="kv"><span>Tanggal transaksi</span><span>${formatDate(inv.created_at, true)}</span></div>
      ${inv.completed_at ? `<div class="kv"><span>Tanggal selesai</span><span>${formatDate(inv.completed_at, true)}</span></div>` : ''}
      <div class="kv"><span>Status</span><span>${esc(info[1])}</span></div>
      ${inv.buyer_name ? `<div class="kv"><span>Nama</span><span>${esc(inv.buyer_name)}</span></div>` : ''}
      <div class="kv"><span>Dipesan via</span><span>${esc(inv.platform)}</span></div>
      ${inv.notes ? `<div class="kv"><span>Catatan</span><span style="text-align:right">${esc(inv.notes)}</span></div>` : ''}
      <div class="kv"><span>Tautan berlaku hingga</span><span>${formatDate(inv.invoice_expires_at)}</span></div>
    </div>

    <div class="card card-pad inv-sec"><h2 class="h2">Hubungi admin</h2>
      <p class="muted" style="font-size:13.5px;margin-bottom:10px">Sebut kode <b>${esc(inv.order_code)}</b> agar admin cepat menemukan pesanan Anda.</p>
      <div style="display:grid;gap:8px">${inv.contact_links.map((l, i) => `<a class="btn ${i ? 'btn-line' : 'btn-primary'}" href="${esc(l.url)}" target="_blank" rel="noopener">${icon('chat', 17)} Hubungi via ${esc(l.label)}</a>`).join('')}</div>
    </div>
    ${ratingBlock}
    ${(inv.downloads || []).length ? `<div class="card card-pad inv-sec"><h2 class="h2">Unduhan</h2><p class="muted" style="font-size:13px;margin-bottom:8px">Tautan unduhan dibuat saat Anda menekan tombol dan hanya berlaku beberapa menit.</p>${inv.downloads.map((d) => `<div class="inv-item"><div><b>${esc(d.name)}</b></div><button class="btn btn-primary btn-sm" data-inv-dl="${Number(d.index)}">Unduh</button></div>`).join('')}</div>` : ''}

    <p class="muted" style="font-size:12px;text-align:center;margin:14px 0">Simpan tautan halaman ini. Siapa pun yang memegang tautan ini dapat melihat invoice, jadi jangan dibagikan.</p>
  </div>`;

  const q = (s) => main.querySelector(s);
  q('#copy-code').onclick = async () => toast((await copyText(inv.order_code)) ? 'Kode pesanan disalin.' : 'Gagal menyalin.', 'success');
  q('#copy-link').onclick = async () => toast((await copyText(`${location.origin}/invoice#${token}`)) ? 'Tautan invoice disalin.' : 'Gagal menyalin.', 'success');
  q('#refresh').onclick = () => render(main);
  main.querySelectorAll('[data-inv-dl]').forEach((b) => b.addEventListener('click', async () => {
    b.disabled = true;
    try { const r = await apiRequest('/api/invoice/download', { method: 'POST', body: { token, item_index: Number(b.dataset.invDl) } }); window.location.assign(r.url); }
    catch (e) { toast(e.message, 'error'); }
    finally { setTimeout(() => { b.disabled = false; }, 1500); }
  }));

  const stEl = q('#star-input');
  if (stEl) {
    let rating = 0;
    const paint = (n) => stEl.querySelectorAll('button').forEach((b) => { b.classList.toggle('on', Number(b.dataset.star) <= n); b.setAttribute('aria-checked', String(Number(b.dataset.star) === n)); });
    stEl.addEventListener('click', (e) => { const b = e.target.closest('[data-star]'); if (b) { rating = Number(b.dataset.star); paint(rating); } });
    q('#rev-send').onclick = async (e) => {
      if (!rating) return toast('Pilih jumlah bintang dulu.', 'warning');
      const btn = e.currentTarget; btn.disabled = true;
      try {
        await apiRequest('/api/invoice/rating', { method: 'POST', body: { token, rating, comment: q('#rev-text').value.trim(), website: q('#rev-hp').value } });
        toast('Terima kasih atas rating Anda!', 'success');
        render(main);
      } catch (err) { toast(err.message, 'error'); btn.disabled = false; if (err.status === 409) render(main); }
    };
  }
}
