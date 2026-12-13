// Tes API (Worker asli + Supabase tiruan). Jalankan:  node --test tests/
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { api, db, env, reset, checkout, adminToken, setStatus, sha256, freshIp, loginAs } from './harness.mjs';

beforeEach(() => reset());
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
const view = (token, ip) => api('POST', '/api/invoice', { body: { token }, ip });
const rate = (token, body = {}, ip) => api('POST', '/api/invoice/rating', { body: { token, ...body }, ip });

async function completedOrder(idx = 0) {
  const adm = await adminToken();
  const c = await checkout(idx);
  assert.equal(c.status, 201);
  const tx = db.transactions.find((t) => t.ref_code === c.json.ref_code);
  assert.equal((await setStatus(adm, tx.id, 'completed')).status, 200);
  return { adm, c, tx, token: c.json.invoice.token };
}

// ---------- 1. Kode pesanan unik ----------
test('1. checkout membuat kode NYCO-XXXXXX unik', async () => {
  const codes = new Set();
  for (let i = 0; i < 60; i++) {
    const r = await checkout(i % 5);
    assert.equal(r.status, 201);
    assert.match(r.json.ref_code, /^NYCO-[A-HJ-NP-Z2-9]{6}$/);
    codes.add(r.json.ref_code);
  }
  assert.equal(codes.size, 60);
  assert.equal(new Set(db.transactions.map((t) => t.ref_code)).size, db.transactions.length);
});

test('1b. kode bentrok → dibuat ulang otomatis (tidak ada duplikat)', async () => {
  const real = globalThis.crypto.getRandomValues.bind(globalThis.crypto);
  let calls = 0;
  const first = await checkout(0);
  const existing = first.json.ref_code;
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const forced = new Uint8Array([...existing.slice(5)].map((ch) => alphabet.indexOf(ch)));
  globalThis.crypto.getRandomValues = (arr) => {
    if (arr.length === 6 && calls++ === 0) { arr.set(forced); return arr; } // paksa kode yang sudah dipakai
    return real(arr);
  };
  try {
    const r = await checkout(1);
    assert.equal(r.status, 201);
    assert.notEqual(r.json.ref_code, existing);
    assert.ok(calls >= 2, 'harus mencoba ulang setelah bentrok');
  } finally { globalThis.crypto.getRandomValues = real; }
});

// ---------- 2. Simpan dulu, baru redirect ----------
test('2. pesanan tersimpan di database sebelum redirect chat; pesan berisi kode, produk, harga', async () => {
  const r = await checkout(0);
  assert.equal(r.status, 201);
  assert.equal(r.json.saved, true);
  const tx = db.transactions.find((t) => t.ref_code === r.json.ref_code);
  assert.ok(tx, 'baris pesanan harus ada di DB saat respons berisi redirect_url');
  assert.equal(tx.status, 'pending');
  assert.ok(r.json.redirect_url.startsWith('https://wa.me/'));
  const msg = decodeURIComponent(r.json.redirect_url.split('text=')[1]);
  assert.ok(msg.includes(r.json.ref_code));
  assert.ok(msg.includes(r.product.name));
  assert.ok(msg.includes('Rp'));
  assert.equal(db.order_status_history.filter((h) => h.transaction_id === tx.id).length, 1);
});

test('2b. gagal menyimpan → TIDAK ada redirect_url', async () => {
  const orig = db.transactions;
  db.transactions = new Proxy(orig, { get(t, k) { if (k === 'push') throw new Error('db down'); return t[k]; } });
  const r = await checkout(0);
  db.transactions = orig;
  assert.ok(r.status >= 500, `status ${r.status}`);
  assert.equal(r.json?.redirect_url, undefined);
});

test('2c. harga dihitung dari database, bukan dari input browser', async () => {
  const p = db.products[0];
  const r = await api('POST', '/api/checkout', { body: { items: [{ product_id: p.id, quantity: 1, price: 1, effective_price: 1 }], total: 1, platform: 'whatsapp' } });
  assert.equal(r.status, 201);
  const tx = db.transactions.find((t) => t.ref_code === r.json.ref_code);
  assert.equal(tx.total_amount, 39200); // 49.000 - diskon 20%
  const bad = await api('POST', '/api/checkout', { body: { items: [{ product_id: 'x', quantity: 1 }], platform: 'whatsapp' } });
  assert.ok(bad.status >= 400 && !bad.json.redirect_url);
});

