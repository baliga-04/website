# Peta Cuaca Indonesia | ITERA

Panduan ini berlaku untuk versi peta 15 hari. Halaman baru memuat frontend/cuaca dan memakai backend/rolling.py melalui GitHub Actions.

## Peringatan dini cuaca BMKG

- **BMKG kini** menyalakan atau mematikan lapisan peringatan nasional. Lapisan aktif secara bawaan dan pilihan tersimpan di peramban bila penyimpanan tersedia. Batas merah dengan tepi putih menandai cakupan peringatan yang sedang berlaku. Angka di sakelar menghitung rilis yang bisa dipetakan secara nasional. Satu rilis bisa memiliki banyak poligon. Tanda tambah menunjukkan keterbatasan data dan tanda tanya berarti cakupan belum bisa dipastikan.
- Ketuk area merah untuk memilih titik dan membuka jenis peringatan, waktu berlaku serta sisa waktu berdasarkan jam perangkat. **Rincian BMKG** membuka rilis yang sesuai. Jika beberapa rilis mencakup titik yang sama, kartu menampilkan yang berakhir paling awal dan jumlah rilis lainnya. Tutup dengan × atau Esc.
- Poligon digabung per rilis di Web Worker lokal menggunakan polygon-clipping 0.15.7 (lisensi di `frontend/cuaca/vendor`). Garis tipis saat diperbesar menunjukkan batas antarpoligon CAP. Jika penggabungan gagal, batas asli tetap terlihat. Pemeriksaan titik selalu menggunakan poligon asli.
- Jika rilis memuat daftar nama yang dikenali, panel mengelompokkan kecamatan yang cocok secara unik dalam provinsi menggunakan data wilayah 2025. Nama ambigu atau tidak cocok ditampilkan terpisah. Pengelompokan ini hanya alat bantu. Lihat **Teks resmi selengkapnya** untuk keterangan dan imbauan asli BMKG.
- Susunan menu parameter hanya mengikuti ukuran layar. Di desktop lebarnya minimal 900 piksel untuk tampilan 3 × 3. Pada ponsel, geser bilah parameter ke samping.
- Tekan **ID** untuk melihat kembali seluruh Indonesia setelah memperbesar peta. **Lihat di peta** pada rincian tetap dapat menyorot satu rilis secara terpisah. Menutup sorotan mempertahankan pilihan layer nasional. Menggeser waktu atau memutar prakiraan menjeda layer. Tekan **Kini** untuk kembali ke waktu sekarang. Sakelar peta tidak mematikan daftar atau pemeriksaan lokasi.
- Tekan tombol segitiga **Peringatan** di bilah atas. Warna merah dan angka menunjukkan jumlah peringatan yang mencakup titik terpilih. Jika titik tidak cocok, angka kuning menunjukkan jumlah nasional. Tanda tanya berarti status belum pasti dan tanda tambah berarti ada rincian lain yang belum dimuat.
- Pencocokan menggunakan koordinat pilihan dan poligon CAP di peramban. Koordinat perangkat tidak dikirim ke layanan peringatan. Untuk desa atau kota, hasil hanya berlaku bagi titik yang dipilih. Periksa nama kecamatan pada **Rincian BMKG**, terutama dekat tepi area dan saat akurasi GPS rendah. Ketiadaan peringatan tidak menjamin kondisi aman.
- Jam berlaku memakai zona rilis. Waktu pemeriksaan dan pembaruan di atas panel memakai zona pilihan. Jam perangkat harus tepat. Peringatan mengikuti waktu sekarang sekalipun prakiraan digeser. **Lihat di peta** mengembalikan penggeser ke Kini dan memusatkan peta pada area peringatan tanpa mengganti titik pilihan. Tutup sorotan dengan tombol merah di bawah peta atau geser waktu.
- Sumber resmi [BMKG](https://www.bmkg.go.id/data/cap) menyediakan [daftar RSS](https://www.bmkg.go.id/alerts/nowcast/id) dan XML CAP per wilayah. Tab yang terlihat memeriksa pembaruan setiap lima menit. Pemutakhiran manual diberi jeda minimal 65 detik. Server lokal dan peramban membatasi laju permintaan. Banyak pengguna pada IP yang sama masih dapat terkena batas 60 permintaan per menit per IP dari BMKG.
- Jika koneksi gagal, data belum lengkap, atau waktu pembaruan sumber lebih dari 30 menit lalu, baca catatan di panel dan buka [BMKG Nowcasting](https://www.bmkg.go.id/peringatan-dini/curah-hujan/nowcasting). Batas 30 menit merupakan pengingat dari aplikasi. Hanya CAP berstatus Actual dan Public dalam masa berlaku yang disorot. Data baru menggantikan daftar lama dan peringatan kedaluwarsa hilang otomatis.
- Untuk pengujian lokal jalankan ulang `python3 dev_server.py 8090` dari akar repositori. Server meneruskan permintaan XML BMKG tanpa paket Python tambahan. Di GitHub Pages peramban mengakses BMKG langsung sehingga akses bergantung pada kebijakan lintas asal BMKG. Peringatan berjalan terpisah dari jadwal pembuatan grid.
- Uji opsional dengan Python 3.10+ dan Chromium. Jalankan `python3 -m pip install playwright`, `python3 -m playwright install chromium` lalu `python3 tests/test_peringatan.py -v`. Pengujian ini memakai XML sintetis tanpa menghubungi BMKG.

## Membaca peta

- Cari desa, kelurahan atau kota. Ketik nama wilayah induk jika ada beberapa nama yang sama. Pilih desa untuk membuka prakiraan BMKG dari Detail. Nama wilayah memakai daftar 2025 dari Cahya DSN. Beberapa kode mungkin belum memiliki koordinat di layanan BMKG.
- Pilih GFS atau ECMWF IFS untuk langkah 3 jam, ECMWF AIFS untuk 6 jam. Pilih angin, hujan, suhu, kelembapan relatif, awan, MSLP, radiasi, CAPE atau |CIN| sesuai ketersediaan model. Tombol ID mengembalikan cakupan Indonesia. Klik nama kota untuk membuka ringkasannya.
- Rentang waktu mengikuti lokasi yang dipilih. Tujuh tanggal sebelum hari ini, hari ini dan tujuh tanggal berikutnya menghasilkan 120 atau 60 kolom. Seret penggeser, pilih kolom tabel atau tekan putar. Tombol Kini kembali mengikuti waktu model terdekat.
- Riwayat menunjukkan keluaran model yang tersedia untuk jam lampau. Estimasi kini menggunakan jam model terdekat. Keduanya tidak menunjukkan pengukuran stasiun. Untuk reanalisis gunakan Detail lalu ERA5. Data ini biasanya tertunda beberapa hari. Prakiraan BMKG dibatasi periode sumber.
- Suhu dan kelembapan relatif mewakili 2 m, angin 10 m. Hujan dalam mm adalah akumulasi selama interval yang berakhir pada jam tertera. Bandingkan model memakai enam jam yang sama. Tutupan awan AIFS ditaksir dari tiga lapisan dengan asumsi tumpang tindih acak.
- Tombol **Grid peta** di ringkasan membuka pilihan sumber untuk pin, tabel, ringkasan, meteogram dan perbandingan. Grid 0,25° memakai interpolasi bilinear. Pilihan **API titik** memakai deret per jam dari Open-Meteo dan bisa berbeda karena lokasi sel, elevasi atau siklus. Warna peta, kursor dan nama kota selalu mengikuti grid. Jika parameter pilihan tidak ada di API, pin yang masih memiliki data grid diberi label Grid. BMKG dan ERA5 tetap terpisah.
- Ikon grid meringkas hujan yang dibulatkan minimal 0,1 mm per interval atau tutupan awan pada akhir interval. Ikon tanpa hujan memakai tiga kelompok awan di bawah 25%, 25 hingga kurang dari 75%, dan minimal 75%. Kategori ini hanya untuk visualisasi. Ikon API mengikuti kode WMO.
- **Detail → Bandingkan** mempertahankan waktu yang dipilih. AIFS kosong pada jam di luar langkah enam jam. Pilih tombol jam bersama untuk berpindah. Hujan enam jam hanya dihitung bila semua penyusunnya tersedia, sebelum pembulatan. Untuk sumber grid, tab ini mengunduh berkas model lain sesuai kebutuhan dan menyimpan sementara deret titiknya. Unduhan pertama bisa mencapai puluhan MB. Pilih API titik untuk perbandingan yang lebih hemat kuota.
- Pencarian memakai kode provinsi. Klik bebas mengikuti poligon provinsi di `frontend/data/idn_provinces.geojson`. Jika titik berada di laut, tepat di batas, atau di luar cakupan poligon sederhana ini, **WIB ?** adalah acuan sementara. Klik tombol zona untuk memilih WIB, WITA atau WIT. Tanda • berarti pilihan manual. Mengubah zona mempertahankan waktu UTC jika masih masuk jendela tampilan.
- Jam pada tabel adalah akhir interval. Data hilang atau gagal validasi tampil sebagai tanda pisah. Aplikasi memeriksa urutan variabel, interval, satuan API, waktu UTC, rentang data dan nilai kosong. Untuk grid, toleransi pembulatan dan ambang penolakan mengikuti `FIELD_SPECS` serta `encode_field` dalam `backend/rolling.py`. Paket yang terbit diperiksa lagi setelah didekode. Batas teknis ini tidak mengukur akurasi model terhadap observasi.
- Gunakan `node tests/grid.cjs` dan `python3 -m unittest backend.test_rolling -v` setelah memasang dependensi dari `backend/requirements-rolling.txt`. Pipeline GitHub Actions menjalankan keduanya.

## Pembaruan dan penyimpanan

1. Di Settings → Pages, pilih GitHub Actions. Cabang perbaikan/presisi-cuaca menjalankan uji, pengambilan data dan verifikasi tanpa mengubah situs publik. Publikasi hanya berjalan di main.
2. Workflow Perbarui data berjalan saat push ke kedua cabang, lewat Run workflow atau dengan jadwal 00.15, 06.15, 12.15 dan 18.15 WIB di cabang utama. Jadwal dapat terlambat. Browser memeriksa ulang saat tab aktif kembali dan setiap 15 menit selama terbuka.
3. Runner membaca bagian data wilayah Indonesia dari arsip Open-Meteo di AWS. Input berupa GFS global NCEP, IFS 0,25° dan AIFS Single. Sampel GFS memakai sel terdekat ke grid keluaran. Setiap eksekusi membangun paket baru dari sumber, termasuk riwayat, sehingga tidak perlu menunggu tujuh hari setelah pemasangan.
4. Paket berisi gabungan waktu yang dibutuhkan WIB, WITA dan WIT. Web menyaring 15 tanggal sesuai zona. Sesaat setelah tengah malam, ujung prakiraan baru bisa belum ada di peta sampai publikasi berikutnya. Tidak ada pengisian dengan angka buatan.
5. Setiap publikasi berhasil mengganti paket aktif. Grid di luar jendela keluar dari paket berikutnya. Tidak ada commit, cache Actions atau penyimpanan permanen khusus data cuaca. Artefak Pages diminta kedaluwarsa setelah 1 hari. Pengaturan ini tidak menghapus riwayat Git, cache lama atau log dari workflow sebelumnya.
6. Jika salah satu model belum lengkap, terlalu lama atau berubah saat pembacaan, build berhenti sebelum deploy. Versi terakhir tetap tersedia dan bisa menampilkan peringatan siklus lama. Buka Actions → Perbarui data → eksekusi terakhir. Periksa langkah yang gagal dan ulangi saat sumber sudah siap. Layanan publik eksternal dapat membatasi permintaan.
7. Situs memakai browser modern dengan DecompressionStream dan akses internet. Browser memuat satu berkas grid terkompresi untuk model yang dipilih. Pergantian model dapat menambah pemakaian kuota. Pencarian desa mengirim kode wilayah ke BMKG. Pilihan API titik dan tab ERA5 mengirim koordinat ke Open-Meteo.

## Pengujian

Jalankan python3 dev_server.py 8091 dari akar repositori untuk meninjau tampilan secara opsional. Buka http://127.0.0.1:8091 lalu muat ulang. Jika port terpakai, pilih 8092. Server bawaan Python tidak memerlukan venv. Peta lokal meminta grid terbaru ke https://baliga-04.github.io/website/rolling-data/ jika grid lokal kosong. Sebelum publikasi pertama, status Peta dasar saja dapat muncul. Hindari mengunduh data model di laptop.

Sesudah publikasi, periksa halaman lokasi Simawang, pindah ke Jayapura dan cek perubahan WIB ke WIT. Uji batas waktu pada kedua ujung penggeser. Ganti model, buka Detail, dan pastikan panel informasi menampilkan siklus dan waktu paket. Periksa juga https://baliga-04.github.io/website/rolling-data/index.json untuk tiga entri model.

## Sumber dan kredit

- https://open-meteo.com/ dan https://github.com/open-meteo/open-data untuk data NOAA/NCEP GFS, ECMWF IFS, ECMWF AIFS dan Copernicus ERA5 yang diolah untuk visualisasi. Gunakan API publik sesuai syarat penggunaan dan kuota layanan.
- https://data.bmkg.go.id/prakiraan-cuaca/ untuk prakiraan desa.
- https://github.com/tilezen/joerd/blob/master/docs/attribution.md untuk relief Mapzen melalui AWS.
- Lisensi data wilayah ada di frontend/data/LISENSI-WILAYAH.txt dan lisensi Plus Jakarta Sans di frontend/cuaca/OFL.txt.

- https://www.bmkg.go.id/tanda-waktu untuk pembagian zona dan https://open-meteo.com/en/docs untuk definisi variabel per jam.
