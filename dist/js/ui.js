// Utilitas UI: escape, format, toast, modal, kartu produk, reveal.
import { icon, stars } from './icons.js';

export function esc(str) {
  if (str === null || str === undefined) return '';
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
export const formatRp = (n) => { const v = Number(n || 0); return v === 0 ? 'Gratis' : `Rp ${Math.round(v).toLocaleString('id-ID')}`; };
export const formatRpPlain = (n) => `Rp ${Math.round(Number(n || 0)).toLocaleString('id-ID')}`;
export function formatDate(d, withTime = false) {
  if (!d) return '-';
  const x = new Date(d);
  if (Number.isNaN(x.getTime())) return '-';
  const opt = { day: '2-digit', month: 'short', year: 'numeric' };
  if (withTime) { opt.hour = '2-digit'; opt.minute = '2-digit'; }
  return x.toLocaleString('id-ID', opt);
}
export const nl2br = (s) => esc(s).replace(/\n/g, '<br />');
export function debounce(fn, ms = 200) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
export function initials(name = '') { return String(name).trim().split(/\s+/).slice(0, 2).map((w) => w[0] || '').join('').toUpperCase() || 'N'; }
export function tintOf(str = '') { let h = 0; for (const c of String(str)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return `t${h % 5}`; }
export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch {
    const ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select(); let ok = false; try { ok = document.execCommand('copy'); } catch {} ta.remove(); return ok;
  }
}

export function toast(message, type = 'info') {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  root.appendChild(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 320); }, 3200);
}

export function openModal(title, bodyHtml, { wide = false } = {}) {
  const root = document.getElementById('modal-root');
  root.innerHTML = `<div class="modal ${wide ? 'wide' : ''}" role="document">
    <div class="modal-head"><h3>${esc(title)}</h3><button type="button" class="icon-btn" data-modal-close aria-label="Tutup">${icon('x')}</button></div>
    <div class="modal-body">${bodyHtml}</div></div>`;
  root.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  root.querySelector('[data-modal-close]').onclick = closeModal;
  root.onmousedown = (e) => { if (e.target === root) closeModal(); };
  return root.querySelector('.modal-body');
}
export function closeModal() {
  const root = document.getElementById('modal-root');
  root.classList.add('hidden'); root.innerHTML = ''; document.body.style.overflow = '';
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });

export function confirmDialog(message, { okText = 'Ya, lanjutkan', danger = false, title = 'Konfirmasi' } = {}) {
  return new Promise((resolve) => {
    const body = openModal(title, `<p class="muted" style="margin-bottom:18px">${esc(message)}</p>
      <div style="display:flex;gap:10px;justify-content:flex-end"><button class="btn btn-line" data-no>Batal</button><button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-yes>${esc(okText)}</button></div>`);
    body.querySelector('[data-no]').onclick = () => { closeModal(); resolve(false); };
    body.querySelector('[data-yes]').onclick = () => { closeModal(); resolve(true); };
  });
}

// Animasi muncul saat di-scroll
export function initReveal(root = document) {
  const items = [...root.querySelectorAll('.reveal:not(.in)')];
  if (!items.length) return;
  if (!('IntersectionObserver' in window)) { items.forEach((e) => e.classList.add('in')); return; }
  const io = new IntersectionObserver((entries) => {
    for (const en of entries) if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); }
  }, { threshold: 0.06, rootMargin: '0px 0px -30px 0px' });
  items.forEach((el) => io.observe(el));
}

export function productIcon(p, cls = '') {
  const inner = p.icon_url ? `<img src="${esc(p.icon_url)}" alt="" loading="lazy" />` : esc(initials(p.name).slice(0, 2));
  return `<span class="picon ${tintOf(p.name)} ${cls}">${inner}</span>`;
}

export function priceHtml(p) {
  const free = Number(p.effective_price) === 0;
  return `<span>${p.has_active_discount ? `<span class="price-old">${formatRpPlain(p.price)}</span>` : ''}<span class="price ${free ? 'free' : ''}">${formatRp(p.effective_price)}</span></span>`;
}

