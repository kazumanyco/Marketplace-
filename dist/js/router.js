// Router History API (URL bersih: /admin, /product/xxx). Dipakai oleh app.js dan halaman.
let handler = null;
export function setRouteHandler(fn) { handler = fn; }
export function navigate(url, { replace = false } = {}) {
  const target = new URL(url, location.origin);
  if (target.origin !== location.origin) { location.href = url; return; }
  const next = target.pathname + target.search;
  if (next === location.pathname + location.search && !replace) { window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
  history[replace ? 'replaceState' : 'pushState']({}, '', next + target.hash);
  handler?.({ from: 'navigate' });
}
export const currentPath = () => (location.pathname.replace(/\/+$/, '') || '/');
export const currentParams = () => new URLSearchParams(location.search);
