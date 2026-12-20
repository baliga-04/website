# Audit curah hujan Peta Cuaca ITERA

**Kesimpulan.** Ketiga jam yang benar sudah dijumlahkan oleh GFS. Perhitungan ulang dari data sumber cocok dengan seluruh **93.744 simpul** paket regional untuk interval yang diuji. Perbedaan antara pin peta dan mode API titik dapat dijelaskan oleh pemilihan sel dan interpolasi spasial. Masalah tampilan paling jelas terjadi di Kalianda. Nilai 0,0923 mm dalam tiga jam dahulu dibulatkan menjadi 0,1 mm dengan status “Ada hujan”. Kini angka ditulis **<0,1 mm** dengan status **Jejak hujan**. Data model tetap sama.

Uji ini mengukur kesesuaian pengolahan data dalam satu interval. Uji ini belum mengukur akurasi prakiraan terhadap hujan yang benar-benar turun.

## Delapan lokasi

Paket [rolling-data](https://baliga-04.github.io/website/rolling-data/index.json) versi 5 dibangun 20 Desember 2026 pukul 18.05.21 UTC. Nama berkas GFS saat pengujian adalah `gfs-171c4cdbdab7a84d.bin`. Semua baris memakai **GFS, inisialisasi 20 Desember 2026 pukul 12 UTC, berlaku 21 Desember 2026 pukul 09 UTC** atau prakiraan +21 jam. Intervalnya **06–09 UTC**. Jam setempat pada tabel adalah jam **akhir** interval. Kolom API berisi tiga akumulasi per jam yang berakhir 07, 08 dan 09 UTC, lalu jumlahnya. Kolom situs adalah angka **grid peta** yang ditampilkan menurut kode awal `40c920c` dan kode perbaikan, dihitung ulang dengan data yang identik. Semua nilai dalam mm. Selisih menggunakan grid sebelum pembulatan dikurangi pembanding.

| Lokasi | Lintang, bujur | 21 Des · 3 jam | API mentah → total | Grid asli | Situs awal | Situs baru | Grid − API | Windy GFS | Grid − Windy |
|---|---|---|---|---:|---:|---:|---:|---:|---:|
| Bandar Lampung | −5.3971, 105.2668 | 16 WIB | 0,3 + 0,4 + 0,1 → 0,8 | 1,8663 | 1,9 | 1,9 | +1,07 | [0,7](https://www.windy.com/-5.397/105.267/gfs?gfs,-6.077,105.267,8) | +1,17 |
| Kalianda, Lampung Selatan | −5.7270, 105.5928 | 16 WIB | 0,1 + 0 + 0 → 0,1 | 0,0923 | 0,1 | <0,1 | −0,01 | [kosong](https://www.windy.com/-5.727/105.593/gfs?gfs,-6.407,105.593,8) | — |
| Jakarta | −6.1754, 106.8272 | 16 WIB | 0 + 0 + 0 → 0 | 0 | 0 | 0 | 0 | [1,4](https://www.windy.com/-6.175/106.827/gfs?gfs,-6.854,106.827,8) | −1,40 |
| Bandung | −6.9175, 107.6191 | 16 WIB | 1,2 + 1 + 1,2 → 3,4 | 2,9581 | 3 | 3 | −0,44 | [3,6](https://www.windy.com/-6.918/107.619/gfs?gfs,-7.596,107.619,8) | −0,64 |
| Surabaya | −7.2575, 112.7521 | 16 WIB | 1,6 + 0,7 + 2,7 → 5 | 7,0178 | 7 | 7 | +2,02 | [3,2](https://www.windy.com/-7.258/112.752/gfs?gfs,-7.936,112.752,8) | +3,82 |
| Makassar | −5.1477, 119.4327 | 17 WITA | 1,2 + 1 + 1,1 → 3,3 | 3,2871 | 3,3 | 3,3 | −0,01 | [3](https://www.windy.com/-5.148/119.433/gfs?gfs,-5.829,119.433,8) | +0,29 |
| Medan | 3.5952, 98.6722 | 16 WIB | 0,4 + 0,4 + 0,5 → 1,3 | 1,8419 | 1,8 | 1,8 | +0,54 | [1,6](https://www.windy.com/3.595/98.672/gfs?gfs,2.912,98.672,8) | +0,24 |
| Jayapura | −2.5337, 140.7181 | 18 WIT | 0 + 0 + 0 → 0 | 0 | 0 | 0 | 0 | [kosong](https://www.windy.com/-2.534/140.718/gfs?gfs,-3.217,140.718,8) | — |

**Windy.** Pada 20 Desember pukul 19.10–19.11 UTC, tabel publik “Dasar” di delapan lokasi menunjukkan **GFS**, langkah tiga jam, parameter “Hujan” dalam mm, dan waktu rujukan **12Z**. Menu sumber menunjukkan GFS 22 km. Zona yang muncul sesuai dengan lokasi, yaitu Asia/Jakarta, Asia/Makassar dan Asia/Jayapura. Kolom jam lokal yang dibandingkan mengacu pada Senin 21 Desember pukul 09 UTC. Interpretasi tiga jam sebelumnya mengikuti [penjelasan prakiraan dasar Windy](https://community.windy.com/topic/22462/interpretation-of-rain-accumulation-in-forecast) dan [keterangan lapisan hujan](https://community.windy.com/topic/3361/description-of-weather-overlays/). Tautan di tabel membuka prakiraan berjalan, sehingga angkanya akan berubah.

Pada pemeriksaan pertama di Bandar Lampung tertera 2,3 mm tanpa catatan waktu rujukan. Tiga pembacaan ulang memberikan 0,7 mm. Tabel memakai bacaan dengan rujukan 12Z yang terkonfirmasi. Di Kalianda dan Jayapura sel Windy tidak menampilkan angka. Keduanya dibiarkan kosong dan tidak dihitung sebagai 0 mm.

Selisih terbesar pada enam pasangan angka yang tersedia terjadi di Surabaya, sekitar +3,82 mm. Koordinat masukan memakai empat angka desimal, tetapi URL Windy menyimpan tiga. Perbedaan resolusi distribusi GFS, pemilihan sel, interpolasi dan pembulatan dapat menghasilkan angka berbeda walaupun nama model dan jam rujukannya sama. Metode internal Windy tidak diperiksa. Selisih ini tidak menentukan prakiraan mana yang lebih akurat.

## Siklus ECMWF dan perbandingan dengan Windy

Pengujian kedua memakai **Senin, 21 Desember 2026 pukul 13.00–16.00 WIB**. Pada 20 Desember pukul 19.58 UTC, menu Windy menunjukkan ECMWF 9 km dengan waktu rujukan 00Z. Paket regional `ifs-7585b9ec55952081.bin` di situs memakai ECMWF IFS 06Z. Keduanya berlaku untuk jam yang sama, tetapi dihitung dari kondisi awal yang berjarak enam jam. Waktu rujukan ini berbeda dari waktu penerbitan dan waktu unduh.

| Lokasi | Seri | Rujukan 20 Des UTC | Hujan mm/3 jam | Suhu °C | Angin km/jam |
|---|---|---|---:|---:|---:|
| Bandar Lampung | GFS di peta | 12 | 1,9 | 24,4 | 3,3 |
| Bandar Lampung | [GFS Windy](https://www.windy.com/-5.397/105.267/gfs?gfs,-6.077,105.267,8) | 12 | 0,7 | 27 | 14,8 |
| Bandar Lampung | IFS di peta | 06 | 5,4 | 25,8 | 6,0 |
| Bandar Lampung | IFS dihitung ulang | 00 | 8,7 | 25,8 | 0,8 |
| Bandar Lampung | [ECMWF Windy](https://www.windy.com/-5.397/105.267/ecmwf?ecmwf,-6.077,105.267,8) | 00 | 15 | 26 | 9,3 |
| Kalianda | IFS di peta | 06 | 7,0 | 25,5 | 18,4 |
| Kalianda | IFS dihitung ulang | 00 | 2,9 | 26,0 | 20,9 |
| Kalianda | [ECMWF Windy](https://www.windy.com/-5.727/105.593/ecmwf?ecmwf,-6.407,105.593,8) | 00 | kosong | 27 | 7,4 |

Windy menampilkan kecepatan dalam knot bulat. Angka di atas dikalikan 1,852 untuk dibandingkan dengan km/jam. Kecepatan berbeda dari embusan. Tabel Dasar Windy yang diperiksa tidak memuat RH. Kesamaan nama model juga tidak menjamin setiap aplikasi memakai cara yang sama untuk memilih sel darat, memperhitungkan ketinggian, atau menghitung angin dari komponen vektor.

**Pengaruh siklus.** Tiga langkah presipitasi dari [IFS 00Z](https://openmeteo.s3.us-west-2.amazonaws.com/data_spatial/ecmwf_ifs/2026/12/20/0000Z/2026-12-21T0900.om) yang berakhir pukul 07, 08 dan 09 UTC diproses ulang menggunakan pembacaan spasial, penjumlahan, kuantisasi dan interpolasi situs. Di Bandar Lampung pergantian 06Z ke 00Z memberi 8,717 − 5,406 = +3,311 mm. Di Kalianda hasilnya 2,853 − 6,990 = −4,137 mm. Ini eksperimen terkontrol yang tidak mengganti nilai di situs. Selisih Bandar Lampung sekitar 6,3 mm terhadap angka tampilan Windy masih ada walaupun siklus disamakan. Metode distribusi dan pengolahan internal Windy belum dapat diverifikasi.

**Pengaruh pembulatan koordinat.** Memasukkan koordinat URL Windy −5,397 dan 105,267 ke empat simpul GFS situs menghasilkan 1,8669 mm. Hasil pada koordinat empat desimal sebesar 1,8663 mm. Keduanya tampil sebagai 1,9 mm. Pembulatan koordinat ini tidak menjelaskan selisih terhadap 0,7 mm di Windy.

Untuk membandingkan sendiri, masukkan lintang dan bujur yang sama, pilih **Grid peta**, pilih GFS atau ECMWF IFS, pilih jam tabel lalu tekan **ⓘ**. Cocokkan waktu rujukan Z dengan keterangan sumber pada tabel Dasar Windy. Gunakan tabel biasa untuk angka tiga jam. Tabel **Bandingkan** pada situs menjumlahkan enam jam agar AIFS bisa dibandingkan. Dalam mode API titik, waktu pengambilan tidak menjamin siklus yang sama.

## Mengapa API dan peta berbeda

[Forecast API Open-Meteo](https://open-meteo.com/en/docs#api_form) memilih sel berdasarkan preferensi bawaan `land`, yang mempertimbangkan darat dan elevasi. Peta memetakan simpul Gaussian GFS terdekat ke grid reguler 0,13°, lalu menginterpolasi empat tetangga secara bilinear untuk posisi pin. API titik diambil 20 Desember pukul 18.58.03 UTC. API tidak menyatakan siklus pada respons ini. Seluruh **24 nilai jam** di delapan sel yang dikembalikan API cocok dengan berkas GFS013 siklus 12 UTC.

- Di Bandar Lampung API mengembalikan sel −5,447441° dan 105,234375°. Akumulasinya 0,8 mm. Empat simpul grid di sekitar pin bernilai 0,8, 0,2, 3,3 dan 2,4 mm. Interpolasi pada koordinat masukan menghasilkan 1,8663 mm.
- Di Kalianda hanya satu dari empat simpul yang bernilai positif, sebesar 0,1 mm. Hasil interpolasi 0,0923 mm setara dengan rata-rata sekitar 0,031 mm/jam.
- Surabaya memiliki selisih absolut terbesar terhadap API titik. Empat simpul peta 7,6, 12,3, 5,0 dan 7,7 mm menghasilkan 7,0178 mm. API memilih sel 5,0 mm. Pola spasial ini terukur pada paket sumber.

[Data uji](../tests/hujan-gfs.json) menyimpan URL permintaan, waktu penerimaan, koordinat sel API, jam mentah, tiga URL OM, checksum dan empat simpul per lokasi. Urutan simpul adalah barat daya, tenggara, barat laut dan timur laut, dalam **persepuluh mm**. Empat desimal di tabel hanya untuk audit aritmetika. Resolusi penyimpanan setiap simpul tetap 0,1 mm.

## Sumber dan waktu

Produksi memakai [pembangun multimodel](../backend/multimodel.py) dan [data spasial Open-Meteo](https://github.com/open-meteo/open-data). Produk spasial mengikuti langkah asli model. [Forecast API](https://open-meteo.com/en/docs) menyediakan deret per jam yang dapat melibatkan interpolasi oleh pemasok. Aplikasi tidak menginterpolasi waktu antarlangkah peta. Mode API titik memakai masing-masing akhiran model, termasuk `ecmwf_ifs025` untuk IFS. Grid IFS Indonesia memiliki resolusi berbeda dari API IFS titik.

| Model | Sumber presipitasi peta | Grid Indonesia | Interval peta | Siklus paket 20 Des UTC |
|---|---|---:|---:|---:|
| [GFS](https://open-meteo.com/en/docs/gfs-api) | `ncep_gfs013`, Gaussian 1536 × 3072, sekitar 13 km, jarak bujur 0,1171875° | 0,13° | 3 jam | 12 |
| [ECMWF IFS](https://open-meteo.com/en/docs/ecmwf-api) | `ecmwf_ifs` resolusi asli sekitar 9 km di Indonesia, `ecmwf_ifs025` untuk dunia | 0,10° | 3 jam | 06 |
| ECMWF AIFS | `ecmwf_aifs025_single` | 0,25° | 6 jam | 12 |

Resolusi yang ditampilkan merujuk pada **grid penyajian**. Di luar cakupan regional, data dunia detail disajikan pada 0,25° dan pratinjau pada 1°. GFS memakai `ncep_gfs025` hanya untuk tekanan, CAPE dan CIN. Dua domain GFS harus berasal dari siklus yang sama. Siklus nominal enam jam. Pada audit ini [metadata GFS](https://openmeteo.s3.us-west-2.amazonaws.com/data_spatial/ncep_gfs013/latest.json), [IFS](https://openmeteo.s3.us-west-2.amazonaws.com/data_spatial/ecmwf_ifs/latest.json) dan [AIFS](https://openmeteo.s3.us-west-2.amazonaws.com/data_spatial/ecmwf_aifs025_single/latest.json) mengonfirmasi langkah sumber. Waktu publikasi dapat berbeda. Pembangun memilih siklus bersama untuk kedua sumber IFS. Untuk riwayat, tiap langkah memakai siklus yang tersedia sebelum waktu berlaku dan tercantum di `cycles`. Riwayat grid tetap berupa prakiraan terdahulu.

- **GFS** menjumlahkan tiga akumulasi jam yang berakhir pada T−2, T−1 dan T dari siklus yang sama. Contohnya nilai pada pukul 09 UTC mencakup 06–07, 07–08 dan 08–09 UTC. Sejak lewat +120 jam, sumber asli tidak lagi per jam. Pembangun menolak langkah di luar cakupan ini.
- **IFS** regional menjumlahkan tiga langkah satu jam hingga +90 jam lalu mengambil satu akumulasi tiga jam sampai +144 jam. IFS global pada horizon yang digunakan sudah berinterval tiga jam. **AIFS** memakai langsung satu akumulasi enam jam.
- **Perbandingan model** menggunakan enam jam penuh. Dua periode GFS atau IFS berurutan dijumlahkan sekali, sedangkan AIFS diambil langsung. Bila metadata grid menunjukkan dua siklus berbeda dalam enam jam tersebut, angka hujan gabungan dikosongkan. Waktu akhir harus tersedia untuk model terkait. Tidak ada pengisian data yang hilang dengan nol.
- **API titik** membaca jam UTC eksplisit, memeriksa unit dan kelengkapan tiga atau enam jam, lalu menjumlahkan `precipitation`. WIB, WITA dan WIT mengubah label dengan penambahan 7, 8 atau 9 jam. Waktu berlaku tidak bergeser saat zona berubah.
- **Pembaruan** dijadwalkan pukul 05.15, 11.15, 17.15 dan 23.15 UTC di GitHub Actions. Katalog diambil tanpa cache HTTP, nama berkas memuat awalan SHA-256. Siklus harus berumur kurang dari 30 jam pada waktu pembuatan paket. Browser memeriksa pembaruan tiap 15 menit saat aktif. Cache API titik memuat hingga 10 koordinat selama 15 menit. Panel menandai siklus grid yang telah berumur lebih dari 24 jam. Jika pembaruan gagal, grid sebelumnya dapat dipertahankan dengan pemberitahuan.

## Parameter, ikon dan satuan

[Definisi parameter Open-Meteo](https://open-meteo.com/en/docs#weathervariables) membedakan total `precipitation` yang termasuk hujan, hujan konvektif dan salju setara air dari komponen `rain` dan `showers`. Komponen tidak dijumlahkan kembali ke total. `precipitation_probability` adalah peluang dalam persen. Aplikasi tidak mengarang atau mengonversi peluang menjadi milimeter. Akumulasi selama interval dinyatakan dalam mm, sedangkan laju dinyatakan dalam mm/jam. Nilai yang digunakan di sini adalah akumulasi selama langkah sebelumnya. Produk kumulatif sejak awal siklus akan memerlukan pengurangan antarlangkah dari satu siklus dan tidak diperlakukan sebagai masukan yang setara.

Klasifikasi mengikuti ambang intensitas per jam [Buletin BMKG Kotim, Januari 2025, halaman 5 PDF](https://stamet-kotim.bmkg.go.id/wp-content/uploads/2025/01/Buletin-Januari-2025.pdf#page=5), diterapkan pada **rerata selama interval**. Ambang 5 dan 10 yang bersinggungan ditempatkan di kategori berikutnya. “Jejak hujan” adalah label antarmuka untuk nilai positif di bawah batas ringan. Rerata tidak menunjukkan puncak intensitas atau kondisi saat ini.

| Rerata mm/jam | Status prakiraan |
|---|---|
| 0 | Tidak hujan |
| >0 hingga <0,1 | Jejak hujan |
| 0,1 hingga <5 | Hujan ringan |
| 5 hingga <10 | Hujan sedang |
| 10 hingga 20 | Hujan lebat |
| >20 | Hujan sangat lebat |

Petir hanya ditampilkan jika ada kode cuaca pendukung dalam interval API. Grid tidak memiliki kode kejadian petir. Grid global juga tidak memisahkan fase presipitasi, sehingga label hujan perlu dibaca sebagai total setara air di wilayah bersalju. Nilai kosong ditandai “–”. Angka positif yang lebih kecil dari 0,1 mm ditulis “<0,1”. Klasifikasi menggunakan nilai sebelum pembulatan. Pin tepat di simpul tidak lagi terpengaruh sel kosong tetangga akibat galat desimal.

## Batas validasi dan pengembangan

[Prakiraan desa BMKG](https://www.bmkg.go.id/data/prakiraan-cuaca) adalah produk prakiraan. [Peringatan dini CAP](https://www.bmkg.go.id/data/cap) menyampaikan peringatan resmi beserta wilayah dan waktu berlaku. Nowcasting menggambarkan perkembangan jangka sangat pendek. Radar, reanalisis ERA5, peluang ensambel dan keluaran model tidak menggantikan pengukuran penakar hujan.

[BMKG Data Online](https://dataonline.bmkg.go.id/faq/6) menjelaskan pengukuran RR harian pukul 07 waktu setempat. Pada saat audit, akhir interval yang diuji masih di masa depan dan tidak tersedia pasangan observasi penakar tiga jam yang setara. Karena itu tidak ada MAE, RMSE atau tingkat keberhasilan prakiraan yang dilaporkan. Untuk evaluasi berikutnya, simpan prakiraan yang telah diterbitkan sebelum kejadian, padankan stasiun dan batas jam, singkirkan data hilang, lalu hitung MAE, RMSE serta proporsi kejadian terdeteksi dan alarm palsu per model dan jarak waktu prakiraan. Jika hanya tersedia RR harian, cocokkan jendela observasinya secara persis dan gunakan satu siklus prakiraan yang mencakup 24 jam penuh.

GFS, IFS dan AIFS telah didukung. [ICON Global](https://open-meteo.com/en/docs/dwd-api) mencakup Indonesia. Penambahan ke grid memerlukan pembacaan geometri aslinya, verifikasi langkah akumulasi, biaya unduh, pengemasan dan pengujian tersendiri. Sebelum menambah sumber, periksa [ketentuan penggunaan dan atribusi](https://open-meteo.com/en/terms). Tidak ada pembobotan antarmodel atau penyesuaian ke Windy.

## Reproduksi

Jalankan dari akar repositori dengan dependensi `backend/requirements-rolling.txt` dan `backend/requirements-global.txt`. Pengujian pertama memakai data audit tersimpan tanpa jaringan.

```sh
node tests/hujan.cjs
node tests/grid.cjs
node tests/global.cjs
python -m unittest discover -s tests -p test_hujan.py
```

Untuk pengujian ulang daring, siapkan `rolling-data` versi 5 berisi katalog dan berkas biner GFS yang cocok. Pilih waktu akhir UTC yang ada pada paket dan masih disimpan pemasok. Dari akar repositori jalankan perintah berikut dengan Python 3.11 atau lebih baru.

```sh
python -m tests.audit_hujan rolling-data 2026-12-21T09:00Z
```

[Alat audit](../tests/audit_hujan.py) mencocokkan seluruh bidang hujan, memeriksa checksum dan menampilkan hasil API bersama pembacaan sel asli. Data spasial Open-Meteo disimpan sekitar tujuh hari dan API titik terus diperbarui. Angka daring dapat berubah. Gunakan data uji tersimpan untuk mengulang kasus historis di tabel.
