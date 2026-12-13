import { apiRequest } from '../api.js';
import { state, addToCart } from '../state.js';
import { navigate } from '../router.js';
import { icon, stars } from '../icons.js';
import { esc, nl2br, formatRp, formatRpPlain, formatDate, productIcon, priceHtml, productBadges, renderPopularCard, stateBox, toast, copyText, initials, initReveal } from '../ui.js';

const LICENSE = { personal: 'Personal (1 perangkat)', multi_device: 'Multi perangkat', unlimited: 'Tanpa batas' };

export async function render(main, { args }) {
  const slug = args[0];
  main.innerHTML = `<div class="container"><div class="skeleton" style="height:260px;border-radius:24px"></div><div class="skeleton" style="height:180px;margin-top:16px;border-radius:24px"></div></div>`;
  let data;
  try { data = await apiRequest(`/api/products/${encodeURIComponent(slug)}`); }
  catch (e) {
    main.innerHTML = `<div class="container">${stateBox('box', 'Produk tidak ditemukan', e.message, '<a href="/search" class="btn btn-primary">Lihat semua produk</a>')}</div>`;
    return;
  }
  const { product: p, related_products: related = [] } = data;
  let reviews = data.testimonials || [];
  document.title = `${p.name} — NYCO STORE`;
  const inStock = Number(p.stock) > 0;

  const screenshots = (p.screenshots || []).map((s) => `<img src="${esc(s.image_url)}" alt="Tangkapan layar ${esc(p.name)}" loading="lazy" />`).join('');
  const features = Array.isArray(p.features) ? p.features : [];
  const w = p.warranty;

  main.innerHTML = `<div class="container">
    <nav class="muted" style="font-size:13px;margin-bottom:14px"><a href="/" style="color:var(--brand)">Beranda</a> / <a href="/search?category=${esc(p.category_slug || '')}">${esc(p.category_name)}</a></nav>
    <div class="pd-layout">
      <aside class="pd-side">
        <div class="card pd-hero">
          <div class="pd-top">${productIcon(p)}<div style="min-width:0">
            <span class="badge brand">${esc(p.category_name)}</span>
            <h1 style="margin-top:6px">${esc(p.name)}</h1>
            <div class="rate" style="margin-top:4px">${p.rating_average ? `${stars(p.rating_average, 14)} <b>${p.rating_average}</b> · ${p.rating_count} ulasan` : '<span style="color:var(--faint)">Belum ada ulasan</span>'}</div></div></div>
          <div class="badges" style="margin-top:12px">${productBadges(p)}${p.is_exclusive ? '<span class="badge brand">Eksklusif</span>' : ''}</div>
          <div class="pd-price">${p.has_active_discount ? `<span class="price-old" style="font-size:15px">${formatRpPlain(p.price)}</span>` : ''}<span class="price ${Number(p.effective_price) === 0 ? 'free' : ''}">${formatRp(p.effective_price)}</span>
            ${p.has_active_discount ? `<span class="badge danger">Hemat ${formatRpPlain(p.discount_amount)}</span>` : ''}</div>
          <div class="pd-actions">
            <button class="btn btn-primary btn-lg" id="btn-buy" ${inStock ? '' : 'disabled'}>${icon('zap', 18)} ${inStock ? 'Beli Langsung' : 'Stok Habis'}</button>
            <button class="btn btn-line btn-lg" id="btn-add" ${inStock ? '' : 'disabled'} style="font-size:14px">${icon('cart', 18)} Keranjang</button>
            <button class="btn btn-line btn-lg" id="btn-share" aria-label="Bagikan" style="padding:0 16px">${icon('link', 18)}</button>
          </div>
          <div class="facts">
            <div class="fact"><small>Versi</small><b>${esc(p.version || '-')}</b></div>
            <div class="fact"><small>Ukuran</small><b>${esc(p.file_size || '-')}</b></div>
            <div class="fact"><small>Android</small><b>${esc(p.min_android || '-')}</b></div>
            <div class="fact"><small>Stok</small><b>${inStock ? p.stock : 'Habis'}</b></div>
          </div>
        </div>
      </aside>

      <div class="pd-main">
        <div class="tabs" role="tablist" id="pd-tabs">
          <button class="tab on" data-tab="desc">Deskripsi</button>
          <button class="tab" data-tab="guide">Panduan</button>
          <button class="tab" data-tab="reviews">Ulasan (${reviews.length})</button>
        </div>
        <div id="pd-panel" style="margin-top:16px"></div>
      </div>
    </div>

    ${related.length ? `<section class="section reveal"><div class="section-head"><div><span class="eyebrow">Serupa</span><h2 class="h2">Mungkin Anda suka</h2></div></div>
      <div class="rail">${related.map((r, i) => renderPopularCard(r, i + 1)).join('')}</div></section>` : ''}
  </div>`;

  const panel = main.querySelector('#pd-panel');

  const panels = {
    desc: () => `<div class="card card-pad">
      ${screenshots ? `<div class="shots" style="margin-top:0">${screenshots}</div>` : ''}
      <div class="prose" style="${screenshots ? 'margin-top:14px' : ''}">${p.description ? nl2br(p.description) : esc(p.short_description || 'Belum ada deskripsi.')}</div>
      ${features.length ? `<ul class="checks">${features.map((f) => `<li>${icon('check', 18)}<span>${esc(f)}</span></li>`).join('')}</ul>` : ''}
      <div class="kv" style="margin-top:16px"><span>Lisensi</span><span>${esc(LICENSE[p.license_type] || p.license_type)}</span></div>
      <div class="kv"><span>Kompatibilitas</span><span>${esc(p.compatibility || '-')}</span></div>
      <div class="kv"><span>Terjual</span><span>${Number(p.sold_count || 0)} unit</span></div>
      ${w || p.warranty_custom_text ? `<div class="note-box" style="margin-top:14px"><b style="color:var(--text)">${icon('shield', 16, 'style="display:inline;vertical-align:-3px"')} ${esc(w?.title || 'Garansi')}${w?.duration_days ? ` · ${w.duration_days} hari` : ''}</b><br>${nl2br(p.warranty_custom_text || w?.terms || '')}</div>` : ''}
    </div>`,
    guide: () => `<div class="card card-pad"><div class="prose">${p.usage_guide ? nl2br(p.usage_guide) : 'Panduan penggunaan akan diberikan admin setelah pembelian. Lihat juga <a href="/help/panduan-instalasi" style="color:var(--brand);font-weight:600">Panduan Instalasi</a>.'}</div></div>`,
    reviews: () => reviewsPanel(),
  };

  const reviewsPanel = () => {
    const avg = p.rating_average, count = reviews.length;
    const dist = [5, 4, 3, 2, 1].map((n) => ({ n, c: reviews.filter((r) => r.rating === n).length }));
    return `<div>
      <div class="rating-summary"><div><div class="big">${avg || '–'}</div>${stars(avg || 0, 15)}<div class="muted" style="font-size:12.5px;margin-top:4px">${count} ulasan</div></div>
        <div style="flex:1;display:grid;gap:5px">${dist.map((d) => `<div style="display:flex;align-items:center;gap:8px;font-size:12px;color:var(--muted)"><span style="width:10px">${d.n}</span><div style="flex:1;height:6px;border-radius:3px;background:var(--line);overflow:hidden"><div style="height:100%;width:${count ? (d.c / count) * 100 : 0}%;background:#f5a524;border-radius:3px"></div></div><span style="width:18px;text-align:right">${d.c}</span></div>`).join('')}</div></div>

      <div class="note-box" style="margin:0 0 14px">Ulasan berasal dari pembeli yang pesanannya sudah <b>Selesai</b>. Sudah membeli? Buka <a href="/orders" style="color:var(--brand);font-weight:600">Pesanan Saya</a> untuk memberi rating — tanpa akun.</div>

      ${reviews.length ? reviews.map((r) => `<div class="review">
        <div class="review-head"><span class="avatar">${esc(initials(r.buyer_name))}</span><div><b>${esc(r.buyer_name)} ${r.verified ? '<span class="badge ok" style="height:18px;font-size:10.5px">Pembeli terverifikasi</span>' : ''}</b><small>${formatDate(r.created_at)}</small></div><span style="margin-left:auto">${stars(r.rating, 14)}</span></div>
        <p>${nl2br(r.comment)}</p>${r.admin_reply ? `<div class="reply"><b>Balasan admin:</b> ${nl2br(r.admin_reply)}</div>` : ''}</div>`).join('') : stateBox('star', 'Belum ada ulasan', 'Ulasan muncul setelah pembeli menyelesaikan pesanan dan memberi rating.')}
    </div>`;
  };

  const show = (tab) => {
    main.querySelectorAll('#pd-tabs .tab').forEach((t) => t.classList.toggle('on', t.dataset.tab === tab));
    panel.innerHTML = `<div class="tab-panel">${panels[tab]()}</div>`;
  };

  main.querySelector('#pd-tabs').addEventListener('click', (e) => { const t = e.target.closest('.tab'); if (t) show(t.dataset.tab); });
  show(new URLSearchParams(location.search).get('tab') === 'reviews' ? 'reviews' : 'desc');

  main.querySelector('#btn-add').onclick = () => { const r = addToCart(p, 1); toast(r.message, r.ok ? 'success' : 'warning'); };
  main.querySelector('#btn-buy').onclick = () => {
    const exists = state.cart.some((c) => c.product_id === p.id);
    if (!exists) { const r = addToCart(p, 1); if (!r.ok) return toast(r.message, 'warning'); }
    navigate('/cart');
  };
  main.querySelector('#btn-share').onclick = async () => {
    if (navigator.share) { try { await navigator.share({ title: p.name, url: location.href }); return; } catch {} }
    toast((await copyText(location.href)) ? 'Tautan produk disalin.' : 'Gagal menyalin tautan.', 'success');
  };
  initReveal(main);
}
