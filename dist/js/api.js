// Klien API — token disimpan di perangkat, diperbarui otomatis saat hampir kedaluwarsa.
import { CONFIG } from './config.js';
import { state, session, setProfile } from './state.js';

const base = () => (CONFIG.API_BASE_URL || '').replace(/\/$/, '');
let refreshing = null;

async function rawFetch(path, { method = 'GET', body = null, token = null, isFormData = false } = {}) {
  const headers = {};
  if (!isFormData && body !== null) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  let res;
  try {
    res = await fetch(`${base()}${path}`, { method, headers, body: body === null ? undefined : isFormData ? body : JSON.stringify(body) });
  } catch {
    const e = new Error('Tidak dapat terhubung ke server. Periksa koneksi internet Anda.');
    e.network = true;
    throw e;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = new Error(data.error || `Permintaan gagal (${res.status})`);
    e.status = res.status;
    e.details = data.details;
    throw e;
  }
  return data;
}

async function refreshSession() {
  const s = session.get();
  if (!s?.refresh_token) return null;
  if (!refreshing) {
    refreshing = rawFetch('/api/auth/refresh', { method: 'POST', body: { refresh_token: s.refresh_token } })
      .then((d) => { session.set(d.session); setProfile(d.user); return d.session; })
      .catch((e) => { if (e.status === 401) session.clear(); return null; })
      .finally(() => { refreshing = null; });
  }
  return refreshing;
}

export async function getToken() {
  let s = session.get();
  if (!s) return null;
  if (s.expires_at && s.expires_at - Math.floor(Date.now() / 1000) < 60) s = await refreshSession();
  return s?.access_token || null;
}

export async function apiRequest(path, { method = 'GET', body = null, auth = false, isFormData = false } = {}) {
  let token = await getToken();
  if (auth && !token) { const e = new Error('Silakan masuk terlebih dahulu.'); e.status = 401; throw e; }
  try {
    return await rawFetch(path, { method, body, token, isFormData });
  } catch (e) {
    if (e.status === 401 && token) {
      const s = await refreshSession();
      if (s?.access_token) return rawFetch(path, { method, body, token: s.access_token, isFormData });
    }
    throw e;
  }
}

// ---------- Auth ----------
export async function login(email, password) {
  const d = await rawFetch('/api/auth/login', { method: 'POST', body: { email, password } });
  session.set(d.session); setProfile(d.user);
  return d.user;
}
export async function register(email, password, full_name) {
  const d = await rawFetch('/api/auth/register', { method: 'POST', body: { email, password, full_name } });
  if (d.session) { session.set(d.session); setProfile(d.user); }
  return d;
}
export function logout() { session.clear(); }
export async function syncProfile() {
  if (!session.get()) { state.profile = null; return null; }
  try {
    const d = await apiRequest('/api/auth/me', { auth: true });
    setProfile(d.user);
    return d.user;
  } catch (e) {
    if (e.status === 401) session.clear();
    return state.profile;
  }
}

// ---------- Data toko ----------
let sfInflight = null;
export function loadStorefront(force = false) {
  if (state.storefront && !force) return Promise.resolve(state.storefront);
  if (sfInflight) return sfInflight;
  sfInflight = apiRequest('/api/storefront')
    .then((d) => { state.storefront = d; state.storefrontError = null; return d; })
    .catch((e) => { state.storefrontError = e.message; state.storefront = null; return null; })
    .finally(() => { sfInflight = null; });
  return sfInflight;
}
