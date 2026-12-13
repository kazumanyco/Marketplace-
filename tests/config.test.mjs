// Pemeriksaan konfigurasi Cloudflare + perilaku routing (meniru Worker + binding ASSETS dari dist/).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { worker, env, reset } from './harness.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const toml = read('wrangler.toml').split('\n').filter((l) => !l.trim().startsWith('#')).join('\n');

test('wrangler.toml: Worker + static assets (bukan assets-saja)', () => {
  assert.match(toml, /^main\s*=\s*"worker\/src\/index\.js"/m);
  assert.ok(fs.existsSync(path.join(root, 'worker/src/index.js')), 'entry point Worker ada');
  assert.match(toml, /^name\s*=\s*"[a-z0-9-]+"/m);
  assert.match(toml, /^keep_vars\s*=\s*true/m);
  assert.match(toml, /^workers_dev\s*=\s*true/m);
  assert.match(toml, /\[assets\][\s\S]*directory\s*=\s*"\.\/dist"/);
  assert.match(toml, /binding\s*=\s*"ASSETS"/);
  assert.match(toml, /run_worker_first\s*=\s*\[[^\]]*"\/api\/\*"[^\]]*\]/);
  assert.match(toml, /not_found_handling\s*=\s*"single-page-application"/);
  assert.ok(!/^\[build\]/m.test(toml), 'tidak boleh ada [build] (scripts/ tidak ada di repo ini)');
  assert.ok(fs.existsSync(path.join(root, 'dist/index.html')), 'dist/index.html ada');
});

test('package.json valid; wrangler & supabase-js terdaftar; tidak ada build yang gagal', () => {
  const p = JSON.parse(read('package.json'));
  assert.ok(p.devDependencies.wrangler && p.dependencies['@supabase/supabase-js']);
  assert.equal(p.type, 'module');
  assert.ok(p.scripts.build && !/scripts\/build/.test(p.scripts.build));
  assert.match(p.scripts.deploy, /wrangler deploy/);
});

test('entry point Worker mengekspor fetch handler', () => {
  assert.equal(typeof worker.fetch, 'function');
});

// Meniru binding ASSETS: menyajikan file dari dist/; file tak ada → 404 (seperti Cloudflare untuk request non-navigasi).
const mime = { html: 'text/html', js: 'text/javascript', css: 'text/css', png: 'image/png' };
const assets = { fetch: async (req) => {
  let p = new URL(req.url).pathname; if (p === '/') p = '/index.html';
  const f = path.join(root, 'dist', p);
  if (!f.startsWith(path.join(root, 'dist')) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return new Response('Not found', { status: 404 });
  return new Response(fs.readFileSync(f), { headers: { 'content-type': mime[p.split('.').pop()] || 'application/octet-stream' } });
} };
const get = async (p, headers = {}) => worker.fetch(new Request(`http://t.local${p}`, { headers: { 'CF-Connecting-IP': '9.9.9.9', ...headers } }), { ...env, ASSETS: assets });

test('routing: frontend tetap berjalan', async () => {
  reset();
  const home = await get('/'); assert.equal(home.status, 200); assert.match(await home.text(), /<div/);
  assert.equal((await get('/css/styles.css')).status, 200);
  assert.equal((await get('/js/app.js')).status, 200);
  for (const spa of ['/admin', '/product/apa-saja', '/search', '/cart', '/invoice', '/orders', '/help']) {
    const r = await get(spa); assert.equal(r.status, 200, spa); assert.match(await r.text(), /<div/, spa);
  }
});

test('routing: /api/* dijalankan Worker (JSON), bukan 404 dari assets', async () => {
  reset();
  for (const p of ['/api/health', '/api/storefront', '/api/products', '/api/help', '/api/updates']) {
    const r = await get(p); assert.equal(r.status, 200, p); assert.match(r.headers.get('content-type'), /json/, p);
  }
  const unknown = await get('/api/tidak-ada'); assert.equal(unknown.status, 404);
  assert.ok((await unknown.json()).error, 'API 404 membalas JSON berpesan, bukan HTML');
  const health = await (await get('/api/health')).json();
  assert.equal(health.service, 'nyco-store-api');
});

test('routing: variabel & secret dari Dashboard dibaca Worker (env), bukan dari file', async () => {
  const r = await worker.fetch(new Request('http://t.local/api/health'), { ASSETS: assets });
  const j = await r.json();
  assert.equal(j.ok, false);
  assert.ok(j.missing.includes('SUPABASE_URL') && j.missing.includes('SUPABASE_SERVICE_ROLE_KEY'), 'tanpa variabel → dilaporkan hilang');
  const full = await (await get('/api/health')).json();
  assert.deepEqual(full.missing, []);
  assert.equal(full.config.SUPABASE_SERVICE_ROLE_KEY, true);
  assert.ok(!JSON.stringify(full).includes(env.SUPABASE_SERVICE_ROLE_KEY === 'x' ? '"x"' : env.SUPABASE_SERVICE_ROLE_KEY), 'nilai secret tidak ikut dikirim');
});
