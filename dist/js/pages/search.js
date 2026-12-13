import { loadStorefront } from '../api.js';
import { state } from '../state.js';
import { icon } from '../icons.js';
import { esc, renderProductCard, stateBox, debounce, initReveal, skeletonCards } from '../ui.js';

export async function render(main, { params }) {
  main.innerHTML = `<div class="container">${skeletonCards(3)}</div>`;
  const sf = await loadStorefront();
  if (!sf) {
    main.innerHTML = `<div class="container">${stateBox('refresh', 'Katalog belum bisa dimuat', state.storefrontError || '', '<button class="btn btn-primary" onclick="location.reload()">Muat ulang</button>')}</div>`;
    return;
  }
  const products = sf.products || [];
  const cats = (sf.categories || []).filter((c) => products.some((p) => p.category_id === c.id));
  const f = {
    q: params.get('q') || '',
    cat: params.get('category') || 'all',
    sort: params.get('sort') || 'popular',
    price: params.get('promo') === '1' ? 'promo' : params.get('price') || 'all',
  };

  main.innerHTML = `<div class="container">
    <div class="page-title"><span class="eyebrow">Katalog</span><h1 class="h1">Cari Produk</h1></div>
    <div class="search-bar">${icon('search', 20)}<input id="s-q" class="input" type="search" placeholder="Cari nama aplikasi, kategori…" value="${esc(f.q)}" autocomplete="off" /></div>
    <div class="filters">
      <select id="s-sort" class="select" aria-label="Urutkan">
        <option value="popular">Terlaris</option><option value="newest">Terbaru</option>
        <option value="price_asc">Harga terendah</option><option value="price_desc">Harga tertinggi</option><option value="rating">Rating tertinggi</option></select>
      <select id="s-price" class="select" aria-label="Filter harga">
        <option value="all">Semua harga</option><option value="free">Gratis</option><option value="paid">Berbayar</option><option value="promo">Sedang diskon</option></select>
    </div>
    <div class="chips" id="s-cats" style="margin-top:14px">
      <button class="chip" data-cat="all">Semua</button>
      ${cats.map((c) => `<button class="chip" data-cat="${esc(c.id)}">${esc(c.name)}</button>`).join('')}</div>
    <div id="s-count" class="muted" style="margin:16px 2px 12px;font-size:13.5px"></div>
    <div id="s-results"></div></div>`;

  main.querySelector('#s-sort').value = f.sort;
  main.querySelector('#s-price').value = f.price;
  const catMatch = (c) => c.id === f.cat || c.slug === f.cat;
  const resolvedCat = cats.find(catMatch)?.id || 'all';
  f.cat = resolvedCat;

  const sync = () => {
    const u = new URLSearchParams();
    if (f.q) u.set('q', f.q);
    if (f.cat !== 'all') u.set('category', f.cat);
    if (f.sort !== 'popular') u.set('sort', f.sort);
    if (f.price === 'promo') u.set('promo', '1'); else if (f.price !== 'all') u.set('price', f.price);
    history.replaceState({}, '', `/search${u.toString() ? `?${u}` : ''}`);
  };

  const draw = () => {
    main.querySelectorAll('#s-cats .chip').forEach((c) => c.classList.toggle('on', c.dataset.cat === f.cat));
    const q = f.q.trim().toLowerCase();
    let list = products.filter((p) => {
      if (q && !`${p.name} ${p.short_description} ${p.category_name}`.toLowerCase().includes(q)) return false;
      if (f.cat !== 'all' && p.category_id !== f.cat) return false;
      if (f.price === 'free' && Number(p.effective_price) !== 0) return false;
      if (f.price === 'paid' && Number(p.effective_price) === 0) return false;
      if (f.price === 'promo' && !p.has_active_discount) return false;
      return true;
    });
    const sorters = {
      popular: (a, b) => b.sold_count - a.sold_count,
      newest: (a, b) => new Date(b.created_at) - new Date(a.created_at),
      price_asc: (a, b) => a.effective_price - b.effective_price,
      price_desc: (a, b) => b.effective_price - a.effective_price,
      rating: (a, b) => (b.rating_average || 0) - (a.rating_average || 0),
    };
    list.sort(sorters[f.sort] || sorters.popular);
    main.querySelector('#s-count').textContent = `${list.length} produk ditemukan`;
    const out = main.querySelector('#s-results');
    out.innerHTML = list.length ? `<div class="pgrid">${list.map((p, i) => renderProductCard(p, i)).join('')}</div>` : stateBox('search', 'Produk tidak ditemukan', 'Coba kata kunci atau filter yang berbeda.');
    initReveal(out);
    sync();
  };
  draw();

  main.querySelector('#s-q').addEventListener('input', debounce((e) => { f.q = e.target.value; draw(); }, 160));
  main.querySelector('#s-sort').onchange = (e) => { f.sort = e.target.value; draw(); };
  main.querySelector('#s-price').onchange = (e) => { f.price = e.target.value; draw(); };
  main.querySelector('#s-cats').onclick = (e) => { const b = e.target.closest('.chip'); if (b) { f.cat = b.dataset.cat; draw(); } };
}
