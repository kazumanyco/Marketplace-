import { apiRequest, loadStorefront } from '../api.js';
import { icon, brandIcon } from '../icons.js';
import { DEFAULT_FAQ } from '../faq-data.js';
import { esc, nl2br, stateBox, renderFaq, bindFaq, groupFaqs, getCheckoutPlatforms, platformUrl, PLATFORM_COLOR, PLATFORM_DESC, formatDate } from '../ui.js';
import { navigate } from '../router.js';

const FALLBACK_ARTICLES = [
  ['tutorial-pembelian', 'Tutorial Pembelian'], ['metode-pembayaran', 'Metode Pembayaran'], ['tutorial-download', 'Tutorial Download'],
  ['panduan-instalasi', 'Panduan Instalasi'], ['kebijakan-refund', 'Kebijakan Refund'], ['kebijakan-garansi', 'Kebijakan Garansi'],
  ['tentang-kami', 'Tentang Kami'], ['hubungi-admin', 'Hubungi Admin'],
].map(([slug, title]) => ({ slug, title, content: '' }));

function contactBlock(settings) {
  const list = getCheckoutPlatforms(settings).filter((p) => platformUrl(p));
  if (!list.length) return '';
  return `<div class="contact-grid">${list.map((p) => `<a class="contact-btn" href="${esc(platformUrl(p))}" target="_blank" rel="noopener">
    <span class="dot" style="background:${PLATFORM_COLOR[p.type] || PLATFORM_COLOR.link}">${brandIcon(p.type, 20)}</span><span>${esc(p.label)}<small class="muted" style="display:block;font-weight:500;font-size:11.5px">${esc(p.description || PLATFORM_DESC[p.type] || '')}</small></span></a>`).join('')}</div>`;
}

export async function render(main, { args }) {
  const slug = args[0];
  const [sf, helpRes] = await Promise.all([loadStorefront(), apiRequest('/api/help').catch(() => null)]);
  const settings = sf?.settings || helpRes?.store_info || {};
  const articles = (helpRes?.articles || []).filter((a) => a.slug !== 'faq');
  const list = articles.length ? articles : FALLBACK_ARTICLES;

  // ---------- Detail artikel ----------
  if (slug && slug !== 'faq') {
    const art = list.find((a) => a.slug === slug) || FALLBACK_ARTICLES.find((a) => a.slug === slug);
    if (!art) { main.innerHTML = `<div class="container">${stateBox('help', 'Halaman tidak ditemukan', 'Artikel bantuan ini tidak tersedia.', '<a href="/help" class="btn btn-primary">Kembali ke Bantuan</a>')}</div>`; return; }
    const isContact = slug === 'hubungi-admin';
    main.innerHTML = `<div class="container" style="max-width:760px">
      <a href="/help" class="link-more" style="margin-bottom:12px">${icon('left', 16)} Bantuan</a>
      <div class="page-title"><span class="eyebrow">Panduan</span><h1 class="h1">${esc(art.title)}</h1></div>
      <div class="card card-pad"><div class="prose">${art.content ? nl2br(art.content) : 'Informasi untuk halaman ini belum diisi admin.'}</div></div>
      ${isContact || !art.content ? `<div class="section">${contactBlock(settings)}</div>` : ''}
      <div class="section"><div class="section-head"><h2 class="h2">Panduan lainnya</h2></div><div class="list-rows">${list.filter((a) => a.slug !== slug).slice(0, 4).map((a) => `<a class="row-card" href="/help/${esc(a.slug)}"><div class="grow"><b>${esc(a.title)}</b></div>${icon('right', 18)}</a>`).join('')}</div></div></div>`;
    return;
  }

  if (slug === 'faq') { navigate('/help', { replace: true }); return; }

  // ---------- Halaman Bantuan: FAQ langsung tampil ----------
  const groups = sf?.faqs?.length ? groupFaqs(sf.faqs) : DEFAULT_FAQ;
  main.innerHTML = `<div class="container" style="max-width:860px">
    <div class="pagehead-shape reveal"><h1>Pusat Bantuan</h1><p>Jawaban untuk pertanyaan yang paling sering ditanyakan — langsung di sini, tanpa klik tambahan.</p></div>

    <section id="faq">${renderFaq(groups)}</section>

    <section class="section reveal"><div class="section-head"><div><span class="eyebrow">Panduan</span><h2 class="h2">Artikel Bantuan</h2></div></div>
      <div class="list-rows">${list.map((a) => `<a class="row-card" href="/help/${esc(a.slug)}"><span class="picon t0" style="width:40px;height:40px;border-radius:13px">${icon('book', 18)}</span><div class="grow"><b>${esc(a.title)}</b></div>${icon('right', 18)}</a>`).join('')}</div></section>

    <section class="section reveal"><div class="section-head"><div><span class="eyebrow">Masih butuh bantuan?</span><h2 class="h2">Hubungi Admin</h2></div></div>${contactBlock(settings) || '<p class="muted">Kontak admin belum diatur.</p>'}</section>
  </div>`;
  bindFaq(main);
}