// ---------- 3. & 4. & 5. Token invoice ----------
test('3. invoice terbuka dengan token benar, tanpa data internal', async () => {
  const c = await checkout(0);
  const token = c.json.invoice.token;
  assert.match(token, TOKEN_RE);
  assert.equal(c.json.invoice.path, `/invoice#${token}`);
  const r = await view(token);
  assert.equal(r.status, 200);
  const inv = r.json.invoice;
  assert.equal(inv.order_code, c.json.ref_code);
  assert.equal(inv.status, 'pending');
  assert.equal(inv.items[0].name, c.product.name);
  assert.equal(inv.total_amount, 39200);
  assert.ok(inv.created_at);
  assert.ok(inv.contact_links.length >= 1 && inv.contact_links[0].url.includes('wa.me'));
  assert.equal(inv.can_rate, false);
  const raw = JSON.stringify(r.json);
  for (const leak of ['user_id', 'transaction_id', 'buyer_email', 'status_updated_by', 'changed_by', 'token_hash']) assert.ok(!raw.includes(leak), `bocor: ${leak}`);
  assert.equal(r.headers.get('cache-control'), 'no-store');
});

test('3b. token disimpan sebagai hash, bukan teks asli', async () => {
  const c = await checkout(0);
  const token = c.json.invoice.token;
  assert.equal(db.invoice_tokens.length, 1);
  assert.equal(db.invoice_tokens[0].token_hash, sha256(token));
  assert.ok(!JSON.stringify(db).includes(token), 'token asli tidak boleh ada di database');
});

test('4. token salah / acak / format rusak / kedaluwarsa / dicabut ditolak', async () => {
  const c = await checkout(0);
  const token = c.json.invoice.token;
  assert.equal((await view('A'.repeat(43))).status, 404);
  assert.equal((await view('pendek')).status, 404);
  assert.equal((await view('')).status, 404);
  assert.equal((await view(undefined)).status, 404);
  assert.equal((await view(token.slice(0, -1) + (token.endsWith('A') ? 'B' : 'A'))).status, 404);
  // kode pesanan TIDAK boleh membuka invoice
  assert.equal((await view(c.json.ref_code)).status, 404);
  assert.equal((await api('POST', '/api/invoice', { body: { order_code: c.json.ref_code } })).status, 404);
  assert.equal((await api('POST', '/api/invoice', { body: { code: c.json.ref_code, token: c.json.ref_code } })).status, 404);
  // kedaluwarsa
  db.invoice_tokens[0].expires_at = new Date(Date.now() - 1000).toISOString();
  const exp = await view(token);
  assert.equal(exp.status, 410);
  assert.match(exp.json.error, /kedaluwarsa/i);
  // dicabut
  db.invoice_tokens[0].expires_at = new Date(Date.now() + 1e9).toISOString();
  db.invoice_tokens[0].revoked_at = new Date().toISOString();
  assert.equal((await view(token)).status, 404);
});

test('5. pelanggan tidak bisa membuka invoice pelanggan lain', async () => {
  const a = await checkout(0, { buyer_name: 'Alice' });
  const b = await checkout(1, { buyer_name: 'Bob' });
  assert.notEqual(a.json.invoice.token, b.json.invoice.token);
  const ra = (await view(a.json.invoice.token)).json.invoice;
  const rb = (await view(b.json.invoice.token)).json.invoice;
  assert.equal(ra.buyer_name, 'Alice'); assert.equal(rb.buyer_name, 'Bob');
  assert.notEqual(ra.order_code, rb.order_code);
  // token A tidak bisa dipakai memberi rating ke pesanan B (rating selalu terikat ke pemilik token)
  const { adm } = { adm: await adminToken() };
  for (const o of [a, b]) await setStatus(adm, db.transactions.find((t) => t.ref_code === o.json.ref_code).id, 'completed');
  assert.equal((await rate(a.json.invoice.token, { rating: 5 })).status, 201);
  assert.equal(db.order_ratings.length, 1);
  assert.equal(db.order_ratings[0].order_code, a.json.ref_code);
  // batch: token A saja → tidak mengembalikan pesanan lain
  const batch = await api('POST', '/api/invoices/batch', { body: { tokens: [a.json.invoice.token, 'X'.repeat(43)] } });
  assert.equal(batch.json.results[0].order_code, a.json.ref_code);
  assert.equal(batch.json.results[1].ok, false);
  assert.ok(!JSON.stringify(batch.json).includes(b.json.ref_code));
});

