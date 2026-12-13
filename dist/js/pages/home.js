import { state } from '../state.js';
import { loadStorefront } from '../api.js';
import { icon, stars } from '../icons.js';
import { DEFAULT_FAQ } from '../faq-data.js';
import { esc, nl2br, formatDate, renderProductCard, renderPopularCard, skeletonCards, stateBox, renderFaq, bindFaq, groupFaqs, initReveal } from '../ui.js';

const PAGE = 9;

function bannerSlides(settings) {
  const fromAdmin = (Array.isArray(settings.banners) ? settings.banners : []).filter((b) => b && b.enabled !== false && (b.image_url || b.title));
  if (fromAdmin.length) return fromAdmin;
  return [
    { title: settings.banner_title || 'Aplikasi & APK Premium Terkurasi', subtitle: settings.banner_subtitle || 'Temukan tools digital berkualitas dengan panduan lengkap dan dukungan langsung dari admin.', link_url: '/search', cta_text: settings.banner_cta_text || 'Jelajahi Produk', image_url: settings.banner_image_url || '' },
    { title: 'Beli Cepat, Tanpa Ribet', subtitle: 'Tanpa daftar. Pilih produk, checkout via WhatsApp atau Telegram, selesai.', link_url: '/help/tutorial-pembelian', cta_text: 'Cara Membeli' },
    { title: 'Garansi & Layanan Admin', subtitle: 'Setiap produk dilengkapi panduan instalasi dan bantuan langsung bila ada kendala.', link_url: '/help', cta_text: 'Lihat FAQ' },
  ];
}

function slideHtml(b, i) {
  const href = b.link_url || '';
  const ext = /^https?:/i.test(href);
  const tag = href ? 'a' : 'div';
  const attrs = href ? ` href="${esc(href)}"${ext ? ' target="_blank" rel="noopener"' : ''}` : '';
  const img = b.image_url ? `<img src="${esc(b.image_url)}" alt="${esc(b.title || 'Banner')}" ${i === 0 ? '' : 'loading="lazy"'} />` : '';
  return `<${tag} class="hero-slide ${b.image_url ? 'has-img' : `c${(i % 4) + 1}`}"${attrs}>${img}
    <div class="hero-copy">${b.title ? `<h2>${esc(b.title)}</h2>` : ''}${b.subtitle ? `<p>${esc(b.subtitle)}</p>` : ''}${b.cta_text && href ? `<span class="hero-cta">${esc(b.cta_text)} ${icon('arrow', 16)}</span>` : ''}</div></${tag}>`;
}

function bindHero(root, n) {
  const track = root.querySelector('.hero-track');
  if (!track || n < 2) return;
  const dots = [...root.querySelectorAll('.hero-dot')];
  let idx = 0, timer = null;
  const go = (i) => { idx = (i + n) % n; track.scrollTo({ left: track.clientWidth * idx, behavior: 'smooth' }); };
  track.addEventListener('scroll', () => { idx = Math.round(track.scrollLeft / Math.max(1, track.clientWidth)); dots.forEach((d, k) => d.classList.toggle('on', k === idx)); }, { passive: true });
  dots.forEach((d, k) => (d.onclick = () => go(k)));
  root.querySelector('[data-prev]')?.addEventListener('click', () => go(idx - 1));
  root.querySelector('[data-next]')?.addEventListener('click', () => go(idx + 1));
  const stop = () => clearInterval(timer);
  const start = () => { stop(); if (matchMedia('(prefers-reduced-motion: reduce)').matches) return; timer = setInterval(() => { if (!document.body.contains(track)) return stop(); go(idx + 1); }, 5200); };
  ['pointerdown', 'mouseenter', 'focusin'].forEach((ev) => root.addEventListener(ev, stop));
  ['pointerup', 'mouseleave', 'focusout'].forEach((ev) => root.addEventListener(ev, start));
  start();
}

