// Tes Supabase Storage: Worker ASLI + Supabase & Storage TIRUAN (in-memory). Bukan Supabase sungguhan.
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { worker, env, api, db, reset, freshIp, adminToken, loginAs } from './harness.mjs';
import { objects, buckets, fetchPublic, fetchSigned, signedTokens, storageCalls } from './fake-supabase.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
beforeEach(() => reset());

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPG = [0xff, 0xd8, 0xff, 0xe0];
const ZIP = [0x50, 0x4b, 0x03, 0x04];
const bytesOf = (head, total = 64) => { const b = new Uint8Array(total); b.set(head); for (let i = head.length; i < total; i++) b[i] = i % 251; return b; };

// Kirim multipart ke Worker seperti browser.
async function send(method, p, token, { name = 'x.png', type = 'image/png', bytes = bytesOf(PNG), folder, omitFile = false } = {}) {
  const fd = new FormData();
  if (!omitFile) fd.append('file', new File([bytes], name, { type }));
  if (folder !== undefined) fd.append('folder', folder);
  const headers = { 'CF-Connecting-IP': freshIp() };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await worker.fetch(new Request(`http://test.local${p}`, { method, headers, body: fd }), env);
  const text = await res.text(); let json = null; try { json = JSON.parse(text); } catch {}
  return { status: res.status, json, text };
}
const upImage = (tok, o) => send('POST', '/api/admin/upload', tok, o);
const upFile = (tok, o) => send('POST', '/api/admin/upload-file', tok, { name: 'app.apk', type: 'application/vnd.android.package-archive', bytes: bytesOf(ZIP, 2048), ...o });
const budi = () => loginAs('budi@test.com');
const productOfBudi = () => db.products[3]; // pesanan completed milik Budi di seed
const objKeys = (bucket) => [...objects.keys()].filter((k) => k.startsWith(`${bucket}/`));

