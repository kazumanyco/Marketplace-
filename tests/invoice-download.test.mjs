// Tes download file privat lewat tautan invoice (pembeli tanpa akun). Worker ASLI + Supabase/Storage TIRUAN.
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { worker, env, api, db, reset, freshIp, checkout, adminToken, setStatus } from './harness.mjs';
import { objects, buckets, fetchPublic, fetchSigned, storageCalls } from './fake-supabase.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
beforeEach(() => reset());

const ZIP = [0x50, 0x4b, 0x03, 0x04];
const bytesOf = (n) => { const b = new Uint8Array(n); b.set(ZIP); for (let i = 4; i < n; i++) b[i] = i % 251; return b; };
async function uploadApk(adm, size = 2048, name = 'Lumina.apk') {
  const fd = new FormData(); fd.append('file', new File([bytesOf(size)], name, { type: 'application/vnd.android.package-archive' }));
  const res = await worker.fetch(new Request('http://test.local/api/admin/upload-file', { method: 'POST', headers: { Authorization: `Bearer ${adm}`, 'CF-Connecting-IP': freshIp() }, body: fd }), env);
  return { status: res.status, json: await res.json() };
}
const dl = (body, ip) => api('POST', '/api/invoice/download', { body, ip });
const view = (token, ip) => api('POST', '/api/invoice', { body: { token }, ip });
const signedCount = () => storageCalls.filter((c) => c[0] === 'sign').length;
const TOKEN = () => 'A'.repeat(43);

// Pembeli tanpa akun: checkout → (opsional) admin set status → file terpasang di produk.
async function guestOrder({ status = 'completed', fileSize = 2048, attach = true } = {}) {
  const adm = await adminToken();
  const c = await checkout(0);
  assert.equal(c.status, 201);
  const tx = db.transactions.find((t) => t.ref_code === c.json.ref_code);
  assert.equal(tx.user_id, null, 'pesanan tanpa akun');
  let up = null;
  if (attach) { up = await uploadApk(adm, fileSize); assert.equal(up.status, 201); db.products[0].download_url = up.json.ref; }
  if (status !== 'pending') assert.equal((await setStatus(adm, tx.id, status)).status, 200);
  return { adm, tx, token: c.json.invoice.token, code: c.json.ref_code, up };
}

test('D1. pesanan selesai: invoice menampilkan item yang bisa diunduh, unduhan berhasil dan utuh', async () => {
  const { token, up } = await guestOrder({ fileSize: 4096 });
  const v = await view(token);
  assert.equal(v.status, 200);
  assert.deepEqual(v.json.invoice.downloads, [{ index: 0, name: db.products[0].name }]);
  assert.ok(!v.text.includes('nycofile') && !v.text.includes('download_url') && !v.text.includes(up.json.path), 'tidak membocorkan referensi file');
  const r = await dl({ token, item_index: 0 });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.equal(r.json.expires_in, 120);
  const got = fetchSigned(r.json.url);
  assert.equal(got.status, 200);
  assert.equal(got.bytes.length, 4096);
  assert.match(got.disposition, /filename="Lumina\.apk"/);
});

test('D2. pesanan belum selesai (pending/processing/cancelled): tidak ada unduhan & ditolak 403', async () => {
  for (const st of ['pending', 'processing', 'cancelled']) {
    reset();
    const { token } = await guestOrder({ status: st });
    assert.deepEqual((await view(token)).json.invoice.downloads, [], st);
    assert.equal((await dl({ token, item_index: 0 })).status, 403, st);
  }
  assert.equal(signedCount(), 0);
});

test('D3. status dikembalikan dari completed → akses langsung dicabut', async () => {
  const { adm, tx, token } = await guestOrder();
  assert.equal((await dl({ token, item_index: 0 })).status, 200);
  assert.equal((await setStatus(adm, tx.id, 'cancelled')).status, 200);
  assert.equal((await dl({ token, item_index: 0 })).status, 403);
  assert.deepEqual((await view(token)).json.invoice.downloads, []);
});

test('D4. kode pesanan (NYCO-XXXXXX) BUKAN kredensial; token tebakan/rusak ditolak', async () => {
  const { code, tx } = await guestOrder();
  const bad = [{ token: code }, { order_code: code }, { token: code, order_code: code }, { token: tx.id }, { token: TOKEN() },
    { token: 'x' }, { token: '' }, { token: null }, { token: ['a'] }, {}, null];
  for (const b of bad) {
    const r = await dl(b === null ? undefined : { item_index: 0, ...b });
    assert.ok([404, 400].includes(r.status), JSON.stringify(b) + ' → ' + r.status);
    assert.notEqual(r.status, 200);
  }
  assert.equal(signedCount(), 0);
});