export async function render(main) {
  main.innerHTML = `<div class="container"><div class="skeleton" style="height:210px;border-radius:24px"></div><div style="margin-top:30px">${skeletonCards(3)}</div></div>`;
  const sf = await loadStorefront();
  const faqGroups = sf?.faqs?.length ? groupFaqs(sf.faqs) : DEFAULT_FAQ;

  if (!sf) {
    main.innerHTML = `<div class="container">
      ${stateBox('refresh', 'Toko belum bisa dimuat', state.storefrontError || 'Tidak dapat terhubung ke server.', '<button class="btn btn-primary" id="retry-store">Muat ulang</button>')}
      <section class="section"><div class="section-head"><div><span class="eyebrow">FAQ</span><h2 class="h2">Pertanyaan yang sering diajukan</h2></div></div>${renderFaq(faqGroups, { limit: 8 })}</section></div>`;
    main.querySelector('#retry-store').onclick = () => render(main);
    bindFaq(main);
    return;
  }

  const settings = sf.settings || {};
  const products = sf.products || [];
  const cats = (sf.categories || []).filter((c) => products.some((p) => p.category_id === c.id));

  // Produk populer: urutan diatur admin; jika kosong → terlaris
  const byId = new Map(products.map((p) => [p.id, p]));
  let popular = (settings.popular_product_ids || []).map((id) => byId.get(id)).filter(Boolean);
  if (!popular.length) popular = [...products].sort((a, b) => b.sold_count - a.sold_count).slice(0, 6);
  const popIds = new Set(popular.map((p) => p.id));
  let others = products.filter((p) => !popIds.has(p.id));
  const showingAll = others.length === 0;
  if (showingAll) others = products;

  const rs = sf.rating_summary || { average: null, count: 0, distribution: {} };
  const recent = sf.recent_reviews || [];
  const reviewsHtml = `<section class="section reveal" id="ulasan">
    <div class="section-head"><div><span class="eyebrow">Kata pelanggan</span><h2 class="h2">Rating &amp; Ulasan Toko</h2></div><a href="/orders" class="link-more">Pesanan saya ${icon('right', 16)}</a></div>
    ${rs.count ? `<div class="rating-summary"><div><div class="big" id="store-rating">${rs.average}</div>${stars(rs.average || 0, 15)}<div class="muted" style="font-size:12.5px;margin-top:4px">${rs.count} ulasan</div></div>
      <div style="flex:1;display:grid;gap:5px">${[5, 4, 3, 2, 1].map((n) => `<div style="display:flex;align-items:center;gap:8px;font-size:12px;color:var(--muted)"><span style="width:10px">${n}</span><div style="flex:1;height:6px;border-radius:3px;background:var(--line);overflow:hidden"><div style="height:100%;width:${(Number(rs.distribution?.[n] || 0) / rs.count) * 100}%;background:#f5a524;border-radius:3px"></div></div><span style="width:18px;text-align:right">${Number(rs.distribution?.[n] || 0)}</span></div>`).join('')}</div></div>
      <div class="rv-grid" id="store-reviews">${recent.map((r) => `<div class="review"><div class="review-head"><span class="avatar">${esc((r.reviewer_name || 'N').slice(0, 1).toUpperCase())}</span><div><b>${esc(r.reviewer_name)} ${r.verified ? '<span class="badge ok" style="height:18px;font-size:10.5px">Pembeli terverifikasi</span>' : ''}</b><small>${formatDate(r.created_at)}${r.product_names ? ` · ${esc(r.product_names)}` : ''}</small></div><span style="margin-left:auto">${stars(r.rating, 14)}</span></div>${r.comment ? `<p>${nl2br(r.comment)}</p>` : ''}${r.admin_reply ? `<div class="reply"><b>Balasan admin:</b> ${nl2br(r.admin_reply)}</div>` : ''}</div>`).join('')}</div>`
    : stateBox('star', 'Belum ada ulasan', 'Ulasan muncul setelah pembeli menyelesaikan pesanan dan memberi rating lewat invoice.')}
  </section>`;

  const slides = bannerSlides(settings);
  const hero = `<section class="hero reveal" aria-roledescription="carousel">
    <div class="hero-track">${slides.map(slideHtml).join('')}</div>
    ${slides.length > 1 ? `<div class="hero-dots">${slides.map((_, i) => `<button class="hero-dot ${i ? '' : 'on'}" aria-label="Banner ${i + 1}"></button>`).join('')}</div>
    <div class="hero-arrows"><button data-prev aria-label="Sebelumnya">${icon('left', 18)}</button><button data-next aria-label="Berikutnya">${icon('right', 18)}</button></div>` : ''}
  </section>`;

  const popHtml = popular.length ? `<section class="section reveal" id="populer">
    <div class="section-head"><div><span class="eyebrow">Pilihan terbaik</span><h2 class="h2">Produk Populer</h2></div><a href="/search?sort=popular" class="link-more">Lihat semua ${icon('right', 16)}</a></div>
    <div class="rail">${popular.map((p, i) => renderPopularCard(p, i + 1)).join('')}</div></section>` : '';

  const catHtml = `<section class="section reveal" id="kategori">
    <div class="section-head"><div><span class="eyebrow">Telusuri</span><h2 class="h2">Kategori</h2></div></div>
    <div class="chips" id="cat-chips"><button class="chip on" data-cat="all">Semua <small>${others.length}</small></button>
      ${cats.map((c) => `<button class="chip" data-cat="${esc(c.id)}">${esc(c.name)} <small>${others.filter((p) => p.category_id === c.id).length}</small></button>`).join('')}</div></section>`;

  main.innerHTML = `<div class="container">
    ${hero}${popHtml}${catHtml}
    <section class="section" id="daftar-produk">
      <div class="section-head"><div><span class="eyebrow">Katalog</span><h2 class="h2">${showingAll ? 'Semua Produk' : 'Produk Lainnya'}</h2></div><a href="/search" class="link-more">Cari &amp; filter ${icon('right', 16)}</a></div>
      <div id="product-list"></div><div id="load-more-wrap" style="text-align:center;margin-top:18px"></div>
    </section>
    ${reviewsHtml}
    <section class="section reveal" id="faq">
      <div class="section-head"><div><span class="eyebrow">Bantuan cepat</span><h2 class="h2">Pertanyaan yang Sering Diajukan</h2></div><a href="/help" class="link-more">Semua FAQ ${icon('right', 16)}</a></div>
      ${renderFaq(faqGroups, { limit: 8, searchable: false })}
    </section>
  </div>`;

  bindHero(main, slides.length);
  bindFaq(main);

  let cat = 'all', shown = PAGE;
  const listEl = main.querySelector('#product-list');
  const moreEl = main.querySelector('#load-more-wrap');
  const draw = (animate = true) => {
    const list = others.filter((p) => cat === 'all' || p.category_id === cat);
    if (!list.length) { listEl.innerHTML = stateBox('box', 'Belum ada produk', 'Produk pada kategori ini akan segera hadir.'); moreEl.innerHTML = ''; return; }
    listEl.innerHTML = `<div class="pgrid">${list.slice(0, shown).map((p, i) => renderProductCard(p, i)).join('')}</div>`;
    moreEl.innerHTML = list.length > shown ? `<button class="btn btn-line" id="btn-more">Muat lebih banyak (${list.length - shown})</button>` : '';
    moreEl.querySelector('#btn-more')?.addEventListener('click', () => { shown += PAGE; draw(); });
    initReveal(listEl);
  };
  draw();
  main.querySelector('#cat-chips').addEventListener('click', (e) => {
    const b = e.target.closest('.chip'); if (!b) return;
    cat = b.dataset.cat; shown = PAGE;
    main.querySelectorAll('#cat-chips .chip').forEach((c) => c.classList.toggle('on', c === b));
    draw();
  });
}