// ---------- GAMBAR → bucket publik ----------
test('S1. admin unggah gambar → tersimpan di "Nyco assets", URL publik Supabase, bisa ditampilkan tanpa login', async () => {
  const adm = await adminToken();
  const r = await upImage(adm, { folder: 'icons' });
  assert.equal(r.status, 201, r.text);
  assert.match(r.json.url, /^http:\/\/fake\/storage\/v1\/object\/public\/Nyco%20assets\/icons\/\d+-[0-9a-f]{12}\.png$/);
  assert.match(r.json.key, /^icons\//);
  assert.equal(objKeys('Nyco assets').length, 1);
  assert.equal(objKeys('nyco file').length, 0);
  const shown = fetchPublic(r.json.url); // = browser tanpa kunci apapun
  assert.equal(shown.status, 200);
  assert.equal(shown.contentType, 'image/png');
  assert.deepEqual([...shown.bytes.slice(0, 8)], PNG);
});

test('S2. URL lama /media/<key> dialihkan ke URL publik Supabase (tanpa R2); key berbahaya ditolak', async () => {
  const get = (p) => worker.fetch(new Request(`http://t.local${p}`), env);
  const ok = await get('/media/products/1699999999-ab12cd34.jpg');
  assert.equal(ok.status, 302);
  assert.equal(ok.headers.get('Location'), 'http://fake/storage/v1/object/public/Nyco%20assets/products/1699999999-ab12cd34.jpg');
  for (const bad of ['/media/..%2f..%2fetc%2fpasswd', '/media/%00x', '/media/', '/media/a%5Cb.png', '/media/%E0%A4%A', '/media/a%2F..%2F..%2Fb.png']) {
    assert.equal((await get(bad)).status, 404, bad);
  }
  // "a/../b.png" dinormalkan parser URL menjadi "/media/b.png": tetap di dalam bucket, tidak bisa keluar.
  assert.equal((await get('/media/a/../b.png')).headers.get('Location'), 'http://fake/storage/v1/object/public/Nyco%20assets/b.png');
});

test('S3. hapus gambar: berhasil bila tidak dipakai; ditolak (409) bila masih dipakai produk', async () => {
  const adm = await adminToken();
  const a = await upImage(adm, { folder: 'products' });
  const b = await upImage(adm, { folder: 'products' });
  db.products[0].icon_url = b.json.url; // b dipakai produk
  const del = (body) => api('DELETE', '/api/admin/upload', { token: adm, body });
  const used = await del({ url: b.json.url });
  assert.equal(used.status, 409);
  assert.equal(fetchPublic(b.json.url).status, 200);
  const free = await del({ url: a.json.url });
  assert.equal(free.status, 200, free.text);
  assert.equal(fetchPublic(a.json.url).status, 404);
  assert.equal((await del({ url: a.json.url })).status, 404); // sudah tidak ada
  assert.equal((await del({ url: 'https://evil.example/x.png' })).status, 400); // bukan file kelolaan
  assert.equal((await del({ ref: 'nycofile:../../x' })).status, 400);
});

// ---------- FILE PRIVAT → bucket privat + signed URL ----------
test('S4. unggah APK → bucket privat "nyco file"; URL publiknya TIDAK bisa dibuka', async () => {
  const adm = await adminToken();
  const r = await upFile(adm, { name: 'Lumina Pro v2.4 (final).apk' });
  assert.equal(r.status, 201, r.text);
  assert.match(r.json.ref, /^nycofile:files\/[0-9a-f]{16}-Lumina-Pro-v2.4-final.apk$/);
  assert.equal(r.json.bucket, 'nyco file');
  assert.equal(objKeys('nyco file').length, 1);
  assert.equal(objKeys('Nyco assets').length, 0);
  const guess = `http://fake/storage/v1/object/public/nyco%20file/${r.json.path}`;
  assert.notEqual(fetchPublic(guess).status, 200, 'bucket privat tidak boleh dilayani lewat URL publik');
  assert.equal(objects.get(`nyco file/${r.json.path}`).contentType, 'application/vnd.android.package-archive');
});

test('S5. admin membuat signed URL → file terunduh utuh; token palsu & kedaluwarsa ditolak', async () => {
  const adm = await adminToken();
  const up = await upFile(adm, { bytes: bytesOf(ZIP, 4096) });
  const p = db.products[0]; p.download_url = up.json.ref;
  const r = await api('GET', `/api/admin/products/${p.id}/download-link`, { token: adm });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.expires_in, 120);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  const got = fetchSigned(r.json.url);
  assert.equal(got.status, 200);
  assert.equal(got.bytes.length, 4096);
  assert.match(got.disposition, /filename="app\.apk"/);
  assert.equal(fetchSigned(r.json.url.replace(/token=[^&]+/, 'token=st_palsu')).status, 400);
  for (const t of signedTokens.values()) t.exp = Date.now() - 1; // simulasi waktu lewat
  assert.equal(fetchSigned(r.json.url).status, 400);
});

test('S6. pembeli sah (pesanan completed) mendapat signed URL dan bisa mengunduh', async () => {
  const adm = await adminToken();
  const up = await upFile(adm, { bytes: bytesOf(ZIP, 3000) });
  productOfBudi().download_url = up.json.ref;
  const r = await api('GET', `/api/customer/download/${productOfBudi().id}`, { token: await budi() });
  assert.equal(r.status, 200, r.text);
  assert.equal(fetchSigned(r.json.url).bytes.length, 3000);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  // Library tidak membocorkan referensi privat, tetapi memberi tanda untuk tombol Unduh
  const lib = await api('GET', '/api/customer/library', { token: await budi() });
  const row = lib.json.library.find((l) => l.product_id === productOfBudi().id);
  assert.equal(row.download_url, '');
  assert.equal(row.private_download, true);
  assert.ok(!lib.text.includes('nycofile'));
});