test('5b. tautan invoice baru dari admin mencabut token lama', async () => {
  const adm = await adminToken();
  const c = await checkout(0);
  const tx = db.transactions.find((t) => t.ref_code === c.json.ref_code);
  assert.equal((await api('POST', `/api/admin/transactions/${tx.id}/invoice-link`)).status, 401);
  const r = await api('POST', `/api/admin/transactions/${tx.id}/invoice-link`, { token: adm });
  assert.equal(r.status, 201);
  assert.match(r.json.token, TOKEN_RE);
  assert.equal((await view(c.json.invoice.token)).status, 404);
  assert.equal((await view(r.json.token)).status, 200);
});

// ---------- 6. Status oleh admin ----------
test('6. admin mengubah status; waktu & identitas admin tercatat', async () => {
  const adm = await adminToken();
  const c = await checkout(2);
  const tx = db.transactions.find((t) => t.ref_code === c.json.ref_code);
  const stock0 = db.products[2].stock;

  const r1 = await setStatus(adm, tx.id, 'processing', { note: 'cek pembayaran' });
  assert.equal(r1.status, 200);
  assert.equal(tx.status, 'processing');
  assert.equal(tx.status_updated_by_email, 'admin@nyco.test');
  assert.ok(tx.status_updated_at);
  assert.equal(db.products[2].stock, stock0, 'processing belum mengurangi stok');

  assert.equal((await setStatus(adm, tx.id, 'completed')).status, 200);
  assert.equal(db.products[2].stock, stock0 - 1);
  assert.equal(db.sales_records.filter((s) => s.transaction_id === tx.id).length, 1);

  const h = db.order_status_history.filter((x) => x.transaction_id === tx.id);
  assert.deepEqual(h.map((x) => x.to_status), ['pending', 'processing', 'completed']);
  assert.equal(h[1].changed_by_email, 'admin@nyco.test');
  assert.equal(h[1].note, 'cek pembayaran');
  assert.ok(h[2].created_at);

  // keluar dari completed → stok & penjualan dikembalikan (tidak ganda saat bolak-balik)
  assert.equal((await setStatus(adm, tx.id, 'cancelled')).status, 200);
  assert.equal(db.products[2].stock, stock0);
  assert.equal(db.sales_records.filter((s) => s.transaction_id === tx.id).length, 0);
  assert.equal((await setStatus(adm, tx.id, 'completed')).status, 200);
  assert.equal(db.products[2].stock, stock0 - 1);
  assert.equal(db.sales_records.filter((s) => s.transaction_id === tx.id).length, 1);

  // status invalid & alias lama
  assert.equal((await setStatus(adm, tx.id, 'shipped')).status, 400);
  assert.equal((await setStatus(adm, tx.id, 'refunded')).status, 200);
  assert.equal(tx.status, 'cancelled');
  // invoice pelanggan ikut berubah, tanpa identitas admin
  const inv = (await view(c.json.invoice.token)).json.invoice;
  assert.equal(inv.status, 'cancelled');
  assert.ok(inv.timeline.length >= 5);
  assert.ok(!JSON.stringify(inv).includes('admin@nyco.test'));
});

