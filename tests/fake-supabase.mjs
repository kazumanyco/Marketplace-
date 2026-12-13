// Supabase palsu (in-memory) hanya untuk uji lokal & screenshot. TIDAK dipakai di produksi.
import { randomUUID } from 'node:crypto';

export const db = {};
export const authUsers = new Map(); // email -> {id,email,password,email_confirmed_at,user_metadata}
const tokens = new Map(); // access token -> user id
const refreshTokens = new Map();

// Constraint UNIQUE tiruan (meniru database sungguhan) → error 23505 seperti Postgres.
const UNIQUE = {
  transactions: [['ref_code']],
  invoice_tokens: [['token_hash']],
  order_ratings: [['transaction_id']],
};
// Trigger tiruan: rating hanya untuk pesanan completed (meniru enforce_rating_completed).
function beforeInsert(table, row) {
  if (table === 'order_ratings') {
    const tx = (db.transactions || []).find((x) => x.id === row.transaction_id);
    if (!tx || tx.status !== 'completed') return { code: '23514', message: 'Rating hanya boleh untuk pesanan completed' };
  }
  return null;
}

const REL = {
  testimonials: { users: ['user_id', 'users'], products: ['product_id', 'products'] },
  product_updates: { products: ['product_id', 'products'] },
};

function embed(table, rows, selectStr) {
  const rels = REL[table] || {};
  const names = [...String(selectStr || '').matchAll(/(\w+)\(/g)].map((m) => m[1]).filter((n) => rels[n]);
  if (!names.length) return rows;
  return rows.map((r) => { const o = { ...r }; for (const n of names) { const [fk, tbl] = rels[n]; o[n] = (db[tbl] || []).find((x) => x.id === r[fk]) || null; } return o; });
}

class Q {
  constructor(table) { this.t = table; this.f = []; this.op = 'select'; this.sel = '*'; this.o = null; this.lim = null; this.opts = {}; this.single_ = false; this.maybe_ = false; this.ret = false; }
  select(cols = '*', opts = {}) { if (this.op === 'select') { this.sel = cols; this.opts = opts; } else { this.ret = true; this.sel = cols; } return this; }
  insert(v) { this.op = 'insert'; this.v = v; return this; }
  update(v) { this.op = 'update'; this.v = v; return this; }
  upsert(v, o = {}) { this.op = 'upsert'; this.v = v; this.conf = o.onConflict; return this; }
  delete() { this.op = 'delete'; return this; }
  eq(c, v) { this.f.push((r) => r[c] === v); return this; }
  gte(c, v) { this.f.push((r) => r[c] >= v); return this; }
  lt(c, v) { this.f.push((r) => r[c] < v); return this; }
  is(c, v) { this.f.push((r) => (v === null ? r[c] === null || r[c] === undefined : r[c] === v)); return this; }
  contains(c, arr) { this.f.push((r) => Array.isArray(r[c]) && arr.every((x) => r[c].includes(x))); return this; }
  neq(c, v) { this.f.push((r) => r[c] !== v); return this; }
  in(c, a) { this.f.push((r) => a.includes(r[c])); return this; }
  ilike(c, v) { this.f.push((r) => String(r[c] ?? '').toLowerCase() === String(v).toLowerCase()); return this; }
  order(c, { ascending = true } = {}) { this.o = (this.o || []); this.o.push([c, ascending]); return this; }
  limit(n) { this.lim = n; return this; }
  single() { this.single_ = true; return this; }
  maybeSingle() { this.maybe_ = true; return this; }
  then(res, rej) { return Promise.resolve(this.run()).then(res, rej); }
  run() {
    const rows = (db[this.t] ||= []);
    const match = (r) => this.f.every((fn) => fn(r));
    let out;
    if (this.op === 'insert') {
      const arr = (Array.isArray(this.v) ? this.v : [this.v]).map((x) => ({ id: randomUUID(), created_at: new Date().toISOString(), ...x }));
      if (this.t === 'testimonials' || this.t === 'order_ratings') for (const a of arr) { a.is_hidden ??= false; a.admin_reply ??= ''; }
      if (this.t === 'order_ratings') for (const a of arr) { a.comment ??= ''; }
      for (const a of arr) {
        const bad = beforeInsert(this.t, a);
        if (bad) return { data: null, error: bad };
        for (const cols of UNIQUE[this.t] || []) {
          if (rows.some((r) => cols.every((c) => r[c] === a[c]))) return { data: null, error: { code: '23505', message: `duplicate key value violates unique constraint "${this.t}_${cols.join('_')}_key"` } };
        }
      }
      rows.push(...arr); out = arr;
    } else if (this.op === 'upsert') {
      const arr = Array.isArray(this.v) ? this.v : [this.v]; out = [];
      for (const x of arr) { const key = this.conf || 'id'; const ex = rows.find((r) => r[key] === x[key]); if (ex) { Object.assign(ex, x); out.push(ex); } else { const n = { id: randomUUID(), created_at: new Date().toISOString(), ...x }; rows.push(n); out.push(n); } }
    } else if (this.op === 'update') { out = rows.filter(match); out.forEach((r) => Object.assign(r, this.v)); }
    else if (this.op === 'delete') { out = rows.filter(match); db[this.t] = rows.filter((r) => !match(r)); }
    else {
      out = rows.filter(match);
      if (this.o) out = [...out].sort((a, b) => { for (const [c, asc] of this.o) { const x = a[c], y = b[c]; if (x === y) continue; return ((x > y) - (x < y)) * (asc ? 1 : -1) || 0; } return 0; });
      if (this.lim) out = out.slice(0, this.lim);
      if (this.opts.head) return { data: null, error: null, count: out.length };
      out = embed(this.t, out, this.sel);
    }
    out = structuredClone(out); // database sungguhan mengembalikan salinan, bukan referensi baris
    if (this.op !== 'select' && !this.ret) { if (this.single_ || this.maybe_) return { data: out[0] ?? null, error: null }; return { data: null, error: null }; }
    if (this.single_) return out.length ? { data: out[0], error: null } : { data: null, error: { message: 'Row not found', code: 'PGRST116' } };
    if (this.maybe_) return { data: out[0] ?? null, error: null };
    return { data: out, error: null, count: out.length };
  }
}

const sessionFor = (u) => {
  const access = `at_${randomUUID()}`, refresh = `rt_${randomUUID()}`;
  tokens.set(access, u.id); refreshTokens.set(refresh, u.id);
  return { access_token: access, refresh_token: refresh, expires_at: Math.floor(Date.now() / 1000) + 3600 };
};
const pub = (u) => ({ id: u.id, email: u.email, email_confirmed_at: u.email_confirmed_at, user_metadata: u.user_metadata });

export function createClient() {
  return {
    from: (t) => new Q(t),
    auth: {
      async getUser(token) { const id = tokens.get(token); const u = [...authUsers.values()].find((x) => x.id === id); return u ? { data: { user: pub(u) }, error: null } : { data: { user: null }, error: { message: 'bad jwt' } }; },
      async signInWithPassword({ email, password }) { const u = authUsers.get(email); if (!u || u.password !== password) return { data: {}, error: { message: 'Invalid login credentials' } }; return { data: { session: sessionFor(u), user: pub(u) }, error: null }; },
      async signUp({ email, password, options }) { if (authUsers.has(email)) return { data: {}, error: { message: 'User already registered' } }; const u = { id: randomUUID(), email, password, email_confirmed_at: new Date().toISOString(), user_metadata: options?.data || {} }; authUsers.set(email, u); return { data: { user: pub(u), session: sessionFor(u) }, error: null }; },
      async refreshSession({ refresh_token }) { const id = refreshTokens.get(refresh_token); const u = [...authUsers.values()].find((x) => x.id === id); if (!u) return { data: {}, error: { message: 'bad refresh' } }; return { data: { session: sessionFor(u) }, error: null }; },
    },
  };
}
