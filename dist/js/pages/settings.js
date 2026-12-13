import { state, applyTheme, saveCart } from '../state.js';
import { icon } from '../icons.js';
import { toast, confirmDialog } from '../ui.js';

export async function render(main) {
  const opts = [['light', 'Terang', 'Putih bersih (default)', 'sun'], ['dark', 'Gelap', 'Nyaman di malam hari', 'moon'], ['system', 'Otomatis', 'Ikuti pengaturan perangkat', 'monitor']];
  main.innerHTML = `<div class="container" style="max-width:640px">
    <div class="page-title"><span class="eyebrow">Preferensi</span><h1 class="h1">Pengaturan</h1></div>
    <div class="card card-pad"><h2 class="h2" style="margin-bottom:12px">Tampilan</h2>
      <div class="list-rows" id="theme-opts">${opts.map(([k, t, d, ic]) => `<button class="pay-opt ${state.themePref === k ? 'on' : ''}" data-k="${k}" style="width:100%"><span class="dot" style="background:var(--brand)">${icon(ic, 18)}</span><span><b>${t}</b><small>${d}</small></span></button>`).join('')}</div></div>
    <div class="card card-pad" style="margin-top:14px"><h2 class="h2" style="margin-bottom:12px">Data di perangkat ini</h2>
      <p class="muted" style="font-size:14px;margin-bottom:12px">Keranjang tersimpan di perangkat Anda. Anda dapat mengosongkannya kapan saja.</p>
      <button class="btn btn-danger" id="clear-cart">${icon('trash', 16)} Kosongkan keranjang</button></div></div>`;
  main.querySelector('#theme-opts').onclick = (e) => {
    const b = e.target.closest('[data-k]'); if (!b) return;
    applyTheme(b.dataset.k);
    main.querySelectorAll('#theme-opts .pay-opt').forEach((x) => x.classList.toggle('on', x === b));
  };
  main.querySelector('#clear-cart').onclick = async () => { if (await confirmDialog('Kosongkan semua isi keranjang?', { danger: true, okText: 'Kosongkan' })) { state.cart = []; saveCart(); toast('Keranjang dikosongkan.', 'success'); } };
}