test('6b. endpoint admin wajib autentikasi & role admin di backend', async () => {
  const c = await checkout(0);
  const tx = db.transactions.find((t) => t.ref_code === c.json.ref_code);
  const budi = await loginAs('budi@test.com');
  for (const [m, p, body] of [
    ['GET', '/api/admin/transactions'], ['GET', `/api/admin/transactions/${tx.id}`], ['GET', '/api/admin/reviews'],
    ['PATCH', `/api/admin/transactions/${tx.id}/status`, { status: 'completed' }], ['PATCH', '/api/admin/ratings/x', {}],
    ['POST', `/api/admin/transactions/${tx.id}/invoice-link`, {}], ['GET', '/api/admin/overview'],
  ]) {
    assert.equal((await api(m, p, { body })).status, 401, `${m} ${p} tanpa token`);
    assert.equal((await api(m, p, { body, token: budi })).status, 403, `${m} ${p} non-admin`);
    assert.equal((await api(m, p, { body, token: 'palsu' })).status, 401, `${m} ${p} token palsu`);
  }
  assert.equal(tx.status, 'pending');
});

test('6c. admin: cari kode, filter status, detail', async () => {
  const adm = await adminToken();
  const c = await checkout(0);
  const tx = db.transactions.find((t) => t.ref_code === c.json.ref_code);
  await setStatus(adm, tx.id, 'processing');
  const byCode = await api('GET', `/api/admin/transactions?q=${c.json.ref_code.toLowerCase()}`, { token: adm });
  assert.equal(byCode.json.transactions.length, 1);
  const proc = await api('GET', '/api/admin/transactions?status=processing', { token: adm });
  assert.ok(proc.json.transactions.every((t) => t.status === 'processing') && proc.json.transactions.length === 1);
  assert.equal((await api('GET', '/api/admin/transactions?status=bogus', { token: adm })).status, 400);
  const det = await api('GET', `/api/admin/transactions/${tx.id}`, { token: adm });
  assert.equal(det.json.history.length, 2);
  assert.equal(det.json.invoice.has_active_link, true);
});

test('6d. dua admin menekan bersamaan → efek stok tidak ganda', async () => {
  const adm = await adminToken();
  const c = await checkout(3);
  const tx = db.transactions.find((t) => t.ref_code === c.json.ref_code);
  const s0 = db.products[3].stock;
  const rs = await Promise.all([setStatus(adm, tx.id, 'completed'), setStatus(adm, tx.id, 'completed')]);
  assert.equal(db.products[3].stock, s0 - 1);
  assert.equal(db.sales_records.filter((s) => s.transaction_id === tx.id).length, 1);
  assert.ok(rs.every((r) => [200, 409].includes(r.status)));
});

// ---------- 7. & 8. Rating ----------
test('7. rating ditolak jika belum completed (semua status selain completed)', async () => {
  const adm = await adminToken();
  const c = await checkout(0);
  const tx = db.transactions.find((t) => t.ref_code === c.json.ref_code);
  const tok = c.json.invoice.token;
  for (const st of ['pending', 'processing', 'cancelled']) {
    if (st !== 'pending') await setStatus(adm, tx.id, st);
    const r = await rate(tok, { rating: 5, comment: 'bagus' });
    assert.equal(r.status, 409, st);
    assert.match(r.json.error, /selesai|completed/i);
  }
  assert.equal(db.order_ratings?.length ?? 0, 0);
  assert.equal((await view(tok)).json.invoice.can_rate, false);
});

test('7b. trigger database juga menolak rating non-completed (pertahanan berlapis)', async () => {
  const c = await checkout(0);
  const tx = db.transactions.find((t) => t.ref_code === c.json.ref_code);
  const { createClient } = await import('./fake-supabase.mjs');
  const { error } = await createClient().from('order_ratings').insert({ transaction_id: tx.id, rating: 5 });
  assert.equal(error.code, '23514');
});

test('7c. rating tanpa token / token salah / validasi input', async () => {
  const { token } = await completedOrder();
  assert.equal((await rate(undefined, { rating: 5 })).status, 404);
  assert.equal((await rate('Z'.repeat(43), { rating: 5 })).status, 404);
  for (const bad of [0, 6, 4.5, -1, 'abc', null, undefined, [], {}, '5x']) {
    const r = await rate(token, { rating: bad });
    assert.equal(r.status, 400, `rating=${JSON.stringify(bad)}`);
  }
  assert.equal((await rate(token, { rating: 5, comment: 'x'.repeat(1001) })).status, 400);
  assert.equal((await rate(token, { rating: 5, comment: 'kunjungi https://spam.example' })).status, 400);
  assert.equal((await rate(token, { rating: 5, comment: 'ok', website: 'http://bot' })).status, 400);
  assert.equal(db.order_ratings?.length ?? 0, 0);
});

