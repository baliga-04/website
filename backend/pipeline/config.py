"""
Konfigurasi pipeline peta cuaca GFS.

Semua yang bisa disetel ada di berkas ini. Berkas lain tidak menyimpan angka
atau alamat folder sendiri, jadi tidak ada path yang perlu disunting di tempat
lain waktu repo ini dipindah atau diganti nama.
"""
from pathlib import Path

# ---------------------------------------------------------------------------
# PATH. Dihitung dari letak berkas ini, bukan ditulis tangan.
#
#   config.py ada di  <akar>/backend/pipeline/config.py
#   parents[0] = pipeline, parents[1] = backend, parents[2] = akar repo
#
# Keluaran mendarat di dalam frontend, sebab yang diterbitkan GitHub Pages
# memang folder frontend. Kalau keluaran ditaruh di luar sana, petanya tidak
# akan pernah menemukannya.
# ---------------------------------------------------------------------------
AKAR = Path(__file__).resolve().parents[2]
RAW_DIR = AKAR / "backend" / "data" / "raw"          # GRIB mentah, sementara
OUTPUT_DIR = AKAR / "frontend" / "data" / "output" / "gfs"   # PNG + catalog.json

for _d in (RAW_DIR, OUTPUT_DIR):
    _d.mkdir(parents=True, exist_ok=True)

# ---------------------------------------------------------------------------
# Domain data. Sengaja LEBIH LUAS dari daerah yang terlihat di peta, supaya
# waktu peta digeser tepi datanya tidak pernah kelihatan.
#
# Angka ini dipakai dua kali, waktu meminta potongan ke NOMADS dan waktu
# menulis batas gambar ke catalog.json. Dua duanya membaca dari sini, jadi
# tidak mungkin berbeda.
# ---------------------------------------------------------------------------
REGION = {
    "left_lon": 62.0,     # 62 BT, Laut Arab
    "right_lon": 180.0,   # 180 BT, batas antimeridian
    "top_lat": 33.0,      # 33 LU
    "bottom_lat": -33.0,  # 33 LS
}

# ---------------------------------------------------------------------------
# Model GFS milik NOAA/NCEP, kisi 0,25 derajat.
#
# Run terbit empat kali sehari pada 00, 06, 12, dan 18 UTC, dan berkasnya baru
# lengkap sekitar 3,5 sampai 5 jam sesudah jam run itu. JEDA_JAM memakai angka
# aman 5. Kalau diperkecil, permintaan ke NOMADS akan dijawab 404 sebab
# berkasnya memang belum terbit, bukan karena kodenya salah.
# ---------------------------------------------------------------------------
GFS = {
    "resolution": "0p25",
    "run_hours": [0, 6, 12, 18],
    "availability_lag_hours": 5,
    "filter_url": "https://nomads.ncep.noaa.gov/cgi-bin/filter_gfs_0p25.pl",
}

# 29 langkah. Cadangan 12 jam untuk jeda produksi dan jadwal berikutnya.
FORECAST_STEPS = list(range(0, 85, 3))

# ---------------------------------------------------------------------------
# Daftar parameter yang dimasak pipeline ini.
#
# Sembilan parameter GFS. Menambah parameter baru berarti menambah satu entri
# di sini, satu palet di render.py, dan satu legenda di frontend. Ketiganya
# dijelaskan di CLAUDE.md.
#
# Arti kuncinya:
#   var          nama variabel di GRIB NOMADS, huruf besar
#   grib_level   nama level seperti yang dipakai NOMADS
#   offset       ditambahkan ke nilai mentah, dipakai mengubah Kelvin ke Celsius
#   to_unit      pengali nilai mentah, dipakai mengubah satuan
#   filter_keys  penyaring tambahan kalau satu variabel punya beberapa versi
# ---------------------------------------------------------------------------
LAYERS = {
    "wind_surface": {
        "kind": "vector",                 # butuh dua komponen, timur barat dan utara selatan
        "u_var": "UGRD",
        "v_var": "VGRD",
        "grib_level": "10_m_above_ground",
        "level_label": "surface",
        # Rentang pengemasan nilai ke 0 sampai 255 di PNG data, satuan m/s.
        "unscale": [-40.0, 40.0],
    },
    "rain_surface": {
        "kind": "scalar",
        "var": "PRATE",                   # laju hujan permukaan, kg m-2 s-1
        "grib_level": "surface",
        "level_label": "surface",
        "to_unit": 3600.0,                # kg m-2 s-1 ke mm per jam
        "units": "mm/jam",
        # PRATE punya dua versi sejak f003, sesaat dan rata rata. Ambil yang sesaat.
        "filter_keys": {"stepType": "instant"},
    },
    "rain_accum_surface": {
        "kind": "scalar",                 # akumulasi 24 jam, satu bingkai per tanggal
        "var": "APCP",
        "grib_level": "surface",
        "level_label": "surface",
        "units": "mm/hari",
        "filter_keys": {"stepType": "accum"},
    },
    "temp_surface": {
        "kind": "scalar",
        "var": "TMP",
        "grib_level": "2_m_above_ground",
        "level_label": "surface",
        "offset": -273.15,                # Kelvin ke Celsius
        "units": "\u00b0C",
    },
    "humidity_surface": {
        "kind": "scalar",
        "var": "RH",
        "grib_level": "2_m_above_ground",
        "level_label": "surface",
        "units": "%",
    },
    "cloud_surface": {
        "kind": "scalar",
        "var": "TCDC",
        "grib_level": "entire_atmosphere",
        "level_label": "surface",
        "units": "%",
        "filter_keys": {"stepType": "instant"},
    },
    "pressure_surface": {
        "kind": "scalar",
        "var": "PRMSL",
        "grib_level": "mean_sea_level",
        "level_label": "surface",
        "to_unit": 0.01,                  # Pascal ke hektopascal
        "units": "hPa",
    },
    "storm_potential": {
        "kind": "scalar",
        "var": "CAPE",                    # energi labil, bahan bakar badai
        "grib_level": "surface",
        "level_label": "surface",
        "units": "J/kg",
    },
    "cin_surface": {
        "kind": "scalar",
        "var": "CIN",                     # penahan naiknya udara, nilainya negatif
        "grib_level": "surface",
        "level_label": "surface",
        "units": "J/kg",
    },
}
