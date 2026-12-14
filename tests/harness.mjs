// Harness uji: menjalankan Worker ASLI di Node dengan Supabase tiruan (in-memory). Bukan Cloudflare/Supabase sungguhan.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = path.join(root, 'tests', '.tmp');
fs.mkdirSync(tmp, { recursive: true });
const src = fs.readFileSync(path.join(root, 'worker/src/index.js'), 'utf8')
  .replace("from '@supabase/supabase-js'", `from '${path.join(root, 'tests/fake-supabase.mjs')}'`);
fs.writeFileSync(path.join(tmp, 'worker-harness.mjs'), src);

export const worker = (await import(path.join(tmp, 'worker-harness.mjs'))).default;
export const fake = await import('./fake-supabase.mjs');
export const { db, authUsers } = fake;
const { seed } = await import('./seed.mjs');

export const env = {
  SUPABASE_URL: 'http://fake', SUPABASE_SERVICE_ROLE_KEY: 'x', SUPABASE_ANON_KEY: 'y',
  ADMIN_EMAILS: 'admin@nyco.test, Staf@Nyco.test',
  ASSETS: { fetch: async () => new Response('nf', { status: 404 }) },
};

let ipCounter = 0;
export const freshIp = () => `10.${(ipCounter >> 16) & 255}.${(ipCounter >> 8) & 255}.${ipCounter++ & 255}`;
export const sha256 = (t) => createHash('sha256').update(t).digest('hex');

export function reset() { for (const k of Object.keys(db)) delete db[k]; authUsers.clear(); fake.resetStorage(); seed(); }

// Panggil Worker seperti browser. opts.ip default: IP unik per panggilan (agar rate limit tidak saling ganggu).
export async function api(method, p, { body, token, ip, headers = {} } = {}) {
  const h = { 'CF-Connecting-IP': ip || freshIp(), ...headers };
  if (body !== undefined) h['Content-Type'] = 'application/json';
  if (token) h.Authorization = `Bearer ${token}`;
  const res = await worker.fetch(new Request(`http://test.local${p}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) }), env);
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch {}
  return { status: res.status, json, headers: res.headers, text };
}

export async function loginAs(email, password = 'password123') {
  const r = await api('POST', '/api/auth/login', { body: { email, password } });
  if (r.status !== 200) throw new Error(`login gagal ${email}: ${r.status} ${r.text}`);
  return r.json.session.access_token;
}
export const adminToken = () => loginAs('admin@nyco.test');

export async function checkout(productIdx = 0, extra = {}) {
  const p = db.products[productIdx];
  const r = await api('POST', '/api/checkout', { body: { items: [{ product_id: p.id, quantity: 1 }], platform: 'whatsapp', buyer_name: 'Tester', ...extra } });
  return { ...r, product: p };
}
export const setStatus = (tok, id, status, extra = {}) => api('PATCH', `/api/admin/transactions/${id}/status`, { token: tok, body: { status, ...extra } });