test('8. satu pesanan hanya boleh satu rating (termasuk submit bersamaan)', async () => {
  const { token } = await completedOrder();
  const [r1, r2] = await Promise.all([rate(token, { rating: 5 }), rate(token, { rating: 1 })]);
  assert.deepEqual([r1.status, r2.status].sort(), [201, 409]);
  assert.equal((await rate(token, { rating: 3 })).status, 409);
  assert.equal(db.order_ratings.length, 1);
  const inv = (await view(token)).json.invoice;
  assert.equal(inv.can_rate, false);
  assert.ok(inv.rating && [1, 5].includes(inv.rating.rating));
});

test('8b. komentar opsional; rating tanpa akun/login', async () => {
  const { token } = await completedOrder();
  assert.equal((await view(token)).json.invoice.can_rate, true);
  const r = await rate(token, { rating: 4 }); // tanpa header Authorization, tanpa komentar
  assert.equal(r.status, 201);
  assert.equal(db.order_ratings[0].comment, '');
  assert.equal(db.order_ratings[0].transaction_id, db.transactions.find((t) => t.ref_code === db.order_ratings[0].order_code).id);
});

// ---------- 9. Tampil di toko ----------
test('9. rating tampil di halaman toko (rata-rata, ulasan, per produk) & moderasi', async () => {
  const before = (await api('GET', '/api/storefront')).json;
  const n0 = before.rating_summary.count;
  const { adm, token, c } = await completedOrder(0);
  await rate(token, { rating: 5, comment: 'Mantap sekali, cepat diproses!' });
  const o2 = await completedOrder(0);
  await rate(o2.token, { rating: 3, comment: 'Lumayan' });

  const sf = (await api('GET', '/api/storefront')).json;
  assert.equal(sf.rating_summary.count, n0 + 2);
  assert.ok(sf.recent_reviews.some((r) => r.comment === 'Mantap sekali, cepat diproses!' && r.product_names.includes(c.product.name)));
  assert.ok(sf.recent_reviews.every((r) => !/@/.test(r.reviewer_name)));
  const prod = sf.products.find((p) => p.id === c.product.id);
  assert.ok(prod.rating_count >= 2);
  const legacy = db.testimonials.filter((t) => t.product_id === c.product.id && !t.is_hidden).map((t) => t.rating);
  const expected = Number(([5, 3, ...legacy].reduce((a, b) => a + b, 0) / (2 + legacy.length)).toFixed(1));
  assert.equal(prod.rating_average, expected);

  const detail = (await api('GET', `/api/products/${prod.slug}`)).json;
  assert.ok(detail.testimonials.some((t) => t.comment === 'Mantap sekali, cepat diproses!' && t.verified));

  // moderasi: sembunyikan → hilang dari toko; admin tetap melihat
  const list = (await api('GET', '/api/admin/reviews', { token: adm })).json.reviews;
  const mine = list.find((r) => r.comment === 'Lumayan');
  assert.equal(mine.kind, 'order'); assert.ok(mine.order_code.startsWith('NYCO-')); assert.ok(mine.product_names);
  assert.equal((await api('PATCH', `/api/admin/ratings/${mine.id}`, { token: adm, body: { is_hidden: true, admin_reply: 'Terima kasih' } })).status, 200);
  const sf2 = (await api('GET', '/api/storefront')).json;
  assert.equal(sf2.rating_summary.count, n0 + 1);
  assert.ok(!sf2.recent_reviews.some((r) => r.comment === 'Lumayan'));
  assert.equal((await api('DELETE', `/api/admin/ratings/${mine.id}`, { token: adm })).status, 200);
});

