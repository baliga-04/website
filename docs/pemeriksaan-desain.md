# Pemeriksaan desain Peta Cuaca Indonesia

Ruang lingkupnya tampilan peta, navigasi, pencarian, panel dan prakiraan. Desain mengikuti [arah visual ITERA](../design.md). Mode During dipilih pengguna. Dua tangkapan layar merekam keadaan sebelum dan sesudah pemilihan lokasi. Keduanya tidak memerlukan penyambungan vertikal. Pengukuran blok berhasil. Prapemeriksaan lengkap antislop-pixel untuk OCR tidak berjalan karena WinRT tidak tersedia. Teks ditinjau dari layar dan DOM. Tidak ada penilaian kesamaan piksel karena tujuannya desain ulang.

## Fungsi dan akses

| Aturan | Status | Bukti |
|---|---|---|
| R-02 | PASS | Label Indonesia menyebut tindakan dan jenis data, termasuk sumber dan interval hujan. |
| R-03 | PASS | Delapan ukuran, enam skala, tiga kondisi panel diuji di Chrome. Di ponsel lapisan menjadi baris, waktu pindah di atas kontrol, ringkasan berada di atas tabel. |
| R-17 | PASS | Prakiraan bersumber dari paket model atau API. Satuan dan periode tampil pada ringkasan, legenda dan tabel. |
| R-18 | PASS | Tidak ada testimoni atau identitas rekaan. |
| R-23 | PASS | Logo dan ikon cuaca berasal dari proyek. Arah warna dipilih pengguna. |
| R-24 | PASS | Tautan IdentCloud membuka halaman unggah. Pencarian, peringatan dan pemilihan model diuji melalui kontrol sebenarnya. |
| R-25 | PASS | Rasio navy terhadap putih 15,10 banding 1. Angka sekunder #455f70 pada putih 6,72. Jam terpilih memakai inversi warna. Teks pada peta memiliki tepi gelap. Pengukuran numerik terbatas pada permukaan tetap yang diperiksa. |
| R-26 | PASS | Rincian aksi dan hasil pengujian ada di bawah. |
| R-27 | PASS | Kondisi awal menawarkan pemilihan lokasi. Simulasi HTTP 503 menampilkan Coba lagi, pemuatan lambat menampilkan nama model, data hilang menjadi tanda pisah. |
| R-28 | PASS | Tidak ada bagian FAQ. Informasi sumber dan durasi ada dalam dialog Bantuan. |
| R-32 | PASS | Pencarian dengan /, panah, Enter, Escape, pilihan jam dengan tombol arah dan tautan IdentCloud dengan Enter diuji. |
| R-33 | PASS | HTML, CSS dan perilaku tertulis di sumber. Pengujian membaca dan menjalankan halaman. |
| R-34 | PASS | Satu tema dua warna, diuji dengan peta nasional, hujan dan semua lapisan GFS. |
| R-35 | PASS | Pengujian browser terisolasi, pratinjau di Chrome Jummatul dan pemeriksaan kontrol tercatat di bawah. |
| R-36 | PASS | Waktu dilaporkan sebagai pengukuran lokal dengan syarat pengujian. Selisih dengan Windy tidak dipakai untuk menilai akurasi. |
| R-37 | PASS | Arah visual dan pengukuran dua keadaan awal dicatat di design.md. |
| R-38 | PASS | Snapshot riil GFS, IFS dan AIFS. Simulasi penolakan izin dan gangguan layanan dibatasi di tes. |
| R-39 | PASS | Kontrol utama memiliki nama, fokus dan status. Ada label untuk pembaca layar, jeda pemutaran dan pengaturan animasi. Ponsel mendukung ketukan dan geser. |
| R-40 | PASS | Font lokal dimuat lebih awal. Data peta diurai di worker. Indeks desa dibentuk setelah pencarian teks pertama dan pengambilan grid yang sama dibagi antarpeminta. |

## Tujuan visual

| Aturan | Status | Keputusan |
|---|---|---|
| R-01 | PASS | Gradien hanya menyampaikan perubahan nilai data dan panjang waktu pada penggeser. |
| R-04 | PASS | Simbol SVG menunjukkan unsur cuaca yang berbeda, misalnya kelembapan, radiasi dan energi konveksi. |
| R-06 | PASS | IBM Plex Sans lokal dengan digit tabular untuk memudahkan pembandingan kolom. |
| R-07 | PASS | Garis koordinat, relief dan batas pulau menyediakan konteks geografis. |
| R-08 | PASS | Panah menandai arah angin, tautan keluar, perpindahan hari dan posisi panel. |
| R-09 | PASS | Angka pada peringatan berasal dari layanan. Tanda tanya menunjukkan status yang belum pasti. |
| R-10 | PASS | Kontrol peta memiliki permukaan solid. |
| R-12 | PASS | Bayangan tipis memisahkan kontrol dari raster dan menjaga batasnya terlihat di atas laut maupun darat. |
| R-13 | PASS | Lingkaran luar hanya menandai titik yang dipilih. |
| R-14 | PASS | Satu bidang untuk ringkasan dan tabel atau tren. Tidak ada kartu promosi berulang. |
| R-19 | PASS | Gerak partikel mengodekan angin. Pengguna dapat mematikan animasi, mengatur kecepatan waktu dan menjeda. |
| R-22 | PASS | Tidak ada ilustrasi dekoratif. Peta dan simbol kondisi cuaca menjadi visual utama. |

