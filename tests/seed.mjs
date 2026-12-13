import { db, authUsers } from './fake-supabase.mjs';
import { DEFAULT_FAQ } from '../dist/js/faq-data.js';
import { randomUUID } from 'node:crypto';

const id = () => randomUUID();
const ago = (d) => new Date(Date.now() - d * 86400000).toISOString();

export function seed() {
  const cats = ['Aplikasi Android', 'Editor Foto & Video', 'Produktivitas', 'Game & Hiburan', 'Tools & Utilitas'].map((name, i) => ({ id: id(), name, slug: name.toLowerCase().replace(/[^a-z]+/g, '-'), description: '', icon: 'grid', sort_order: i * 10, is_active: true }));
  db.categories = cats;
  db.warranty_settings = [{ id: id(), title: 'Garansi Standar', duration_days: 30, terms: 'Garansi berlaku untuk kendala lisensi dan file rusak selama 30 hari.', claim_info: '', claim_guide: '', is_default: true, is_active: true, created_at: ago(90) }];
  const P = (name, cat, price, sold, short, extra = {}) => ({ id: id(), name, slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), category_id: cats[cat].id, short_description: short, description: `${short}\n\nDilengkapi panduan instalasi lengkap dan dukungan admin. Cocok untuk penggunaan harian maupun profesional.`, features: ['Tanpa iklan', 'Update berkala', 'Dukungan admin 24 jam'], icon_url: '', video_preview_url: '', version: '2.4.1', file_size: '48 MB', min_android: 'Android 8.0+', compatibility: 'Arm64 / Universal', license_type: 'personal', max_qty_per_order: 1, price, discount_active: false, discount_type: 'percent', discount_value: 0, discount_price: null, discount_starts_at: null, discount_ends_at: null, stock: 25, sold_count: sold, status: 'active', is_featured: false, is_exclusive: false, warranty_id: db.warranty_settings[0].id, warranty_custom_text: '', usage_guide: '1. Unduh file\n2. Izinkan instalasi dari sumber tidak dikenal\n3. Pasang dan buka aplikasi', download_url: 'https://example.com/file.apk', created_at: ago(Math.floor(Math.random() * 40)), updated_at: ago(1), ...extra });
  db.products = [
    P('Lumina Video Editor Pro', 1, 49000, 84, 'Editor video lengkap dengan efek, transisi, dan ekspor 4K tanpa watermark.', { has_discount: true, discount_active: true, discount_value: 20 }),
    P('SnapRetouch Premium', 1, 35000, 61, 'Retouch foto otomatis dengan filter profesional dan preset eksklusif.'),
    P('NoteFlow Workspace', 2, 29000, 47, 'Catatan, to-do, dan kolaborasi tim dalam satu aplikasi ringan.'),
    P('SecureVault VPN', 4, 25000, 120, 'VPN cepat dan stabil dengan server di 40+ negara.', { discount_active: true, discount_type: 'fixed', discount_value: 5000 }),
    P('PixelRunner Mod', 3, 0, 33, 'Game balap arcade versi lengkap, semua mobil terbuka.'),
    P('Clean Master Plus', 4, 15000, 58, 'Bersihkan cache, hemat baterai, percepat perangkat Android Anda.'),
    P('Docu Scanner Pro', 2, 22000, 29, 'Pindai dokumen jadi PDF jernih dengan OCR bahasa Indonesia.'),
    P('Melody Player Hi-Res', 0, 18000, 22, 'Pemutar musik hi-res dengan equalizer 10 band.', { created_at: ago(3) }),
    P('Toolbox Utilitas Lengkap', 4, 12000, 14, 'Kumpulan 30+ alat bantu: kompas, penggaris, konverter, dan lainnya.', { created_at: ago(2) }),
  ];
  db.product_images = [];
  const [admin, budi] = [{ id: id(), email: 'admin@nyco.test', password: 'password123', email_confirmed_at: ago(30), user_metadata: { full_name: 'Admin NYCO' } }, { id: id(), email: 'budi@test.com', password: 'password123', email_confirmed_at: ago(20), user_metadata: { full_name: 'Budi Santoso' } }];
  authUsers.set(admin.email, admin); authUsers.set(budi.email, budi);
  db.users = [{ id: admin.id, email: admin.email, full_name: 'Admin NYCO', avatar_url: '' }, { id: budi.id, email: budi.email, full_name: 'Budi Santoso', avatar_url: '' }];
  db.testimonials = [
    { id: id(), product_id: db.products[0].id, user_id: budi.id, rating: 5, comment: 'Hasil ekspor tajam, fiturnya lengkap banget. Admin responsif!', admin_reply: 'Terima kasih Kak Budi, selamat berkarya!', is_hidden: false, is_verified_purchase: true, created_at: ago(5) },
    { id: id(), product_id: db.products[3].id, user_id: budi.id, rating: 4, comment: 'Stabil dipakai harian, kecepatan oke.', admin_reply: '', is_hidden: false, is_verified_purchase: false, created_at: ago(2) },
  ];
  db.vouchers = [{ id: id(), code: 'HEMAT10', discount_type: 'percent', discount_value: 10, min_purchase: 20000, max_discount: 15000, usage_limit: 100, used_count: 12, starts_at: null, ends_at: null, is_active: true, created_at: ago(10) }, { id: id(), code: 'NYCO5K', discount_type: 'fixed', discount_value: 5000, min_purchase: 0, max_discount: null, usage_limit: null, used_count: 3, starts_at: null, ends_at: null, is_active: true, created_at: ago(8) }];
  db.transactions = [
    { id: id(), ref_code: 'NYCO-20261210-A1B2C3', user_id: null, buyer_name: 'Rina', buyer_email: '', buyer_contact: '', platform: 'whatsapp', items: [{ product_id: db.products[0].id, name: db.products[0].name, quantity: 1, effective_unit_price: 39200, line_total: 39200, unit_price: 49000, version: '2.4.1' }], subtotal: 49000, discount_total: 9800, voucher_code: '', voucher_discount: 0, total_amount: 39200, status: 'pending', notes: '', created_at: ago(1) },
    { id: id(), ref_code: 'NYCO-20261208-D4E5F6', user_id: budi.id, buyer_name: 'Budi', buyer_email: '', buyer_contact: '', platform: 'telegram', items: [{ product_id: db.products[3].id, name: db.products[3].name, quantity: 1, effective_unit_price: 20000, line_total: 20000, unit_price: 25000, version: '2.4.1' }], subtotal: 25000, discount_total: 5000, voucher_code: '', voucher_discount: 0, total_amount: 20000, status: 'completed', notes: '', confirmed_at: ago(4), created_at: ago(4) },
  ];
  db.sales_records = [{ id: id(), transaction_id: db.transactions[1].id, product_id: db.products[3].id, product_name: db.products[3].name, quantity: 1, unit_price: 20000, total_price: 20000, recorded_at: ago(4) }, { id: id(), product_id: db.products[0].id, product_name: db.products[0].name, quantity: 2, unit_price: 39200, total_price: 78400, recorded_at: ago(2) }, { id: id(), product_id: db.products[1].id, product_name: db.products[1].name, quantity: 1, unit_price: 35000, total_price: 35000, recorded_at: ago(1) }];
  db.help_articles = [['tutorial-pembelian', 'Tutorial Pembelian', '1. Pilih produk\n2. Tekan Beli Langsung\n3. Kirim pesan ke admin'], ['metode-pembayaran', 'Metode Pembayaran', 'Transfer bank, e-wallet, QRIS.'], ['kebijakan-refund', 'Kebijakan Refund', 'Maksimal 2x24 jam.'], ['tentang-kami', 'Tentang Kami', 'NYCO STORE toko aplikasi digital.'], ['hubungi-admin', 'Hubungi Admin', 'Hubungi kami lewat tombol di bawah.']].map(([slug, title, content], i) => ({ id: id(), slug, title, content, sort_order: i * 10, is_published: true }));
  db.product_updates = [{ id: id(), product_id: db.products[0].id, product_name: db.products[0].name, old_version: '2.3.0', new_version: '2.4.1', update_date: new Date().toISOString().slice(0, 10), changelog: '- Ekspor 4K lebih cepat\n- Perbaikan bug transisi', download_info: 'Hubungi admin untuk link terbaru.', created_at: ago(1) }];
  let n = 10; db.faqs = DEFAULT_FAQ.flatMap((g) => g.items.map((it) => ({ id: id(), category: g.title, question: it.q, answer: [it.a, ...(it.list || []).map((l) => `- ${l}`)].join('\n'), sort_order: (n += 10), is_published: true })));
  db.store_settings = [{ id: 1, store_name: 'NYCO STORE', logo_url: '', store_description: 'Toko aplikasi digital & APK premium dengan panduan lengkap dan layanan langsung dari admin.', footer_text: '© 2026 NYCO STORE. Seluruh hak cipta dilindungi.', contact_email: 'support@nycostore.id', default_product_status: 'active',
    banners: [], checkout_links: [{ id: 'whatsapp', type: 'whatsapp', label: 'WhatsApp', value: '6281234567890', description: 'Chat cepat dengan admin', enabled: true }, { id: 'telegram', type: 'telegram', label: 'Telegram', value: 'nycostore', description: '', enabled: true }],
    popular_product_ids: [db.products[0].id, db.products[3].id, db.products[1].id, db.products[5].id, db.products[2].id] }];
}
