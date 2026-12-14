import { createClient } from '@supabase/supabase-js';

// ============================================================
// HELPERS: CORS, RESPONSE, SANITIZATION & PRICING
// ============================================================

function getCorsHeaders(request, env) {
  const origin = request.headers.get('Origin') || '';
  const allowed = (env.ALLOWED_ORIGINS || '*')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const allowOrigin =
    allowed.includes('*') || allowed.includes(origin)
      ? origin || '*'
      : allowed[0] || '*';

  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  };
}

function jsonResponse(data, status = 200, corsHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      ...corsHeaders,
    },
  });
}

function errorResponse(message, status = 400, corsHeaders = {}, details = null) {
  const payload = { error: message };
  if (details) payload.details = details;
  return jsonResponse(payload, status, corsHeaders);
}

function cleanStr(val, maxLen = 2000) {
  if (val === null || val === undefined) return '';
  return String(val).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

function slugify(str) {
  return cleanStr(str, 160)
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '') || `item-${Date.now()}`;
}

function toNum(val, fallback = 0) {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function isDiscountActiveNow(product, now = new Date()) {
  if (!product || !product.discount_active) return false;
  if (product.discount_starts_at && new Date(product.discount_starts_at) > now) return false;
  if (product.discount_ends_at && new Date(product.discount_ends_at) < now) return false;
  return true;
}

function computeEffectivePrice(product, now = new Date()) {
  const basePrice = Math.max(0, toNum(product.price, 0));
  if (!isDiscountActiveNow(product, now)) {
    return {
      originalPrice: basePrice,
      finalPrice: basePrice,
      hasDiscount: false,
      discountAmount: 0,
    };
  }

  let finalPrice = basePrice;
  if (product.discount_price !== null && product.discount_price !== undefined && product.discount_price !== '') {
    finalPrice = Math.max(0, Math.min(basePrice, toNum(product.discount_price, basePrice)));
  } else if (product.discount_type === 'percent') {
    const pct = Math.max(0, Math.min(100, toNum(product.discount_value, 0)));
    finalPrice = Math.max(0, Math.round(basePrice - (basePrice * pct) / 100));
  } else {
    const fixed = Math.max(0, toNum(product.discount_value, 0));
    finalPrice = Math.max(0, basePrice - fixed);
  }

  return {
    originalPrice: basePrice,
    finalPrice,
    hasDiscount: finalPrice < basePrice,
    discountAmount: Math.max(0, basePrice - finalPrice),
  };
}

function evaluateVoucher(voucher, subtotal, now = new Date()) {
  if (!voucher) return { valid: false, reason: 'Kode voucher tidak ditemukan.' };
  if (!voucher.is_active) return { valid: false, reason: 'Voucher sedang tidak aktif.' };
  if (voucher.starts_at && new Date(voucher.starts_at) > now) {
    return { valid: false, reason: 'Voucher belum memasuki masa berlaku.' };
  }
  if (voucher.ends_at && new Date(voucher.ends_at) < now) {
    return { valid: false, reason: 'Masa berlaku voucher telah berakhir.' };
  }
  if (voucher.usage_limit !== null && voucher.usage_limit !== undefined && voucher.used_count >= voucher.usage_limit) {
    return { valid: false, reason: 'Batas penggunaan voucher sudah habis.' };
  }
  const minPurchase = toNum(voucher.min_purchase, 0);
  if (subtotal < minPurchase) {
    return {
      valid: false,
      reason: `Minimal pembelian untuk voucher ini adalah Rp ${minPurchase.toLocaleString('id-ID')}.`,
    };
  }

  let discount = 0;
  if (voucher.discount_type === 'percent') {
    const pct = Math.max(0, Math.min(100, toNum(voucher.discount_value, 0)));
    discount = Math.round((subtotal * pct) / 100);
  } else {
    discount = Math.round(Math.max(0, toNum(voucher.discount_value, 0)));
  }

  if (voucher.max_discount !== null && voucher.max_discount !== undefined && toNum(voucher.max_discount, 0) > 0) {
    discount = Math.min(discount, toNum(voucher.max_discount, 0));
  }
  discount = Math.min(discount, subtotal);

  return {
    valid: true,
    discount,
    voucher: {
      id: voucher.id,
      code: voucher.code,
      discount_type: voucher.discount_type,
      discount_value: voucher.discount_value,
      max_discount: voucher.max_discount,
      min_purchase: voucher.min_purchase,
    },
  };
}

// Samarkan nama pengulas: "Budi Santoso" -> "Budi S."
function maskName(full) {
  const parts = cleanStr(full || '', 120).split(/\s+/).filter(Boolean);
  if (!parts.length) return 'Pengguna NYCO';
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[1].charAt(0).toUpperCase()}.`;
}

function formatRp(num) {
  return `Rp ${Math.round(toNum(num, 0)).toLocaleString('id-ID')}`;
}

// ============================================================
// KODE PESANAN, TOKEN INVOICE, HASH & RATE LIMIT
// ============================================================

const ORDER_STATUSES = ['pending', 'processing', 'completed', 'cancelled'];
const ORDER_STATUS_LABEL = {
  pending: 'Menunggu konfirmasi',
  processing: 'Sedang diproses',
  completed: 'Selesai',
  cancelled: 'Dibatalkan',
};
// Alias untuk klien lama (sebelum v4)
const LEGACY_STATUS_ALIAS = { confirmed: 'completed', refunded: 'cancelled' };

// 32 karakter (tanpa I, O, 0, 1 agar tidak membingungkan). 256 % 32 === 0 → tidak ada modulo bias.
const ORDER_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ORDER_CODE_RE = /^NYCO-[A-Z0-9]{6}$/;
const INVOICE_TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function randomChars(n, alphabet = ORDER_CODE_ALPHABET) {
  const bytes = new Uint8Array(n);
  crypto.getRandomValues(bytes);
  let out = '';
  for (const b of bytes) out += alphabet[b % alphabet.length];
  return out;
}

// Format: NYCO-XXXXXX (6 karakter acak aman, ~1,07 miliar kemungkinan). Keunikan dijamin constraint UNIQUE di database.
function generateOrderCode() {
  return `NYCO-${randomChars(6)}`;
}

function base64Url(bytes) {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// 32 byte acak (256 bit) → 43 karakter base64url.
function generateInvoiceToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return base64Url(bytes);
}

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(text)));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function invoiceTtlMs(env) {
  const days = Math.max(1, Math.min(3650, Math.floor(toNum(env?.INVOICE_TOKEN_TTL_DAYS, 365))));
  return days * 86400000;
}

// Buat token baru untuk sebuah pesanan. Token asli hanya dikembalikan SEKALI; yang disimpan hanya hash-nya.
async function issueInvoiceToken(supabase, env, transactionId) {
  const token = generateInvoiceToken();
  const expiresAt = new Date(Date.now() + invoiceTtlMs(env)).toISOString();
  const { error } = await supabase.from('invoice_tokens').insert({
    transaction_id: transactionId,
    token_hash: await sha256Hex(token),
    expires_at: expiresAt,
  });
  if (error) return { error };
  return { token, expires_at: expiresAt, path: `/invoice#${token}` };
}

function isUniqueViolation(error) {
  return !!error && (error.code === '23505' || /duplicate key|unique constraint/i.test(error.message || ''));
}

function clientIp(request) {
  return request.headers.get('CF-Connecting-IP') || (request.headers.get('X-Forwarded-For') || '').split(',')[0].trim() || 'unknown';
}

function tooManyRequests(cors, retryAfter = 60) {
  const res = errorResponse('Terlalu banyak percobaan. Coba lagi beberapa saat lagi.', 429, cors);
  res.headers.set('Retry-After', String(retryAfter));
  return res;
}

// Rate limit berbasis database (bekerja lintas isolate Cloudflare). IP disimpan hanya dalam bentuk hash.
// Bila tabel/DB bermasalah → tidak memblokir (fail-open) agar toko tetap jalan; masalahnya dicatat di log.
async function rateKey(request, bucket) {
  return (await sha256Hex(`${bucket}|${clientIp(request)}`)).slice(0, 32);
}
async function rateCount(supabase, request, bucket, windowSec) {
  try {
    const since = new Date(Date.now() - windowSec * 1000).toISOString();
    const { count, error } = await supabase
      .from('rate_limit_events')
      .select('id', { count: 'exact', head: true })
      .eq('bucket', bucket)
      .eq('key_hash', await rateKey(request, bucket))
      .gte('created_at', since);
    if (error) { console.warn('rate_limit: gagal menghitung', error.message); return 0; }
    return count || 0;
  } catch (e) { console.warn('rate_limit: error', e?.message); return 0; }
}
async function rateHit(supabase, request, bucket) {
  try {
    await supabase.from('rate_limit_events').insert({ bucket, key_hash: await rateKey(request, bucket) });
    if (Math.random() < 0.02) {
      await supabase.from('rate_limit_events').delete().lt('created_at', new Date(Date.now() - 86400000).toISOString());
    }
  } catch (e) { console.warn('rate_limit: gagal mencatat', e?.message); }
}
// Hitung + catat. Mengembalikan true jika diizinkan.
async function rateAllow(supabase, request, bucket, limit, windowSec) {
  if ((await rateCount(supabase, request, bucket, windowSec)) >= limit) return false;
  await rateHit(supabase, request, bucket);
  return true;
}

function noStore(res) {
  res.headers.set('Cache-Control', 'no-store');
  res.headers.set('X-Robots-Tag', 'noindex, nofollow');
  return res;
}

// ============================================================
// KONFIGURASI (diisi lewat Cloudflare Dashboard → Variables and Secrets)
// ============================================================

const REQUIRED_CONFIG = ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'ADMIN_EMAILS'];

function isFilled(v) {
  const s = String(v ?? '').trim();
  return !!s && !/ISI_|YOUR_|admin@emailanda\.com/i.test(s);
}

// Hanya status ada/tidak — nilai asli tidak pernah dikirim ke browser.
function configStatus(env) {
  const status = {};
  for (const k of REQUIRED_CONFIG) status[k] = isFilled(env[k]);
  // Supabase Storage memakai URL + service role yang sama; bucket diperiksa lewat /api/health?deep=1
  status.SUPABASE_STORAGE = isFilled(env.SUPABASE_URL) && isFilled(env.SUPABASE_SERVICE_ROLE_KEY);
  return status;
}

// Fatal = tanpa ini website tidak bisa mengambil data sama sekali.
function missingCritical(env) {
  return ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'].filter((k) => !isFilled(env[k]));
}

// ============================================================
// SUPABASE & AUTH CONTEXT
// ============================================================

