# Pratinjau lokal dan uji ulang

Dari akar repositori, gunakan Python dengan dependensi proyek terpasang. Perintah ini menampilkan kode lokal dan membaca snapshot yang diterbitkan sebelumnya. Tidak ada data yang diunggah.

```sh
python -m pip install -r backend/requirements-rolling.txt -r backend/requirements-global.txt
python dev_server.py 8125 --pages
```

Buka [peta lokal](http://127.0.0.1:8125/website/). Opsi `--pages` menyamakan pilihan decoder dengan pembangun multimodel di Actions dan menggunakan katalog serta paket data dari Pages. Koneksi internet diperlukan. Tanpa opsi ini, server mempertahankan jalur pengembangan lama.

## Langkah mencoba

1. Ketik `-5.3971, 105.2668` di kolom pencarian. Format alternatifnya `5.3971 LS 105.2668 BT` dan `-5,3971; 105,2668`. Gunakan lintang terlebih dahulu. Titik di luar cakupan Indonesia dibuka di peta dunia.
2. Pilih Hujan. Tekan Tren, lalu pilih jam untuk melihat peta dan jumlah presipitasi hingga akhir interval tersebut. Gunakan panah di sebelah tanggal untuk mengganti hari. Tekan Tabel untuk kembali.
3. Tekan Detail untuk membandingkan GFS, IFS dan AIFS. Keterangan sumber membedakan API titik dan grid. Tombol di samping nama lokasi menyalin koordinatnya.
4. Pilih ukuran panel, lalu muat ulang. Waktu kembali ke langkah terdekat. Perbarui lokasi dan reset tersedia melalui Preferensi peta. Gunakan reset bila perangkat dipakai bersama.

## Pengujian

Uji `node tests/satelit.cjs` memakai Chrome dan koneksi langsung ke JMA. Secara bawaan server uji berada di port 8125. Skenario mencakup pemutaran prakiraan, keempat kanal satelit, perubahan rentang, jeda, posisi titik, ukuran ponsel, kegagalan ubin dan pengembalian waktu model. Catatan `median` dan `p95` adalah jeda callback animasi dalam milidetik pada perangkat uji. `phases` menghitung nilai transparansi yang teramati selama transisi.

Untuk pengujian frontend, gunakan Playwright dengan Google Chrome terpasang. Modul Node `playwright` harus bisa ditemukan lewat node_modules atau NODE_PATH. Jalankan tes terhadap pratinjau lokal, bukan situs produksi. Tes menggunakan konteks terpisah, tidak membaca profil pengguna.

```powershell
$env:MAP_URL='http://127.0.0.1:8125/website/'
node tests/grid.cjs
node tests/global.cjs
node tests/hujan.cjs
node tests/itera_browser.cjs
node tests/panel.cjs
node tests/eksplorasi.cjs
node tests/gerak.cjs
node tests/responsif.cjs
python -m unittest backend.test_rolling -v
python -m unittest discover -s tests -p "test_*.py" -v
```

Tes Python browser memerlukan Playwright Python dan Chromium atau variabel CHROMIUM yang mengarah ke chrome.exe. Tes lokal yang membaca data hari ini mengikuti isi publikasi terbaru. Pengujian historis delapan titik dan batas interval memakai [snapshot audit](../tests/hujan-gfs.json). Koordinat API dapat menghasilkan sel yang berbeda dari nilai interpolasi peta.

## Publikasi setelah persetujuan

1. Periksa perubahan terhadap `main` di cabang `perbaikan/atlas-cuaca-itera`. Pastikan hasil uji baru sudah dibaca.
2. Setelah disetujui, kirim cabang tersebut ke [baliga-04/website](https://github.com/baliga-04/website). Buka pull request ke `main`. Pemicu push lama tidak mencantumkan nama cabang ini.
3. Di Actions, pilih **Perbarui data**, jalankan manual pada cabang perbaikan dan aktifkan `preview_artifact` bila ingin memeriksa paket. Tunggu penyusunan `_site` dan pemeriksaan `tests/check_multi.py` selesai.
4. Sesudah disetujui untuk produksi, gabungkan perubahan ke `main`. Workflow [perbarui-data.yml](../.github/workflows/perbarui-data.yml) membangun snapshot dan mengirim artefak Pages khusus dari main. Jangan unggah paket grid ke riwayat Git.
5. Setelah job terbit berhasil, periksa [situs](https://baliga-04.github.io/website/) dari profil bersih. Periksa sumber dan siklus data, uji tiga model, titik Lampung, jam, BMKG, akses dunia, tombol IdentCloud dan muat ulang. Bila muncul regresi, kembalikan commit penggabungan melalui revert dan ulangi pengujian.