export function productBadges(p) {
  const isNew = Date.now() - new Date(p.created_at).getTime() <= 14 * 86400000;
  const out = [];
  if (p.has_active_discount) out.push('<span class="badge danger">Diskon</span>');
  if (isNew) out.push('<span class="badge ok">Baru</span>');
  if (Number(p.stock) <= 0) out.push('<span class="badge warn">Stok habis</span>');
  return out.join('');
}

export function renderProductCard(p, i = 0) {
  return `<article class="pcard reveal" style="--d:${Math.min(i, 8) * 45}ms">
    <a class="pcard-top" href="/product/${esc(p.slug || p.id)}">
      ${productIcon(p)}
      <div class="info"><div class="cat">${esc(p.category_name || 'Aplikasi')}</div><h3>${esc(p.name)}</h3>
        <span class="rate">${p.rating_average ? `${stars(p.rating_average, 12)} ${p.rating_average} (${p.rating_count})` : '<span style="font-weight:500;color:var(--faint)">Belum ada ulasan</span>'}</span></div>
    </a>
    <p class="desc">${esc(p.short_description || 'Aplikasi digital terkurasi NYCO STORE.')}</p>
    <div class="badges">${productBadges(p)}<span class="badge">Terjual ${Number(p.sold_count || 0)}</span></div>
    <div class="pcard-foot">${priceHtml(p)}<a href="/product/${esc(p.slug || p.id)}" class="btn btn-soft btn-sm">Lihat detail</a></div>
  </article>`;
}

export function renderPopularCard(p, rank) {
  return `<a class="pop-card" href="/product/${esc(p.slug || p.id)}">
    <span class="pop-rank">${rank}</span>${productIcon(p)}
    <h3>${esc(p.name)}</h3>
    <div class="meta">${esc(p.category_name || 'Aplikasi')} · ${p.rating_average ? `★ ${p.rating_average}` : 'Baru'}</div>
    <div class="price-row">${priceHtml(p)}<span class="icon-btn" style="width:34px;height:34px;background:var(--brand-soft);color:var(--brand)">${icon('arrow', 16)}</span></div>
  </a>`;
}

export function skeletonCards(n = 4) {
  return `<div class="pgrid">${Array.from({ length: n }).map(() => `<div class="pcard"><div style="display:flex;gap:14px"><div class="skeleton" style="width:52px;height:52px;border-radius:17px"></div><div style="flex:1"><div class="skeleton" style="height:12px;width:40%;margin-bottom:8px"></div><div class="skeleton" style="height:16px;width:80%"></div></div></div><div class="skeleton" style="height:36px"></div><div class="skeleton" style="height:38px"></div></div>`).join('')}</div>`;
}

export function stateBox(iconName, title, text, actionHtml = '') {
  return `<div class="state-box"><div class="shape-ico">${icon(iconName, 28)}</div><h3>${esc(title)}</h3><p>${esc(text)}</p>${actionHtml}</div>`;
}

// ---------- FAQ ----------
export function formatAnswer(text = '') {
  const lines = String(text).split('\n').map((l) => l.trim()).filter(Boolean);
  let html = ''; let list = [];
  const flush = () => { if (list.length) { html += `<ul>${list.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>`; list = []; } };
  for (const l of lines) { if (l.startsWith('- ')) list.push(l.slice(2)); else { flush(); html += `<p>${esc(l)}</p>`; } }
  flush();
  return html;
}

