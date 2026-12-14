# NYCO STORE — Supabase Storage (pengganti Cloudflare R2)

Semua file kini disimpan di Supabase Storage. Tidak ada lagi binding/variabel R2.

| Bucket (bawaan) | Visibilitas | Isi | Cara diakses |
|---|---|---|---|
| `Nyco assets` | **Publik** | gambar produk, ikon, screenshot, banner, logo, thumbnail, testimoni | URL publik Supabase (`…/storage/v1/object/public/Nyco%20assets/<path>`) |
| `nyco file` | **Privat** | APK & file digital | Hanya lewat **signed URL 120 detik** yang dibuat Worker setelah otorisasi |

## 1. Variabel di Cloudflare (Workers & Pages → Worker → Settings → Variables and Secrets)

Wajib (sudah ada): `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (Secret), `ADMIN_EMAILS`.

Opsional (ada nilai bawaan, isi hanya bila perlu):

| Variabel | Bawaan | Fungsi |
|---|---|---|
| `SUPABASE_BUCKET_ASSETS` | `Nyco assets` | ID bucket publik jika berbeda |
| `SUPABASE_BUCKET_FILES` | `nyco file` | ID bucket privat jika berbeda |
| `MAX_PRIVATE_UPLOAD_MB` | `50` (**batas keras 50**) | Hanya bisa *menurunkan* batas unggah APK/file digital; nilai >50 diabaikan |

Hapus yang lama bila ada: `R2_PUBLIC_URL`. Binding `NYCO_BUCKET` (R2) sudah tidak dipakai.
**Service role key hanya boleh ada di Worker (Secret).** Jangan taruh di `dist/`, HTML, JS, atau repo.

## 2. Pengaturan di Supabase (Storage)

1. Buat bucket **`Nyco assets`** → **Public bucket: ON**. Disarankan: *File size limit* 5 MB, *Allowed MIME types* `image/jpeg, image/png, image/webp, image/gif`.
2. Buat bucket **`nyco file`** → **Public bucket: OFF**. Disarankan: *File size limit* sesuai kebutuhan (≤ batas Worker di atas), *Allowed MIME types* `application/vnd.android.package-archive, application/zip, application/pdf`.
3. **Jangan** membuat policy `storage.objects` apa pun untuk bucket `nyco file` (tanpa policy = tidak ada akses anon/authenticated). Worker memakai service role yang melewati RLS.
4. Perhatikan batas **global** ukuran file di Supabase (Project Settings → Storage). Paket Free umumnya 50 MB.
5. Cek: buka `https://<alamat>/api/health?deep=1` (setelah deploy) → `storage.ok` harus `true`. Jika `nyco file` terbaca publik, `ok` menjadi `false`.

## 3. SQL / policy

**Tidak ada SQL atau policy yang wajib.** Tidak ada tabel/kolom baru. Referensi file privat disimpan di kolom yang sudah ada, `products.download_url`, dalam bentuk `nycofile:files/<id>-<nama>.apk`. Nilai `http(s)://…` lama tetap berlaku.

Opsional, hanya bila ada baris lama berisi URL **absolut** R2 (mis. `https://pub-xxxx.r2.dev/products/a.jpg`, bukan `/media/…`). Ganti `<URL_R2>` lalu jalankan dulu bagian SELECT sebagai pemeriksaan, **backup dahulu**:

```sql
-- pemeriksaan (tidak mengubah apa pun)
select id, icon_url from products where icon_url like '<URL_R2>/%';
select id, image_url from product_images where image_url like '<URL_R2>/%';
-- perubahan (jalankan manual setelah objek disalin ke bucket "Nyco assets" dengan key yang sama)
update products set icon_url = replace(icon_url, '<URL_R2>/', '<SUPABASE_URL>/storage/v1/object/public/Nyco%20assets/') where icon_url like '<URL_R2>/%';
update product_images set image_url = replace(image_url, '<URL_R2>/', '<SUPABASE_URL>/storage/v1/object/public/Nyco%20assets/') where image_url like '<URL_R2>/%';
```

## 4. Memindahkan gambar lama dari R2

Baris lama berbentuk `/media/<key>` **tidak perlu diubah**: Worker mengalihkannya (302) ke bucket `Nyco assets` dengan key yang sama. Yang perlu Anda lakukan: **salin objek dari bucket R2 ke bucket `Nyco assets` dengan path/key identik** (mis. `products/1699-ab12.jpg`), memakai alat S3 (rclone/aws-cli: R2 dan Supabase Storage sama-sama menyediakan endpoint S3). Langkah ini dilakukan manual oleh Anda; kode ini tidak membaca R2.

## 5. Endpoint