test('S7. akses tanpa otorisasi ditolak', async () => {
  const adm = await adminToken();
  const up = await upFile(adm);
  const prod = productOfBudi(); prod.download_url = up.json.ref;
  const url = `/api/customer/download/${prod.id}`;
  assert.equal((await api('GET', url)).status, 401, 'tanpa login');
  assert.equal((await api('GET', url, { token: 'sampah' })).status, 401, 'token palsu');
  // pengguna login yang BUKAN pembeli
  const reg = await api('POST', '/api/auth/register', { body: { email: 'orang@test.com', password: 'rahasia123', full_name: 'Orang' } });
  assert.equal((await api('GET', url, { token: reg.json.session.access_token })).status, 403, 'bukan pembeli');
  // pembeli dengan pesanan masih pending / cancelled
  const tx = db.transactions.find((t) => t.user_id && t.items.some((i) => i.product_id === prod.id));
  for (const st of ['pending', 'processing', 'cancelled']) {
    tx.status = st;
    assert.equal((await api('GET', url, { token: await budi() })).status, 403, st);
  }
  // pembeli produk A tidak bisa mengunduh produk B
  tx.status = 'completed';
  const other = db.products[1]; other.download_url = up.json.ref;
  assert.equal((await api('GET', `/api/customer/download/${other.id}`, { token: await budi() })).status, 403);
  assert.equal((await api('GET', '/api/customer/download/bukan-uuid', { token: await budi() })).status, 400);
  // link download admin hanya untuk admin
  assert.equal((await api('GET', `/api/admin/products/${prod.id}/download-link`)).status, 401);
  assert.equal((await api('GET', `/api/admin/products/${prod.id}/download-link`, { token: await budi() })).status, 403);
  assert.equal(storageCalls.filter((c) => c[0] === 'sign').length, 0, 'tidak ada signed URL dibuat untuk yang tidak sah');
});

test('S8. hanya admin terautentikasi yang bisa mengunggah dan menghapus', async () => {
  const bud = await budi();
  for (const tok of [null, 'sampah', bud]) {
    const want = tok === bud ? 403 : 401;
    assert.equal((await upImage(tok)).status, want);
    assert.equal((await upFile(tok)).status, want);
    assert.equal((await api('DELETE', '/api/admin/upload', { token: tok, body: { url: 'x' } })).status, want);
  }
  assert.equal(objects.size, 0);
  assert.equal(storageCalls.length, 0);
});

// ---------- VALIDASI ----------
test('S9. gambar: tipe, isi, ukuran, folder divalidasi', async () => {
  const adm = await adminToken();
  const bad = async (o, status) => { const r = await upImage(adm, o); assert.equal(r.status, status, JSON.stringify([o.name, o.type, r.text])); };
  await bad({ name: 'a.svg', type: 'image/svg+xml', bytes: new TextEncoder().encode('<svg onload=alert(1)/>') }, 400);
  await bad({ name: 'a.png', type: 'text/html', bytes: bytesOf(PNG) }, 400);
  await bad({ name: 'a.png', type: 'image/png', bytes: new TextEncoder().encode('<script>alert(1)</script>') }, 400); // label png, isi bukan png
  await bad({ name: 'a.png', type: 'image/jpeg', bytes: bytesOf(PNG) }, 400); // isi png diaku jpeg
  await bad({ name: 'a.png', type: 'image/png', bytes: new Uint8Array(0) }, 400);
  await bad({ name: 'a.png', type: 'image/png', bytes: bytesOf(PNG, 5 * 1024 * 1024 + 1) }, 413);
  await bad({ folder: '../../etc' }, 400);
  await bad({ folder: 'rahasia' }, 400);
  await bad({ omitFile: true }, 400);
  assert.equal(objects.size, 0, 'tidak ada yang tersimpan');
  const okJpg = await upImage(adm, { name: 'f.jpg', type: 'image/jpeg', bytes: bytesOf(JPG), folder: 'banners' });
  assert.equal(okJpg.status, 201); assert.match(okJpg.json.key, /^banners\/.+\.jpg$/);
  const exact = await upImage(adm, { bytes: bytesOf(PNG, 5 * 1024 * 1024) });
  assert.equal(exact.status, 201, 'tepat 5 MB boleh');
});

