# Peta Cuaca Indonesia ITERA

Pembaca peta Indonesia memerlukan tiga jawaban dalam satu pandangan. Di mana titiknya, kapan prakiraan berlaku, dan berapa nilainya. Peta menempati bidang utama. Pengguna dapat berpindah antara pembacaan angka dan pola sehari pada bidang prakiraan yang sama.

**Arah desain** · ENERGY 1 / RHYTHM 2 / MOTION 2. Penanda pilihan selalu menggunakan pembalikan warna. Nama lokasi dan jam diberi bobot lebih besar dari keterangan sumber.

## Gerak saat berinteraksi

Peta regional mengantar mata dari posisi awal ke lokasi terpilih selama 420–650 ms dan memperlebar cakupan saat menyeberang pulau. Tombol zoom memakai 210 ms. Pengguna dapat mengambil alih dengan geser atau roda tetikus. Hanya posisi kamera yang berubah di antara bingkai. Nilai cuaca tetap berasal dari langkah waktu model.

Panel menyelesaikan perpindahan ukuran dalam 230 ms. Hasil pencarian dan dialog masuk dalam 165 ms. Penunjuk waktu berpindah dalam 180 ms untuk pilihan jam dan mengikuti jari secara langsung saat ditarik. Durasi ini adalah sasaran pada layar aktif. Bila perangkat sibuk, kamera dapat memerlukan waktu lebih lama. Mode kurangi gerakan pada perangkat mematikan semua transisi tambahan. Partikel angin dan pemutaran prakiraan memiliki kontrol tersendiri.

## Acuan terukur

Dua gambar pengguna berukuran 1600 × 900 piksel. Bidang situs pada keduanya berukuran 1600 × 737, mulai y 113. Ini dua keadaan aplikasi yang sama, nasional dan sesudah memilih lokasi. Peringatan jarak gulir dari alat pembaca gambar tidak berlaku. Rasio 1,25 menghasilkan perkiraan 1280 × 590 CSS px. Pemeriksaan juga mencakup 1230 × 565. Pengukuran warna dan blok menggunakan antislop-pixel. OCR WinRT tidak tersedia, teks ditinjau secara visual dan dari kode.

| Elemen acuan | Pengukuran piksel |
|---|---|
| Header | 1600 × 87, navy #0f2936 |
| Pencarian | 564 × 50 dan 550 × 50 |
| Tautan IdentCloud | 202 × 48 |
| Panel angka | Putih #ffffff |

```css
:root {
  --color-bg: #0f2936;
  --color-surface-1: #ffffff;
}
```

## Keputusan desain

- Sesuai pilihan terbaru pengguna, antarmuka memakai dua warna acuan. Tingkat transparansi navy pada kertas putih memisahkan jam, baris dan status. Warna pelangi pada hasil pengukuran berasal dari raster. Warna ilmiah dan batas peringatan tetap mengikuti parameter dan peringatannya.
- Simbol matahari dan garis udara ITERA di header menjadi tanda identitas. Arah panah menyampaikan arah angin, perpindahan hari atau tautan ke situs luar. Simbol petir pada CAPE merujuk pada energi konveksi.
- IBM Plex Sans dengan angka tabular menjaga posisi kolom ketika nilai berubah. Sumber [IBM Plex](https://github.com/IBM/plex) melalui [Fontsource](https://fontsource.org/fonts/ibm-plex-sans) versi 5.3.1, berkas WOFF2 Latin disajikan lokal. Nama tempat mengutamakan ruang horizontal, data sekunder mengikuti jarak baris lebih rapat.
- Header dan garis waktu mengapit peta. Garis lintang dan bujur menjaga orientasi bila area regional berakhir. Bayangan pendek hanya memisahkan kontrol dari citra. Kelompok kontrol membulat di tepi luar, sel jadwal berbagi garis lurus.
- Rel lapisan vertikal di desktop menjadi baris horizontal pada ponsel. Tabel bergulir sendiri agar nama parameter tetap terbaca. Panel sentuh memiliki tiga posisi. Grafik menjawab kapan nilai naik atau turun dalam satu hari. Setiap sampel dapat dipilih untuk mengarahkan peta ke jam tersebut.
- Mode peta menggunakan bidang layar tetap dengan gulir di dalam panel, seperti aplikasi pemetaan. Jarak dan ukuran dikendalikan oleh area peta yang tersisa setelah panel berganti posisi. Tidak ada tema tambahan.
