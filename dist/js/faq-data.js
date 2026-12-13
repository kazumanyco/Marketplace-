// FAQ bawaan (cadangan jika server belum terhubung). FAQ yang tampil normalnya diambil dari database & diatur di Admin → FAQ.

export const DEFAULT_FAQ = [
  {
    title: 'Akun dan Pembelian',
    items: [
      { q: 'Apakah harus login untuk membeli produk?', a: 'Tidak. Pengunjung dapat melihat produk, mencari aplikasi, memasukkan produk ke keranjang, dan melakukan checkout tanpa login.' },
      { q: 'Bagaimana cara membeli produk di NYCO STORE?', a: 'Pilih produk yang diinginkan, buka detail produk, tambahkan ke keranjang, atur jumlah pembelian, lalu tekan checkout dan pilih platform komunikasi yang tersedia.' },
      { q: 'Apakah bisa membeli beberapa produk sekaligus?', a: 'Bisa. Masukkan beberapa produk ke keranjang, kemudian lakukan checkout.' },
      { q: 'Apakah harga yang ditampilkan sudah final?', a: 'Harga mengikuti informasi yang tertera pada halaman produk. Jika terdapat diskon atau voucher, total akan dihitung sebelum checkout.' },
      { q: 'Apakah saya bisa menggunakan voucher?', a: 'Bisa, selama voucher masih berlaku dan memenuhi persyaratan penggunaan.' },
      { q: 'Apakah pesanan langsung diproses setelah checkout?', a: 'Belum. Checkout akan mengarahkan Anda ke WhatsApp, Telegram, atau Discord untuk menghubungi admin. Pesanan diproses setelah pembayaran dan detail pembelian dikonfirmasi.' },
      { q: 'Bagaimana jika admin belum membalas pesan?', a: 'Silakan tunggu respons admin sesuai jam operasional atau hubungi melalui kanal komunikasi lainnya yang tersedia.' },
    ],
  },
  {
    title: 'Pembayaran',
    items: [
      { q: 'Metode pembayaran apa yang tersedia?', a: 'Metode pembayaran mengikuti informasi yang diberikan admin saat proses pemesanan.' },
      { q: 'Apakah pembayaran dilakukan langsung di website?', a: 'Tidak. Untuk saat ini, konfirmasi pembayaran dilakukan secara manual melalui komunikasi dengan admin.' },
      { q: 'Apakah harus mengirim bukti pembayaran?', a: 'Ya, jika diminta admin. Pastikan bukti pembayaran jelas dan sesuai dengan nominal transaksi.' },
      { q: 'Bagaimana jika sudah membayar tetapi pesanan belum diproses?', a: 'Hubungi admin dan sertakan nomor referensi pesanan serta bukti pembayaran.' },
      { q: 'Bagaimana jika salah mengirim nominal pembayaran?', a: 'Segera hubungi admin. Jangan melakukan pembayaran tambahan sebelum mendapatkan arahan.' },
      { q: 'Apakah transaksi bisa dibatalkan?', a: 'Hubungi admin sebelum produk dikirim. Pembatalan mengikuti status transaksi dan ketentuan toko.' },
    ],
  },
  {
    title: 'Download Produk',
    items: [
      { q: 'Bagaimana cara mendapatkan produk setelah membeli?', a: 'Setelah pembayaran dikonfirmasi, admin akan memberikan file atau tautan download melalui kanal komunikasi yang disepakati.' },
      { q: 'Apakah file bisa diunduh berkali-kali?', a: 'Ketentuan download mengikuti kebijakan masing-masing produk. Hubungi admin jika membutuhkan akses ulang.' },
      { q: 'Bagaimana jika link download tidak bisa dibuka?', a: 'Periksa koneksi internet dan coba kembali. Jika masih bermasalah, hubungi admin untuk mendapatkan bantuan.' },
      { q: 'Bagaimana jika file APK gagal diunduh?', a: 'Pastikan ruang penyimpanan cukup dan koneksi internet stabil. Jika masalah berlanjut, minta admin memeriksa file atau memberikan tautan alternatif.' },
      { q: 'Apakah produk bisa dipindahkan ke perangkat lain?', a: 'Tergantung ketentuan penggunaan dan lisensi produk. Periksa deskripsi produk atau tanyakan kepada admin.' },
    ],
  },
  {
    title: 'Instalasi APK',
    items: [
      { q: 'Bagaimana cara memasang APK?', a: 'Unduh file dari sumber yang diberikan penjual, buka file tersebut, periksa informasi aplikasi dan izin yang diminta, kemudian ikuti petunjuk instalasi Android.' },
      {
        q: 'Mengapa APK tidak bisa dipasang?',
        a: 'Beberapa penyebabnya adalah:',
        list: ['Versi Android tidak kompatibel.', 'Ruang penyimpanan tidak mencukupi.', 'File unduhan rusak.', 'Konflik dengan versi aplikasi yang sudah terpasang.'],
      },
      { q: 'Apakah semua APK kompatibel dengan semua HP?', a: 'Tidak. Setiap aplikasi memiliki persyaratan perangkat dan versi Android tertentu. Periksa spesifikasi produk sebelum membeli.' },
      { q: 'Bagaimana jika aplikasi mengalami error setelah dipasang?', a: 'Coba periksa kompatibilitas perangkat dan versi aplikasi. Jika masih bermasalah, hubungi admin dengan informasi perangkat dan versi aplikasi.' },
    ],
  },
  {
    title: 'Update Aplikasi',
    items: [
      { q: 'Apakah produk mendapatkan update?', a: 'Mengikuti ketentuan masing-masing produk. Informasi update dapat dilihat melalui halaman detail produk atau Update Center.' },
      { q: 'Bagaimana cara mendapatkan versi terbaru?', a: 'Periksa Update Center atau hubungi admin untuk mendapatkan informasi versi terbaru dan tautan download.' },
      { q: 'Apakah harus membeli ulang untuk mendapatkan update?', a: 'Tergantung kebijakan produk dan ketentuan pembelian yang berlaku. Informasi tersebut harus dicantumkan pada deskripsi produk.' },
      { q: 'Apakah versi lama masih bisa digunakan?', a: 'Tergantung dukungan aplikasi dan kompatibilitas perangkat. Kami menyarankan menggunakan versi yang masih didukung.' },
    ],
  },
  {
    title: 'Refund / Pengembalian Dana',
    items: [
      { q: 'Apakah NYCO STORE menyediakan refund?', a: 'Ya, pengajuan refund dapat dilakukan sesuai ketentuan toko dan hak konsumen yang berlaku.' },
      { q: 'Berapa batas waktu pengajuan refund?', a: 'Pengajuan dilakukan maksimal 2 × 24 jam setelah pembayaran.' },
      {
        q: 'Dalam kondisi apa refund dapat diajukan?',
        a: 'Contohnya:',
        list: ['Produk tidak sesuai deskripsi.', 'File yang diberikan rusak dan tidak dapat diperbaiki.', 'Produk tidak dapat digunakan akibat masalah dari pihak penjual.', 'Terjadi kesalahan transaksi yang dapat dibuktikan.'],
      },
      { q: 'Apakah semua pembelian bisa mendapatkan refund?', a: 'Tidak otomatis. Setiap pengajuan diperiksa berdasarkan alasan, bukti, kondisi produk, dan ketentuan yang berlaku.' },
      { q: 'Bagaimana cara mengajukan refund?', a: 'Hubungi admin melalui kanal resmi, sertakan nomor referensi pesanan, bukti pembayaran, dan penjelasan masalah.' },
      { q: 'Berapa lama proses refund?', a: 'Waktu penyelesaian mengikuti hasil pemeriksaan dan kesepakatan pengembalian dana dengan admin.' },
    ],
  },
  {
    title: 'Garansi Produk',
    items: [
      { q: 'Apakah semua produk mendapatkan garansi?', a: 'Tidak selalu. Garansi mengikuti ketentuan masing-masing produk yang tercantum pada halaman detail produk.' },
      { q: 'Bagaimana cara mengetahui durasi garansi?', a: 'Periksa bagian informasi garansi pada detail produk sebelum melakukan pembelian.' },
      { q: 'Bagaimana cara mengajukan klaim garansi?', a: 'Hubungi admin dengan menyertakan nomor referensi pesanan, bukti pembelian, dan penjelasan kendala.' },
      { q: 'Apakah garansi berlaku jika aplikasi mengalami masalah pada perangkat saya?', a: 'Admin akan memeriksa penyebab masalah terlebih dahulu. Garansi mengikuti ketentuan produk dan tidak otomatis mencakup semua masalah perangkat.' },
      { q: 'Apakah garansi bisa digunakan setelah masa berlakunya habis?', a: 'Klaim garansi mengikuti masa berlaku yang telah ditentukan untuk produk tersebut, dengan tetap memperhatikan hak konsumen yang berlaku.' },
    ],
  },
  {
    title: 'Produk dan Ketersediaan',
    items: [
      { q: 'Mengapa produk tidak bisa dibeli?', a: 'Produk mungkin sedang habis, dinonaktifkan, atau tidak tersedia sementara.' },
      { q: 'Apakah harga produk bisa berubah?', a: 'Bisa. Harga mengikuti informasi terbaru yang ditampilkan pada website.' },
      { q: 'Bagaimana cara mengetahui produk sedang diskon?', a: 'Produk yang memiliki diskon akan menampilkan harga normal, harga setelah diskon, atau label promo.' },
      { q: 'Apakah produk yang sudah dibeli akan tersimpan di akun?', a: 'Jika pembelian dan akun dapat dihubungkan, informasi produk dapat ditampilkan di Library atau riwayat transaksi. Untuk pembelian tanpa login, simpan nomor referensi pesanan dan bukti transaksi.' },
      { q: 'Apakah saya bisa meminta produk yang belum tersedia?', a: 'Bisa. Hubungi admin dan sampaikan nama aplikasi yang ingin tersedia di NYCO STORE.' },
    ],
  },
  {
    title: 'Rating dan Testimoni',
    items: [
      { q: 'Apakah bisa memberikan rating tanpa login?', a: 'Bisa, tanpa akun dan tanpa login. Setelah pesanan berstatus Selesai, buka invoice Anda (menu Pesanan Saya), lalu beri rating 1–5 bintang dan ulasan singkat (opsional).' },
      { q: 'Siapa yang boleh memberikan testimoni?', a: 'Pembeli yang pesanannya sudah berstatus Selesai. Satu pesanan hanya dapat memberi satu rating.' },
      { q: 'Apakah testimoni dapat dihapus?', a: 'Ulasan dapat dimoderasi apabila melanggar ketentuan, mengandung spam, atau tidak sesuai kebijakan ulasan.' },
      { q: 'Apakah saya bisa mengubah ulasan?', a: 'Rating yang sudah dikirim tidak dapat diubah. Hubungi admin jika membutuhkan bantuan terkait ulasan Anda.' },
    ],
  },
  {
    title: 'Bantuan dan Kontak',
    items: [
      { q: 'Bagaimana cara menghubungi NYCO STORE?', a: 'Gunakan tombol WhatsApp, Telegram, atau Discord yang tersedia pada halaman Hubungi Admin.' },
      { q: 'Apakah NYCO STORE memiliki jam operasional?', a: 'Jam operasional mengikuti informasi yang ditampilkan pada halaman kontak toko.' },
      { q: 'Bagaimana jika mengalami masalah yang tidak tercantum di FAQ?', a: 'Hubungi admin dan jelaskan masalah secara lengkap agar dapat diperiksa.' },
      { q: 'Bagaimana cara mengetahui informasi terbaru NYCO STORE?', a: 'Periksa halaman Update Center, Changelog, dan informasi resmi yang tersedia di website.' },
    ],
  },
];

// Parser format admin:  ## Kategori / Q: ... / A: ... (jawaban boleh multi-baris, "- " = poin)