function getSupabaseAdmin(env) {
  return createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

// Client terpisah khusus login/daftar/refresh. Tidak boleh memakai client service-role
// agar sesi pengguna tidak "menempel" pada client yang berhak penuh.
function getSupabaseAuth(env) {
  return createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY || env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

// Daftar admin diatur di Cloudflare (variabel ADMIN_EMAILS, dipisah koma).
function getAdminEmails(env) {
  return String(env.ADMIN_EMAILS || '')
    .split(/[,\s;]+/)
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

function isAdminEmail(env, email) {
  return !!email && getAdminEmails(env).includes(String(email).toLowerCase());
}

async function getAuthContext(request, supabase, env) {
  const authHeader = request.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) return { user: null, profile: null };
  const token = authHeader.slice(7).trim();
  if (!token) return { user: null, profile: null };

  const { data: userData, error } = await supabase.auth.getUser(token);
  if (error || !userData?.user) return { user: null, profile: null };
  const authUser = userData.user;

  let { data: profile } = await supabase
    .from('users')
    .select('id, email, full_name, avatar_url, created_at')
    .eq('id', authUser.id)
    .maybeSingle();

  // Pastikan baris profil publik selalu ada (dibutuhkan untuk ulasan & pesanan)
  if (!profile) {
    const fresh = {
      id: authUser.id,
      email: authUser.email,
      full_name: authUser.user_metadata?.full_name || '',
      avatar_url: '',
    };
    const { data: created } = await supabase.from('users').upsert(fresh, { onConflict: 'id' }).select('id, email, full_name, avatar_url, created_at').maybeSingle();
    profile = created || fresh;
  }

  // Admin hanya jika email terdaftar di Cloudflare DAN email sudah terverifikasi di Supabase
  const admin = isAdminEmail(env, authUser.email) && !!authUser.email_confirmed_at;
  return {
    user: authUser,
    profile: { ...profile, email: profile.email || authUser.email, role: admin ? 'admin' : 'customer' },
  };
}

function enrichProducts(products, images = [], testimonials = [], categories = []) {
  const catMap = new Map(categories.map((c) => [c.id, c]));
  const imgMap = new Map();
  for (const img of images) {
    if (!imgMap.has(img.product_id)) imgMap.set(img.product_id, []);
    imgMap.get(img.product_id).push(img);
  }

  const ratingMap = new Map();
  for (const t of testimonials) {
    if (t.is_hidden) continue;
    const prev = ratingMap.get(t.product_id) || { sum: 0, count: 0 };
    prev.sum += Number(t.rating || 0);
    prev.count += 1;
    ratingMap.set(t.product_id, prev);
  }

  const now = new Date();
  return products.map((p) => {
    const pricing = computeEffectivePrice(p, now);
    const cat = catMap.get(p.category_id) || null;
    const ratingStats = ratingMap.get(p.id) || { sum: 0, count: 0 };
    const screenshots = (imgMap.get(p.id) || []).sort((a, b) => a.sort_order - b.sort_order);

    return {
      ...p,
      category_name: cat ? cat.name : 'Tanpa Kategori',
      category_slug: cat ? cat.slug : '',
      effective_price: pricing.finalPrice,
      has_active_discount: pricing.hasDiscount,
      discount_amount: pricing.discountAmount,
      rating_average: ratingStats.count > 0 ? Number((ratingStats.sum / ratingStats.count).toFixed(1)) : null,
      rating_count: ratingStats.count,
      screenshots,
    };
  });
}

// ============================================================
// SUPABASE STORAGE (pengganti Cloudflare R2)
//   - Bucket PUBLIK  "Nyco assets": gambar produk, banner, thumbnail, testimoni, logo.
//   - Bucket PRIVAT  "nyco file"  : APK & file digital. Hanya bisa diunduh lewat signed URL singkat
//     yang dibuat Worker setelah otorisasi diperiksa. Service role key hanya ada di Worker.
//   Referensi file privat disimpan di kolom products.download_url berbentuk "nycofile:<path>"
//   (tanpa mengubah struktur database). Nilai http(s) lama tetap dipakai apa adanya.
// ============================================================

const DEFAULT_BUCKET_ASSETS = 'Nyco assets';
const DEFAULT_BUCKET_FILES = 'nyco file';
const PRIVATE_REF_PREFIX = 'nycofile:';
const IMAGE_FOLDERS = ['products', 'icons', 'screens', 'banners', 'brand', 'thumbnails', 'testimonials'];
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const DEFAULT_MAX_PRIVATE_MB = 50;
const MAX_PRIVATE_MB_CEILING = 50; // Batas KERAS 50 MB (juga aman untuk memori Worker 128 MB). Variabel env hanya boleh menurunkan.
const SIGNED_URL_TTL_SEC = 120;

const hasPrefix = (b, sig) => sig.every((v, i) => b[i] === v);
const MAGIC = {
  jpeg: (b) => hasPrefix(b, [0xff, 0xd8, 0xff]),
  png: (b) => hasPrefix(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  gif: (b) => hasPrefix(b, [0x47, 0x49, 0x46, 0x38, 0x37, 0x61]) || hasPrefix(b, [0x47, 0x49, 0x46, 0x38, 0x39, 0x61]),
  webp: (b) => hasPrefix(b, [0x52, 0x49, 0x46, 0x46]) && hasPrefix(b.slice(8), [0x57, 0x45, 0x42, 0x50]),
  zip: (b) => hasPrefix(b, [0x50, 0x4b, 0x03, 0x04]),
  pdf: (b) => hasPrefix(b, [0x25, 0x50, 0x44, 0x46, 0x2d]),
};
const IMAGE_TYPES = {
  'image/jpeg': { ext: 'jpg', magic: 'jpeg' },
  'image/png': { ext: 'png', magic: 'png' },
  'image/webp': { ext: 'webp', magic: 'webp' },
  'image/gif': { ext: 'gif', magic: 'gif' },
};
// Browser sering mengirim APK sebagai octet-stream / kosong, jadi keputusan akhir: ekstensi + isi file (magic bytes).
const ZIPLIKE_MIMES = ['application/vnd.android.package-archive', 'application/octet-stream', 'application/zip', 'application/x-zip-compressed', 'application/x-zip', ''];
const PRIVATE_FILE_TYPES = {
  apk: { magic: 'zip', mimes: ZIPLIKE_MIMES, contentType: 'application/vnd.android.package-archive' },
  xapk: { magic: 'zip', mimes: ZIPLIKE_MIMES, contentType: 'application/zip' },
  apks: { magic: 'zip', mimes: ZIPLIKE_MIMES, contentType: 'application/zip' },
  zip: { magic: 'zip', mimes: ZIPLIKE_MIMES, contentType: 'application/zip' },
  pdf: { magic: 'pdf', mimes: ['application/pdf', 'application/octet-stream', ''], contentType: 'application/pdf' },
};

const assetsBucket = (env) => cleanStr(env.SUPABASE_BUCKET_ASSETS, 100) || DEFAULT_BUCKET_ASSETS;
const filesBucket = (env) => cleanStr(env.SUPABASE_BUCKET_FILES, 100) || DEFAULT_BUCKET_FILES;
function maxPrivateBytes(env) {
  const mb = Math.max(1, Math.min(MAX_PRIVATE_MB_CEILING, toNum(env?.MAX_PRIVATE_UPLOAD_MB, DEFAULT_MAX_PRIVATE_MB)));
  return Math.floor(mb * 1024 * 1024);
}
function formatBytes(n) {
  const v = Number(n) || 0;
  if (v >= 1024 * 1024) return `${(v / 1024 / 1024).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(v / 1024))} KB`;
}

// Path objek yang aman: tiap segmen hanya [A-Za-z0-9._-], tanpa "." / "..", tanpa segmen kosong atau garis miring di ujung.
function validObjectPath(path) {
  if (typeof path !== 'string' || !path || path.length > 300) return false;
  const parts = path.split('/');
  return parts.every((s) => /^[A-Za-z0-9._-]{1,120}$/.test(s) && s !== '.' && s !== '..');
}
const storageBase = (env) => String(env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
const encodeObjectPath = (p) => p.split('/').map(encodeURIComponent).join('/');
function publicStorageUrl(env, bucket, path) {
  return `${storageBase(env)}/storage/v1/object/public/${encodeURIComponent(bucket)}/${encodeObjectPath(path)}`;
}
// URL publik Supabase milik toko ini ATAU URL lama "/media/<key>" (era R2) → path objek; selain itu null (bukan file kelolaan).
function parseAssetsUrl(env, value) {
  const v = String(value || '').trim();
  if (!v) return null;
  const prefix = `${publicStorageUrl(env, assetsBucket(env), 'x').slice(0, -1)}`;
  let rest = null;
  if (v.startsWith(prefix)) rest = v.slice(prefix.length);
  else if (v.startsWith('/media/')) rest = v.slice('/media/'.length);
  if (rest === null) return null;
  try {
    const path = decodeURIComponent(rest.split(/[?#]/)[0]);
    return validObjectPath(path) ? path : null;
  } catch { return null; }
}
const isPrivateRef = (v) => typeof v === 'string' && v.startsWith(PRIVATE_REF_PREFIX);
function parsePrivateRef(v) {
  if (!isPrivateRef(v)) return null;
  const path = v.slice(PRIVATE_REF_PREFIX.length);
  return validObjectPath(path) ? path : null;
}
// Nama file untuk tombol unduh: buang awalan acak 16 heksa dari nama objek.
function downloadNameFromPath(path) {
  return path.split('/').pop().replace(/^[0-9a-f]{16}-/, '') || 'download';
}
// Nilai download_url dari admin: http(s) lama atau referensi privat yang valid. Skema berbahaya ditolak.
function normalizeDownloadUrl(raw) {
  const v = cleanStr(raw || '', 1000);
  if (!v) return { value: '' };
  if (isPrivateRef(v)) return parsePrivateRef(v) ? { value: v } : { error: 'Referensi file privat tidak valid.' };
  if (/^\s*(javascript|data|vbscript|file):/i.test(v)) return { error: 'Tautan download tidak boleh memakai skema tersebut.' };
  return { value: v };
}
// Produk untuk publik: kolom download_url tidak pernah dikirim ke pengunjung.
function publicProduct(p) {
  if (!p) return p;
  const { download_url: _hidden, ...rest } = p;
  return rest;
}

function sanitizeFileStem(name) {
  const base = String(name || '').split(/[\\/]/).pop() || '';
  const dot = base.lastIndexOf('.');
  const stem = (dot > 0 ? base.slice(0, dot) : base)
    .normalize('NFKD').replace(/[^\x20-\x7e]/g, '')
    .replace(/[^A-Za-z0-9._-]+/g, '-').replace(/\.{2,}/g, '.').replace(/^[-._]+|[-._]+$/g, '').slice(0, 60);
  return stem || 'file';
}
function fileExtension(name) {
  const base = String(name || '').split(/[\\/]/).pop() || '';
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, '') : '';
}
async function headBytes(file) {
  return new Uint8Array(await file.slice(0, 12).arrayBuffer());
}
const randomHex = (n) => [...crypto.getRandomValues(new Uint8Array(Math.ceil(n / 2)))].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, n);

// Tolak cepat sebelum isi body dibaca ke memori (Content-Length dari klien hanya petunjuk awal; ukuran asli dicek lagi).
function bodyTooLarge(request, limitBytes) {
  const len = Number(request.headers.get('Content-Length') || 0);
  return Number.isFinite(len) && len > limitBytes + 1024 * 1024;
}

async function createPrivateDownload(supabase, env, ref) {
  const path = parsePrivateRef(ref);
  if (!path) return { error: 'invalid' };
  const filename = downloadNameFromPath(path);
  const { data, error } = await supabase.storage.from(filesBucket(env)).createSignedUrl(path, SIGNED_URL_TTL_SEC, { download: filename });
  if (error || !data?.signedUrl) return { error: 'not_found', message: error?.message };
  return { url: data.signedUrl, expires_in: SIGNED_URL_TTL_SEC, filename };
}

// Cari apakah sebuah file masih dipakai data lain. Bila pengecekan gagal → dianggap MASIH dipakai (jangan hapus).
async function findFileReferences(supabase, env, kind, path, excludeProductId = null) {
  const refs = [];
  try {
    if (kind === 'private') {
      let q = supabase.from('products').select('id').eq('download_url', `${PRIVATE_REF_PREFIX}${path}`).limit(1);
      if (excludeProductId) q = q.neq('id', excludeProductId);
      const { data, error } = await q;
      if (error) refs.push('tidak-dapat-diverifikasi');
      else if (data?.length) refs.push('produk-lain');
      return refs;
    }
    const urls = [publicStorageUrl(env, assetsBucket(env), path), `/media/${path}`];
    let pq = supabase.from('products').select('id').in('icon_url', urls).limit(1);
    if (excludeProductId) pq = pq.neq('id', excludeProductId);
    let iq = supabase.from('product_images').select('id').in('image_url', urls).limit(1);
    if (excludeProductId) iq = iq.neq('product_id', excludeProductId);
    const [p, i, s] = await Promise.all([pq, iq, supabase.from('store_settings').select('*').eq('id', 1).maybeSingle()]);
    if (p.error || i.error || s.error) refs.push('tidak-dapat-diverifikasi');
    if (p.data?.length) refs.push('ikon-produk');
    if (i.data?.length) refs.push('galeri-produk');
    if (s.data && urls.some((u) => JSON.stringify(s.data).includes(u))) refs.push('pengaturan-toko');
  } catch { refs.push('tidak-dapat-diverifikasi'); }
  return refs;
}

// Hapus file milik sebuah produk SETELAH baris produk berhasil dihapus — hanya yang kelolaan (path valid, bucket kita)
// dan tidak lagi dipakai produk/pengaturan lain (mis. hasil "duplikat produk" berbagi file yang sama).
async function cleanupProductFiles(supabase, env, productId, { iconUrl, downloadUrl, imageUrls }) {
  const targets = new Map();
  for (const u of [iconUrl, ...imageUrls]) {
    const p = parseAssetsUrl(env, u);
    if (p) targets.set(`assets:${p}`, { kind: 'assets', path: p });
  }
  const priv = parsePrivateRef(downloadUrl);
  if (priv) targets.set(`private:${priv}`, { kind: 'private', path: priv });

  const result = { deleted: 0, kept: 0, failed: 0 };
  for (const t of targets.values()) {
    const refs = await findFileReferences(supabase, env, t.kind, t.path, productId);
    if (refs.length) { result.kept += 1; continue; }
    try {
      const bucket = t.kind === 'private' ? filesBucket(env) : assetsBucket(env);
      const { error } = await supabase.storage.from(bucket).remove([t.path]);
      if (error) result.failed += 1; else result.deleted += 1;
    } catch { result.failed += 1; }
  }
  return result;
}

// Pastikan bucket ada dan visibilitasnya benar: gambar PUBLIK, file digital PRIVAT (hanya status, tanpa nilai rahasia).
async function checkStorageBuckets(sb, env) {
  const check = async (name, wantPublic) => {
    try {
      const { data, error } = await sb.storage.getBucket(name);

      if (error) {
        return {
          name,
          exists: false,
          ok: false,
          error: error.message
        };
      }

      if (!data) {
        return {
          name,
          exists: false,
          ok: false,
          error: 'Bucket tidak ditemukan'
        };
      }

      return {
        name,
        exists: true,
        public: !!data.public,
        ok: !!data.public === wantPublic
      };
    } catch (e) {
      return {
        name,
        exists: false,
        ok: false,
        error: e.message
      };
    }
  };

  const assets = await check(assetsBucket(env), true);
  const files = await check(filesBucket(env), false);

  return {
    assets,
    files,
    ok: assets.ok && files.ok
  };
}
  

// ============================================================
// CHECKOUT LINKS & BANNERS (dikelola admin)
// ============================================================

const CHECKOUT_TYPES = ['whatsapp', 'telegram', 'discord', 'link'];

function safeHttpUrl(val, maxLen = 500) {
  const v = cleanStr(val, maxLen);
  if (!v) return '';
  try {
    const u = new URL(v);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : '';
  } catch {
    return '';
  }
}

// Bersihkan daftar platform checkout dari input admin
function sanitizeCheckoutLinks(input) {
  if (!Array.isArray(input)) return [];
  const used = new Set();
  const out = [];
  for (const raw of input.slice(0, 8)) {
    const type = CHECKOUT_TYPES.includes(raw?.type) ? raw.type : 'link';
    let id = slugify(cleanStr(raw?.id || raw?.label || type, 20)).slice(0, 20) || type;
    while (used.has(id)) id = `${id.slice(0, 17)}-${out.length}`;
    used.add(id);

    let value = cleanStr(raw?.value || '', 500);
    if (type === 'whatsapp') value = value.replace(/[^0-9]/g, '');
    else if (type === 'telegram') value = /^https?:\/\//i.test(value) ? safeHttpUrl(value) : value.replace(/^@/, '').replace(/[^A-Za-z0-9_]/g, '');
    else value = safeHttpUrl(value.replace(/\{message\}|\{ref\}/g, 'X')) ? value : '';
    if (!value) continue;

    out.push({
      id,
      type,
      label: cleanStr(raw?.label || '', 40) || type.charAt(0).toUpperCase() + type.slice(1),
      description: cleanStr(raw?.description || '', 80),
      value,
      enabled: raw?.enabled !== false,
    });
  }
  return out;
}

function sanitizeBanners(input) {
  if (!Array.isArray(input)) return [];
  return input.slice(0, 10).map((b, i) => ({
    id: cleanStr(b?.id || `b${i + 1}`, 24),
    image_url: safeHttpUrl(b?.image_url || ''),
    title: cleanStr(b?.title || '', 120),
    subtitle: cleanStr(b?.subtitle || '', 240),
    link_url: (() => {
      const l = cleanStr(b?.link_url || '', 500);
      if (l.startsWith('#/')) return l; // tautan internal, mis. #/search?promo=1
      return safeHttpUrl(l);
    })(),
    cta_text: cleanStr(b?.cta_text || '', 40),
    enabled: b?.enabled !== false,
  })).filter((b) => b.image_url || b.title);
}

// Daftar platform checkout aktif; fallback ke kolom lama (WhatsApp/Telegram/Discord)
function getCheckoutLinks(settings) {
  const raw = Array.isArray(settings?.checkout_links) ? settings.checkout_links : [];
  const links = raw.filter((l) => l && l.enabled !== false && l.id && l.value);
  if (links.length) return links;

  const legacy = [];
  const wa = cleanStr(settings?.whatsapp_number || '', 30).replace(/[^0-9]/g, '');
  const tg = cleanStr(settings?.telegram_username || '', 80).replace(/^@/, '');
  const dc = safeHttpUrl(settings?.discord_invite_url || '');
  if (wa) legacy.push({ id: 'whatsapp', type: 'whatsapp', label: 'WhatsApp', value: wa });
  if (tg) legacy.push({ id: 'telegram', type: 'telegram', label: 'Telegram', value: tg });
  if (dc) legacy.push({ id: 'discord', type: 'discord', label: 'Discord', value: dc });
  if (!legacy.length) legacy.push({ id: 'whatsapp', type: 'whatsapp', label: 'WhatsApp', value: '6281234567890' });
  return legacy;
}

function buildCheckoutRedirect(link, messageText, refCode) {
  const msg = encodeURIComponent(messageText);
  switch (link.type) {
    case 'whatsapp':
      return `https://wa.me/${link.value}?text=${msg}`;
    case 'telegram':
      if (/^https?:\/\//i.test(link.value)) return link.value;
      return `https://t.me/${link.value}?text=${msg}`;
    case 'discord':
      return link.value;
    default:
      return link.value.replace(/\{message\}/g, msg).replace(/\{ref\}/g, encodeURIComponent(refCode));
  }
}

// ============================================================
// ROUTE HANDLERS: PUBLIC
// ============================================================

async function handlePublicStorefront(supabase, cors) {
  const [settingsRes, categoriesRes, productsRes, imagesRes, reviewSrc, warrantiesRes, faqsRes] =
    await Promise.all([
      supabase.from('store_settings').select('*').eq('id', 1).single(),
      supabase.from('categories').select('*').eq('is_active', true).order('sort_order', { ascending: true }),
      supabase.from('products').select('*').eq('status', 'active').order('created_at', { ascending: false }),
      supabase.from('product_images').select('*').order('sort_order', { ascending: true }),
      loadReviewSources(supabase, 8),
      supabase.from('warranty_settings').select('*').eq('is_active', true),
      supabase.from('faqs').select('id, category, question, answer, sort_order').eq('is_published', true).order('sort_order', { ascending: true }),
    ]);

  if (productsRes.error) return errorResponse('Gagal memuat katalog toko.', 500, cors, productsRes.error.message);

  const enriched = enrichProducts(
    productsRes.data || [],
    imagesRes.data || [],
    reviewSrc.perProduct,
    categoriesRes.data || []
  ).map(publicProduct);

  return jsonResponse(
    {
      settings: settingsRes.data || {},
      categories: categoriesRes.data || [],
      warranties: warrantiesRes.data || [],
      faqs: faqsRes.error ? [] : faqsRes.data || [],
      products: enriched,
      rating_summary: reviewSrc.summary,
      recent_reviews: reviewSrc.recent,
    },
    200,
    cors
  );
}

async function handlePublicProducts(url, supabase, cors) {
  const q = cleanStr(url.searchParams.get('q') || '', 120).toLowerCase();
  const categorySlug = cleanStr(url.searchParams.get('category') || '', 80);
  const priceType = cleanStr(url.searchParams.get('priceType') || 'all', 20);
  const minPrice = url.searchParams.get('minPrice') ? toNum(url.searchParams.get('minPrice'), 0) : null;
  const maxPrice = url.searchParams.get('maxPrice') ? toNum(url.searchParams.get('maxPrice'), 0) : null;
  const sort = cleanStr(url.searchParams.get('sort') || 'popular', 30);

  const [categoriesRes, productsRes, imagesRes, testimonialsRes] = await Promise.all([
    supabase.from('categories').select('*').eq('is_active', true),
    supabase.from('products').select('*').eq('status', 'active'),
    supabase.from('product_images').select('*'),
    supabase.from('testimonials').select('product_id, rating, is_hidden').eq('is_hidden', false),
  ]);

  if (productsRes.error) {
  console.error('PRODUCTS QUERY ERROR:', productsRes.error);
  return errorResponse(
    `Gagal mengambil produk: ${productsRes.error.message}`,
    500,
    cors
  );
}

  let items = enrichProducts(
    productsRes.data || [],
    imagesRes.data || [],
    testimonialsRes.data || [],
    categoriesRes.data || []
  );

  if (q) {
    items = items.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.short_description.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.category_name.toLowerCase().includes(q)
    );
  }

  if (categorySlug && categorySlug !== 'all') {
    items = items.filter((p) => p.category_slug === categorySlug || p.category_id === categorySlug);
  }

  if (priceType === 'free') {
    items = items.filter((p) => p.effective_price === 0);
  } else if (priceType === 'paid') {
    items = items.filter((p) => p.effective_price > 0);
  }

  if (minPrice !== null) {
    items = items.filter((p) => p.effective_price >= minPrice);
  }
  if (maxPrice !== null && maxPrice > 0) {
    items = items.filter((p) => p.effective_price <= maxPrice);
  }

  switch (sort) {
    case 'newest':
      items.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
      break;
    case 'oldest':
      items.sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
      break;
    case 'price_asc':
      items.sort((a, b) => a.effective_price - b.effective_price);
      break;
    case 'price_desc':
      items.sort((a, b) => b.effective_price - a.effective_price);
      break;
    case 'popular':
    default:
      items.sort((a, b) => b.sold_count - a.sold_count || new Date(b.created_at) - new Date(a.created_at));
      break;
  }

  return jsonResponse({ products: items.map(publicProduct), total: items.length }, 200, cors);
}

async function handlePublicProductDetail(slugOrId, supabase, cors) {
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(slugOrId);
  const query = supabase.from('products').select('*').eq('status', 'active');
  const { data: product, error } = isUuid
    ? await query.eq('id', slugOrId).single()
    : await query.eq('slug', slugOrId).single();

  if (error || !product) return errorResponse('Produk tidak ditemukan.', 404, cors);

  const [imagesRes, testimonialsRes, categoriesRes, warrantyRes, relatedRes, orderRatingsRes] = await Promise.all([
    supabase.from('product_images').select('*').eq('product_id', product.id).order('sort_order', { ascending: true }),
    supabase
      .from('testimonials')
      .select('id, product_id, rating, comment, admin_reply, is_verified_purchase, created_at, users(full_name, avatar_url)')
      .eq('product_id', product.id)
      .eq('is_hidden', false)
      .order('created_at', { ascending: false }),
    supabase.from('categories').select('*').eq('is_active', true),
    product.warranty_id
      ? supabase.from('warranty_settings').select('*').eq('id', product.warranty_id).single()
      : supabase.from('warranty_settings').select('*').eq('is_default', true).single(),
    supabase
      .from('products')
      .select('*')
      .eq('status', 'active')
      .eq('category_id', product.category_id)
      .neq('id', product.id)
      .limit(4),
    supabase
      .from('order_ratings')
      .select('id, rating, comment, admin_reply, reviewer_name, created_at')
      .contains('product_ids', [product.id])
      .eq('is_hidden', false)
      .order('created_at', { ascending: false })
      .limit(200),
  ]);
  const orderRatings = orderRatingsRes.error ? [] : orderRatingsRes.data || [];

  const enrichedMain = enrichProducts(
    [product],
    imagesRes.data || [],
    [
      ...(testimonialsRes.data || []).map((t) => ({ ...t, is_hidden: false })),
      ...orderRatings.map((o) => ({ product_id: product.id, rating: o.rating, is_hidden: false })),
    ],
    categoriesRes.data || []
  )[0];

  const relatedIds = (relatedRes.data || []).map((r) => r.id);
  const relatedImgs = relatedIds.length
    ? (await supabase.from('product_images').select('*').in('product_id', relatedIds)).data || []
    : [];
  const relatedEnriched = enrichProducts(relatedRes.data || [], relatedImgs, [], categoriesRes.data || []).map(publicProduct);

  const formattedTestimonials = [
    ...(testimonialsRes.data || []).map((t) => ({
      id: t.id,
      rating: t.rating,
      comment: t.comment,
      admin_reply: t.admin_reply,
      created_at: t.created_at,
      buyer_name: maskName(t.users?.full_name),
      buyer_avatar: t.users?.avatar_url || '',
      verified: !!t.is_verified_purchase,
    })),
    // Ulasan dari pesanan selesai (tanpa akun) — otomatis pembeli terverifikasi
    ...orderRatings.map((o) => ({
      id: o.id,
      rating: o.rating,
      comment: o.comment || '',
      admin_reply: o.admin_reply || '',
      created_at: o.created_at,
      buyer_name: reviewerDisplayName(o.reviewer_name),
      buyer_avatar: '',
      verified: true,
    })),
  ].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));

  return jsonResponse(
    {
      product: {
        ...publicProduct(enrichedMain),
        warranty: warrantyRes.data || null,
      },
      testimonials: formattedTestimonials,
      related_products: relatedEnriched,
    },
    200,
    cors
  );
}

async function handlePublicHelp(supabase, cors) {
  const [articlesRes, settingsRes] = await Promise.all([
    supabase.from('help_articles').select('*').eq('is_published', true).order('sort_order', { ascending: true }),
    supabase
      .from('store_settings')
      .select('*')
      .eq('id', 1)
      .single(),
  ]);

  return jsonResponse(
    {
      articles: articlesRes.data || [],
      store_info: settingsRes.data || {},
    },
    200,
    cors
  );
}

async function handlePublicUpdates(supabase, cors) {
  const { data, error } = await supabase
    .from('product_updates')
    .select('*, products(slug, icon_url)')
    .order('update_date', { ascending: false })
    .order('created_at', { ascending: false });

  if (error) return errorResponse('Gagal memuat pembaruan aplikasi.', 500, cors);
  return jsonResponse({ updates: data || [] }, 200, cors);
}

async function handleValidateVoucher(request, supabase, cors) {
  const body = await request.json().catch(() => null);
  const code = cleanStr(body?.code || '', 64).toUpperCase();
  const items = Array.isArray(body?.items) ? body.items : [];

  if (!code) return errorResponse('Masukkan kode voucher.', 400, cors);
  if (!items.length) return errorResponse('Pilih minimal satu produk terlebih dahulu.', 400, cors);

  const productIds = items.map((i) => i.product_id).filter(Boolean);
  const { data: products } = await supabase
    .from('products')
    .select('*')
    .in('id', productIds)
    .eq('status', 'active');

  const productMap = new Map((products || []).map((p) => [p.id, p]));
  let subtotal = 0;
  for (const item of items) {
    const p = productMap.get(item.product_id);
    if (!p) continue;
    const qty = Math.max(1, Math.min(toNum(item.quantity, 1), p.stock, p.max_qty_per_order || 1));
    const pricing = computeEffectivePrice(p);
    subtotal += pricing.finalPrice * qty;
  }

  const { data: voucher } = await supabase
    .from('vouchers')
    .select('*')
    .ilike('code', code)
    .single();

  const result = evaluateVoucher(voucher, subtotal);
  if (!result.valid) {
    return errorResponse(result.reason, 400, cors);
  }

  return jsonResponse(
    {
      valid: true,
      subtotal,
      voucher_discount: result.discount,
      final_total: Math.max(0, subtotal - result.discount),
      voucher: result.voucher,
    },
    200,
    cors
  );
}

async function handleCheckout(request, supabase, cors, env) {
  if (!(await rateAllow(supabase, request, 'checkout', 12, 600))) return tooManyRequests(cors, 600);
  const body = await request.json().catch(() => null);
  if (!body || !Array.isArray(body.items) || body.items.length === 0) {
    return errorResponse('Keranjang pesanan kosong.', 400, cors);
  }

  const { data: settings } = await supabase.from('store_settings').select('*').eq('id', 1).single();
  const checkoutLinks = getCheckoutLinks(settings);
  const platformId = cleanStr(body.platform || checkoutLinks[0]?.id || 'whatsapp', 20).toLowerCase();
  const chosenLink = checkoutLinks.find((l) => String(l.id).toLowerCase() === platformId);
  if (!chosenLink) {
    return errorResponse('Platform komunikasi tidak valid atau sedang dinonaktifkan.', 400, cors);
  }
  const platform = chosenLink.id;

  const { user, profile } = await getAuthContext(request, supabase, env);
  const buyerName = cleanStr(body.buyer_name || profile?.full_name || 'Pembeli', 120) || 'Pembeli';
  const buyerEmail = cleanStr(body.buyer_email || profile?.email || '', 160);
  const buyerContact = cleanStr(body.buyer_contact || '', 120);
  const notes = cleanStr(body.notes || '', 500);
  const voucherCode = cleanStr(body.voucher_code || '', 64).toUpperCase();

  const productIds = body.items.map((i) => i.product_id).filter(Boolean);
  const { data: products, error: prodErr } = await supabase
    .from('products')
    .select('*')
    .in('id', productIds)
    .eq('status', 'active');

  if (prodErr || !products?.length) {
    return errorResponse('Produk yang dipilih tidak tersedia.', 400, cors);
  }

  const productMap = new Map(products.map((p) => [p.id, p]));
  const normalizedItems = [];
  let originalSubtotal = 0;
  let effectiveSubtotal = 0;
  let productDiscountTotal = 0;

  for (const rawItem of body.items) {
    const p = productMap.get(rawItem.product_id);
    if (!p) {
      return errorResponse('Salah satu produk tidak ditemukan atau nonaktif.', 400, cors);
    }
    if (p.stock <= 0) {
      return errorResponse(`Stok produk "${p.name}" sedang habis.`, 400, cors);
    }
    const reqQty = Math.floor(toNum(rawItem.quantity, 1));
    if (reqQty < 1) {
      return errorResponse(`Kuantitas untuk "${p.name}" minimal 1.`, 400, cors);
    }
    const maxAllowed = p.license_type === 'personal' ? Math.min(p.max_qty_per_order || 1, p.stock) : Math.min(p.max_qty_per_order || 10, p.stock);
    if (reqQty > p.stock) {
      return errorResponse(`Stok "${p.name}" tersisa ${p.stock}.`, 400, cors);
    }
    if (reqQty > maxAllowed) {
      return errorResponse(
        `Maksimal pembelian "${p.name}" adalah ${maxAllowed} per pesanan (lisensi ${p.license_type}).`,
        400,
        cors
      );
    }

    const pricing = computeEffectivePrice(p);
    originalSubtotal += pricing.originalPrice * reqQty;
    effectiveSubtotal += pricing.finalPrice * reqQty;
    productDiscountTotal += pricing.discountAmount * reqQty;

    normalizedItems.push({
      product_id: p.id,
      name: p.name,
      version: p.version,
      license_type: p.license_type,
      quantity: reqQty,
      unit_price: pricing.originalPrice,
      effective_unit_price: pricing.finalPrice,
      line_total: pricing.finalPrice * reqQty,
    });
  }

  let voucherDiscount = 0;
  let appliedVoucherCode = '';
  if (voucherCode) {
    const { data: voucher } = await supabase
      .from('vouchers')
      .select('*')
      .ilike('code', voucherCode)
      .single();
    const evalResult = evaluateVoucher(voucher, effectiveSubtotal);
    if (!evalResult.valid) {
      return errorResponse(evalResult.reason, 400, cors);
    }
    voucherDiscount = evalResult.discount;
    appliedVoucherCode = evalResult.voucher.code;
  }

  const totalAmount = Math.max(0, effectiveSubtotal - voucherDiscount);

  // 1) SIMPAN PESANAN DULU ke database. Kode pesanan acak aman; bila bentrok (UNIQUE) coba kode lain.
  let tx = null;
  let refCode = '';
  let txErr = null;
  for (let attempt = 0; attempt < 6 && !tx; attempt++) {
    refCode = generateOrderCode();
    const res = await supabase
      .from('transactions')
      .insert({
        ref_code: refCode,
        user_id: user ? user.id : null,
        buyer_name: buyerName,
        buyer_email: buyerEmail,
        buyer_contact: buyerContact,
        platform,
        items: normalizedItems,
        subtotal: originalSubtotal,
        discount_total: productDiscountTotal,
        voucher_code: appliedVoucherCode,
        voucher_discount: voucherDiscount,
        total_amount: totalAmount,
        status: 'pending',
        notes,
      })
      .select()
      .single();
    if (res.error) {
      txErr = res.error;
      if (isUniqueViolation(res.error)) continue; // kode kebetulan sama → buat ulang
      break;
    }
    tx = res.data;
  }
  if (!tx) {
    return errorResponse('Gagal mencatat pesanan. Pesanan belum dibuat, silakan coba lagi.', 500, cors, txErr?.message);
  }

  // 2) Token akses invoice (hanya hash yang disimpan) + riwayat status awal.
  const issued = await issueInvoiceToken(supabase, env, tx.id);
  if (issued.error) {
    await supabase.from('transactions').delete().eq('id', tx.id); // batalkan pesanan setengah jadi
    return errorResponse('Gagal membuat invoice. Pesanan belum dibuat, silakan coba lagi.', 500, cors, issued.error.message);
  }
  await supabase.from('order_status_history').insert({
    transaction_id: tx.id,
    from_status: null,
    to_status: 'pending',
    changed_by_email: 'pelanggan (checkout)',
    note: 'Pesanan dibuat',
  });

  // 3) Baru setelah tersimpan: susun pesan & tautan chat.
  const storeName = settings?.store_name || 'NYCO STORE';

  const itemLines = normalizedItems
    .map(
      (it, idx) =>
        `${idx + 1}. ${it.name} (v${it.version})\n   Qty: ${it.quantity} x ${formatRp(it.effective_unit_price)} = ${formatRp(it.line_total)}`
    )
    .join('\n');

  const lines = [
    `Halo Admin ${storeName}, saya ingin memesan:`,
    ``,
    `Kode Pesanan: ${refCode}`,
    `Nama Pembeli: ${buyerName}`,
    buyerContact ? `Kontak: ${buyerContact}` : null,
    ``,
    `Daftar Produk:`,
    itemLines,
    ``,
    `Subtotal: ${formatRp(originalSubtotal)}`,
    productDiscountTotal > 0 ? `Diskon Produk: -${formatRp(productDiscountTotal)}` : null,
    appliedVoucherCode ? `Voucher (${appliedVoucherCode}): -${formatRp(voucherDiscount)}` : null,
    `Total Pembayaran: ${formatRp(totalAmount)}`,
    notes ? `Catatan: ${notes}` : null,
    ``,
    `Mohon informasi pembayaran dan pengiriman produk. Terima kasih.`,
  ].filter((x) => x !== null);

  const messageText = lines.join('\n');
  const redirectUrl = buildCheckoutRedirect(chosenLink, messageText, refCode);

  return noStore(jsonResponse(
    {
      transaction: tx,
      ref_code: refCode,
      order_code: refCode,
      status: 'pending',
      status_label: ORDER_STATUS_LABEL.pending,
      saved: true, // pesanan SUDAH tersimpan di database (bukan sekadar membuka aplikasi chat)
      invoice: { token: issued.token, path: issued.path, expires_at: issued.expires_at },
      platform,
      platform_label: chosenLink.label || platform,
      platform_type: chosenLink.type,
      message_text: messageText,
      redirect_url: redirectUrl,
    },
    201,
    cors
  ));
}

// ============================================================
// INVOICE PELANGGAN (tanpa login — dibuka dengan token rahasia)
// ============================================================

// Nama pengulas yang tampil: pesanan tanpa nama → "Pelanggan NYCO"; selain itu disamarkan "Budi S."
function reviewerDisplayName(name) {
  const n = cleanStr(name || '', 120);
  if (!n || /^pembeli$/i.test(n)) return 'Pelanggan NYCO';
  return maskName(n);
}

// Cari invoice dari token mentah. Token tidak pernah dicari dengan kode pesanan.
async function resolveInvoiceToken(supabase, rawToken) {
  const token = cleanStr(rawToken, 80);
  if (!INVOICE_TOKEN_RE.test(token)) return { fail: 'not_found' };
  const { data: row } = await supabase
    .from('invoice_tokens')
    .select('id, transaction_id, expires_at, revoked_at')
    .eq('token_hash', await sha256Hex(token))
    .maybeSingle();
  if (!row || row.revoked_at) return { fail: 'not_found' };
  if (new Date(row.expires_at).getTime() <= Date.now()) return { fail: 'expired' };
  const { data: tx } = await supabase.from('transactions').select('*').eq('id', row.transaction_id).maybeSingle();
  if (!tx) return { fail: 'not_found' };
  return { tokenRow: row, tx };
}

function invoiceFailResponse(fail, cors) {
  if (fail === 'expired') {
    return errorResponse('Tautan invoice sudah kedaluwarsa. Hubungi admin untuk meminta tautan baru.', 410, cors);
  }
  return errorResponse('Invoice tidak ditemukan atau tautan tidak valid.', 404, cors);
}

// Hanya data yang pantas dilihat pelanggan (tanpa id internal, user_id, email, identitas admin).
function serializeInvoice({ tx, history, rating, settings, expiresAt, downloads = [] }) {
  const items = (Array.isArray(tx.items) ? tx.items : []).map((it) => ({
    name: it.name,
    version: it.version || '',
    license_type: it.license_type || '',
    quantity: Number(it.quantity || 1),
    unit_price: toNum(it.unit_price, 0),
    effective_unit_price: toNum(it.effective_unit_price ?? it.unit_price, 0),
    line_total: toNum(it.line_total, 0),
  }));
  const contactMsg = `Halo Admin ${settings?.store_name || 'NYCO STORE'}, saya ingin menanyakan pesanan ${tx.ref_code}.`;
  return {
    order_code: tx.ref_code,
    status: tx.status,
    status_label: ORDER_STATUS_LABEL[tx.status] || tx.status,
    created_at: tx.created_at,
    completed_at: tx.status === 'completed' ? tx.confirmed_at || tx.status_updated_at || null : null,
    buyer_name: tx.buyer_name || '',
    platform: tx.platform,
    notes: tx.notes || '',
    items,
    subtotal: toNum(tx.subtotal, 0),
    discount_total: toNum(tx.discount_total, 0),
    voucher_code: tx.voucher_code || '',
    voucher_discount: toNum(tx.voucher_discount, 0),
    total_amount: toNum(tx.total_amount, 0),
    timeline: (history || []).map((h) => ({ status: h.to_status, label: ORDER_STATUS_LABEL[h.to_status] || h.to_status, at: h.created_at })),
    rating: rating
      ? { rating: rating.rating, comment: rating.comment || '', admin_reply: rating.admin_reply || '', created_at: rating.created_at }
      : null,
    can_rate: tx.status === 'completed' && !rating,
    contact_links: getCheckoutLinks(settings).map((l) => ({
      id: l.id,
      type: l.type,
      label: l.label || l.type,
      url: buildCheckoutRedirect(l, contactMsg, tx.ref_code),
    })),
    invoice_expires_at: expiresAt,
    // Hanya nomor urut item (bukan ID produk / referensi file). Kosong bila pesanan belum selesai.
    downloads: downloads.map((d) => ({ index: d.index, name: d.name })),
  };
}

async function handleInvoiceView(request, supabase, cors) {
  if ((await rateCount(supabase, request, 'invoice-fail', 20, 600)) >= 20) return tooManyRequests(cors, 600);
  if (!(await rateAllow(supabase, request, 'invoice-view', 90, 60))) return tooManyRequests(cors, 60);

  const body = await request.json().catch(() => null);
  const r = await resolveInvoiceToken(supabase, body?.token);
  if (r.fail) {
    await rateHit(supabase, request, 'invoice-fail');
    return noStore(invoiceFailResponse(r.fail, cors));
  }

  const [historyRes, ratingRes, settingsRes] = await Promise.all([
    supabase.from('order_status_history').select('to_status, created_at').eq('transaction_id', r.tx.id).order('created_at', { ascending: true }),
    supabase.from('order_ratings').select('rating, comment, admin_reply, created_at').eq('transaction_id', r.tx.id).maybeSingle(),
    supabase.from('store_settings').select('*').eq('id', 1).single(),
  ]);
  await supabase.from('invoice_tokens').update({ last_used_at: new Date().toISOString() }).eq('id', r.tokenRow.id);

  return noStore(jsonResponse({
    invoice: serializeInvoice({
      tx: r.tx,
      history: historyRes.data || [],
      rating: ratingRes.data || null,
      settings: settingsRes.data || {},
      expiresAt: r.tokenRow.expires_at,
      downloads: await buildInvoiceDownloads(supabase, r.tx),
    }),
  }, 200, cors));
}

// Item pesanan SELESAI yang punya file untuk diunduh. Pesanan belum selesai / dibatalkan → daftar kosong.
async function buildInvoiceDownloads(supabase, tx) {
  if (tx.status !== 'completed') return [];
  const items = Array.isArray(tx.items) ? tx.items : [];
  const ids = [...new Set(items.map((i) => i.product_id).filter(Boolean))];
  if (!ids.length) return [];
  const { data } = await supabase.from('products').select('id, download_url').in('id', ids);
  const has = new Map((data || []).map((p) => [p.id, !!p.download_url]));
  return items.map((it, index) => ({ index, name: it.name, ok: has.get(it.product_id) === true })).filter((d) => d.ok);
}

// Unduh file lewat tautan invoice (pembeli tanpa akun).
// Kredensial = token rahasia 256-bit (hanya hash-nya di database). Kode pesanan NYCO-XXXXXX TIDAK pernah diterima sebagai kredensial.
// Lapisan: (1) batas gagal per IP, (2) batas permintaan per IP, (3) batas per token+IP, (4) token tak kedaluwarsa & tak dicabut,
// (5) status pesanan completed saat ini juga, (6) item harus bagian dari pesanan itu, (7) signed URL 120 detik, tanpa cache.
async function handleInvoiceDownload(request, supabase, env, cors) {
  if ((await rateCount(supabase, request, 'invoice-fail', 20, 600)) >= 20) return tooManyRequests(cors, 600);
  if (!(await rateAllow(supabase, request, 'invoice-download', 20, 600))) return tooManyRequests(cors, 600);

  const body = await request.json().catch(() => null);
  const r = await resolveInvoiceToken(supabase, body?.token);
  if (r.fail) {
    await rateHit(supabase, request, 'invoice-fail');
    return noStore(invoiceFailResponse(r.fail, cors));
  }
  // Batas per token (+IP): maksimal 10 tautan unduh per jam.
  if (!(await rateAllow(supabase, request, `dl-${(await sha256Hex(body.token)).slice(0, 10)}`, 10, 3600))) return tooManyRequests(cors, 3600);

  const tx = r.tx;
  if (tx.status !== 'completed') {
    return noStore(errorResponse('File tersedia setelah pesanan berstatus selesai (completed).', 403, cors));
  }
  const items = Array.isArray(tx.items) ? tx.items : [];
  const idx = body?.item_index;
  if (typeof idx !== 'number' || !Number.isInteger(idx) || idx < 0 || idx >= items.length || !items[idx]?.product_id) {
    return noStore(errorResponse('Item pesanan tidak valid.', 400, cors));
  }
  const { data: prod } = await supabase.from('products').select('id, download_url').eq('id', items[idx].product_id).maybeSingle();
  if (!prod || !prod.download_url) return noStore(errorResponse('File belum tersedia. Hubungi admin.', 404, cors));

  await supabase.from('invoice_tokens').update({ last_used_at: new Date().toISOString() }).eq('id', r.tokenRow.id);
  if (!isPrivateRef(prod.download_url)) {
    return noStore(jsonResponse({ url: prod.download_url, expires_in: null, external: true }, 200, cors));
  }
  const signed = await createPrivateDownload(supabase, env, prod.download_url);
  if (signed.error) return noStore(errorResponse('File tidak ditemukan di penyimpanan. Hubungi admin.', 404, cors));
  return noStore(jsonResponse({ url: signed.url, expires_in: signed.expires_in, filename: signed.filename }, 200, cors));
}

// Ringkasan banyak invoice sekaligus (halaman "Pesanan Saya" yang menyimpan token di perangkat pelanggan).
async function handleInvoiceBatch(request, supabase, cors) {
  if ((await rateCount(supabase, request, 'invoice-fail', 20, 600)) >= 20) return tooManyRequests(cors, 600);
  if (!(await rateAllow(supabase, request, 'invoice-batch', 30, 60))) return tooManyRequests(cors, 60);

  const body = await request.json().catch(() => null);
  const tokens = Array.isArray(body?.tokens) ? [...new Set(body.tokens.map((t) => cleanStr(t, 80)))].slice(0, 20) : [];
  if (!tokens.length) return errorResponse('Tidak ada invoice untuk dimuat.', 400, cors);

  let anyFailed = false;
  const results = await Promise.all(tokens.map(async (token) => {
    const r = await resolveInvoiceToken(supabase, token);
    if (r.fail) { anyFailed = true; return { token, ok: false, reason: r.fail }; }
    const { data: rating } = await supabase.from('order_ratings').select('rating').eq('transaction_id', r.tx.id).maybeSingle();
    return {
      token,
      ok: true,
      order_code: r.tx.ref_code,
      status: r.tx.status,
      status_label: ORDER_STATUS_LABEL[r.tx.status] || r.tx.status,
      total_amount: toNum(r.tx.total_amount, 0),
      created_at: r.tx.created_at,
      item_names: (Array.isArray(r.tx.items) ? r.tx.items : []).map((i) => i.name),
      rated: !!rating,
      can_rate: r.tx.status === 'completed' && !rating,
    };
  }));
  if (anyFailed) await rateHit(supabase, request, 'invoice-fail');
  return noStore(jsonResponse({ results }, 200, cors));
}

const LINK_RE = /(https?:\/\/|www\.)/i;

async function handleInvoiceRating(request, supabase, cors) {
  if ((await rateCount(supabase, request, 'invoice-fail', 20, 600)) >= 20) return tooManyRequests(cors, 600);
  if (!(await rateAllow(supabase, request, 'rating', 6, 600))) return tooManyRequests(cors, 600);

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') return errorResponse('Permintaan tidak valid.', 400, cors);

  // Honeypot anti-bot: kolom tersembunyi yang tidak pernah diisi manusia.
  if (cleanStr(body.website || body.hp || '', 50)) {
    await rateHit(supabase, request, 'invoice-fail');
    return errorResponse('Permintaan tidak valid.', 400, cors);
  }

  const r = await resolveInvoiceToken(supabase, body.token);
  if (r.fail) {
    await rateHit(supabase, request, 'invoice-fail');
    return noStore(invoiceFailResponse(r.fail, cors));
  }
  const tx = r.tx;

  // Validasi di backend (bukan hanya tampilan): harus completed
  if (tx.status !== 'completed') {
    return errorResponse('Rating hanya bisa diberikan setelah pesanan berstatus selesai (completed).', 409, cors);
  }

  const ratingNum = Number(body.rating);
  if (!Number.isInteger(ratingNum) || ratingNum < 1 || ratingNum > 5) {
    return errorResponse('Rating harus berupa angka bulat 1 sampai 5 bintang.', 400, cors);
  }
  const rawComment = typeof body.comment === 'string' ? body.comment : '';
  const comment = cleanStr(rawComment, 1000);
  if (rawComment.length > 1000) return errorResponse('Ulasan maksimal 1000 karakter.', 400, cors);
  if (comment && LINK_RE.test(comment)) return errorResponse('Ulasan tidak boleh berisi tautan.', 400, cors);

  const { data: existing } = await supabase.from('order_ratings').select('id').eq('transaction_id', tx.id).maybeSingle();
  if (existing) return errorResponse('Pesanan ini sudah diberi rating. Satu pesanan hanya bisa memberi satu rating.', 409, cors);

  const items = Array.isArray(tx.items) ? tx.items : [];
  const productIds = [...new Set(items.map((i) => i.product_id).filter(Boolean))];
  const { data: saved, error } = await supabase
    .from('order_ratings')
    .insert({
      transaction_id: tx.id,
      order_code: tx.ref_code,
      rating: ratingNum,
      comment,
      reviewer_name: cleanStr(tx.buyer_name || '', 120),
      product_ids: productIds,
      product_names: [...new Set(items.map((i) => i.name).filter(Boolean))].join(', ').slice(0, 500),
    })
    .select('rating, comment, admin_reply, created_at')
    .single();
  if (error) {
    if (isUniqueViolation(error)) return errorResponse('Pesanan ini sudah diberi rating. Satu pesanan hanya bisa memberi satu rating.', 409, cors);
    if (error.code === '23514') return errorResponse('Rating hanya bisa diberikan setelah pesanan berstatus selesai (completed).', 409, cors);
    return errorResponse('Gagal menyimpan rating.', 500, cors, error.message);
  }
  return noStore(jsonResponse({ rating: saved, message: 'Terima kasih atas rating Anda!' }, 201, cors));
}

// ---------- Agregasi ulasan toko (ulasan pesanan baru + ulasan akun lama) ----------
async function loadReviewSources(supabase, recentLimit = 8) {
  const [legacyAll, orderAll, legacyRecent, orderRecent] = await Promise.all([
    supabase.from('testimonials').select('product_id, rating').eq('is_hidden', false).limit(5000),
    supabase.from('order_ratings').select('rating, product_ids').eq('is_hidden', false).limit(5000),
    supabase.from('testimonials').select('id, rating, comment, admin_reply, created_at, is_verified_purchase, users(full_name), products(name)').eq('is_hidden', false).order('created_at', { ascending: false }).limit(recentLimit),
    supabase.from('order_ratings').select('id, rating, comment, reviewer_name, product_names, admin_reply, created_at').eq('is_hidden', false).order('created_at', { ascending: false }).limit(recentLimit),
  ]);
  // Bila tabel order_ratings belum ada (migrasi belum dijalankan) → dianggap kosong, toko tetap jalan.
  const legacy = legacyAll.data || [];
  const orders = orderAll.data || [];

  const perProduct = [
    ...legacy.map((t) => ({ product_id: t.product_id, rating: t.rating, is_hidden: false })),
    ...orders.flatMap((o) => (o.product_ids || []).map((pid) => ({ product_id: pid, rating: o.rating, is_hidden: false }))),
  ];

  const all = [...legacy.map((t) => Number(t.rating)), ...orders.map((o) => Number(o.rating))].filter((n) => n >= 1 && n <= 5);
  const distribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const n of all) distribution[n] += 1;
  const summary = {
    average: all.length ? Number((all.reduce((a, b) => a + b, 0) / all.length).toFixed(1)) : null,
    count: all.length,
    distribution,
  };

  const recent = [
    ...(legacyRecent.data || []).map((t) => ({
      id: t.id, rating: t.rating, comment: t.comment || '', admin_reply: t.admin_reply || '', created_at: t.created_at,
      reviewer_name: maskName(t.users?.full_name), product_names: t.products?.name || '', verified: !!t.is_verified_purchase,
    })),
    ...(orderRecent.data || []).map((o) => ({
      id: o.id, rating: o.rating, comment: o.comment || '', admin_reply: o.admin_reply || '', created_at: o.created_at,
      reviewer_name: reviewerDisplayName(o.reviewer_name), product_names: o.product_names || '', verified: true,
    })),
  ].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))).slice(0, recentLimit);

  return { perProduct, summary, recent };
}

