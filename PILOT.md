# Pilot StayManager untuk satu properti

Gunakan satu proyek Supabase terpisah untuk setiap properti. Versi ini belum memisahkan data beberapa hotel dalam satu database. Gunakan akun bernama untuk tiap petugas.

## Serah terima kas

- Front Desk, Finance, Manager, dan Super Admin berbagi satu laci. Buka Cashier sebelum menerima pembayaran pertama. Hitung uang awal dan masukkan dalam rupiah.
- Simpan jaminan tamu di tempat terpisah. Jangan memasukkannya ke saldo awal atau menghitungnya sebagai pendapatan.
- Selama shift aktif, sistem mencatat penerimaan tunai dari tabel pembayaran ketika transaksi selesai. Pembayaran kartu, transfer, uang jaminan, dan penggunaan deposit tidak menambah kas tunai.
- Gunakan Cash in dan Cash out hanya untuk pergerakan fisik lain, termasuk uang yang diambil dari laci untuk membayar pengeluaran. Pencatatan biaya di Expenses tetap terpisah. Cantumkan referensi bukti dan hindari memasukkan data pribadi.
- Tekan Refresh sebelum tutup shift. Masukkan jumlah kas fisik. Jelaskan selisih dan minta pemeriksaan manajer. Jika saldo berubah saat menghitung, muat ulang dan hitung kembali.
- Transaksi di luar shift tidak masuk serah terima. Cocokkan dengan laporan pembayaran. Layar menampilkan 30 shift terakhir.
- Pembayaran dan biaya yang telah dibukukan memerlukan proses koreksi oleh bagian keuangan. Jangan menghapus bukti asli.

## Uji penerimaan sebelum operasional

1. Gunakan lingkungan uji berisi data sintetis. Pastikan setiap petugas masuk dengan akun sendiri dan dapat menyelesaikan alur sesuai perannya.
2. Uji pemesanan bersamaan, pembayaran sebagian, pembatalan, no-show, pindah hari, checkout, pengembalian jaminan, pembersihan dan tutup shift. Bandingkan dengan catatan manual.
3. Verifikasi tarif, kapasitas, biaya, kebijakan pembatalan, zona WITA, dan jam layanan hotel. Periksa bahwa penjadwal harian dan per menit berjalan.
4. Tetapkan pengelola insiden, kontak dukungan, pemantauan error, jadwal backup, retensi data, dan target waktu pemulihan. Pulihkan backup ke proyek terisolasi dan cek database, akun, berkas Storage dan konfigurasi. Jangan menimpa produksi.
5. Sebelum menjadi satu-satunya sistem operasional, selesaikan uji beban dan audit akses independen, tindak lanjuti selisih keuangan, serta dapatkan persetujuan operasional hotel.

## Pengujian pengembang

Jalankan pnpm lint, pnpm test:unit, pnpm build dan pnpm test:roles. Tes role menjalankan aplikasi lokal di browser dengan layanan autentikasi dan data simulasi. Tes ini tidak memerlukan akun staf produksi.

Workflow pilot.yml menguji migrasi dan pemulihan pada PostgreSQL sementara. Jangan jalankan SQL bootstrap atau fixture pengujian pada proyek Supabase aktif. Tes tidak menguji pengiriman notifikasi, pemulihan Storage, atau jadwal pg_cron riil. Tes API booking membutuhkan akun uji dan menulis reservasi sementara, gunakan proyek staging.