test('D5. token dari URL query / metode GET tidak diterima', async () => {
  const { token } = await guestOrder();
  assert.equal((await api('GET', `/api/invoice/download?token=${token}&item_index=0`)).status, 404);
  assert.equal((await api('POST', `/api/invoice/download?token=${token}`, { body: { item_index: 0 } })).status, 404);
  assert.equal(signedCount(), 0);
});

test('D6. brute force: 20 token salah dari satu IP → diblokir 429, bahkan untuk token valid; IP lain tetap bisa', async () => {
  const { token } = await guestOrder();
  const ip = '203.0.113.7';
  for (let i = 0; i < 20; i++) {
    const g = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'[b & 63]).join('').slice(0, 43);
    assert.equal((await dl({ token: g, item_index: 0 }, ip)).status, 404);
  }
  const blocked = await dl({ token, item_index: 0 }, ip);
  assert.equal(blocked.status, 429);
  assert.ok(blocked.headers.get('retry-after'));
  assert.equal((await view(token, ip)).status, 429, 'pembatasan yang sama dengan invoice yang sudah ada');
  assert.equal((await dl({ token, item_index: 0 }, '203.0.113.99')).status, 200);
});

test('D7. batas per token: maksimal 10 tautan unduh per jam (dari IP yang sama)', async () => {
  const { token } = await guestOrder();
  const ip = '198.51.100.5';
  for (let i = 0; i < 10; i++) assert.equal((await dl({ token, item_index: 0 }, ip)).status, 200, `ke-${i + 1}`);
  const r = await dl({ token, item_index: 0 }, ip);
  assert.equal(r.status, 429);
  assert.equal(signedCount(), 10);
});

test('D8. batas permintaan umum: 20 per 10 menit per IP', async () => {
  const { token } = await guestOrder();
  const ip = '198.51.100.77';
  let ok = 0, limited = 0;
  for (let i = 0; i < 24; i++) { const s = (await dl({ token, item_index: 0 }, ip)).status; if (s === 200) ok++; else if (s === 429) limited++; }
  assert.equal(ok, 10); // dibatasi lebih dulu oleh batas per token
  assert.equal(limited, 14);
});

test('D9. token kedaluwarsa → 410; token dicabut → 404; tautan baru dari admin berfungsi', async () => {
  const { adm, tx, token } = await guestOrder();
  db.invoice_tokens[0].expires_at = new Date(Date.now() - 1000).toISOString();
  assert.equal((await dl({ token, item_index: 0 })).status, 410);
  db.invoice_tokens[0].expires_at = new Date(Date.now() + 86400000).toISOString();
  assert.equal((await dl({ token, item_index: 0 })).status, 200);
  const nl = await api('POST', `/api/admin/transactions/${tx.id}/invoice-link`, { token: adm });
  assert.equal(nl.status, 201);
  assert.equal((await dl({ token, item_index: 0 })).status, 404, 'token lama dicabut');
  assert.equal((await dl({ token: nl.json.token, item_index: 0 })).status, 200);
});

test('D10. item_index divalidasi: hanya item milik pesanan itu', async () => {
  const { token } = await guestOrder();
  for (const idx of [-1, 1, 2, 99, 1.5, '0', 'a', null, undefined, NaN, [0], { a: 1 }]) {
    const r = await dl({ token, item_index: idx });
    assert.equal(r.status, 400, String(JSON.stringify(idx)));
  }
  assert.equal(signedCount(), 0);
});

test('D11. token pesanan A tidak bisa mengambil file produk yang bukan di pesanannya', async () => {
  const adm = await adminToken();
  const a = await guestOrder();
  const upB = await uploadApk(adm, 999, 'Rahasia-B.apk');
  db.products[1].download_url = upB.json.ref; // produk lain, bukan bagian pesanan A
  const bad = await dl({ token: a.token, item_index: 1 });
  assert.equal(bad.status, 400);
  const own = await dl({ token: a.token, item_index: 0 });
  assert.equal(own.status, 200);
  assert.equal(fetchSigned(own.json.url).bytes.length, 2048, 'hanya file produk A');
  assert.ok(!JSON.stringify(own.json).includes('Rahasia-B'));
});

test('D12. produk tanpa file → tidak ditawarkan dan 404; tautan eksternal lama tetap berfungsi; file hilang → 404', async () => {
  const o = await guestOrder({ attach: false });
  db.products[0].download_url = ''; // seed memberi tautan contoh; kosongkan agar benar-benar tanpa file
  assert.deepEqual((await view(o.token)).json.invoice.downloads, []);
  assert.equal((await dl({ token: o.token, item_index: 0 })).status, 404);

  db.products[0].download_url = 'https://drive.example/lama.apk';
  assert.equal((await view(o.token)).json.invoice.downloads.length, 1);
  const ext = await dl({ token: o.token, item_index: 0 });
  assert.deepEqual([ext.status, ext.json.url, ext.json.external], [200, 'https://drive.example/lama.apk', true]);

  db.products[0].download_url = 'nycofile:files/0123456789abcdef-hilang.apk';
  assert.equal((await dl({ token: o.token, item_index: 0 })).status, 404);
});