test('S10. file privat: ekstensi, MIME, isi, ukuran, nama file divalidasi', async () => {
  const adm = await adminToken();
  const bad = async (o, status, label) => { const r = await upFile(adm, o); assert.equal(r.status, status, `${label}: ${r.text}`); };
  await bad({ name: 'virus.exe', type: 'application/octet-stream' }, 400, 'exe');
  await bad({ name: 'x.html', type: 'text/html' }, 400, 'html');
  await bad({ name: 'x.apk.php', type: 'application/octet-stream' }, 400, 'php');
  await bad({ name: 'noext', type: 'application/octet-stream' }, 400, 'tanpa ekstensi');
  await bad({ name: 'x.apk', type: 'text/html' }, 400, 'mime tak cocok');
  await bad({ name: 'x.apk', type: 'image/png' }, 400, 'mime gambar');
  await bad({ name: 'x.apk', bytes: new TextEncoder().encode('<html>bukan apk</html>') }, 400, 'isi bukan zip');
  await bad({ name: 'x.pdf', type: 'application/pdf', bytes: bytesOf(ZIP) }, 400, 'pdf palsu');
  await bad({ name: 'x.apk', bytes: new Uint8Array(0) }, 400, 'kosong');
  await bad({ omitFile: true }, 400, 'tanpa file');
  env.MAX_PRIVATE_UPLOAD_MB = '1';
  try { await bad({ name: 'big.apk', bytes: bytesOf(ZIP, 1024 * 1024 + 1) }, 413, 'terlalu besar'); }
  finally { delete env.MAX_PRIVATE_UPLOAD_MB; }
  assert.equal(objects.size, 0);
  // nama berbahaya → tetap menghasilkan path aman buatan server
  for (const name of ['../../etc/passwd.apk', '..\\..\\win.apk', 'a b/c\u0000d.apk', 'نام.apk', '.apk.apk', 'x'.repeat(300) + '.apk']) {
    const r = await upFile(adm, { name });
    assert.equal(r.status, 201, `${name}: ${r.text}`);
    assert.match(r.json.path, /^files\/[0-9a-f]{16}-[A-Za-z0-9._-]{1,60}\.apk$/, name);
    assert.ok(!r.json.path.includes('..'));
  }
  const pdf = await upFile(adm, { name: 'Panduan.PDF', type: 'application/pdf', bytes: new TextEncoder().encode('%PDF-1.7 isi') });
  assert.equal(pdf.status, 201);
  const zip = await upFile(adm, { name: 'paket.zip', type: 'application/zip' });
  assert.equal(zip.status, 201);
});

test('S11. download_url produk: referensi privat harus valid; skema berbahaya ditolak; http lama tetap boleh', async () => {
  const adm = await adminToken(); const p = db.products[0];
  const put = (download_url) => api('PUT', `/api/admin/products/${p.id}`, { token: adm, body: { download_url } });
  for (const bad of ['nycofile:../../x', 'nycofile:/abs', 'nycofile:a//b', 'nycofile:', 'javascript:alert(1)', ' JavaScript:alert(1)', 'data:text/html,x']) {
    assert.equal((await put(bad)).status, 400, bad);
  }
  assert.equal((await put('nycofile:files/0123456789abcdef-app.apk')).status, 200);
  assert.equal((await put('https://drive.example/file/abc')).status, 200);
  assert.equal((await put('')).status, 200);
  const create = await api('POST', '/api/admin/products', { token: adm, body: { name: 'Baru', download_url: 'nycofile:../x' } });
  assert.equal(create.status, 400);
});

