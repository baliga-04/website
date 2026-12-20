# Benchmark IFS dan AIFS (pengujian terpisah, 7 hari)

Mulai dari main commit 98e7c59 atau lebih baru yang masih memiliki backend/gfs_open.py,
backend/sumber.py, backend/rolling.py dan requirements-global.txt. Patch hanya menambah
empat berkas. Tidak mengubah frontend, perbarui-data.yml, deployment, maupun cache GFS.

## Jalankan di GitHub Actions

```bash
cd ~/praktikum-meteorologi-terapan
git status
git switch main
git pull --ff-only origin main
git switch -c benchmark/ecmwf
PATCH="/mnt/c/Users/ASUS/Downloads/Benchmark-ECMWF-7-Hari.patch"
git apply --check --index "$PATCH" && git apply --index "$PATCH"
git diff --cached --check
git diff --cached --stat
git commit -m "Benchmark ECMWF IFS dan AIFS global regional 7 hari"
git push -u origin benchmark/ecmwf
gh run list --workflow benchmark-ecmwf.yml --branch benchmark/ecmwf --limit 3
gh run watch
```

Pilih run Benchmark ECMWF IFS dan AIFS. Run bisa baru muncul setelah beberapa detik.
Buka Actions > Benchmark ECMWF IFS dan AIFS > run terbaru > Summary. Hanya laporan JSON
dan Markdown diunggah sebagai artifact satu hari; tidak perlu mengunduh data besar.
Skrip tidak menulis berkas OM atau tile ke disk; byte gzip dihitung melalui kompresi aktual
dan diverifikasi lewat decode roundtrip. Workflow tidak memanggil deploy Pages.

## Cakupan dan batasan

- IFS global 0.25°: 56 frame/7 hari UTC, interval 3 jam, 2.016 tile-hari + overview.
- AIFS global 0.25°: 28 frame/7 hari UTC, interval 6 jam asli, 2.016 tile-hari + overview.
  Indonesia menggunakan tile yang sama, bukan paket AIFS kedua. Tambahan frame batas zona
  waktu perlu diperhitungkan pada implementasi produksi.
- IFS regional 0.1° (90–146 BT, -16–12): 561×281, 56/57 frame untuk tiga zona Indonesia.
  Audit kandidat ecmwf_ifs01 dan ecmwf_ifs; pilih grid reguler 0.1° / O1280 yang didukung.
  Tidak mengklaim 0.1° bila hanya file 0.25° tersedia. IFS HRES memakai native grid O1280
  dan nearest-neighbour berdasarkan aturan geometri pustaka OM. HRES per jam hingga lead
  90 jam diakumulasikan/rata-ratakan menjadi 3 jam. Semantik hujan/radiasi sumber harus
  diverifikasi sebelum produksi.
- IFS global memilih siklus bersama bila kandidat resolusi tinggi terbit lebih lambat.
  Frame historis memakai siklus pendek yang eksplisit seperti GFS, bukan observasi;
  frame prakiraan membaca satu siklus. Gagal bila frame/parameter inti tidak lengkap,
  tidak pernah mengganti sumber dengan nilai palsu. CAPE/CIN hanya jika ada di inventori.
- Kompresi lama gzip level 3, pembanding lossless delta baris modular dan byte shuffle
  + gzip level 3. Codec alternatif belum masuk frontend. Ukuran manifest dihitung konservatif.
- Batas paket sebelumnya 755 MB, baseline hasil pengujian lama 403.26 MB. Estimasi gabungan
  konservatif menambahkan kedua global dan IFS regional baru tanpa mengurangi paket regional
  lama. Bukan hasil ukuran deploy aktual. Jika ukuran melampaui batas tetapi data lengkap,
  benchmark tetap sukses karena itu hasil eksperimen, bukan error.
- Kegagalan ketersediaan model/grid menghasilkan exit nonzero; laporan parsial tetap tersedia.
  Jika data high-res tidak terbit/siklus tidak sinkron, jangan mengubah resolusi secara paksa.
- Sumber data: https://github.com/open-meteo/open-data (CC BY 4.0), ECMWF IFS/AIFS.
- Dokumen ECMWF: https://www.ecmwf.int/en/forecasts/datasets/open-data


## Uji ulang setelah run 50582279504

Benchmark global telah sukses; IFS 0,25° 335,09 MB (gzip), AIFS 0,25°
136,66 MB (gzip) / 127,37 MB (codec alternatif). Kandidat `ecmwf_ifs01`
mengembalikan 404; `ecmwf_ifs` tersedia tetapi ada NaN CIN.
NaN di CAPE/CIN opsional dikodekan sebagai sentinel -32768, bukan nol.
Statistik cakupan, jumlah NaN dan jumlah frame kosong dilaporkan.
Infinity serta NaN parameter inti tetap menggagalkan benchmark.

Push berikutnya hanya menguji IFS regional (global diaudit metadata).
Untuk benchmark lengkap, jalankan workflow_dispatch dengan scope=all
jika workflow sudah tersedia untuk dispatch, atau jalankan modul tanpa
`--regional-only`. Hasil regional dibandingkan dengan pengukuran global
run lama secara eksplisit, bukan dianggap sebagai satu snapshot aktual.


## Uji ulang satuan dari run 50582945778

CIN NaN telah dilewati dengan sentinel, tetapi MSLP sumber `ecmwf_ifs`
memiliki rentang mentah 100750–102040, konsisten dengan Pa.
Konversi Pa → hPa hanya untuk sumber ini dan hanya bila seluruh rentang
masuk batas Pa; hPa yang sudah normal tidak dikonversi ulang.
Satuan campuran, perubahan satuan antar frame, dan QC keras tetap gagal.
Rentang mentah setiap variabel setiap waktu tercatat di JSON laporan.
Jika QC gagal, semua parameter yang gagal dalam frame tersebut dilaporkan,
beserta rentang mentahnya di log dan JSON. Konversi satuan lain tidak
ditebak dari besaran angka, khususnya presipitasi dan radiasi.
Ini benchmark penyimpanan, bukan validasi meteorologis terhadap observasi.
