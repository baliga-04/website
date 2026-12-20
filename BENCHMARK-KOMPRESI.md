# Benchmark kompresi GFS, IFS, AIFS (read-only)

Tujuan: ukur kompresi nyata tiga model Open-Meteo tanpa mengurangi grid, interval,
parameter yang memang tersedia, atau rolling window 7 hari. Hanya laporan JSON
dan Markdown disimpan; file meteorologi tidak di-commit atau diterbitkan.
Patch ini bergantung pada benchmark ECMWF yang berhasil (branch benchmark/ecmwf,
commit d2bc6b5), serta pembaca GFS Open-Meteo di baseline website.

| Dataset | Sumber | Grid | Interval |
|---|---|---|---|
| GFS global | GFS013/025 (pembaca GFS produksi) | 0,25° | 3 jam |
| GFS Indonesia | pembaca yang sama, siklus sama | 0,13° | 3 jam |
| IFS global | ecmwf_ifs025 | 0,25° | 3 jam |
| IFS Indonesia | ecmwf_ifs (teruji, normalisasi MSLP Pa→hPa) | 0,10° | 3 jam |
| AIFS global (termasuk Indonesia) | ecmwf_aifs025_single | 0,25° | 6 jam |

Asia Tenggara dan wilayah lain memakai tile global yang sama. AIFS tidak membuat
paket Indonesia tambahan. CAPE/CIN tidak diisi dari model lain; sentinel tetap
identik. Grid keluaran Indonesia merupakan sampling model resolusi tinggi, bukan
resampling grid global 0,25° saja. GFS dan IFS global/Indonesia satu siklus dalam
masing-masing model, bukan memaksa semua model inisialisasi bersamaan.

Window tujuh tanggal (3 historis + sekarang + 3 mendatang) dipertahankan.
Global mencakup union tujuh tanggal UTC dan tanggal lokal Indonesia. Frame tepian
tambahan diperlukan agar zoom/perpindahan cakupan tidak kehilangan jam lokal.
Laporan menunjukkan frame ekstra; ini bukan menambah jumlah hari pada UI.
Perbandingan baseline baru menghitung frame ekstra yang sama untuk setiap codec.

## Codec

- gzip3: baseline int16 little-endian seperti produksi.
- gzip-xy: prediksi sel dua dimensi, zigzag, byte shuffle, gzip level 3.
- zstd7: Zstandard level 7 tanpa transform.
- zstd-xy dan zstd-txy: prediksi spasial atau spasial+temporal, zigzag dan shuffle.
- zstd-adaptive: per field/parameter memilih ukuran terpendek dari raw, byte
  shuffle, delta X, XY, T, TXY, XY bitplanes, TXY bitplanes. Header 5 byte/field
  termasuk ukuran. Semua transform memakai arithmetic uint16 modulo 65536;
  sentinel -32768 dan nilai signed ekstrem direkonstruksi tepat.
- mixed-best: pemilihan codec per paket, mengikutkan 1 byte identitas tambahan
  untuk perbandingan. Biaya semua pengujian tetap tercakup pada elapsed_seconds;
  waktu kompresi mixed hanya waktu metode yang akhirnya dipilih.

Semua metode mengompresi paket identik dan mendekode setiap paket kembali.
Verifikasi setiap byte int16, bentuk dan tipe; tidak mengurangi presisi tambahan.
Tile global 15° (61×61 node dengan seam), 288 tile per tanggal, overview preview
181×361 hanya untuk zoom jauh; grid penuh tetap tersimpan dan dicek.
Paket Indonesia monolitik seperti benchmark sebelumnya. Regional AIFS tidak
diduplikasi. Tidak ada pengurangan parameter, resolusi, atau interval.

Ukuran hasil dijumlahkan dari byte kompresi aktual termasuk header internal.
Estimasi situs menambah ukuran frontend aktual (pengecualian sama dengan build)
dan cadangan 2 MB untuk katalog/hash/decoder. Ini bukan ukuran situs final
yang telah diterbitkan. Batas internal backend 700 MB; guard workflow 755 MB.
Benchmark workflow gagal bila cakupan/sumber/QC/roundtrip tidak lengkap; melebihi
anggaran ukuran tidak dianggap kegagalan benchmark, melainkan temuan pengujian.
Pengukuran rata-rata satu snapshot tidak menjamin batas pada siklus berikutnya.

Waktu encode/decode adalah penjumlahan pengukuran tiap paket oleh Python (dapat tumpang tindih antar thread); waktu dinding model juga dilaporkan terpisah. Tile diukur paralel dengan konteks Zstandard per thread. Ini belum mengukur browser.
Decoder alternatif (termasuk WASM untuk Zstandard bila dipilih) dan pemilihan
format manifest belum diterapkan. Audit unit/akumulasi hujan/radiasi dan validasi
spasial/meteorologis tetap perlu sebelum implementasi produksi.

## Jalankan pada GitHub Actions

Dari branch benchmark/ecmwf dengan semua patch sebelumnya:

    git switch -c benchmark/kompresi
    git apply --check --index /path/Benchmark-Kompresi-3-Model.patch
    git apply --index /path/Benchmark-Kompresi-3-Model.patch
    git commit -m "Benchmark kompresi tiga model tanpa mengurangi cakupan"
    git push -u origin benchmark/kompresi

Workflow Benchmark kompresi tiga model terpicu saat push, bukan deployment.
Tunggu hingga run selesai. Unduh artifact benchmark-kompresi-report
(retention 1 hari) lalu baca summary.md dan benchmark.json. Laporan kecil;
data mentah/tiles tidak diunggah.

Untuk menguji sintetis lokal:

    python -m pip install -r backend/requirements-rolling.txt -r backend/requirements-global.txt zstandard==0.25.0
    python -m unittest discover -s tests -p test_benchmark_compression.py -v

Untuk benchmark aktual lokal (opsional, transfer sumber besar):

    python -m backend.benchmark_compression --output /tmp/compression-report --workers 4