| Method & path | Akses | Fungsi |
|---|---|---|
| `POST /api/admin/upload` (multipart `file`, `folder`) | admin | Gambar → `Nyco assets`. Balasan `{url, key}` (tetap kompatibel) |
| `POST /api/admin/upload-file` (multipart `file`) | admin | APK/file digital → `nyco file`. Balasan `{ref, size_label, …}`; `ref` diisi ke `download_url` |
| `DELETE /api/admin/upload` (JSON `{url}` atau `{ref}`) | admin | Hapus satu file; **409** bila masih dipakai |
| `GET /api/admin/products/:id/download-link` | admin | Signed URL 120 dtk untuk memeriksa file privat produk |
| `GET /api/customer/download/:productId` | pembeli login dengan pesanan `completed` memuat produk itu | Signed URL 120 dtk (rate limit 30/10 menit) |
| `POST /api/invoice/download` (JSON `{token, item_index}`) | pemegang token invoice, pesanan `completed` | Signed URL 120 dtk untuk pembeli tanpa akun (lihat bagian 5b) |
| `GET /media/<key>` | publik | Pengalih 302 ke URL publik Supabase (URL gambar lama) |
| `DELETE /api/admin/products/:id` | admin | Seperti semula + hapus file milik produk **hanya bila tak dipakai data lain** (balasan memuat `files: {deleted, kept, failed}`) |

Folder gambar yang diizinkan: `products, icons, screens, banners, brand, thumbnails, testimonials`.
Tipe file privat: hanya `apk, xapk, apks, zip, pdf` (ekstensi + isi/magic bytes + MIME harus cocok). Ukuran maksimal **50 MB**.

## 5b. Download lewat tautan invoice (pembeli tanpa akun)

Kredensial = **token rahasia** pada tautan invoice (256-bit acak, di database hanya hash-nya, punya masa berlaku, bisa dicabut admin). **Kode pesanan `NYCO-XXXXXX` tidak pernah diterima sebagai kredensial** (hanya ±1 miliar kemungkinan, mudah ditebak/dibocorkan).
Token dikirim di *body* POST (bukan URL) agar tidak masuk log. Lapisan pengaman:

1. 20 kegagalan/10 menit per IP (bucket `invoice-fail`, **dipakai bersama** invoice, rating, dan download) → 429.
2. 20 permintaan download/10 menit per IP → 429.
3. 10 tautan unduh/jam per token+IP → 429.
4. Token harus ada, belum kedaluwarsa (410), belum dicabut (404).
5. Status pesanan harus `completed` **saat permintaan** (dibatalkan/dikembalikan → 403 seketika).
6. `item_index` harus bilangan bulat dalam daftar item pesanan itu; file diambil dari produk item tersebut (ID produk & referensi file tidak pernah dikirim ke browser).
7. Signed URL 120 detik, `Cache-Control: no-store`.

Respons `POST /api/invoice` kini punya tambahan `downloads: [{index, name}]` (kosong bila pesanan belum selesai). Field lama tidak berubah.

## 6. Langkah deploy manual

1. Buat kedua bucket & atur seperti bagian 2; isi variabel bagian 1 (jika perlu).
2. (Opsional) salin gambar lama R2 → `Nyco assets` (bagian 4).
3. Commit & push repo ini; deploy seperti biasa (`npx wrangler deploy`). **Saya tidak men-deploy apa pun.**
4. Buka `/api/health?deep=1` → pastikan `ok: true` dan `storage.ok: true`.
5. Uji manual di staging/produksi (lihat bagian 7), lalu hapus bucket R2 dari Cloudflare bila sudah yakin.

## 7. Uji manual yang tetap perlu Anda lakukan (tes otomatis memakai Supabase tiruan)

- Unggah gambar di Admin → Produk → ikon; pastikan tampil di toko.
- Unggah APK di form produk; simpan; buka Library akun pembeli (pesanan `completed`) → **Unduh** → file terunduh utuh.
- Buka tautan invoice pesanan `completed` tanpa login → bagian **Unduhan** → Unduh → file terunduh utuh. Pesanan `pending` → tidak ada bagian Unduhan.
- Salin URL signed, tunggu >2 menit → harus gagal. Buka URL publik bucket `nyco file` → harus gagal.
- Login sebagai pembeli lain / tanpa login → tidak bisa mengunduh.

## 8. Keterbatasan

- Batas unggah 50 MB (keras). File dibaca penuh ke memori Worker saat diunggah; APK lebih besar butuh alur *signed upload URL* yang belum dibuat.
- Mengganti ikon/screenshot/file di produk tidak otomatis menghapus file lamanya (hanya hapus produk & endpoint hapus eksplisit yang membersihkan).
- Signed URL bersifat *bearer*: siapa pun yang memegangnya dalam 120 detik bisa mengunduh. Siapa pun yang memegang tautan invoice (yang sudah `completed`) bisa mengunduh — sama seperti dia sudah bisa melihat invoice; admin dapat mencabutnya lewat "buat tautan invoice baru".
- Batas percobaan disimpan di tabel `rate_limit_events` yang sudah ada; bila tabel itu bermasalah, pembatas gagal-terbuka (perilaku lama, dicatat di log) — token 256-bit tetap menjadi pengaman utamanya.
- Pengunduhan tidak dicatat (tidak ada tabel log baru).
