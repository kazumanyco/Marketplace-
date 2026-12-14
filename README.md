# NYCO STORE v4 — repo deploy (dist + Worker)

Isi repo: `dist/` (website siap pakai), `worker/src/index.js` (API), `wrangler.toml`, `package.json`.
Tidak ada langkah build.

## Cloudflare (Workers & Pages → Worker Anda → Settings → Build)
- Build command : (kosongkan)  — atau `npm run build` (tidak melakukan apa-apa)
- Deploy command: `npx wrangler deploy`
- Root directory: kosong
- `name` di `wrangler.toml` HARUS sama dengan nama Worker di Dashboard.

## Setelah deploy
Settings → Variables and Secrets (kini aktif): `SUPABASE_URL`, `SUPABASE_ANON_KEY`,
`SUPABASE_SERVICE_ROLE_KEY`, `ADMIN_EMAILS` → simpan → deploy ulang.
Cek: `https://<alamat>/api/health?deep=1` → `"ok": true`, `"schema_v4_ready": true`.

## Penyimpanan file
Gambar & APK memakai **Supabase Storage** (bucket publik `Nyco assets`, bucket privat `nyco file`). Setup, variabel, dan deploy: lihat [`SUPABASE_STORAGE.md`](SUPABASE_STORAGE.md). Tidak memakai Cloudflare R2.

## Tes (opsional, butuh `npm install`)
`npm test`
credit: Muhamad Arif & ARIF AI
ariff.my.id & ai.ariff.my.id