// ============================================================
// ROUTE HANDLERS: CUSTOMER AUTHENTICATED
// ============================================================

async function handleCustomerOrders(user, supabase, cors) {
  const { data, error } = await supabase
    .from('transactions')
    .select('*')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false });

  if (error) return errorResponse('Gagal memuat pesanan Anda.', 500, cors);
  return jsonResponse({ orders: data || [] }, 200, cors);
}

async function handleCustomerLibrary(user, supabase, cors) {
  const { data: confirmedTxs, error } = await supabase
    .from('transactions')
    .select('id, ref_code, items, confirmed_at, created_at')
    .eq('user_id', user.id)
    .eq('status', 'completed')
    .order('confirmed_at', { ascending: false });

  if (error) return errorResponse('Gagal memuat library.', 500, cors);

  const productIds = [];
  for (const tx of confirmedTxs || []) {
    for (const item of tx.items || []) {
      if (item.product_id) productIds.push(item.product_id);
    }
  }

  const uniqueIds = [...new Set(productIds)];
  let productMap = new Map();
  if (uniqueIds.length) {
    const { data: prods } = await supabase
      .from('products')
      .select('id, name, slug, version, file_size, icon_url, download_url, usage_guide')
      .in('id', uniqueIds);
    productMap = new Map((prods || []).map((p) => [p.id, p]));
  }

  const library = [];
  for (const tx of confirmedTxs || []) {
    for (const item of tx.items || []) {
      const p = productMap.get(item.product_id);
      library.push({
        transaction_id: tx.id,
        ref_code: tx.ref_code,
        purchased_at: tx.confirmed_at || tx.created_at,
        product_id: item.product_id,
        product_name: p?.name || item.name,
        slug: p?.slug || '',
        version: p?.version || item.version || '-',
        file_size: p?.file_size || '-',
        icon_url: p?.icon_url || '',
        // File privat TIDAK pernah dikirim sebagai tautan tetap: pembeli meminta signed URL lewat /api/customer/download/:productId
        download_url: isPrivateRef(p?.download_url) ? '' : p?.download_url || '',
        private_download: isPrivateRef(p?.download_url),
        usage_guide: p?.usage_guide || '',
      });
    }
  }

  return jsonResponse({ library }, 200, cors);
}