// ---------- KEBOCORAN download_url ----------
test('S12. download_url / referensi privat tidak pernah muncul di API publik', async () => {
  const adm = await adminToken();
  const up = await upFile(adm);
  for (const p of db.products) p.download_url = up.json.ref;
  db.products[1].download_url = 'https://drive.example/rahasia-legacy';
  const slug = db.products[0].slug;
  for (const p of ['/api/storefront', '/api/products', `/api/products/${slug}`, `/api/products/${db.products[0].id}`, '/api/updates', '/api/help']) {
    const r = await api('GET', p);
    assert.equal(r.status, 200, p);
    assert.ok(!r.text.includes('download_url'), `${p} membocorkan download_url`);
    assert.ok(!r.text.includes('nycofile'), `${p} membocorkan referensi privat`);
    assert.ok(!r.text.includes('rahasia-legacy'), `${p} membocorkan tautan lama`);
  }
  // admin tetap melihatnya (butuh untuk mengedit)
  const a = await api('GET', '/api/admin/products', { token: adm });
  assert.ok(a.json.products.every((x) => 'download_url' in x));
});

test('S13. produk lama dengan tautan http tetap berfungsi untuk pembeli sah (kompatibilitas)', async () => {
  productOfBudi().download_url = 'https://drive.example/lama.apk';
  const lib = await api('GET', '/api/customer/library', { token: await budi() });
  const row = lib.json.library.find((l) => l.product_id === productOfBudi().id);
  assert.equal(row.download_url, 'https://drive.example/lama.apk');
  assert.equal(row.private_download, false);
  const r = await api('GET', `/api/customer/download/${productOfBudi().id}`, { token: await budi() });
  assert.equal(r.status, 200);
  assert.deepEqual([r.json.url, r.json.external], ['https://drive.example/lama.apk', true]);
  productOfBudi().download_url = '';
  assert.equal((await api('GET', `/api/customer/download/${productOfBudi().id}`, { token: await budi() })).status, 404);
});

test('S14. file privat hilang dari penyimpanan → 404 rapi (bukan error 500)', async () => {
  productOfBudi().download_url = 'nycofile:files/0123456789abcdef-hilang.apk';
  const r = await api('GET', `/api/customer/download/${productOfBudi().id}`, { token: await budi() });
  assert.equal(r.status, 404);
});

// ---------- HAPUS PRODUK ----------
test('S15. hapus produk menghapus file miliknya, tetapi TIDAK file yang masih dipakai produk lain', async () => {
  const adm = await adminToken();
  const icon = await upImage(adm, { folder: 'icons' });
  const shot = await upImage(adm, { folder: 'screens' });
  const apk = await upFile(adm);
  const unrelated = await upImage(adm, { folder: 'products' });
  const p = db.products[7];
  Object.assign(p, { icon_url: icon.json.url, download_url: apk.json.ref });
  db.product_images.push({ id: 'img1', product_id: p.id, image_url: shot.json.url, sort_order: 0 });

  // salinan produk berbagi ikon + file privat yang sama
  const dup = await api('POST', `/api/admin/products/${p.id}/duplicate`, { token: adm });
  assert.equal(dup.status, 201);
  const d1 = await api('DELETE', `/api/admin/products/${p.id}`, { token: adm });
  assert.equal(d1.status, 200);
  assert.deepEqual(d1.json.files, { deleted: 1, kept: 2, failed: 0 }); // screenshot terhapus; ikon & APK dipertahankan
  assert.equal(fetchPublic(icon.json.url).status, 200);
  assert.equal(objects.has(`nyco file/${apk.json.path}`), true);
  assert.equal(fetchPublic(shot.json.url).status, 404);

  // menghapus salinan terakhir → file ikon & APK ikut terhapus
  const d2 = await api('DELETE', `/api/admin/products/${dup.json.product.id}`, { token: adm });
  assert.deepEqual(d2.json.files, { deleted: 2, kept: 0, failed: 0 });
  assert.equal(objects.has(`nyco file/${apk.json.path}`), false);
  assert.equal(fetchPublic(icon.json.url).status, 404);
  assert.equal(fetchPublic(unrelated.json.url).status, 200, 'file lain tidak tersentuh');
});

