// Status pesanan (4 status) — dipakai halaman pelanggan & admin.
export const ORDER_STATUS = {
  pending: ['warn', 'Menunggu konfirmasi', 'Pesanan sudah tercatat. Menunggu konfirmasi dari admin.'],
  processing: ['brand', 'Sedang diproses', 'Admin sedang memproses pesanan Anda.'],
  completed: ['ok', 'Selesai', 'Transaksi selesai. Terima kasih sudah berbelanja!'],
  cancelled: ['danger', 'Dibatalkan', 'Pesanan ini dibatalkan.'],
};
export const STATUS_KEYS = Object.keys(ORDER_STATUS);
export const statusBadge = (s) => { const [cls, label] = ORDER_STATUS[s] || ['', s]; return `<span class="badge ${cls}">${label}</span>`; };
export const statusLabel = (s) => (ORDER_STATUS[s] || ['', s])[1];