// Pembeli meminta tautan unduh sementara. Syarat: login + punya pesanan berstatus completed yang memuat produk ini.
async function handleCustomerDownload(productId, request, user, supabase, env, cors) {
  if (!UUID_RE.test(productId)) return errorResponse('ID produk tidak valid.', 400, cors);
  if (!(await rateAllow(supabase, request, 'download', 30, 600))) return tooManyRequests(cors, 600);

  const { data: txs, error } = await supabase.from('transactions').select('id, items').eq('user_id', user.id).eq('status', 'completed');
  if (error) return errorResponse('Gagal memeriksa akses unduhan.', 500, cors);
  const owns = (txs || []).some((tx) => (Array.isArray(tx.items) ? tx.items : []).some((i) => i.product_id === productId));
  if (!owns) return noStore(errorResponse('Anda belum memiliki akses ke file ini. File tersedia setelah pesanan berstatus selesai.', 403, cors));

  const { data: prod } = await supabase.from('products').select('id, name, download_url').eq('id', productId).maybeSingle();
  if (!prod || !prod.download_url) return noStore(errorResponse('File belum tersedia. Hubungi admin.', 404, cors));
  if (!isPrivateRef(prod.download_url)) {
    // Produk lama dengan tautan eksternal: perilaku lama dipertahankan (tautan hanya dikirim ke pembeli yang sah).
    return noStore(jsonResponse({ url: prod.download_url, expires_in: null, external: true }, 200, cors));
  }
  const signed = await createPrivateDownload(supabase, env, prod.download_url);
  if (signed.error) return noStore(errorResponse('File tidak ditemukan di penyimpanan. Hubungi admin.', 404, cors));
  return noStore(jsonResponse({ url: signed.url, expires_in: signed.expires_in, filename: signed.filename }, 200, cors));
}

