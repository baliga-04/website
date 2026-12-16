# Peta Cuaca Indonesia | ITERA

Panduan ini berlaku untuk versi peta 15 hari. Kode praktikum sebelumnya tetap ada di repositori. Halaman baru memuat frontend/cuaca dan memakai backend/rolling.py melalui GitHub Actions.

## Membaca peta

- Cari desa, kelurahan atau kota. Ketik nama wilayah induk jika ada beberapa nama yang sama. Pilih desa untuk membuka prakiraan BMKG dari Detail. Nama wilayah memakai daftar 2025 dari Cahya DSN. Beberapa kode mungkin belum memiliki koordinat di layanan BMKG.
- Pilih GFS atau ECMWF IFS untuk langkah 3 jam, ECMWF AIFS untuk 6 jam. Pilih parameter angin, hujan, suhu, kelembapan relatif atau awan. Tombol ID mengembalikan cakupan Indonesia. Klik nama kota untuk membuka ringkasannya.
- Rentang waktu mengikuti lokasi yang dipilih. Tujuh tanggal sebelum hari ini, hari ini dan tujuh tanggal berikutnya menghasilkan 120 atau 60 kolom. Seret penggeser, pilih kolom tabel atau tekan putar. Tombol Kini kembali mengikuti waktu model terdekat.
- Riwayat menunjukkan keluaran model yang tersedia untuk jam lampau. Estimasi kini menggunakan jam model terdekat. Keduanya tidak menunjukkan pengukuran stasiun. Untuk reanalisis gunakan Detail lalu ERA5. Data ini biasanya tertunda beberapa hari. Prakiraan BMKG dibatasi periode sumber.
- Suhu dan kelembapan relatif mewakili 2 m, angin 10 m. Hujan dalam mm adalah akumulasi selama interval yang berakhir pada jam tertera. Bandingkan model memakai enam jam yang sama. Tutupan awan AIFS ditaksir dari tiga lapisan dengan asumsi tumpang tindih acak.
- Warna peta dan angka kota berasal dari grid 0,25°. Pencarian hingga desa tidak mengubah resolusi model. Tabel dan pin mengutamakan API titik yang bisa berbeda karena elevasi, pemilihan sel atau waktu pembaruan. Jika API titik gagal, tabel memakai grid yang ada. Tanda pisah menandakan data kosong.

## Pembaruan dan penyimpanan

1. Di Settings → Pages, pilih GitHub Actions. Cabang fitur/cuaca-otomatis menjalankan uji, pengambilan data dan verifikasi tanpa mengubah situs publik. Publikasi hanya berjalan di main.
2. Workflow Perbarui data berjalan saat push ke kedua cabang, lewat Run workflow atau dengan jadwal 00.15, 06.15, 12.15 dan 18.15 WIB di cabang utama. Jadwal dapat terlambat. Browser memeriksa ulang saat tab aktif kembali dan setiap 15 menit selama terbuka.
3. Runner membaca bagian data wilayah Indonesia dari arsip Open-Meteo di AWS. Input berupa GFS global NCEP, IFS 0,25° dan AIFS Single. Sampel GFS memakai sel terdekat ke grid keluaran. Setiap eksekusi membangun paket baru dari sumber, termasuk riwayat, sehingga tidak perlu menunggu tujuh hari setelah pemasangan.
4. Paket berisi gabungan waktu yang dibutuhkan WIB, WITA dan WIT. Web menyaring 15 tanggal sesuai zona. Sesaat setelah tengah malam, ujung prakiraan baru bisa belum ada di peta sampai publikasi berikutnya. Tidak ada pengisian dengan angka buatan.
5. Setiap publikasi berhasil mengganti paket aktif. Grid di luar jendela keluar dari paket berikutnya. Tidak ada commit, cache Actions atau penyimpanan permanen khusus data cuaca. Artefak Pages diminta kedaluwarsa setelah 1 hari. Pengaturan ini tidak menghapus riwayat Git, cache lama atau log dari workflow sebelumnya.
6. Jika salah satu model belum lengkap, terlalu lama atau berubah saat pembacaan, build berhenti sebelum deploy. Versi terakhir tetap tersedia dan bisa menampilkan peringatan siklus lama. Buka Actions → Perbarui data → eksekusi terakhir. Periksa langkah yang gagal dan ulangi saat sumber sudah siap. Layanan publik eksternal dapat membatasi permintaan.
7. Situs memakai browser modern dengan DecompressionStream dan akses internet. Browser memuat satu berkas grid terkompresi untuk model yang dipilih. Pergantian model dapat menambah pemakaian kuota. Pencarian desa mengirim kode wilayah ke BMKG. Layanan titik Open-Meteo menerima koordinat lokasi pilihan.

## Pengujian

Jalankan python3 dev_server.py 8091 dari akar repositori untuk meninjau tampilan secara opsional. Buka http://127.0.0.1:8091 lalu muat ulang. Jika port terpakai, pilih 8092. Server bawaan Python tidak memerlukan venv. Peta lokal meminta grid terbaru ke https://baliga-04.github.io/website/rolling-data/ jika grid lokal kosong. Sebelum publikasi pertama, status Peta dasar saja dapat muncul. Hindari mengunduh data model di laptop.

Sesudah publikasi, periksa halaman lokasi Simawang, pindah ke Jayapura dan cek perubahan WIB ke WIT. Uji batas waktu pada kedua ujung penggeser. Ganti model, buka Detail, dan pastikan panel informasi menampilkan siklus dan waktu paket. Periksa juga https://baliga-04.github.io/website/rolling-data/index.json untuk tiga entri model.

## Sumber dan kredit

- https://open-meteo.com/ dan https://github.com/open-meteo/open-data untuk data NOAA/NCEP GFS, ECMWF IFS, ECMWF AIFS dan Copernicus ERA5 yang diolah untuk visualisasi. Gunakan API publik sesuai syarat penggunaan dan kuota layanan.
- https://data.bmkg.go.id/prakiraan-cuaca/ untuk prakiraan desa.
- https://github.com/tilezen/joerd/blob/master/docs/attribution.md untuk relief Mapzen melalui AWS.
- Lisensi data wilayah ada di frontend/data/LISENSI-WILAYAH.txt dan lisensi Plus Jakarta Sans di frontend/cuaca/OFL.txt.