test('D13. produk dihapus setelah pesanan selesai → 404 rapi, tanpa error 500', async () => {
  const { adm, token } = await guestOrder();
  db.products.splice(0, 1);
  const r = await dl({ token, item_index: 0 });
  assert.equal(r.status, 404);
});

test('D14. checkout & invoice lama tetap sama: kolom lama utuh, pembayaran/rating tetap berjalan', async () => {
  const { token } = await guestOrder();
  const inv = (await view(token)).json.invoice;
  for (const k of ['order_code', 'status', 'items', 'total_amount', 'timeline', 'can_rate', 'contact_links', 'invoice_expires_at']) assert.ok(k in inv, k);
  assert.ok(!('id' in inv) && !('user_id' in inv) && !('transaction_id' in inv));
  assert.ok(inv.items.every((i) => !('product_id' in i)), 'ID produk tidak diekspos');
  const rate = await api('POST', '/api/invoice/rating', { body: { token, rating: 5, comment: 'Mantap' } });
  assert.equal(rate.status, 201);
});

test('D15. bucket file privat tidak pernah dipublikkan: tidak ada kode yang mengubah bucket, URL publik tetap ditolak', async () => {
  const { token, up } = await guestOrder();
  const r = await dl({ token, item_index: 0 });
  assert.equal(r.status, 200);
  assert.equal(buckets.get('nyco file').public, false);
  assert.notEqual(fetchPublic(`http://fake/storage/v1/object/public/nyco%20file/${up.json.path}`).status, 200);
  assert.ok(!r.json.url.includes('/public/'), 'signed URL, bukan URL publik');
  const src = fs.readFileSync(path.join(root, 'worker/src/index.js'), 'utf8');
  assert.ok(!/createBucket|updateBucket|emptyBucket|deleteBucket|getPublicUrl/.test(src), 'Worker tidak mengelola/mempublikkan bucket');
  assert.ok(!objects.has(`Nyco assets/${up.json.path}`), 'file privat tidak ada di bucket publik');
});

test('D16. kunci rahasia tidak muncul di frontend atau respons invoice', async () => {
  const { token } = await guestOrder();
  const r = await dl({ token, item_index: 0 });
  assert.ok(!r.text.includes(env.SUPABASE_SERVICE_ROLE_KEY === 'x' ? 'service_role' : env.SUPABASE_SERVICE_ROLE_KEY));
  const inv = fs.readFileSync(path.join(root, 'dist/js/pages/invoice.js'), 'utf8');
  assert.ok(!/service_role|SERVICE_ROLE|eyJ[A-Za-z0-9_-]{20,}/.test(inv));
});

test('D17. batas ukuran keras 50 MB (variabel env tidak bisa menaikkan) dan format hanya APK/XAPK/APKS/ZIP/PDF', async () => {
  const adm = await adminToken();
  const MB = 1024 * 1024;
  env.MAX_PRIVATE_UPLOAD_MB = '500';
  try {
    assert.equal((await uploadApk(adm, 50 * MB)).status, 201, 'tepat 50 MB boleh');
    assert.equal((await uploadApk(adm, 50 * MB + 1)).status, 413, '50 MB + 1 byte ditolak walau env 500');
  } finally { delete env.MAX_PRIVATE_UPLOAD_MB; }
  const send = async (name, type, bytes) => {
    const fd = new FormData(); fd.append('file', new File([bytes], name, { type }));
    return (await worker.fetch(new Request('http://test.local/api/admin/upload-file', { method: 'POST', headers: { Authorization: `Bearer ${adm}`, 'CF-Connecting-IP': freshIp() }, body: fd }), env)).status;
  };
  for (const ok of ['a.apk', 'a.xapk', 'a.apks', 'a.zip']) assert.equal(await send(ok, 'application/octet-stream', bytesOf(100)), 201, ok);
  assert.equal(await send('a.pdf', 'application/pdf', new TextEncoder().encode('%PDF-1.4 x')), 201);
  for (const bad of ['a.exe', 'a.rar', 'a.7z', 'a.obb', 'a.jar', 'a.sh', 'a.html', 'a.svg', 'a.apk.exe', 'a.docx']) assert.equal(await send(bad, 'application/octet-stream', bytesOf(100)), 400, bad);
});

test('D18. kegagalan di endpoint invoice lain ikut dihitung: 20 tebakan di /api/invoice memblokir download dari IP yang sama', async () => {
  const { token } = await guestOrder();
  const ip = '192.0.2.44';
  for (let i = 0; i < 20; i++) assert.equal((await view(`${'B'.repeat(42)}${i % 10}`, ip)).status, 404);
  assert.equal((await dl({ token, item_index: 0 }, ip)).status, 429);
  assert.equal(signedCount(), 0);
  assert.equal((await dl({ token, item_index: 0 }, '192.0.2.45')).status, 200);
});