// groups: [{title, items:[{q, a}]}]
export function renderFaq(groups, { limit = 0, searchable = true } = {}) {
  let count = 0;
  const body = groups.map((g) => {
    const items = g.items.filter(() => !limit || count++ < limit);
    if (!items.length) return '';
    return `<section class="faq-group"><div class="faq-group-title">${esc(g.title)}</div><div class="faq-list">${items.map((it) => `
      <div class="faq-item" data-text="${esc((it.q + ' ' + it.a + ' ' + (it.list || []).join(' ')).toLowerCase())}">
        <button type="button" class="faq-q" aria-expanded="false"><span>${esc(it.q)}</span><span class="chev">${icon('down', 16)}</span></button>
        <div class="faq-a"><div><div class="body">${formatAnswer([it.a, ...(it.list || []).map((l) => `- ${l}`)].join('\n'))}</div></div></div>
      </div>`).join('')}</div></section>`;
  }).join('');
  return `${searchable ? `<div class="faq-search"><span data-ico-inline>${icon('search', 18)}</span><input class="input faq-filter" type="search" placeholder="Cari pertanyaan…" aria-label="Cari FAQ" autocomplete="off" /></div>` : ''}
    <div class="faq-wrap">${body}</div><div class="faq-empty hidden">${stateBox('search', 'Tidak ada hasil', 'Coba kata kunci lain atau hubungi admin.')}</div>`;
}

export function bindFaq(root) {
  root.querySelectorAll('.faq-q').forEach((btn) => btn.addEventListener('click', () => {
    const item = btn.closest('.faq-item');
    const open = item.classList.toggle('open');
    btn.setAttribute('aria-expanded', String(open));
  }));
  const input = root.querySelector('.faq-filter');
  input?.addEventListener('input', () => {
    const q = input.value.trim().toLowerCase();
    let visible = 0;
    root.querySelectorAll('.faq-item').forEach((el) => {
      const show = !q || el.dataset.text.includes(q);
      el.classList.toggle('hidden', !show);
      if (show) visible++;
    });
    root.querySelectorAll('.faq-group').forEach((g) => g.classList.toggle('hidden', ![...g.querySelectorAll('.faq-item')].some((e) => !e.classList.contains('hidden'))));
    root.querySelector('.faq-empty')?.classList.toggle('hidden', visible > 0);
  });
}

// Susun FAQ dari data API (faqs: {category, question, answer}) → grup
export function groupFaqs(faqs = []) {
  const map = new Map();
  for (const f of faqs) {
    if (!map.has(f.category)) map.set(f.category, { title: f.category, items: [] });
    map.get(f.category).items.push({ q: f.question, a: f.answer });
  }
  return [...map.values()];
}

// ---------- Platform checkout ----------
export const PLATFORM_COLOR = { whatsapp: '#25D366', telegram: '#229ED9', discord: '#5865F2', link: '#475569' };
export const PLATFORM_DESC = { whatsapp: 'Chat via WhatsApp', telegram: 'Chat via Telegram', discord: 'Chat via Discord', link: 'Hubungi admin' };
export function getCheckoutPlatforms(settings = {}) {
  const raw = Array.isArray(settings.checkout_links) ? settings.checkout_links : [];
  const links = raw.filter((l) => l && l.enabled !== false && l.id && l.value);
  if (links.length) return links;
  const legacy = [];
  if (settings.whatsapp_number) legacy.push({ id: 'whatsapp', type: 'whatsapp', label: 'WhatsApp', value: settings.whatsapp_number });
  if (settings.telegram_username) legacy.push({ id: 'telegram', type: 'telegram', label: 'Telegram', value: settings.telegram_username });
  if (settings.discord_invite_url) legacy.push({ id: 'discord', type: 'discord', label: 'Discord', value: settings.discord_invite_url });
  if (!legacy.length) legacy.push({ id: 'whatsapp', type: 'whatsapp', label: 'WhatsApp', value: '' });
  return legacy;
}
export function platformUrl(link) {
  const v = String(link.value || '');
  if (link.type === 'whatsapp') return v ? `https://wa.me/${v.replace(/[^0-9]/g, '')}` : '';
  if (link.type === 'telegram') return /^https?:/i.test(v) ? v : `https://t.me/${v.replace(/^@/, '')}`;
  return v.replace(/\{message\}|\{ref\}/g, '');
}