test('9b. ulasan lama (akun) tetap tampil; endpoint lama dihentikan', async () => {
  const sf = (await api('GET', '/api/storefront')).json;
  assert.ok(sf.recent_reviews.some((r) => /Hasil ekspor tajam/.test(r.comment)), 'ulasan lama masih tampil');
  assert.equal(sf.recent_reviews.find((r) => /Stabil dipakai/.test(r.comment)).verified, false, 'ulasan lama tak terverifikasi tidak boleh berlabel terverifikasi');
  const adm = await adminToken();
  const all = (await api('GET', '/api/admin/reviews', { token: adm })).json.reviews;
  assert.ok(all.some((r) => r.kind === 'legacy'));
  const budi = await loginAs('budi@test.com');
  const r = await api('POST', '/api/testimonials', { token: budi, body: { product_id: db.products[0].id, rating: 5, comment: 'tes' } });
  assert.equal(r.status, 410);
  assert.equal((await api('GET', '/api/admin/testimonials', { token: adm })).status, 200); // moderasi lama tetap ada
});

// ---------- Rate limiting ----------
test('RL. rate limit: rating, kegagalan token, checkout', async () => {
  const { token } = await completedOrder();
  const ip = '203.0.113.7';
  const codes = [];
  for (let i = 0; i < 8; i++) codes.push((await rate(token, { rating: 9 }, ip)).status);
  assert.deepEqual(codes.slice(0, 6), [400, 400, 400, 400, 400, 400]);
  assert.equal(codes[6], 429);
  // IP lain tidak terdampak
  assert.equal((await rate(token, { rating: 5 })).status, 201);

  const ip2 = '203.0.113.8';
  const st = [];
  for (let i = 0; i < 22; i++) st.push((await view('B'.repeat(43), ip2)).status);
  assert.equal(st[0], 404); assert.equal(st.at(-1), 429);

  const ip3 = '203.0.113.9';
  const cs = [];
  for (let i = 0; i < 14; i++) cs.push((await api('POST', '/api/checkout', { ip: ip3, body: { items: [{ product_id: db.products[0].id, quantity: 1 }], platform: 'whatsapp' } })).status);
  assert.equal(cs[11], 201); assert.equal(cs[12], 429);
  const res = await api('POST', '/api/checkout', { ip: ip3, body: {} });
  assert.equal(res.headers.get('retry-after'), '600');
});

// ---------- 10. Fitur lama + admin ----------
test('10. login admin & fitur lama tetap berfungsi', async () => {
  const adm = await adminToken();
  assert.equal((await loginAs('budi@test.com')) && true, true);
  const me = await api('GET', '/api/auth/me', { token: adm });
  assert.equal(me.json.user.role, 'admin');
  assert.equal((await api('POST', '/api/auth/login', { body: { email: 'admin@nyco.test', password: 'salah' } })).status >= 400, true);
  for (const p of ['/api/admin/overview', '/api/admin/products', '/api/admin/categories', '/api/admin/vouchers', '/api/admin/sales', '/api/admin/faqs', '/api/admin/settings', '/api/admin/backup', '/api/admin/updates', '/api/admin/warranties', '/api/admin/help', '/api/admin/admins', '/api/admin/testimonials']) {
    assert.equal((await api('GET', p, { token: adm })).status, 200, p);
  }
  for (const p of ['/api/storefront', '/api/products', '/api/help', '/api/updates']) assert.equal((await api('GET', p)).status, 200, p);
  const v = await api('POST', '/api/vouchers/validate', { body: { code: 'HEMAT10', items: [{ product_id: db.products[1].id, quantity: 1 }] } });
  assert.equal(v.status, 200);
  const ov = (await api('GET', '/api/admin/overview', { token: adm })).json;
  assert.equal(typeof ov.stats.processing_orders, 'number');
  // library akun memakai status completed
  const budi = await loginAs('budi@test.com');
  assert.equal((await api('GET', '/api/customer/library', { token: budi })).json.library.length, 1);
});

test('11. kesiapan skema: /api/health?deep=1', async () => {
  const r = await api('GET', '/api/health?deep=1');
  assert.equal(r.json.database.schema_v4_ready, true);
  assert.equal(r.json.ok, true);
});
