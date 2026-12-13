// State lokal: keranjang, tema, sesi login, data toko.
const CART_KEY = 'nyco_cart_v3';
const THEME_KEY = 'nyco_theme_v3';
const AUTH_KEY = 'nyco_auth_v3';

function loadJson(key, fallback) {
  try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : fallback; } catch { return fallback; }
}
function saveJson(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch {} }

export const state = {
  storefront: null,
  storefrontError: null,
  profile: loadJson('nyco_profile_v3', null),
  cart: loadJson(CART_KEY, []),
  // 'light' (default) | 'dark' | 'system'
  themePref: (() => { try { const v = localStorage.getItem(THEME_KEY); return v === 'dark' || v === 'system' ? v : 'light'; } catch { return 'light'; } })(),
};

// ---------- Sesi ----------
export const session = {
  get() { return loadJson(AUTH_KEY, null); },
  set(s) { saveJson(AUTH_KEY, s); },
  clear() { try { localStorage.removeItem(AUTH_KEY); localStorage.removeItem('nyco_profile_v3'); } catch {} state.profile = null; },
};
export function setProfile(p) { state.profile = p; if (p) saveJson('nyco_profile_v3', p); }

// ---------- Tema ----------
const mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
export function applyTheme(pref = state.themePref) {
  state.themePref = pref;
  const dark = pref === 'dark' || (pref === 'system' && mq && mq.matches);
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
  try { localStorage.setItem(THEME_KEY, pref); } catch {}
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0a0e17' : '#ffffff');
  document.querySelectorAll('[data-theme-btn]').forEach((b) => b.classList.toggle('on', b.dataset.themeBtn === pref));
}
mq?.addEventListener?.('change', () => { if (state.themePref === 'system') applyTheme('system'); });

// ---------- Keranjang ----------
export function saveCart() { saveJson(CART_KEY, state.cart); updateCartBadges(); }
export function cartCount() { return state.cart.reduce((n, i) => n + Number(i.quantity || 1), 0); }
export function updateCartBadges() {
  const n = cartCount();
  for (const id of ['header-cart-badge', 'bottom-cart-badge']) {
    const el = document.getElementById(id);
    if (!el) continue;
    const was = el.textContent;
    el.textContent = n > 99 ? '99+' : String(n);
    el.classList.toggle('hidden', n === 0);
    if (was !== el.textContent) { el.style.animation = 'none'; void el.offsetWidth; el.style.animation = ''; }
  }
}

export function maxPerOrder(p) {
  const stock = Number(p.stock || 0);
  return p.license_type === 'personal'
    ? Math.max(0, Math.min(Number(p.max_qty_per_order || 1), stock))
    : Math.max(0, Math.min(Number(p.max_qty_per_order || 10), stock));
}

export function addToCart(product, qty = 1) {
  if (!product || Number(product.stock) <= 0) return { ok: false, message: 'Stok produk sedang habis.' };
  const max = maxPerOrder(product);
  const existing = state.cart.find((c) => c.product_id === product.id);
  if (existing) {
    if (existing.quantity + qty > max) return { ok: false, message: `Maksimal ${max} unit untuk "${product.name}".` };
    existing.quantity += qty;
    existing.stock = product.stock; existing.max = max;
  } else {
    state.cart.push({
      product_id: product.id, slug: product.slug, name: product.name, icon_url: product.icon_url || '',
      price: Number(product.price || 0), effective_price: Number(product.effective_price ?? product.price ?? 0),
      has_active_discount: !!product.has_active_discount, stock: Number(product.stock || 0), max,
      license_type: product.license_type || 'personal', quantity: Math.min(qty, max),
    });
  }
  saveCart();
  return { ok: true, message: `"${product.name}" masuk keranjang.` };
}

// ---------- Pesanan tersimpan di perangkat (untuk halaman "Pesanan Saya", tanpa login) ----------
// Menyimpan kode + token invoice milik pelanggan ini saja. Token adalah rahasia; hanya ada di browser pemiliknya.
const ORDERS_KEY = 'nyco_orders_v1';
export function savedOrders() { const l = loadJson(ORDERS_KEY, []); return Array.isArray(l) ? l.filter((o) => o && o.token && o.code) : []; }
export function saveOrderRef({ code, token, total = 0, created_at = new Date().toISOString() }) {
  const list = savedOrders().filter((o) => o.token !== token);
  list.unshift({ code, token, total, created_at });
  saveJson(ORDERS_KEY, list.slice(0, 50));
}
export function removeSavedOrder(token) { saveJson(ORDERS_KEY, savedOrders().filter((o) => o.token !== token)); }