test('S16. hapus produk tidak menyentuh file milik orang lain / eksternal / logo toko', async () => {
  const adm = await adminToken();
  const logo = await upImage(adm, { folder: 'brand' });
  db.store_settings[0].logo_url = logo.json.url;
  const p = db.products[8];
  p.icon_url = logo.json.url; // ikon produk kebetulan memakai file yang sama dengan logo toko
  p.download_url = 'https://drive.example/eksternal.apk';
  const r = await api('DELETE', `/api/admin/products/${p.id}`, { token: adm });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.files, { deleted: 0, kept: 1, failed: 0 });
  assert.equal(fetchPublic(logo.json.url).status, 200);
  assert.equal(storageCalls.filter((c) => c[0] === 'remove').length, 0);
  // produk legacy dengan ikon /media/ dan tautan acak non-Storage: tidak ada panggilan hapus berbahaya
  const q = db.products[0]; q.icon_url = 'https://cdn.lain.example/x.png'; q.download_url = 'nycofile:../../x';
  assert.equal((await api('DELETE', `/api/admin/products/${q.id}`, { token: adm })).status, 200);
  assert.equal(storageCalls.filter((c) => c[0] === 'remove').length, 0);
});

// ---------- KONFIGURASI ----------
test('S17. health?deep=1 memeriksa bucket: gambar harus publik, file harus privat', async () => {
  const h1 = await api('GET', '/api/health?deep=1');
  assert.equal(h1.json.storage.ok, true, h1.text);
  assert.deepEqual([h1.json.storage.assets.public, h1.json.storage.files.public], [true, false]);
  buckets.get('nyco file').public = true; // salah konfigurasi: bucket privat dibuat publik
  const h2 = await api('GET', '/api/health?deep=1');
  assert.equal(h2.json.storage.files.ok, false);
  assert.equal(h2.json.ok, false);
  buckets.delete('Nyco assets');
  assert.equal((await api('GET', '/api/health?deep=1')).json.storage.assets.exists, false);
  const adm = await adminToken();
  const r = await upImage(adm);
  assert.equal(r.status, 502, 'bucket tidak ada → error jelas, bukan 500');
});

test('S18. bucket dapat diganti lewat variabel opsional; nilai bawaan sesuai permintaan', async () => {
  buckets.set('custom-assets', { public: true });
  env.SUPABASE_BUCKET_ASSETS = 'custom-assets';
  try {
    const r = await upImage(await adminToken());
    assert.equal(r.status, 201);
    assert.match(r.json.url, /\/public\/custom-assets\//);
  } finally { delete env.SUPABASE_BUCKET_ASSETS; }
});

test('S19. tidak ada sisa R2 di kode / konfigurasi, dan tidak ada kunci rahasia di frontend', () => {
  const worker = fs.readFileSync(path.join(root, 'worker/src/index.js'), 'utf8');
  assert.ok(!/NYCO_BUCKET|R2_PUBLIC_URL|r2_buckets|\.writeHttpMetadata|env\.NYCO/i.test(worker), 'Worker masih memakai R2');
  const toml = fs.readFileSync(path.join(root, 'wrangler.toml'), 'utf8');
  assert.ok(!/r2_buckets|NYCO_BUCKET/i.test(toml), 'wrangler.toml masih memuat R2');
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  for (const f of walk(path.join(root, 'dist')).filter((x) => /\.(js|html|css)$/.test(x))) {
    const t = fs.readFileSync(f, 'utf8');
    assert.ok(!/eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/.test(t), `JWT/kunci terdeteksi di ${f}`);
    assert.ok(!/NYCO_BUCKET|r2\.dev|r2\.cloudflarestorage/i.test(t), `sisa R2 di ${f}`);
  }
});
