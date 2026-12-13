import { apiRequest, loadStorefront } from '../api.js';
import { state, saveCart, maxPerOrder, saveOrderRef } from '../state.js';
import { icon, brandIcon } from '../icons.js';
import { esc, formatRp, formatRpPlain, productIcon, stateBox, toast, openModal, closeModal, copyText, getCheckoutPlatforms, PLATFORM_COLOR, PLATFORM_DESC, nl2br } from '../ui.js';

export async function render(main) {
  const sf = await loadStorefront();
  const settings = sf?.settings || {};
  const platforms = getCheckoutPlatforms(settings);
  let platformId = platforms[0]?.id;
  let voucher = null;
  let buyerName = state.profile?.full_name || '';
  let notes = '';
  let notesOpen = false;

  // Sinkronkan harga & stok keranjang dengan data terbaru toko
  if (sf) {
    const byId = new Map(sf.products.map((p) => [p.id, p]));
    const before = state.cart.length;
    state.cart = state.cart.filter((c) => byId.has(c.product_id));
    for (const c of state.cart) {
      const p = byId.get(c.product_id);
      Object.assign(c, { price: Number(p.price), effective_price: Number(p.effective_price), has_active_discount: !!p.has_active_discount, stock: Number(p.stock), max: maxPerOrder(p), name: p.name, icon_url: p.icon_url, slug: p.slug });
      c.quantity = Math.max(1, Math.min(c.quantity, c.max || 1));
    }
    state.cart = state.cart.filter((c) => c.stock > 0);
    if (state.cart.length !== before) toast('Beberapa produk dihapus karena tidak tersedia lagi.', 'warning');
    saveCart();
  }

  const totals = () => {
    const original = state.cart.reduce((s, i) => s + i.price * i.quantity, 0);
    const effective = state.cart.reduce((s, i) => s + i.effective_price * i.quantity, 0);
    const vd = voucher ? Number(voucher.voucher_discount || 0) : 0;
    return { original, effective, productDisc: original - effective, vd, total: Math.max(0, effective - vd) };
  };

  function draw() {
    if (!state.cart.length) {
      main.innerHTML = `<div class="container"><div class="page-title"><span class="eyebrow">Belanja</span><h1 class="h1">Keranjang</h1></div>
        ${stateBox('cart', 'Keranjang masih kosong', 'Pilih aplikasi favorit Anda, lalu checkout dalam hitungan detik.', '<a href="/search" class="btn btn-primary">Jelajahi produk</a>')}</div>`;
      return;
    }
    const t = totals();
    const plat = platforms.find((p) => p.id === platformId) || platforms[0];
    main.innerHTML = `<div class="container">
      <div class="page-title"><span class="eyebrow">Belanja</span><h1 class="h1">Keranjang <span class="muted" style="font-size:16px;font-weight:600">· ${state.cart.reduce((n, i) => n + i.quantity, 0)} item</span></h1></div>
      <div class="cart-wrap">
        <div class="list-rows" id="cart-items">
          ${state.cart.map((it, idx) => `<div class="cart-item" style="--i:${idx}">
            <a href="/product/${esc(it.slug || it.product_id)}">${productIcon(it)}</a>
            <div style="min-width:0"><a href="/product/${esc(it.slug || it.product_id)}"><h3>${esc(it.name)}</h3></a>
              <div class="meta">${it.has_active_discount ? `<span class="price-old">${formatRpPlain(it.price)}</span>` : ''}${formatRp(it.effective_price)} · Stok ${it.stock}</div>
              <div class="ctl"><div class="qty"><button data-dec="${idx}" aria-label="Kurangi">${icon('minus', 16)}</button><span>${it.quantity}</span><button data-inc="${idx}" aria-label="Tambah">${icon('plus', 16)}</button></div>
                <button class="btn btn-ghost btn-sm" data-rm="${idx}" style="color:var(--danger);padding:0 10px" aria-label="Hapus">${icon('trash', 16)}</button></div></div>
            <div class="line-total">${formatRp(it.effective_price * it.quantity)}</div></div>`).join('')}
        </div>

        <aside class="card summary" id="summary">
          <h2 class="h2" style="margin-bottom:4px">Ringkasan</h2>
          <div class="voucher-row"><input id="v-code" class="input" placeholder="Kode voucher" value="${esc(voucher?.voucher?.code || '')}" /><button class="btn btn-soft" id="v-apply">${voucher ? 'Ganti' : 'Pakai'}</button></div>
          ${voucher ? `<div class="badge ok" style="margin-bottom:8px">${icon('check', 12)} Voucher ${esc(voucher.voucher.code)} aktif</div>` : ''}
          <div class="sum-row"><span>Subtotal</span><span>${formatRpPlain(t.original)}</span></div>
          ${t.productDisc > 0 ? `<div class="sum-row"><span>Diskon produk</span><span style="color:var(--ok)">− ${formatRpPlain(t.productDisc)}</span></div>` : ''}
          ${t.vd > 0 ? `<div class="sum-row"><span>Voucher</span><span style="color:var(--ok)">− ${formatRpPlain(t.vd)}</span></div>` : ''}
          <div class="sum-row total"><span>Total</span><span>${formatRp(t.total)}</span></div>

          <div class="pay-title">Beli lewat</div>
          <div class="pay-grid" id="pay-grid">${platforms.map((p) => `<button class="pay-opt ${p.id === plat.id ? 'on' : ''}" data-pid="${esc(p.id)}"><span class="dot" style="background:${PLATFORM_COLOR[p.type] || PLATFORM_COLOR.link}">${brandIcon(p.type, 18)}</span><span><b>${esc(p.label)}</b><small>${esc(p.description || PLATFORM_DESC[p.type] || '')}</small></span></button>`).join('')}</div>

          <div class="field" style="margin:14px 0 0"><input id="co-name" class="input" placeholder="Nama Anda (opsional)" value="${esc(buyerName)}" /></div>
          ${notesOpen ? `<div class="field" style="margin:10px 0 0"><input id="co-notes" class="input" placeholder="Catatan, mis. versi Android" value="${esc(notes)}" /></div>` : `<button class="link-more" id="open-notes" style="margin-top:10px">${icon('plus', 14)} Tambah catatan</button>`}

          <button class="btn btn-primary btn-lg btn-full" id="btn-checkout" style="margin-top:18px">${brandIcon(plat.type, 20)} Beli via ${esc(plat.label)}</button>
          <div class="note-box">Tanpa login. Pesanan langsung tercatat dengan kode unik; pesan terisi otomatis — kirim ke admin lalu ikuti arahan pembayaran.</div>
        </aside>
      </div></div>`;
    bind();
  }

  function bind() {
    main.querySelector('#cart-items').onclick = (e) => {
      const inc = e.target.closest('[data-inc]'), dec = e.target.closest('[data-dec]'), rm = e.target.closest('[data-rm]');
      if (inc) { const it = state.cart[inc.dataset.inc]; if (it.quantity < it.max) it.quantity++; else toast(`Maksimal ${it.max} unit untuk produk ini.`, 'warning'); }
      else if (dec) { const it = state.cart[dec.dataset.dec]; if (it.quantity > 1) it.quantity--; }
      else if (rm) { state.cart.splice(Number(rm.dataset.rm), 1); }
      else return;
      voucher = null; saveCart(); keepInputs(); draw();
    };
    main.querySelector('#pay-grid').onclick = (e) => { const b = e.target.closest('.pay-opt'); if (b) { keepInputs(); platformId = b.dataset.pid; draw(); } };
    main.querySelector('#open-notes')?.addEventListener('click', () => { keepInputs(); notesOpen = true; draw(); main.querySelector('#co-notes')?.focus(); });
    main.querySelector('#v-apply').onclick = async () => {
      const code = main.querySelector('#v-code').value.trim();
      if (!code) return toast('Masukkan kode voucher.', 'warning');
      keepInputs();
      try {
        voucher = await apiRequest('/api/vouchers/validate', { method: 'POST', body: { code, items: state.cart.map((i) => ({ product_id: i.product_id, quantity: i.quantity })) } });
        toast('Voucher berhasil dipakai.', 'success');
      } catch (err) { voucher = null; toast(err.message, 'error'); }
      draw();
    };
    main.querySelector('#btn-checkout').onclick = checkout;
  }

  function keepInputs() {
    buyerName = main.querySelector('#co-name')?.value ?? buyerName;
    notes = main.querySelector('#co-notes')?.value ?? notes;
  }

  async function checkout(e) {
    keepInputs();
    const btn = e.currentTarget; btn.disabled = true;
    try {
      const res = await apiRequest('/api/checkout', { method: 'POST', body: {
        items: state.cart.map((i) => ({ product_id: i.product_id, quantity: i.quantity })),
        platform: platformId, buyer_name: buyerName, notes, voucher_code: voucher?.voucher?.code || '',
      } });
      // Pesanan SUDAH tersimpan di server (res.saved). Simpan tautan invoice di perangkat ini.
      if (res.invoice?.token) saveOrderRef({ code: res.order_code || res.ref_code, token: res.invoice.token, total: res.transaction?.total_amount || 0 });
      state.cart = []; saveCart();
      const opened = window.open(res.redirect_url, '_blank', 'noopener');
      showDone(res, !!opened);
      draw();
    } catch (err) { toast(err.message, 'error'); btn.disabled = false; }
  }

  function showDone(res, opened) {
    const inv = res.invoice?.path || '';
    const body = openModal('Pesanan tercatat ✅', `
      <div class="card card-pad" style="text-align:center;margin-bottom:12px"><span class="eyebrow">Kode pesanan</span><div class="inv-code" style="margin:4px 0 8px">${esc(res.order_code || res.ref_code)}</div>
        <button class="btn btn-line btn-sm" id="copy-code">${icon('copy', 15)} Salin kode</button></div>
      <p style="font-size:13.5px;margin-bottom:6px"><b>Status: ${esc(res.status_label || 'Menunggu konfirmasi')}.</b> Pesanan Anda sudah disimpan di toko, tetapi <b>belum diproses</b> sampai Anda mengirim pesannya ke admin.</p>
      <p class="muted" style="font-size:13px;margin-bottom:12px">${opened ? `Kami membuka ${esc(res.platform_label)}. ` : `Jika ${esc(res.platform_label)} tidak terbuka, tekan tombol di bawah. `}Kirim pesan yang sudah terisi${res.platform_type === 'discord' ? ' (Discord tidak bisa terisi otomatis — salin lalu tempel)' : ''}.</p>
      <div class="note-box" style="white-space:pre-wrap;max-height:160px;overflow:auto;font-size:12.5px;margin-top:0">${esc(res.message_text)}</div>
      <div style="display:grid;gap:10px;margin-top:16px">
        <a class="btn btn-primary btn-lg" href="${esc(res.redirect_url)}" target="_blank" rel="noopener">${brandIcon(res.platform_type, 20)} Kirim ke ${esc(res.platform_label)}</a>
        ${inv ? `<a class="btn btn-line btn-lg" href="${esc(inv)}" data-close-modal>${icon('box', 18)} Lihat invoice &amp; status</a>` : ''}
        <button class="btn btn-line" id="copy-msg">${icon('copy', 16)} Salin pesan pesanan</button></div>`);
    body.querySelector('#copy-code').onclick = async () => toast((await copyText(res.order_code || res.ref_code)) ? 'Kode pesanan disalin.' : 'Gagal menyalin.', 'success');
    body.querySelector('#copy-msg').onclick = async () => toast((await copyText(res.message_text)) ? 'Pesan disalin.' : 'Gagal menyalin.', 'success');
    body.querySelector('[data-close-modal]')?.addEventListener('click', closeModal);
  }

  draw();
}