// ============================================================
// AUTH (login / daftar / refresh lewat Worker — frontend tidak butuh kunci Supabase)
// ============================================================

function publicSession(session) {
  if (!session) return null;
  return {
    access_token: session.access_token,
    refresh_token: session.refresh_token,
    expires_at: session.expires_at || Math.floor(Date.now() / 1000) + (session.expires_in || 3600),
  };
}

async function profileFromToken(accessToken, supabase, env) {
  const req = new Request('https://internal/', { headers: { Authorization: `Bearer ${accessToken}` } });
  const ctx = await getAuthContext(req, supabase, env);
  return ctx.profile;
}

async function handleAuthLogin(request, env, supabase, cors) {
  const body = await request.json().catch(() => null);
  const email = cleanStr(body?.email || '', 160).toLowerCase();
  const password = String(body?.password || '');
  if (!email || !password) return errorResponse('Email dan password wajib diisi.', 400, cors);

  const { data, error } = await getSupabaseAuth(env).auth.signInWithPassword({ email, password });
  if (error || !data?.session) {
    const msg = /confirm/i.test(error?.message || '')
      ? 'Email belum dikonfirmasi. Cek kotak masuk Anda.'
      : 'Email atau password salah.';
    return errorResponse(msg, 401, cors);
  }
  const profile = await profileFromToken(data.session.access_token, supabase, env);
  return jsonResponse({ session: publicSession(data.session), user: profile }, 200, cors);
}

async function handleAuthRegister(request, env, supabase, cors) {
  const body = await request.json().catch(() => null);
  const email = cleanStr(body?.email || '', 160).toLowerCase();
  const password = String(body?.password || '');
  const fullName = cleanStr(body?.full_name || '', 120);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return errorResponse('Format email tidak valid.', 400, cors);
  if (password.length < 6) return errorResponse('Password minimal 6 karakter.', 400, cors);
  if (isAdminEmail(env, email)) {
    return errorResponse('Email ini dicadangkan untuk administrator. Gunakan email lain.', 403, cors);
  }

  const auth = getSupabaseAuth(env);
  const { data, error } = await auth.auth.signUp({ email, password, options: { data: { full_name: fullName } } });
  if (error) {
    const msg = /registered|exists/i.test(error.message || '') ? 'Email sudah terdaftar. Silakan masuk.' : 'Gagal mendaftar. Coba lagi.';
    return errorResponse(msg, 400, cors, error.message);
  }
  if (data?.user) {
    await supabase.from('users').upsert({ id: data.user.id, email, full_name: fullName, avatar_url: '' }, { onConflict: 'id' });
  }
  if (!data?.session) {
    return jsonResponse({ session: null, user: null, needs_confirmation: true }, 201, cors);
  }
  const profile = await profileFromToken(data.session.access_token, supabase, env);
  return jsonResponse({ session: publicSession(data.session), user: profile }, 201, cors);
}

async function handleAuthRefresh(request, env, supabase, cors) {
  const body = await request.json().catch(() => null);
  const refreshToken = String(body?.refresh_token || '');
  if (!refreshToken) return errorResponse('Sesi tidak valid.', 401, cors);
  const { data, error } = await getSupabaseAuth(env).auth.refreshSession({ refresh_token: refreshToken });
  if (error || !data?.session) return errorResponse('Sesi berakhir. Silakan masuk lagi.', 401, cors);
  const profile = await profileFromToken(data.session.access_token, supabase, env);
  return jsonResponse({ session: publicSession(data.session), user: profile }, 200, cors);
}

// ============================================================
// ROUTE HANDLERS: ADMIN ONLY
// ============================================================