## Karakter visual

| Pemeriksaan | Status | Bukti |
|---|---|---|
| Arah | PASS | Aplikasi untuk memilih lokasi dan membaca prakiraan Indonesia. |
| Energi 1 | PASS | Area kontrol berwarna navy dan putih. Warna lain dikhususkan untuk informasi meteorologi dan status penting. |
| Ritme 2 | PASS | Lapisan disusun sebagai rel di komputer dan deret mendatar di ponsel. |
| Gerak 2 | PASS | Interaksi mengikuti perpindahan jam dan perubahan panel, tanpa animasi pembuka. |
| Fokus | PASS | Peta tetap terlihat ketika panel dibuka. |
| Ruang | PASS | Letak kontrol ikut menentukan ruang untuk pin dan label. |
| Aksen | PASS | Peralihan dari putih ke navy menandai pilihan jam atau lapisan. |
| Identitas | PASS | Logo ITERA, bahasa Indonesia dan WIB, WITA, WIT dipertahankan. |

## Konsistensi

| Aturan | Status | Bukti |
|---|---|---|
| C-1 | PASS | Alasan perubahan tertulis di design.md. |
| C-2 | PASS | Tindakan utama diuji dari pencarian sampai pemilihan jam. |
| C-3 | PASS | Pilihan jam dan parameter mengendalikan nilai yang terlihat di peta dan panel. |
| C-4 | PASS | Muat ulang, buka kembali, input keliru, GPS ditolak dan perubahan ukuran dilalui dalam tes. |
| C-5 | PASS | Audit delapan titik memasangkan nilai mentah, hasil interpolasi dan angka di browser. |
| R-05 | PASS | Struktur mengikuti alur pemantauan cuaca dan hanya satu bidang peta. |
| R-11 | PASS | Sudut kontrol dikelompokkan, jam memakai sel datar dan tombol putar berbentuk lingkaran. |
| R-15 | PASS | Pilihan seperti Kini, Lokasi saya, Tren dan Coba lagi menyatakan tujuan. |
| R-16 | PASS | Tidak ada janji pemasaran atau klaim presisi di luar pengukuran. |
| R-20 | PASS | Identitas ITERA dan integrasi peringatan BMKG terlihat sejak pembukaan. |
| R-21 | PASS | Navy membingkai peta berwarna, latar putih dipakai untuk deret angka. |
| R-29 | PASS | Dua warna antarmuka dengan variasi intensitas, terpisah dari palet cuaca. |
| R-30 | PASS | Tata letak mempertahankan aplikasi ITERA, tanpa menyalin tampilan penyedia pembanding. |
| R-31 | PASS | Komentar baru berfokus pada batas wilayah, validasi, cache dan keadaan balapan antarpermintaan. |

## Rekaman interaksi

| Skenario | Hasil |
|---|---|
| Pilihan kota, autocomplete dan pencarian | Makassar dan Bandar Lampung mengubah lokasi. Empat format titik menuju koordinat yang sama. Urutan tidak sah ditolak. Riwayat dapat dipilih dengan keyboard dan dihapus. |
| Panel lapisan | Ringkas, lengkap dan tersembunyi bekerja. Sembilan tombol mengubah lapisan beserta legenda. Kursor memperlihatkan nilai serta penanda pada legenda. |
| Kontrol peta | Plus dan minus mengubah skala, drag menggeser pusat, ID kembali nasional. Pencarian London memilih dunia. Pemilih model mengubah grid. |
| GPS | Ditolak memunculkan petunjuk. Lokasi uji yang disetujui dipulihkan sebagai Lokasi terakhir tanpa permintaan GPS berikutnya. |
| Pengaturan | Mode lapisan, satuan m/s, pembaruan GPS, hapus riwayat dan reset berjalan. Tombol salin mengirim pasangan lintang dan bujur ke clipboard simulasi agar isi clipboard pengguna tetap utuh. |
| Waktu | Putar, 2×, jeda, Kini, penggeser dan panah memilih waktu yang disorot pada tabel. |
| Panel | Geser melalui tiga ukuran. Buka, perbesar, ringkas dan tutup. Grafik menampilkan periode harian, pilihan hari dan jam mengubah peta, panah memilih sampel, tombol Tabel mengembalikan tabel. |
| Detail | Perbandingan tiga model membaca siklus dan interval. Meteogram berpindah jam. Tab BMKG meminta pemilihan desa bila titik bebas dipilih. Tab ERA5 menunjukkan keterangan reanalisis. |
| Sumber | Bantuan dan status membuka rincian. Muat ulang memeriksa data. API titik dan grid menampilkan penanda sumber masing-masing. |
| Peringatan | Tombol BMKG dan daftar tropis membuka rincian. Tes CAP menguji pembukaan peringatan lewat peta. Tes JTWC menguji masa berlaku dan sakelar. |
| IdentCloud | Klik dan Enter membuka tab yang memuat kontrol unggah di identcloud.my.id. |

Skrip terkait ada di [pengujian interaksi](../tests/eksplorasi.cjs), [pemulihan](../tests/itera_browser.cjs), [panel](../tests/panel.cjs), [ukuran layar](../tests/responsif.cjs) dan tes Python di direktori yang sama. Pengujian ini bukan sertifikasi aksesibilitas. Pada lebar yang sangat sempit akibat pembesaran browser, sejumlah tombol menggunakan ukuran di bawah 44 piksel CSS. Daftar lapisan dan prakiraan dapat digulir.