async function handleAdminOverview(url, supabase, cors) {
  const period = cleanStr(url.searchParams.get('period') || 'daily', 20);

  const [productsRes, salesRes, pendingTxRes, recentTxRes, reviewsRes, orderRatingsRes, processingTxRes] = await Promise.all([
    supabase.from('products').select('id, name, status, stock, sold_count, price, discount_active, icon_url'),
    supabase.from('sales_records').select('*').order('recorded_at', { ascending: true }),
    supabase.from('transactions').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
    supabase.from('transactions').select('id, ref_code, buyer_name, total_amount, status, platform, created_at').order('created_at', { ascending: false }).limit(6),
    supabase.from('testimonials').select('rating, is_hidden'),
    supabase.from('order_ratings').select('rating, is_hidden'),
    supabase.from('transactions').select('id', { count: 'exact', head: true }).eq('status', 'processing'),
  ]);
  const reviews = [...(reviewsRes.data || []), ...(orderRatingsRes.data || [])];
  const visibleReviews = reviews.filter((r) => !r.is_hidden);

  const products = productsRes.data || [];
  const sales = salesRes.data || [];

  const totalProducts = products.length;
  const activeProducts = products.filter((p) => p.status === 'active').length;
  const totalStock = products.reduce((sum, p) => sum + Number(p.stock || 0), 0);
  const totalSold = sales.reduce((sum, s) => sum + Number(s.quantity || 0), 0);
  const totalRevenue = sales.reduce((sum, s) => sum + Number(s.total_price || 0), 0);

  const popularProducts = [...products]
    .sort((a, b) => b.sold_count - a.sold_count)
    .slice(0, 5);
  const outOfStockProducts = products.filter((p) => p.stock === 0);
  const lowStockProducts = products.filter((p) => p.stock > 0 && p.stock <= 5);

  // Build sales chart strictly from confirmed sales_records
  const bucketMap = new Map();
  for (const rec of sales) {
    const d = new Date(rec.recorded_at);
    let key = d.toISOString().slice(0, 10); // daily
    if (period === 'weekly') {
      const temp = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
      const dayNum = temp.getUTCDay() || 7;
      temp.setUTCDate(temp.getUTCDate() + 4 - dayNum);
      const yearStart = new Date(Date.UTC(temp.getUTCFullYear(), 0, 1));
      const weekNo = Math.ceil(((temp - yearStart) / 86400000 + 1) / 7);
      key = `${temp.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
    } else if (period === 'monthly') {
      key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    }

    const prev = bucketMap.get(key) || { label: key, revenue: 0, units: 0 };
    prev.revenue += Number(rec.total_price || 0);
    prev.units += Number(rec.quantity || 0);
    bucketMap.set(key, prev);
  }

  return jsonResponse(
    {
      stats: {
        total_products: totalProducts,
        active_products: activeProducts,
        total_stock: totalStock,
        total_sold: totalSold,
        total_revenue: totalRevenue,
        pending_orders: pendingTxRes.count || 0,
        processing_orders: processingTxRes.count || 0,
        reviews_total: reviews.length,
        rating_average: visibleReviews.length
          ? Number((visibleReviews.reduce((a, r) => a + Number(r.rating || 0), 0) / visibleReviews.length).toFixed(1))
          : null,
      },
      recent_orders: recentTxRes.data || [],
      popular_products: popularProducts,
      out_of_stock_products: outOfStockProducts,
      low_stock_products: lowStockProducts,
      chart: Array.from(bucketMap.values()),
    },
    200,
    cors
  );
}

// Efek samping saat pesanan MASUK ke completed: stok berkurang, terjual bertambah, penjualan & voucher tercatat.
async function applyCompletedEffects(supabase, tx, adminUser) {
  const items = Array.isArray(tx.items) ? tx.items : [];
  for (const item of items) {
    if (!item.product_id) continue;
    const { data: prod } = await supabase.from('products').select('id, name, stock, sold_count').eq('id', item.product_id).maybeSingle();
    if (!prod) continue;
    const qty = Math.max(1, Number(item.quantity || 1));
    await supabase.from('products').update({
      stock: Math.max(0, Number(prod.stock || 0) - qty),
      sold_count: Number(prod.sold_count || 0) + qty,
    }).eq('id', prod.id);
    await supabase.from('sales_records').insert({
      transaction_id: tx.id,
      product_id: prod.id,
      product_name: prod.name,
      quantity: qty,
      unit_price: toNum(item.effective_unit_price ?? item.unit_price, 0),
      total_price: toNum(item.line_total, 0),
      recorded_at: new Date().toISOString(),
      created_by: adminUser.id,
    });
  }
  if (tx.voucher_code) {
    const { data: v } = await supabase.from('vouchers').select('id, used_count').ilike('code', tx.voucher_code).maybeSingle();
    if (v) await supabase.from('vouchers').update({ used_count: (v.used_count || 0) + 1 }).eq('id', v.id);
  }
}

// Kebalikannya: saat pesanan KELUAR dari completed, stok/terjual/voucher dikembalikan & catatan penjualan dihapus.
// (Simetris dengan applyCompletedEffects agar bolak-balik status tidak membuat stok/penjualan ganda.)
async function revertCompletedEffects(supabase, tx) {
  const items = Array.isArray(tx.items) ? tx.items : [];
  for (const item of items) {
    if (!item.product_id) continue;
    const { data: prod } = await supabase.from('products').select('id, stock, sold_count').eq('id', item.product_id).maybeSingle();
    if (!prod) continue;
    const qty = Math.max(1, Number(item.quantity || 1));
    await supabase.from('products').update({
      stock: Number(prod.stock || 0) + qty,
      sold_count: Math.max(0, Number(prod.sold_count || 0) - qty),
    }).eq('id', prod.id);
  }
  await supabase.from('sales_records').delete().eq('transaction_id', tx.id);
  if (tx.voucher_code) {
    const { data: v } = await supabase.from('vouchers').select('id, used_count').ilike('code', tx.voucher_code).maybeSingle();
    if (v) await supabase.from('vouchers').update({ used_count: Math.max(0, (v.used_count || 0) - 1) }).eq('id', v.id);
  }
}

async function handleAdminTransactionStatus(id, request, adminUser, supabase, cors) {
  if (!UUID_RE.test(id)) return errorResponse('ID pesanan tidak valid.', 400, cors);
  const body = await request.json().catch(() => null);
  let newStatus = cleanStr(body?.status || '', 20).toLowerCase();
  newStatus = LEGACY_STATUS_ALIAS[newStatus] || newStatus;
  if (!ORDER_STATUSES.includes(newStatus)) {
    return errorResponse('Status pesanan tidak valid. Gunakan: pending, processing, completed, atau cancelled.', 400, cors);
  }

  const { data: tx, error } = await supabase.from('transactions').select('*').eq('id', id).maybeSingle();
  if (error || !tx) return errorResponse('Pesanan tidak ditemukan.', 404, cors);
  const prevStatus = tx.status;
  if (prevStatus === newStatus) return jsonResponse({ transaction: tx, unchanged: true }, 200, cors);

  const now = new Date().toISOString();
  const note = cleanStr(body?.note || '', 300);
  const patch = {
    status: newStatus,
    status_updated_at: now,
    status_updated_by: adminUser.id,
    status_updated_by_email: adminUser.email || '',
  };
  if (newStatus === 'completed') patch.confirmed_at = now;
  if (body?.notes !== undefined) patch.notes = cleanStr(body.notes, 500);

  // Klaim perubahan secara atomik: hanya berhasil bila status di database masih sama dengan yang dibaca tadi.
  // Dua admin yang menekan tombol bersamaan tidak akan menggandakan efek stok/penjualan.
  const { data: updated, error: updErr } = await supabase
    .from('transactions')
    .update(patch)
    .eq('id', id)
    .eq('status', prevStatus)
    .select()
    .maybeSingle();
  if (updErr) return errorResponse('Gagal memperbarui status pesanan.', 500, cors, updErr.message);
  if (!updated) return errorResponse('Status pesanan baru saja berubah oleh admin lain. Muat ulang lalu coba lagi.', 409, cors);

  try {
    if (newStatus === 'completed') await applyCompletedEffects(supabase, tx, adminUser);
    else if (prevStatus === 'completed') await revertCompletedEffects(supabase, tx);
  } catch (e) {
    // Kembalikan status agar data tidak setengah jadi
    await supabase.from('transactions').update({ status: prevStatus, confirmed_at: tx.confirmed_at ?? null }).eq('id', id);
    return errorResponse('Gagal menerapkan perubahan stok/penjualan. Status dikembalikan.', 500, cors, e?.message);
  }

  await supabase.from('order_status_history').insert({
    transaction_id: id,
    from_status: prevStatus,
    to_status: newStatus,
    changed_by: adminUser.id,
    changed_by_email: adminUser.email || '',
    note,
  });

  return jsonResponse({ transaction: updated }, 200, cors);
}

async function handleAdminTransactionList(url, supabase, cors) {
  const status = cleanStr(url.searchParams.get('status') || '', 20).toLowerCase();
  const q = cleanStr(url.searchParams.get('q') || '', 80).toLowerCase();
  let query = supabase.from('transactions').select('*').order('created_at', { ascending: false }).limit(1000);
  if (status && status !== 'all') {
    if (!ORDER_STATUSES.includes(status)) return errorResponse('Filter status tidak valid.', 400, cors);
    query = query.eq('status', status);
  }
  const { data, error } = await query;
  if (error) return errorResponse('Gagal memuat pesanan.', 500, cors, error.message);
  let rows = data || [];
  if (q) {
    rows = rows.filter((o) => `${o.ref_code} ${o.buyer_name} ${o.buyer_email} ${o.buyer_contact}`.toLowerCase().includes(q));
  }
  const { data: ratings } = await supabase.from('order_ratings').select('transaction_id, rating');
  const rMap = new Map((ratings || []).map((r) => [r.transaction_id, r.rating]));
  return jsonResponse({ transactions: rows.map((o) => ({ ...o, rating: rMap.get(o.id) ?? null })) }, 200, cors);
}

async function handleAdminTransactionDetail(id, supabase, cors) {
  if (!UUID_RE.test(id)) return errorResponse('ID pesanan tidak valid.', 400, cors);
  const { data: tx } = await supabase.from('transactions').select('*').eq('id', id).maybeSingle();
  if (!tx) return errorResponse('Pesanan tidak ditemukan.', 404, cors);
  const [historyRes, ratingRes, tokensRes] = await Promise.all([
    supabase.from('order_status_history').select('*').eq('transaction_id', id).order('created_at', { ascending: true }),
    supabase.from('order_ratings').select('*').eq('transaction_id', id).maybeSingle(),
    supabase.from('invoice_tokens').select('expires_at, revoked_at, last_used_at, created_at').eq('transaction_id', id).order('created_at', { ascending: false }),
  ]);
  const active = (tokensRes.data || []).find((t) => !t.revoked_at && new Date(t.expires_at) > new Date());
  return jsonResponse({
    transaction: tx,
    history: historyRes.data || [],
    rating: ratingRes.data || null,
    invoice: { has_active_link: !!active, expires_at: active?.expires_at || null, last_used_at: active?.last_used_at || null },
  }, 200, cors);
}

// Admin membuat tautan invoice baru (token lama dicabut). Token asli hanya tampil sekali.
async function handleAdminInvoiceLink(id, supabase, env, cors) {
  if (!UUID_RE.test(id)) return errorResponse('ID pesanan tidak valid.', 400, cors);
  const { data: tx } = await supabase.from('transactions').select('id, ref_code').eq('id', id).maybeSingle();
  if (!tx) return errorResponse('Pesanan tidak ditemukan.', 404, cors);
  const issued = await issueInvoiceToken(supabase, env, tx.id);
  if (issued.error) return errorResponse('Gagal membuat tautan invoice.', 500, cors, issued.error.message);
  // Cabut token lama SETELAH yang baru berhasil dibuat
  await supabase.from('invoice_tokens').update({ revoked_at: new Date().toISOString() })
    .eq('transaction_id', tx.id).is('revoked_at', null).neq('token_hash', await sha256Hex(issued.token));
  return noStore(jsonResponse({ order_code: tx.ref_code, token: issued.token, path: issued.path, expires_at: issued.expires_at }, 201, cors));
}

// Ulasan gabungan untuk menu Ulasan admin
async function handleAdminReviews(supabase, cors) {
  const [orderRes, legacyRes] = await Promise.all([
    supabase.from('order_ratings').select('*').order('created_at', { ascending: false }),
    supabase.from('testimonials').select('*, products(name), users(full_name, email)').order('created_at', { ascending: false }),
  ]);
  const reviews = [
    ...(orderRes.data || []).map((o) => ({
      id: o.id, kind: 'order', rating: o.rating, comment: o.comment || '', admin_reply: o.admin_reply || '',
      is_hidden: !!o.is_hidden, created_at: o.created_at, reviewer_name: o.reviewer_name || 'Pelanggan NYCO',
      product_names: o.product_names || '', order_code: o.order_code || '', verified: true,
    })),
    ...(legacyRes.data || []).map((t) => ({
      id: t.id, kind: 'legacy', rating: t.rating, comment: t.comment || '', admin_reply: t.admin_reply || '',
      is_hidden: !!t.is_hidden, created_at: t.created_at, reviewer_name: t.users?.full_name || t.users?.email || 'Pengguna',
      product_names: t.products?.name || '', order_code: '', verified: !!t.is_verified_purchase,
    })),
  ].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  return jsonResponse({ reviews }, 200, cors);
}

// Unggah GAMBAR → bucket publik "Nyco assets". Respons {url, key} tetap sama dengan versi R2 (frontend tidak berubah).
async function handleAdminUpload(request, env, supabase, cors) {
  if (bodyTooLarge(request, MAX_IMAGE_BYTES)) return errorResponse('Ukuran gambar maksimal 5 MB.', 413, cors);
  const formData = await request.formData().catch(() => null);
  if (!formData) return errorResponse('Payload upload tidak valid.', 400, cors);

  const file = formData.get('file');
  const folder = cleanStr(formData.get('folder') || 'products', 40).toLowerCase();
  if (!file || typeof file === 'string') return errorResponse('File tidak ditemukan.', 400, cors);
  if (!IMAGE_FOLDERS.includes(folder)) return errorResponse(`Folder tidak valid. Gunakan: ${IMAGE_FOLDERS.join(', ')}.`, 400, cors);

  const spec = IMAGE_TYPES[file.type];
  if (!spec) return errorResponse('Format gambar harus JPG, PNG, WEBP, atau GIF.', 400, cors);
  if (!file.size) return errorResponse('File kosong.', 400, cors);
  if (file.size > MAX_IMAGE_BYTES) return errorResponse('Ukuran gambar maksimal 5 MB.', 413, cors);
  // Isi file harus benar-benar gambar sesuai tipenya (bukan hanya label dari browser).
  if (!MAGIC[spec.magic](await headBytes(file))) return errorResponse('Isi file tidak cocok dengan format gambar yang dipilih.', 400, cors);

  const key = `${folder}/${Date.now()}-${randomHex(12)}.${spec.ext}`;
  const { error } = await supabase.storage.from(assetsBucket(env)).upload(key, await file.arrayBuffer(), {
    contentType: file.type,
    cacheControl: '31536000',
    upsert: false,
  });
  if (error) return errorResponse('Gagal menyimpan gambar ke Supabase Storage.', 502, cors, error.message);

  return jsonResponse({ url: publicStorageUrl(env, assetsBucket(env), key), key, bucket: assetsBucket(env), path: key }, 201, cors);
}

// Unggah APK / file digital → bucket PRIVAT "nyco file". Mengembalikan referensi "nycofile:<path>" untuk kolom download_url.
async function handleAdminUploadFile(request, env, supabase, cors) {
  const maxBytes = maxPrivateBytes(env);
  if (bodyTooLarge(request, maxBytes)) return errorResponse(`Ukuran file maksimal ${formatBytes(maxBytes)}.`, 413, cors);
  const formData = await request.formData().catch(() => null);
  if (!formData) return errorResponse('Payload upload tidak valid.', 400, cors);

  const file = formData.get('file');
  if (!file || typeof file === 'string') return errorResponse('File tidak ditemukan.', 400, cors);

  const ext = fileExtension(file.name);
  const spec = PRIVATE_FILE_TYPES[ext];
  if (!spec) return errorResponse(`Tipe file tidak diizinkan. Gunakan: ${Object.keys(PRIVATE_FILE_TYPES).join(', ')}.`, 400, cors);
  if (!spec.mimes.includes(String(file.type || '').toLowerCase())) return errorResponse('Tipe MIME file tidak sesuai dengan ekstensinya.', 400, cors);
  if (!file.size) return errorResponse('File kosong.', 400, cors);
  if (file.size > maxBytes) return errorResponse(`Ukuran file maksimal ${formatBytes(maxBytes)}.`, 413, cors);
  if (!MAGIC[spec.magic](await headBytes(file))) return errorResponse(`Isi file bukan ${ext.toUpperCase()} yang valid.`, 400, cors);

  const path = `files/${randomHex(16)}-${sanitizeFileStem(file.name)}.${ext}`;
  if (!validObjectPath(path)) return errorResponse('Nama file tidak valid.', 400, cors);
  const { error } = await supabase.storage.from(filesBucket(env)).upload(path, await file.arrayBuffer(), {
    contentType: spec.contentType,
    cacheControl: '3600',
    upsert: false,
  });
  if (error) return errorResponse('Gagal menyimpan file ke Supabase Storage.', 502, cors, error.message);

  return jsonResponse({
    ref: `${PRIVATE_REF_PREFIX}${path}`,
    path,
    bucket: filesBucket(env),
    filename: downloadNameFromPath(path),
    size: file.size,
    size_label: formatBytes(file.size),
  }, 201, cors);
}

// Hapus satu file yang diunggah. Menolak bila file masih dipakai produk / pengaturan toko.
async function handleAdminDeleteFile(request, env, supabase, cors) {
  const body = await request.json().catch(() => null);
  let kind = null;
  let path = null;
  if (body?.ref) { path = parsePrivateRef(cleanStr(body.ref, 400)); kind = 'private'; }
  else if (body?.url) { path = parseAssetsUrl(env, cleanStr(body.url, 600)); kind = 'assets'; }
  if (!kind || !path) return errorResponse('Berikan "url" gambar atau "ref" file privat NYCO yang valid.', 400, cors);

  const refs = await findFileReferences(supabase, env, kind, path);
  if (refs.length) return errorResponse('File masih dipakai atau tidak bisa diverifikasi. Lepaskan dari produk/pengaturan lebih dulu.', 409, cors, refs.join(', '));

  const bucket = kind === 'private' ? filesBucket(env) : assetsBucket(env);
  const { data, error } = await supabase.storage.from(bucket).remove([path]);
  if (error) return errorResponse('Gagal menghapus file dari Supabase Storage.', 502, cors, error.message);
  if (!data || data.length === 0) return errorResponse('File tidak ditemukan di penyimpanan.', 404, cors);
  return jsonResponse({ deleted: true, bucket, path }, 200, cors);
}

// Admin membuat signed URL sementara untuk memeriksa / mengunduh file privat sebuah produk.
async function handleAdminProductDownloadLink(id, supabase, env, cors) {
  if (!UUID_RE.test(id)) return errorResponse('ID produk tidak valid.', 400, cors);
  const { data: prod } = await supabase.from('products').select('id, download_url').eq('id', id).maybeSingle();
  if (!prod) return errorResponse('Produk tidak ditemukan.', 404, cors);
  if (!isPrivateRef(prod.download_url)) return errorResponse('Produk ini tidak memakai file privat Supabase Storage.', 404, cors);
  const signed = await createPrivateDownload(supabase, env, prod.download_url);
  if (signed.error) return errorResponse('File tidak ditemukan di penyimpanan.', 404, cors);
  return noStore(jsonResponse({ url: signed.url, expires_in: signed.expires_in, filename: signed.filename }, 200, cors));
}

async function handleAdminBackup(supabase, cors) {
  const [categoriesRes, warrantiesRes, productsRes, imagesRes] = await Promise.all([
    supabase.from('categories').select('*').order('sort_order', { ascending: true }),
    supabase.from('warranty_settings').select('*'),
    supabase.from('products').select('*').order('created_at', { ascending: true }),
    supabase.from('product_images').select('*').order('sort_order', { ascending: true }),
  ]);

  return jsonResponse(
    {
      schema_version: '1.0',
      exported_at: new Date().toISOString(),
      store: 'NYCO STORE',
      data: {
        categories: categoriesRes.data || [],
        warranties: warrantiesRes.data || [],
        products: productsRes.data || [],
        product_images: imagesRes.data || [],
      },
    },
    200,
    cors
  );
}

async function handleAdminImport(request, supabase, cors) {
  const body = await request.json().catch(() => null);
  if (!body || !body.backup || !body.backup.data) {
    return errorResponse('Format file backup JSON tidak valid.', 400, cors);
  }

  const mode = body.mode === 'replace' ? 'replace' : 'merge';
  if (mode === 'replace' && body.confirmReplace !== true) {
    return errorResponse('Konfirmasi eksplisit diperlukan sebelum menimpa data lama.', 400, cors);
  }

  const { categories = [], warranties = [], products = [], product_images = [] } = body.backup.data;
  if (!Array.isArray(products)) {
    return errorResponse('Data produk dalam file backup tidak valid.', 400, cors);
  }

  for (const p of products) {
    if (!p.name || p.price === undefined || p.stock === undefined) {
      return errorResponse('Setiap produk pada backup wajib memiliki name, price, dan stock.', 400, cors);
    }
  }

  if (mode === 'replace') {
    await supabase.from('product_images').delete().neq('id', '00000000-0000-0000-0000-000000000000');
    await supabase.from('products').delete().neq('id', '00000000-0000-0000-0000-000000000000');
  }

  if (Array.isArray(categories) && categories.length) {
    await supabase.from('categories').upsert(categories, { onConflict: 'slug' });
  }
  if (Array.isArray(warranties) && warranties.length) {
    await supabase.from('warranty_settings').upsert(warranties, { onConflict: 'id' });
  }
  if (products.length) {
    const { error: prodErr } = await supabase.from('products').upsert(products, { onConflict: 'slug' });
    if (prodErr) return errorResponse('Gagal mengimpor produk.', 500, cors, prodErr.message);
  }
  if (Array.isArray(product_images) && product_images.length) {
    await supabase.from('product_images').upsert(product_images, { onConflict: 'id' });
  }

  return jsonResponse({ imported_products: products.length, mode }, 200, cors);
}

// ============================================================
// MAIN ROUTER
// ============================================================

export default {
  async fetch(request, env) {
    const cors = getCorsHeaders(request, env);
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';
    const method = request.method.toUpperCase();

    // ---------- URL GAMBAR LAMA (/media/...) ----------
    // Data lama menyimpan gambar sebagai "/media/<key>" (era R2). Kini dialihkan ke URL publik Supabase Storage
    // dengan key yang sama (objek harus sudah disalin ke bucket "Nyco assets"). Tidak ada akses R2 lagi.
    if (path.startsWith('/media/') && (method === 'GET' || method === 'HEAD')) {
      let key = '';
      try { key = decodeURIComponent(path.slice('/media/'.length)); } catch { key = ''; }
      if (!validObjectPath(key) || !isFilled(env.SUPABASE_URL)) return new Response('Not found', { status: 404 });
      return new Response(null, {
        status: 302,
        headers: { Location: publicStorageUrl(env, assetsBucket(env), key), 'Cache-Control': 'public, max-age=3600', 'X-Content-Type-Options': 'nosniff' },
      });
    }

    // ---------- HALAMAN WEBSITE (aset statis + SPA, mis. /admin, /product/xxx) ----------
    if (!path.startsWith('/api/')) {
      if (!env.ASSETS) return new Response('NYCO STORE API aktif. Frontend belum dihubungkan (binding ASSETS).', { status: 200 });
      let res = await env.ASSETS.fetch(request);
      const looksLikeFile = /\.[a-z0-9]{2,6}$/i.test(path);
      if (res.status === 404 && !looksLikeFile && (method === 'GET' || method === 'HEAD')) {
        // Minta '/' (bukan '/index.html') agar Cloudflare tidak membalas redirect 307.
        res = await env.ASSETS.fetch(new Request(new URL('/', url), request));
      }
      return res;
    }

    if (path === '/api/health') {
      const config = configStatus(env);
      const missing = REQUIRED_CONFIG.filter((k) => !config[k]);
      const out = { ok: missing.length === 0, service: 'nyco-store-api', admins_configured: getAdminEmails(env).length, config, missing, timestamp: new Date().toISOString() };
      // /api/health?deep=1 → cek koneksi Supabase & apakah migrasi v4 sudah dijalankan (hanya status ya/tidak)
      if (url.searchParams.get('deep') === '1' && missingCritical(env).length === 0) {
        const sb = getSupabaseAdmin(env);
        const tables = ['store_settings', 'transactions', 'order_status_history', 'invoice_tokens', 'order_ratings', 'rate_limit_events'];
        const checks = await Promise.all(tables.map(async (t) => {
          try { const { error } = await sb.from(t).select('*', { count: 'exact', head: true }).limit(1); return [t, !error]; } catch { return [t, false]; }
        }));
        out.database = { tables: Object.fromEntries(checks), schema_v4_ready: checks.every(([, ok]) => ok) };
        out.ok = out.ok && out.database.schema_v4_ready;
        out.storage = await checkStorageBuckets(sb, env);
        out.ok = out.ok && out.storage.ok;
      }
      return jsonResponse(out, 200, cors);
    }

    const missingKeys = missingCritical(env);
    if (missingKeys.length) {
      return errorResponse(`Konfigurasi Cloudflare belum lengkap: isi ${missingKeys.join(', ')} di Workers & Pages → nyco → Settings → Variables and Secrets, lalu deploy ulang.`, 503, cors);
    }

    const supabase = getSupabaseAdmin(env);

    try {
      // ---------- PUBLIC ROUTES ----------
      if (method === 'GET' && path === '/api/storefront') {
        return await handlePublicStorefront(supabase, cors);
      }
      if (method === 'GET' && path === '/api/products') {
        return await handlePublicProducts(url, supabase, cors);
      }
      if (method === 'GET' && path.startsWith('/api/products/')) {
        const slugOrId = decodeURIComponent(path.slice('/api/products/'.length));
        return await handlePublicProductDetail(slugOrId, supabase, cors);
      }
      if (method === 'GET' && path === '/api/help') {
        return await handlePublicHelp(supabase, cors);
      }
      if (method === 'GET' && path === '/api/updates') {
        return await handlePublicUpdates(supabase, cors);
      }
      if (method === 'POST' && path === '/api/vouchers/validate') {
        return await handleValidateVoucher(request, supabase, cors);
      }
      if (method === 'POST' && path === '/api/checkout') {
        return await handleCheckout(request, supabase, cors, env);
      }
      if (method === 'POST' && path === '/api/invoice') {
        return await handleInvoiceView(request, supabase, cors);
      }
      if (method === 'POST' && path === '/api/invoices/batch') {
        return await handleInvoiceBatch(request, supabase, cors);
      }
      if (method === 'POST' && path === '/api/invoice/download') {
        return await handleInvoiceDownload(request, supabase, env, cors);
      }
      if (method === 'POST' && path === '/api/invoice/rating') {
        return await handleInvoiceRating(request, supabase, cors);
      }
      if (method === 'POST' && path === '/api/testimonials') {
        // Sistem lama (wajib akun pembeli) dihentikan: rating kini lewat invoice pesanan yang selesai.
        return errorResponse('Rating kini diberikan lewat invoice pesanan yang sudah selesai (menu Pesanan Saya). Tidak perlu akun.', 410, cors);
      }
      if (method === 'POST' && (path === '/api/auth/login' || path === '/api/auth/register')) {
        if (!(await rateAllow(supabase, request, 'auth', 15, 300))) return tooManyRequests(cors, 300);
      }
      if (method === 'POST' && path === '/api/auth/login') {
        return await handleAuthLogin(request, env, supabase, cors);
      }
      if (method === 'POST' && path === '/api/auth/register') {
        return await handleAuthRegister(request, env, supabase, cors);
      }
      if (method === 'POST' && path === '/api/auth/refresh') {
        return await handleAuthRefresh(request, env, supabase, cors);
      }

      // ---------- AUTHENTICATED USER ROUTES ----------
      const { user, profile } = await getAuthContext(request, supabase, env);

      if (method === 'GET' && path === '/api/auth/me') {
        if (!user) return errorResponse('Silakan login terlebih dahulu.', 401, cors);
        return jsonResponse({ user: profile }, 200, cors);
      }

      if (method === 'PUT' && path === '/api/auth/profile') {
        if (!user) return errorResponse('Silakan login terlebih dahulu.', 401, cors);
        const body = await request.json().catch(() => null);
        const fullName = cleanStr(body?.full_name || '', 120);
        const avatarUrl = cleanStr(body?.avatar_url || '', 500);
        const { data, error } = await supabase
          .from('users')
          .update({ full_name: fullName, avatar_url: avatarUrl })
          .eq('id', user.id)
          .select('id, email, full_name, avatar_url')
          .single();
        if (error) return errorResponse('Gagal memperbarui profil.', 500, cors);
        return jsonResponse({ user: { ...data, role: profile.role } }, 200, cors);
      }

      if (method === 'GET' && path === '/api/customer/orders') {
        if (!user) return errorResponse('Silakan login terlebih dahulu.', 401, cors);
        return await handleCustomerOrders(user, supabase, cors);
      }

      if (method === 'GET' && path === '/api/customer/library') {
        if (!user) return errorResponse('Silakan login terlebih dahulu.', 401, cors);
        return await handleCustomerLibrary(user, supabase, cors);
      }

      if (method === 'GET' && path.startsWith('/api/customer/download/')) {
        if (!user) return errorResponse('Silakan login terlebih dahulu.', 401, cors);
        return await handleCustomerDownload(path.slice('/api/customer/download/'.length), request, user, supabase, env, cors);
      }

      // ---------- ADMIN ROUTES ----------
      if (path.startsWith('/api/admin')) {
        if (!user) return errorResponse('Silakan login sebagai admin.', 401, cors);
        if (profile?.role !== 'admin') {
          return errorResponse('Akses ditolak. Email ini tidak terdaftar sebagai admin di Cloudflare.', 403, cors);
        }

        if (method === 'GET' && path === '/api/admin/overview') {
          return await handleAdminOverview(url, supabase, cors);
        }

        // Products CRUD
        if (method === 'GET' && path.startsWith('/api/admin/products/') && path.endsWith('/download-link')) {
          const id = path.slice('/api/admin/products/'.length, -'/download-link'.length);
          return await handleAdminProductDownloadLink(id, supabase, env, cors);
        }
        if (method === 'GET' && path === '/api/admin/products') {
          const [prodsRes, imgsRes, catsRes] = await Promise.all([
            supabase.from('products').select('*').order('created_at', { ascending: false }),
            supabase.from('product_images').select('*').order('sort_order', { ascending: true }),
            supabase.from('categories').select('*'),
          ]);
          const enriched = enrichProducts(prodsRes.data || [], imgsRes.data || [], [], catsRes.data || []);
          return jsonResponse({ products: enriched }, 200, cors);
        }

        if (method === 'POST' && path === '/api/admin/products') {
          const body = await request.json().catch(() => null);
          const name = cleanStr(body?.name || '', 160);
          if (!name) return errorResponse('Nama produk wajib diisi.', 400, cors);

          const baseSlug = slugify(body?.slug || name);
          const { data: existingSlug } = await supabase.from('products').select('id').eq('slug', baseSlug).maybeSingle();
          const finalSlug = existingSlug ? `${baseSlug}-${Date.now().toString().slice(-4)}` : baseSlug;

          const { data: settings } = await supabase.from('store_settings').select('default_product_status').eq('id', 1).single();
          const defaultStatus = settings?.default_product_status || 'draft';

          const dl = normalizeDownloadUrl(body?.download_url);
          if (dl.error) return errorResponse(dl.error, 400, cors);

          const payload = {
            name,
            slug: finalSlug,
            category_id: body?.category_id || null,
            short_description: cleanStr(body?.short_description || '', 300),
            description: cleanStr(body?.description || '', 10000),
            features: Array.isArray(body?.features) ? body.features.map((f) => cleanStr(f, 200)).filter(Boolean) : [],
            icon_url: cleanStr(body?.icon_url || '', 500),
            video_preview_url: cleanStr(body?.video_preview_url || '', 500),
            version: cleanStr(body?.version || '1.0.0', 40),
            file_size: cleanStr(body?.file_size || '-', 40),
            min_android: cleanStr(body?.min_android || 'Android 8.0+', 60),
            compatibility: cleanStr(body?.compatibility || 'Android Arm64 / Universal', 120),
            license_type: ['personal', 'multi_device', 'unlimited'].includes(body?.license_type) ? body.license_type : 'personal',
            max_qty_per_order: Math.max(1, Math.floor(toNum(body?.max_qty_per_order, 1))),
            price: Math.max(0, toNum(body?.price, 0)),
            discount_active: Boolean(body?.discount_active),
            discount_type: body?.discount_type === 'fixed' ? 'fixed' : 'percent',
            discount_value: Math.max(0, toNum(body?.discount_value, 0)),
            discount_price: body?.discount_price !== '' && body?.discount_price !== null && body?.discount_price !== undefined ? Math.max(0, toNum(body.discount_price, 0)) : null,
            discount_starts_at: body?.discount_starts_at || null,
            discount_ends_at: body?.discount_ends_at || null,
            stock: Math.max(0, Math.floor(toNum(body?.stock, 0))),
            sold_count: 0,
            status: ['draft', 'active', 'inactive'].includes(body?.status) ? body.status : defaultStatus,
            is_featured: Boolean(body?.is_featured),
            is_exclusive: Boolean(body?.is_exclusive),
            warranty_id: body?.warranty_id || null,
            warranty_custom_text: cleanStr(body?.warranty_custom_text || '', 2000),
            usage_guide: cleanStr(body?.usage_guide || '', 5000),
            download_url: dl.value,
          };

          const { data: created, error } = await supabase.from('products').insert(payload).select().single();
          if (error) return errorResponse('Gagal menambah produk.', 500, cors, error.message);

          if (Array.isArray(body?.screenshots) && body.screenshots.length) {
            const imgs = body.screenshots
              .filter(Boolean)
              .map((u, idx) => ({ product_id: created.id, image_url: cleanStr(u, 500), sort_order: idx }));
            if (imgs.length) await supabase.from('product_images').insert(imgs);
          }

          return jsonResponse({ product: created }, 201, cors);
        }

        if (method === 'PUT' && path.startsWith('/api/admin/products/')) {
          const id = path.slice('/api/admin/products/'.length);
          const body = await request.json().catch(() => null);
          if (!body) return errorResponse('Payload kosong.', 400, cors);

          const updateData = {};
          if (body.name !== undefined) updateData.name = cleanStr(body.name, 160);
          if (body.slug !== undefined) updateData.slug = slugify(body.slug);
          if (body.category_id !== undefined) updateData.category_id = body.category_id || null;
          if (body.short_description !== undefined) updateData.short_description = cleanStr(body.short_description, 300);
          if (body.description !== undefined) updateData.description = cleanStr(body.description, 10000);
          if (body.features !== undefined) {
            updateData.features = Array.isArray(body.features) ? body.features.map((f) => cleanStr(f, 200)).filter(Boolean) : [];
          }
          if (body.icon_url !== undefined) updateData.icon_url = cleanStr(body.icon_url, 500);
          if (body.video_preview_url !== undefined) updateData.video_preview_url = cleanStr(body.video_preview_url, 500);
          if (body.version !== undefined) updateData.version = cleanStr(body.version, 40);
          if (body.file_size !== undefined) updateData.file_size = cleanStr(body.file_size, 40);
          if (body.min_android !== undefined) updateData.min_android = cleanStr(body.min_android, 60);
          if (body.compatibility !== undefined) updateData.compatibility = cleanStr(body.compatibility, 120);
          if (body.license_type !== undefined) updateData.license_type = body.license_type;
          if (body.max_qty_per_order !== undefined) updateData.max_qty_per_order = Math.max(1, Math.floor(toNum(body.max_qty_per_order, 1)));
          if (body.price !== undefined) updateData.price = Math.max(0, toNum(body.price, 0));
          if (body.discount_active !== undefined) updateData.discount_active = Boolean(body.discount_active);
          if (body.discount_type !== undefined) updateData.discount_type = body.discount_type === 'fixed' ? 'fixed' : 'percent';
          if (body.discount_value !== undefined) updateData.discount_value = Math.max(0, toNum(body.discount_value, 0));
          if (body.discount_price !== undefined) {
            updateData.discount_price = body.discount_price === '' || body.discount_price === null ? null : Math.max(0, toNum(body.discount_price, 0));
          }
          if (body.discount_starts_at !== undefined) updateData.discount_starts_at = body.discount_starts_at || null;
          if (body.discount_ends_at !== undefined) updateData.discount_ends_at = body.discount_ends_at || null;
          if (body.stock !== undefined) updateData.stock = Math.max(0, Math.floor(toNum(body.stock, 0)));
          if (body.status !== undefined && ['draft', 'active', 'inactive'].includes(body.status)) updateData.status = body.status;
          if (body.is_featured !== undefined) updateData.is_featured = Boolean(body.is_featured);
          if (body.is_exclusive !== undefined) updateData.is_exclusive = Boolean(body.is_exclusive);
          if (body.warranty_id !== undefined) updateData.warranty_id = body.warranty_id || null;
          if (body.warranty_custom_text !== undefined) updateData.warranty_custom_text = cleanStr(body.warranty_custom_text, 2000);
          if (body.usage_guide !== undefined) updateData.usage_guide = cleanStr(body.usage_guide, 5000);
          if (body.download_url !== undefined) {
            const dl = normalizeDownloadUrl(body.download_url);
            if (dl.error) return errorResponse(dl.error, 400, cors);
            updateData.download_url = dl.value;
          }

          const { data: updated, error } = await supabase.from('products').update(updateData).eq('id', id).select().single();
          if (error) return errorResponse('Gagal memperbarui produk.', 500, cors, error.message);

          if (Array.isArray(body.screenshots)) {
            await supabase.from('product_images').delete().eq('product_id', id);
            const imgs = body.screenshots
              .filter(Boolean)
              .map((u, idx) => ({ product_id: id, image_url: cleanStr(u, 500), sort_order: idx }));
            if (imgs.length) await supabase.from('product_images').insert(imgs);
          }

          return jsonResponse({ product: updated }, 200, cors);
        }

        if (method === 'POST' && path.endsWith('/duplicate') && path.startsWith('/api/admin/products/')) {
          const id = path.slice('/api/admin/products/'.length, -'/duplicate'.length);
          const { data: orig } = await supabase.from('products').select('*').eq('id', id).single();
          if (!orig) return errorResponse('Produk asal tidak ditemukan.', 404, cors);

          const { id: _oldId, created_at: _c, updated_at: _u, ...rest } = orig;
          const dupPayload = {
            ...rest,
            name: `${orig.name} (Salinan)`,
            slug: `${orig.slug}-copy-${Date.now().toString().slice(-4)}`,
            sold_count: 0,
            status: 'draft',
          };
          const { data: created, error } = await supabase.from('products').insert(dupPayload).select().single();
          if (error) return errorResponse('Gagal menduplikasi produk.', 500, cors, error.message);
          return jsonResponse({ product: created }, 201, cors);
        }

        if (method === 'PATCH' && path.endsWith('/stock') && path.startsWith('/api/admin/products/')) {
          const id = path.slice('/api/admin/products/'.length, -'/stock'.length);
          const body = await request.json().catch(() => null);
          const { data: prod } = await supabase.from('products').select('stock').eq('id', id).single();
          if (!prod) return errorResponse('Produk tidak ditemukan.', 404, cors);

          let nextStock = prod.stock;
          if (body?.mode === 'add') nextStock = Math.max(0, prod.stock + Math.floor(toNum(body.amount, 0)));
          else if (body?.mode === 'subtract') nextStock = Math.max(0, prod.stock - Math.floor(toNum(body.amount, 0)));
          else nextStock = Math.max(0, Math.floor(toNum(body?.stock, 0)));

          const { data: updated, error } = await supabase.from('products').update({ stock: nextStock }).eq('id', id).select().single();
          if (error) return errorResponse('Gagal mengubah stok.', 500, cors);
          return jsonResponse({ product: updated }, 200, cors);
        }

        if (method === 'DELETE' && path.startsWith('/api/admin/products/')) {
          const id = path.slice('/api/admin/products/'.length);
          // Catat file milik produk SEBELUM baris dihapus; file baru dihapus setelah penghapusan database berhasil.
          let fileInfo = null;
          if (UUID_RE.test(id)) {
            const [{ data: prodRow }, { data: imgRows }] = await Promise.all([
              supabase.from('products').select('id, icon_url, download_url').eq('id', id).maybeSingle(),
              supabase.from('product_images').select('image_url').eq('product_id', id),
            ]);
            if (prodRow) fileInfo = { iconUrl: prodRow.icon_url, downloadUrl: prodRow.download_url, imageUrls: (imgRows || []).map((r) => r.image_url) };
          }
          const { error } = await supabase.from('products').delete().eq('id', id);
          if (error) return errorResponse('Gagal menghapus produk.', 500, cors);
          const files = fileInfo ? await cleanupProductFiles(supabase, env, id, fileInfo) : { deleted: 0, kept: 0, failed: 0 };
          return jsonResponse({ deleted: true, files }, 200, cors);
        }

        // Categories CRUD
        if (method === 'GET' && path === '/api/admin/categories') {
          const { data } = await supabase.from('categories').select('*').order('sort_order', { ascending: true });
          return jsonResponse({ categories: data || [] }, 200, cors);
        }
        if (method === 'POST' && path === '/api/admin/categories') {
          const body = await request.json().catch(() => null);
          const name = cleanStr(body?.name || '', 80);
          if (!name) return errorResponse('Nama kategori wajib diisi.', 400, cors);
          const { data, error } = await supabase
            .from('categories')
            .insert({
              name,
              slug: slugify(body?.slug || name),
              description: cleanStr(body?.description || '', 300),
              icon: cleanStr(body?.icon || 'grid', 40),
              sort_order: Math.floor(toNum(body?.sort_order, 0)),
              is_active: body?.is_active !== false,
            })
            .select()
            .single();
          if (error) return errorResponse('Gagal membuat kategori.', 500, cors, error.message);
          return jsonResponse({ category: data }, 201, cors);
        }
        if (method === 'PUT' && path.startsWith('/api/admin/categories/')) {
          const id = path.slice('/api/admin/categories/'.length);
          const body = await request.json().catch(() => null);
          const { data, error } = await supabase
            .from('categories')
            .update({
              name: cleanStr(body?.name || '', 80),
              description: cleanStr(body?.description || '', 300),
              icon: cleanStr(body?.icon || 'grid', 40),
              sort_order: Math.floor(toNum(body?.sort_order, 0)),
              is_active: Boolean(body?.is_active),
            })
            .eq('id', id)
            .select()
            .single();
          if (error) return errorResponse('Gagal mengubah kategori.', 500, cors);
          return jsonResponse({ category: data }, 200, cors);
        }
        if (method === 'DELETE' && path.startsWith('/api/admin/categories/')) {
          const id = path.slice('/api/admin/categories/'.length);
          await supabase.from('categories').delete().eq('id', id);
          return jsonResponse({ deleted: true }, 200, cors);
        }

        // Vouchers CRUD
        if (method === 'GET' && path === '/api/admin/vouchers') {
          const { data } = await supabase.from('vouchers').select('*').order('created_at', { ascending: false });
          return jsonResponse({ vouchers: data || [] }, 200, cors);
        }
        if (method === 'POST' && path === '/api/admin/vouchers') {
          const body = await request.json().catch(() => null);
          const code = cleanStr(body?.code || '', 64).toUpperCase();
          if (!code) return errorResponse('Kode voucher wajib diisi.', 400, cors);
          const { data, error } = await supabase
            .from('vouchers')
            .insert({
              code,
              discount_type: body?.discount_type === 'fixed' ? 'fixed' : 'percent',
              discount_value: Math.max(1, toNum(body?.discount_value, 1)),
              min_purchase: Math.max(0, toNum(body?.min_purchase, 0)),
              max_discount: body?.max_discount ? Math.max(0, toNum(body.max_discount, 0)) : null,
              usage_limit: body?.usage_limit ? Math.max(1, Math.floor(toNum(body.usage_limit, 1))) : null,
              starts_at: body?.starts_at || null,
              ends_at: body?.ends_at || null,
              is_active: body?.is_active !== false,
            })
            .select()
            .single();
          if (error) return errorResponse('Gagal membuat voucher.', 500, cors, error.message);
          return jsonResponse({ voucher: data }, 201, cors);
        }
        if (method === 'PUT' && path.startsWith('/api/admin/vouchers/')) {
          const id = path.slice('/api/admin/vouchers/'.length);
          const body = await request.json().catch(() => null);
          const { data, error } = await supabase
            .from('vouchers')
            .update({
              code: cleanStr(body?.code || '', 64).toUpperCase(),
              discount_type: body?.discount_type === 'fixed' ? 'fixed' : 'percent',
              discount_value: Math.max(1, toNum(body?.discount_value, 1)),
              min_purchase: Math.max(0, toNum(body?.min_purchase, 0)),
              max_discount: body?.max_discount ? Math.max(0, toNum(body.max_discount, 0)) : null,
              usage_limit: body?.usage_limit ? Math.max(1, Math.floor(toNum(body.usage_limit, 1))) : null,
              starts_at: body?.starts_at || null,
              ends_at: body?.ends_at || null,
              is_active: Boolean(body?.is_active),
            })
            .eq('id', id)
            .select()
            .single();
          if (error) return errorResponse('Gagal memperbarui voucher.', 500, cors, error.message);
          return jsonResponse({ voucher: data }, 200, cors);
        }
        if (method === 'DELETE' && path.startsWith('/api/admin/vouchers/')) {
          const id = path.slice('/api/admin/vouchers/'.length);
          await supabase.from('vouchers').delete().eq('id', id);
          return jsonResponse({ deleted: true }, 200, cors);
        }

        // Transactions & Manual Sales Recording
        if (method === 'GET' && path === '/api/admin/transactions') {
          return await handleAdminTransactionList(url, supabase, cors);
        }
        if (method === 'PATCH' && path.startsWith('/api/admin/transactions/') && path.endsWith('/status')) {
          const id = path.slice('/api/admin/transactions/'.length, -'/status'.length);
          return await handleAdminTransactionStatus(id, request, user, supabase, cors);
        }
        if (method === 'POST' && path.startsWith('/api/admin/transactions/') && path.endsWith('/invoice-link')) {
          const id = path.slice('/api/admin/transactions/'.length, -'/invoice-link'.length);
          return await handleAdminInvoiceLink(id, supabase, env, cors);
        }
        if (method === 'GET' && path.startsWith('/api/admin/transactions/')) {
          return await handleAdminTransactionDetail(path.slice('/api/admin/transactions/'.length), supabase, cors);
        }
        if (method === 'GET' && path === '/api/admin/reviews') {
          return await handleAdminReviews(supabase, cors);
        }
        if ((method === 'PATCH' || method === 'DELETE') && path.startsWith('/api/admin/ratings/')) {
          const id = path.slice('/api/admin/ratings/'.length);
          if (!UUID_RE.test(id)) return errorResponse('ID ulasan tidak valid.', 400, cors);
          if (method === 'DELETE') {
            await supabase.from('order_ratings').delete().eq('id', id);
            return jsonResponse({ deleted: true }, 200, cors);
          }
          const body = await request.json().catch(() => null);
          const upd = { moderated_at: new Date().toISOString(), moderated_by_email: user.email || '' };
          if (body?.is_hidden !== undefined) upd.is_hidden = Boolean(body.is_hidden);
          if (body?.admin_reply !== undefined) upd.admin_reply = cleanStr(body.admin_reply, 1000);
          const { data, error } = await supabase.from('order_ratings').update(upd).eq('id', id).select().maybeSingle();
          if (error || !data) return errorResponse('Gagal memperbarui ulasan.', 500, cors, error?.message);
          return jsonResponse({ rating: data }, 200, cors);
        }
        if (method === 'GET' && path === '/api/admin/sales') {
          const { data } = await supabase.from('sales_records').select('*').order('recorded_at', { ascending: false });
          return jsonResponse({ sales: data || [] }, 200, cors);
        }
        if (method === 'POST' && path === '/api/admin/sales') {
          const body = await request.json().catch(() => null);
          const productId = cleanStr(body?.product_id || '', 64);
          const qty = Math.max(1, Math.floor(toNum(body?.quantity, 1)));
          const totalPrice = Math.max(0, toNum(body?.total_price, 0));
          const { data: prod } = await supabase.from('products').select('id, name, price, stock, sold_count').eq('id', productId).single();
          if (!prod) return errorResponse('Produk tidak ditemukan.', 404, cors);

          const unitPrice = qty > 0 ? Math.round(totalPrice / qty) : toNum(prod.price, 0);
          const { data: sale, error } = await supabase
            .from('sales_records')
            .insert({
              product_id: prod.id,
              product_name: prod.name,
              quantity: qty,
              unit_price: unitPrice,
              total_price: totalPrice,
              recorded_at: body?.recorded_at || new Date().toISOString(),
              created_by: user.id,
            })
            .select()
            .single();

          if (error) return errorResponse('Gagal mencatat penjualan.', 500, cors);
          await supabase
            .from('products')
            .update({
              sold_count: Number(prod.sold_count || 0) + qty,
              stock: Math.max(0, Number(prod.stock || 0) - qty),
            })
            .eq('id', prod.id);

          return jsonResponse({ sale }, 201, cors);
        }

        // Testimonials Moderation
        if (method === 'GET' && path === '/api/admin/testimonials') {
          const { data } = await supabase
            .from('testimonials')
            .select('*, products(name), users(full_name, email)')
            .order('created_at', { ascending: false });
          return jsonResponse({ testimonials: data || [] }, 200, cors);
        }
        if (method === 'PATCH' && path.startsWith('/api/admin/testimonials/')) {
          const id = path.slice('/api/admin/testimonials/'.length);
          const body = await request.json().catch(() => null);
          const updateData = {};
          if (body?.is_hidden !== undefined) updateData.is_hidden = Boolean(body.is_hidden);
          if (body?.admin_reply !== undefined) updateData.admin_reply = cleanStr(body.admin_reply, 1000);
          const { data, error } = await supabase.from('testimonials').update(updateData).eq('id', id).select().single();
          if (error) return errorResponse('Gagal memperbarui testimoni.', 500, cors);
          return jsonResponse({ testimonial: data }, 200, cors);
        }
        if (method === 'DELETE' && path.startsWith('/api/admin/testimonials/')) {
          const id = path.slice('/api/admin/testimonials/'.length);
          await supabase.from('testimonials').delete().eq('id', id);
          return jsonResponse({ deleted: true }, 200, cors);
        }

        // FAQ (tambah / edit / hapus)
        if (method === 'GET' && path === '/api/admin/faqs') {
          const { data, error } = await supabase.from('faqs').select('*').order('sort_order', { ascending: true });
          if (error) return errorResponse('Tabel FAQ belum ada. Jalankan supabase/migration_v3.sql.', 500, cors, error.message);
          return jsonResponse({ faqs: data || [] }, 200, cors);
        }
        if (method === 'POST' && path === '/api/admin/faqs') {
          const body = await request.json().catch(() => null);
          const question = cleanStr(body?.question || '', 300);
          const answer = cleanStr(body?.answer || '', 4000);
          if (!question || !answer) return errorResponse('Pertanyaan dan jawaban wajib diisi.', 400, cors);
          const { data: last } = await supabase.from('faqs').select('sort_order').order('sort_order', { ascending: false }).limit(1);
          const nextOrder = body?.sort_order !== undefined && body?.sort_order !== '' ? Math.floor(toNum(body.sort_order, 0)) : (last?.[0]?.sort_order ?? 0) + 10;
          const { data, error } = await supabase
            .from('faqs')
            .insert({
              category: cleanStr(body?.category || 'Umum', 80) || 'Umum',
              question,
              answer,
              sort_order: nextOrder,
              is_published: body?.is_published !== false,
            })
            .select()
            .single();
          if (error) return errorResponse('Gagal menambah FAQ.', 500, cors, error.message);
          return jsonResponse({ faq: data }, 201, cors);
        }
        if (method === 'PUT' && path.startsWith('/api/admin/faqs/')) {
          const id = path.slice('/api/admin/faqs/'.length);
          const body = await request.json().catch(() => null);
          if (!body) return errorResponse('Payload kosong.', 400, cors);
          const upd = {};
          if (body.category !== undefined) upd.category = cleanStr(body.category, 80) || 'Umum';
          if (body.question !== undefined) upd.question = cleanStr(body.question, 300);
          if (body.answer !== undefined) upd.answer = cleanStr(body.answer, 4000);
          if (body.sort_order !== undefined) upd.sort_order = Math.floor(toNum(body.sort_order, 0));
          if (body.is_published !== undefined) upd.is_published = Boolean(body.is_published);
          const { data, error } = await supabase.from('faqs').update(upd).eq('id', id).select().single();
          if (error) return errorResponse('Gagal memperbarui FAQ.', 500, cors, error.message);
          return jsonResponse({ faq: data }, 200, cors);
        }
        if (method === 'DELETE' && path.startsWith('/api/admin/faqs/')) {
          const id = path.slice('/api/admin/faqs/'.length);
          await supabase.from('faqs').delete().eq('id', id);
          return jsonResponse({ deleted: true }, 200, cors);
        }

        // Daftar admin (dibaca dari Cloudflare, hanya tampil)
        if (method === 'GET' && path === '/api/admin/admins') {
          return jsonResponse({ admins: getAdminEmails(env), me: profile.email }, 200, cors);
        }

        // Help Articles CMS
        if (method === 'GET' && path === '/api/admin/help') {
          const { data } = await supabase.from('help_articles').select('*').order('sort_order', { ascending: true });
          return jsonResponse({ articles: data || [] }, 200, cors);
        }
        if (method === 'PUT' && path.startsWith('/api/admin/help/')) {
          const id = path.slice('/api/admin/help/'.length);
          const body = await request.json().catch(() => null);
          const { data, error } = await supabase
            .from('help_articles')
            .update({
              title: cleanStr(body?.title || '', 160),
              content: cleanStr(body?.content || '', 15000),
              sort_order: Math.floor(toNum(body?.sort_order, 0)),
              is_published: body?.is_published !== false,
            })
            .eq('id', id)
            .select()
            .single();
          if (error) return errorResponse('Gagal memperbarui artikel bantuan.', 500, cors);
          return jsonResponse({ article: data }, 200, cors);
        }

        if (method === 'POST' && path === '/api/admin/help') {
          const body = await request.json().catch(() => null);
          const title = cleanStr(body?.title || '', 160);
          if (!title) return errorResponse('Judul wajib diisi.', 400, cors);
          const { data, error } = await supabase
            .from('help_articles')
            .insert({
              slug: slugify(body?.slug || title),
              title,
              content: cleanStr(body?.content || '', 15000),
              sort_order: Math.floor(toNum(body?.sort_order, 0)),
              is_published: body?.is_published !== false,
            })
            .select()
            .single();
          if (error) return errorResponse('Gagal membuat halaman.', 500, cors, error.message);
          return jsonResponse({ article: data }, 201, cors);
        }
        if (method === 'DELETE' && path.startsWith('/api/admin/help/')) {
          const id = path.slice('/api/admin/help/'.length);
          await supabase.from('help_articles').delete().eq('id', id);
          return jsonResponse({ deleted: true }, 200, cors);
        }

        // Warranty Management
        if (method === 'GET' && path === '/api/admin/warranties') {
          const { data } = await supabase.from('warranty_settings').select('*').order('created_at', { ascending: true });
          return jsonResponse({ warranties: data || [] }, 200, cors);
        }
        if (method === 'POST' && path === '/api/admin/warranties') {
          const body = await request.json().catch(() => null);
          if (body?.is_default) {
            await supabase.from('warranty_settings').update({ is_default: false }).eq('is_default', true);
          }
          const { data, error } = await supabase
            .from('warranty_settings')
            .insert({
              title: cleanStr(body?.title || 'Garansi Produk', 160),
              duration_days: Math.max(0, Math.floor(toNum(body?.duration_days, 30))),
              terms: cleanStr(body?.terms || '', 3000),
              claim_info: cleanStr(body?.claim_info || '', 2000),
              claim_guide: cleanStr(body?.claim_guide || '', 3000),
              is_default: Boolean(body?.is_default),
              is_active: body?.is_active !== false,
            })
            .select()
            .single();
          if (error) return errorResponse('Gagal menyimpan garansi.', 500, cors);
          return jsonResponse({ warranty: data }, 201, cors);
        }
        if (method === 'DELETE' && path.startsWith('/api/admin/warranties/')) {
          const id = path.slice('/api/admin/warranties/'.length);
          await supabase.from('products').update({ warranty_id: null }).eq('warranty_id', id);
          await supabase.from('warranty_settings').delete().eq('id', id);
          return jsonResponse({ deleted: true }, 200, cors);
        }
        if (method === 'PUT' && path.startsWith('/api/admin/warranties/')) {
          const id = path.slice('/api/admin/warranties/'.length);
          const body = await request.json().catch(() => null);
          if (body?.is_default) {
            await supabase.from('warranty_settings').update({ is_default: false }).neq('id', id);
          }
          const { data, error } = await supabase
            .from('warranty_settings')
            .update({
              title: cleanStr(body?.title || '', 160),
              duration_days: Math.max(0, Math.floor(toNum(body?.duration_days, 30))),
              terms: cleanStr(body?.terms || '', 3000),
              claim_info: cleanStr(body?.claim_info || '', 2000),
              claim_guide: cleanStr(body?.claim_guide || '', 3000),
              is_default: Boolean(body?.is_default),
              is_active: Boolean(body?.is_active),
            })
            .eq('id', id)
            .select()
            .single();
          if (error) return errorResponse('Gagal memperbarui garansi.', 500, cors);
          return jsonResponse({ warranty: data }, 200, cors);
        }

        // Store Settings
        if (method === 'GET' && path === '/api/admin/settings') {
          const { data } = await supabase.from('store_settings').select('*').eq('id', 1).single();
          return jsonResponse({ settings: data || {} }, 200, cors);
        }
        if (method === 'PUT' && path === '/api/admin/settings') {
          const body = await request.json().catch(() => null);
          if (!body) return errorResponse('Payload kosong.', 400, cors);
          const textFields = {
            store_name: 120, logo_url: 500, banner_title: 200, banner_subtitle: 600, banner_image_url: 500,
            banner_cta_text: 80, store_description: 1000, whatsapp_number: 40, telegram_username: 80,
            discord_invite_url: 300, payment_info: 3000, refund_policy: 3000, default_warranty_text: 2000,
            footer_text: 500, contact_email: 160,
          };
          const updateData = {};
          for (const [key, max] of Object.entries(textFields)) {
            if (body[key] !== undefined) updateData[key] = cleanStr(body[key], max);
          }
          if (updateData.store_name === '') updateData.store_name = 'NYCO STORE';
          if (body.default_product_status !== undefined) {
            updateData.default_product_status = body.default_product_status === 'active' ? 'active' : 'draft';
          }
          if (Array.isArray(body?.banners)) updateData.banners = sanitizeBanners(body.banners);
          if (Array.isArray(body?.popular_product_ids)) {
            updateData.popular_product_ids = body.popular_product_ids.map((x) => cleanStr(x, 64)).filter(Boolean).slice(0, 24);
          }
          if (Array.isArray(body?.checkout_links)) updateData.checkout_links = sanitizeCheckoutLinks(body.checkout_links);
          const { data, error } = await supabase.from('store_settings').update(updateData).eq('id', 1).select().single();
          if (error) return errorResponse('Gagal menyimpan pengaturan toko. Pastikan migrasi database v2 (supabase/migration_v2.sql) sudah dijalankan.', 500, cors, error.message);
          return jsonResponse({ settings: data }, 200, cors);
        }

        // Product Updates (Update Center CMS)
        if (method === 'GET' && path === '/api/admin/updates') {
          const { data } = await supabase.from('product_updates').select('*').order('update_date', { ascending: false });
          return jsonResponse({ updates: data || [] }, 200, cors);
        }
        if (method === 'POST' && path === '/api/admin/updates') {
          const body = await request.json().catch(() => null);
          const { data, error } = await supabase
            .from('product_updates')
            .insert({
              product_id: body?.product_id || null,
              product_name: cleanStr(body?.product_name || '', 160),
              old_version: cleanStr(body?.old_version || '-', 40),
              new_version: cleanStr(body?.new_version || '1.0.1', 40),
              update_date: body?.update_date || new Date().toISOString().slice(0, 10),
              changelog: cleanStr(body?.changelog || '', 4000),
              download_info: cleanStr(body?.download_info || '', 1000),
            })
            .select()
            .single();
          if (error) return errorResponse('Gagal menambah info pembaruan.', 500, cors);
          if (body?.product_id && body?.new_version) {
            await supabase.from('products').update({ version: cleanStr(body.new_version, 40) }).eq('id', body.product_id);
          }
          return jsonResponse({ update: data }, 201, cors);
        }
        if (method === 'DELETE' && path.startsWith('/api/admin/updates/')) {
          const id = path.slice('/api/admin/updates/'.length);
          await supabase.from('product_updates').delete().eq('id', id);
          return jsonResponse({ deleted: true }, 200, cors);
        }

        // Supabase Storage Upload/Hapus & Backup/Import
        if (method === 'POST' && path === '/api/admin/upload') {
          return await handleAdminUpload(request, env, supabase, cors);
        }
        if (method === 'POST' && path === '/api/admin/upload-file') {
          return await handleAdminUploadFile(request, env, supabase, cors);
        }
        if (method === 'DELETE' && path === '/api/admin/upload') {
          return await handleAdminDeleteFile(request, env, supabase, cors);
        }
        if (method === 'GET' && path === '/api/admin/backup') {
          return await handleAdminBackup(supabase, cors);
        }
        if (method === 'POST' && path === '/api/admin/import') {
          return await handleAdminImport(request, supabase, cors);
        }
      }

      return errorResponse('Endpoint tidak ditemukan.', 404, cors);
    } catch (err) {
      return errorResponse('Terjadi kesalahan internal server.', 500, cors, err?.message || String(err));
    }
  },
};
