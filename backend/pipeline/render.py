"""
Zona 2, mengubah GRIB menjadi gambar.

Satu berkas GRIB berisi angka, satu angka per titik kisi. Yang dibaca peta
bukan angka itu melainkan gambar berwarna, jadi berkas ini yang
menerjemahkannya, lalu menulis satu berkas keterangan kecil untuk tiap gambar.

Ada dua jalur. Parameter SKALAR, misalnya suhu dan hujan, menghasilkan satu
gambar berwarna. Parameter VEKTOR, yaitu angin, menghasilkan tiga berkas,
gambar kecepatan untuk mata, PNG data yang menyimpan nilai u dan v di kanal
merah dan hijau, dan berkas JSON yang dipakai animasi partikel di peta.

ATURAN YANG TIDAK BOLEH DILANGGAR, sebab kalau dilanggar petanya diam saja
tanpa pesan galat:

1. Baris paling atas gambar harus lintang paling UTARA, dan kolom paling kiri
   harus bujur paling BARAT. Kalau terbalik, petanya tercermin dan tidak ada
   yang memberi tahu.
2. Batas gambar yang ditulis ke keterangan harus batas yang dibaca dari GRIB,
   bukan angka dari config. Dua duanya biasanya sama, tapi NOMADS kadang
   membulatkan tepi potongan.
3. Warna palet di sini harus sama dengan legenda di frontend. Kalau beda,
   legendanya berbohong soal petanya.
"""
from __future__ import annotations

import datetime as dt
import json
from pathlib import Path

import numpy as np
import xarray as xr
from PIL import Image

from .config import LAYERS, OUTPUT_DIR

MS_KE_KNOT = 1.943844

# ===========================================================================
#  PALET
#
#  Tiap baris satu titik henti, bentuknya (nilai, (merah, hijau, biru, alfa)).
#  Warna di antara dua titik henti dihitung lurus. Urutan nilainya WAJIB
#  menaik, sebab interpolasinya menganggap begitu.
#
#  Alfa nol berarti tembus pandang. Dipakai untuk keadaan tidak ada apa apa,
#  misalnya langit tanpa awan dan daerah tanpa hujan, supaya peta di bawahnya
#  tetap kelihatan.
# ===========================================================================

# Kecepatan angin, knot. Dipakai gambar kecepatan, bukan animasinya. Tanpa alfa
# sebab lapisan ini memang menutup penuh.
PALET_ANGIN = [
    (0,   (0x00, 0x30, 0x50)),
    (5,   (0x2B, 0x83, 0xBA)),
    (10,  (0x5A, 0xA8, 0xCF)),
    (15,  (0xAB, 0xDD, 0xA4)),
    (20,  (0x66, 0xBD, 0x63)),
    (25,  (0xD9, 0xEF, 0x8B)),
    (34,  (0xFE, 0xE0, 0x8B)),
    (48,  (0xFD, 0xAE, 0x61)),
    (64,  (0xF4, 0x6D, 0x43)),
    (80,  (0xD7, 0x30, 0x27)),
    (100, (0xA5, 0x00, 0x26)),
    (120, (0x7A, 0x00, 0x77)),
]

# Hujan per jam, mm/jam. Kering dibuat tembus pandang.
PALET_HUJAN = [
    (0.0,  (0x14, 0x37, 0x8F,   0)),
    (1.0,  (0x14, 0x37, 0x8F, 140)),
    (2.0,  (0x14, 0x37, 0x8F, 225)),
    (4.0,  (0x23, 0x60, 0xC8, 235)),
    (8.0,  (0x22, 0xA5, 0xE0, 240)),
    (10.0, (0x23, 0xD3, 0xC0, 240)),
    (15.0, (0x35, 0xC8, 0x4A, 245)),
    (20.0, (0x8E, 0xD8, 0x2A, 245)),
    (25.0, (0xEA, 0xD8, 0x21, 248)),
    (30.0, (0xF5, 0xA9, 0x1E, 248)),
    (35.0, (0xF2, 0x70, 0x1C, 250)),
    (40.0, (0xE4, 0x23, 0x20, 250)),
    (50.0, (0xE3, 0x3B, 0xBF, 252)),
    (60.0, (0x8A, 0x29, 0xC8, 255)),
]

# Akumulasi hujan 24 jam, mm/hari. Warnanya sama, ambangnya jauh lebih tinggi.
PALET_HUJAN_HARIAN = [
    (0.0,   (0x14, 0x37, 0x8F,   0)),
    (2.0,   (0x14, 0x37, 0x8F, 120)),
    (5.0,   (0x14, 0x37, 0x8F, 235)),
    (10.0,  (0x23, 0x60, 0xC8, 240)),
    (20.0,  (0x22, 0xA5, 0xE0, 240)),
    (40.0,  (0x23, 0xD3, 0xC0, 242)),
    (60.0,  (0x35, 0xC8, 0x4A, 245)),
    (90.0,  (0x8E, 0xD8, 0x2A, 245)),
    (120.0, (0xEA, 0xD8, 0x21, 248)),
    (150.0, (0xF5, 0xA9, 0x1E, 248)),
    (200.0, (0xF2, 0x70, 0x1C, 250)),
    (300.0, (0xE4, 0x23, 0x20, 252)),
    (400.0, (0xE3, 0x3B, 0xBF, 253)),
    (500.0, (0x8A, 0x29, 0xC8, 255)),
]

# Suhu, derajat Celsius. Tanpa hijau sama sekali supaya bacanya lurus, makin
# merah makin panas.
PALET_SUHU = [
    (-10, (0x16, 0x20, 0x5E, 255)),
    (0,   (0x24, 0x50, 0xB4, 255)),
    (8,   (0x4A, 0x97, 0xDC, 255)),
    (16,  (0xCF, 0xE4, 0xF2, 255)),
    (22,  (0xFF, 0xE0, 0x8A, 255)),
    (28,  (0xFB, 0xAA, 0x4A, 255)),
    (32,  (0xEE, 0x72, 0x33, 255)),
    (36,  (0xD4, 0x33, 0x25, 255)),
    (42,  (0x7D, 0x0D, 0x1A, 255)),
]

# Kelembapan, persen. Coklat kering sampai biru lembap.
PALET_KELEMBAPAN = [
    (0,   (0x7A, 0x45, 0x0A, 255)),
    (25,  (0xB9, 0x84, 0x3A, 255)),
    (50,  (0x88, 0xB0, 0x55, 255)),
    (70,  (0x35, 0x9A, 0x86, 255)),
    (85,  (0x21, 0x6B, 0xB0, 255)),
    (100, (0x12, 0x3F, 0x86, 255)),
]

# Tutupan awan, persen. Langit bersih tembus pandang, makin tertutup makin
# gelap sampai biru donker. Sengaja BUKAN hitam, sebab hitam pekat di atas alas
# gelap terbaca sebagai lubang di peta, bukan sebagai awan tebal.
PALET_AWAN = [
    (0,   (0xFC, 0xFF, 0xA4,   0)),
    (10,  (0xF9, 0xDC, 0x5C, 120)),
    (20,  (0xFC, 0xAC, 0x1C, 170)),
    (30,  (0xF4, 0x80, 0x2A, 200)),
    (40,  (0xE0, 0x5A, 0x41, 220)),
    (50,  (0xC2, 0x41, 0x5C, 230)),
    (60,  (0x9C, 0x32, 0x73, 235)),
    (70,  (0x75, 0x24, 0x8A, 238)),
    (80,  (0x4F, 0x1E, 0x8C, 240)),
    (90,  (0x2E, 0x1C, 0x7D, 242)),
    (100, (0x0F, 0x1A, 0x5E, 245)),
]

# Tekanan muka laut, hPa. Rendah ungu, tinggi merah.
PALET_TEKANAN = [
    (980,  (0x5E, 0x3C, 0x99, 255)),
    (995,  (0x35, 0x6B, 0xC4, 255)),
    (1005, (0x7D, 0xC8, 0xD8, 255)),
    (1013, (0xF0, 0xF0, 0xE0, 255)),
    (1020, (0xF4, 0xC0, 0x60, 255)),
    (1030, (0xE0, 0x5A, 0x3A, 255)),
]

# CAPE, J/kg. Bahan bakar badai. Di bawah 500 dianggap lemah dan dibuat tembus
# pandang supaya yang berwarna memang yang pantas diperhatikan.
PALET_CAPE = [
    (0,    (0x14, 0x37, 0x8F,   0)),
    (500,  (0x2F, 0x9E, 0x7A,   0)),
    (1000, (0x5A, 0xC8, 0x6A, 150)),
    (1800, (0xEA, 0xD8, 0x21, 195)),
    (2600, (0xF5, 0xA9, 0x1E, 216)),
    (3400, (0xE4, 0x23, 0x20, 232)),
    (4200, (0x8A, 0x29, 0xC8, 246)),
]

# CIN, J/kg. Penahan naiknya udara, nilainya NEGATIF, nol berarti tanpa
# penahan. Titik hentinya tetap disusun menaik sebab interpolasinya menuntut
# begitu, jadi yang paling minus ada di baris pertama.
PALET_CIN = [
    (-400, (0x4A, 0x0D, 0x67, 246)),
    (-200, (0x8A, 0x29, 0xC8, 232)),
    (-100, (0xE4, 0x23, 0x20, 216)),
    (-50,  (0xF5, 0xA9, 0x1E, 195)),
    (-25,  (0xEA, 0xD8, 0x21, 150)),
    (-10,  (0x5A, 0xC8, 0x6A,   0)),
    (0,    (0x14, 0x37, 0x8F,   0)),
]

# Daftar palet per parameter. Parameter baru wajib didaftarkan di sini, kalau
# tidak olah_lapisan() berhenti dengan pesan yang menyebut nama parameternya.
PALET = {
    "rain_surface": PALET_HUJAN,
    "rain_accum_surface": PALET_HUJAN_HARIAN,
    "temp_surface": PALET_SUHU,
    "humidity_surface": PALET_KELEMBAPAN,
    "cloud_surface": PALET_AWAN,
    "pressure_surface": PALET_TEKANAN,
    "storm_potential": PALET_CAPE,
    "cin_surface": PALET_CIN,
}


# ===========================================================================
#  MEMBACA GRIB
# ===========================================================================

def _arahkan(da, ds):
    """Balik sumbu kalau perlu, supaya baris 0 utara dan kolom 0 barat."""
    if float(ds.longitude[0]) > float(ds.longitude[-1]):
        da = da.isel(longitude=slice(None, None, -1))
    if float(ds.latitude[0]) < float(ds.latitude[-1]):
        da = da.isel(latitude=slice(None, None, -1))
    return da


def _kisi(ds, da) -> dict:
    return {
        "west": float(min(ds.longitude.values)),
        "east": float(max(ds.longitude.values)),
        "south": float(min(ds.latitude.values)),
        "north": float(max(ds.latitude.values)),
        "width": int(da.sizes["longitude"]),
        "height": int(da.sizes["latitude"]),
    }


def baca_skalar(berkas: Path, filter_keys: dict | None = None) -> tuple[np.ndarray, dict]:
    """Baca satu variabel skalar dari GRIB beserta batas kisinya."""
    backend_kwargs = {"indexpath": ""}
    if filter_keys:
        backend_kwargs["filter_by_keys"] = filter_keys
    ds = xr.open_dataset(berkas, engine="cfgrib", backend_kwargs=backend_kwargs)
    nama = list(ds.data_vars)[0]          # potongan kita cuma berisi satu variabel
    da = _arahkan(ds[nama], ds)
    return da.values.astype("float32"), _kisi(ds, da)


def baca_angin(berkas: Path) -> tuple[np.ndarray, np.ndarray, dict]:
    """Baca komponen u dan v dari GRIB angin."""
    ds = xr.open_dataset(berkas, engine="cfgrib", backend_kwargs={"indexpath": ""})
    # Di 10 meter cfgrib menamainya u10 dan v10, di level tekanan jadi u dan v.
    nu = "u10" if "u10" in ds else ("u" if "u" in ds else None)
    nv = "v10" if "v10" in ds else ("v" if "v" in ds else None)
    if nu is None or nv is None:
        raise RuntimeError(f"Komponen angin tidak ada di {berkas.name}, isinya {list(ds.data_vars)}")
    u = _arahkan(ds[nu], ds)
    v = _arahkan(ds[nv], ds)
    return u.values.astype("float32"), v.values.astype("float32"), _kisi(ds, u)


# ===========================================================================
#  MENGGAMBAR
# ===========================================================================

def ke_warna(nilai: np.ndarray, palet: list) -> np.ndarray:
    """Terjemahkan angka menjadi warna dengan interpolasi lurus antar titik henti.

    Jumlah kanalnya ikut paletnya, tiga untuk RGB dan empat untuk RGBA.
    """
    henti = np.array([p[0] for p in palet], dtype="float32")
    warna = np.array([p[1] for p in palet], dtype="float32")
    kanal = warna.shape[1]
    v = np.nan_to_num(nilai)
    keluar = np.empty(v.shape + (kanal,), dtype="float32")
    for c in range(kanal):
        keluar[..., c] = np.interp(v, henti, warna[:, c])
    return keluar.round().astype("uint8")


def raster_peta(rgba, kisi):
    """Resampling lintang reguler ke baris Mercator untuk overlay Leaflet."""
    ny=len(rgba)
    top,bot=kisi["north"],kisi["south"]
    dy=(top-bot)/(ny-1)
    lo,hi=np.arcsinh(np.tan(np.deg2rad([bot-dy/2,top+dy/2])))
    rows=hi-(np.arange(ny)+0.5)*(hi-lo)/ny
    lat=np.rad2deg(np.arctan(np.sinh(rows)))
    return rgba[np.clip(np.rint((top-lat)/dy).astype(int),0,ny-1)]


def simpan_gambar(rgba: np.ndarray, tujuan: Path, perbesar: int = 4) -> None:
    """Tulis satu gambar WebP.

    Diperbesar empat kali supaya tepi antar warna tidak terlihat kotak kotak
    waktu peta di-zoom. Yang diperbesar gambarnya, bukan datanya, jadi tidak
    ada nilai baru yang dikarang.
    """
    mode = "RGBA" if rgba.shape[2] == 4 else "RGB"
    img = Image.fromarray(rgba, mode=mode)
    if perbesar > 1:
        img = img.resize((img.width * perbesar, img.height * perbesar), Image.BILINEAR)
    img.save(tujuan, "WEBP", quality=90, method=4, alpha_quality=100)


def kemas_vektor_png(u: np.ndarray, v: np.ndarray, unscale: list[float], tujuan: Path) -> None:
    """Simpan nilai u dan v di dalam gambar PNG.

    Merah menyimpan u, hijau menyimpan v, dan alfa menandai titik yang datanya
    sah. PNG dipilih sebab tanpa kehilangan, berbeda dengan WebP yang dipakai
    gambar untuk mata. Gambar ini tidak untuk dilihat, melainkan dibaca ulang
    oleh peta.
    """
    lo, hi = unscale
    rentang = hi - lo
    sah = np.isfinite(u) & np.isfinite(v)

    def kemas(a):
        n = np.clip((a - lo) / rentang, 0.0, 1.0)
        return (n * 255.0).round().astype("uint8")

    r = kemas(np.nan_to_num(u))
    g = kemas(np.nan_to_num(v))
    b = np.zeros_like(r)
    alfa = np.where(sah, 255, 0).astype("uint8")
    Image.fromarray(np.dstack([r, g, b, alfa]), mode="RGBA").save(tujuan)


def tulis_velocity_json(u: np.ndarray, v: np.ndarray, kisi: dict,
                        run: dt.datetime, fstep: int, tujuan: Path) -> None:
    """Tulis berkas yang dipakai animasi partikel angin di peta.

    Bentuknya mengikuti format velocity yang sudah baku, satu blok untuk u dan
    satu untuk v. Urutan datanya per baris, dari utara ke selatan dan dari
    barat ke timur, sama dengan urutan baris gambar.
    """
    nx, ny = kisi["width"], kisi["height"]
    kepala = {
        "lo1": kisi["west"], "la1": kisi["north"],
        "lo2": kisi["east"], "la2": kisi["south"],
        "nx": nx, "ny": ny,
        "dx": round((kisi["east"] - kisi["west"]) / (nx - 1), 4),
        "dy": round((kisi["north"] - kisi["south"]) / (ny - 1), 4),
        "parameterCategory": 2, "parameterUnit": "m.s-1",
        "refTime": run.strftime("%Y-%m-%dT%H:00:00Z"),
        "forecastTime": fstep,
    }
    isi = [
        {"header": {**kepala, "parameterNumber": 2,
                    "parameterNumberName": "U-component_of_wind"},
         "data": np.nan_to_num(u).astype("float64").ravel().round(2).tolist()},
        {"header": {**kepala, "parameterNumber": 3,
                    "parameterNumberName": "V-component_of_wind"},
         "data": np.nan_to_num(v).astype("float64").ravel().round(2).tolist()},
    ]
    tujuan.write_text(json.dumps(isi, separators=(",", ":")))


# ===========================================================================
#  SATU BINGKAI, DARI GRIB SAMPAI KETERANGAN
# ===========================================================================

def _keterangan_dasar(kunci: str, run: dt.datetime, fstep: int, kisi: dict) -> dict:
    lapisan = LAYERS[kunci]
    valid = run + dt.timedelta(hours=fstep)
    return {
        "layer": kunci,
        "kind": lapisan["kind"],
        "model": "GFS",
        "level": lapisan["level_label"],
        "run_time": run.strftime("%Y-%m-%dT%H:00:00Z"),
        "forecast_step_hours": fstep,
        "valid_time": valid.strftime("%Y-%m-%dT%H:00:00Z"),
        "bounds": [kisi["west"], kisi["south"], kisi["east"], kisi["north"]],
        "width": kisi["width"],
        "height": kisi["height"],
    }


def olah_angin(berkas_grib: Path, kunci: str, run: dt.datetime, fstep: int,
               folder: Path = OUTPUT_DIR) -> dict:
    """Olah satu GRIB angin menjadi gambar kecepatan, PNG data, dan velocity JSON."""
    lapisan = LAYERS[kunci]
    u, v, kisi = baca_angin(berkas_grib)
    nama = f"{kunci}_{run:%Y%m%d_%H}_f{fstep:03d}"

    png_data = folder / f"{nama}.png"
    gambar = folder / f"{nama}_preview.webp"
    velocity = folder / f"{nama}_velocity.json"

    kemas_vektor_png(u, v, lapisan["unscale"], png_data)
    knot = np.sqrt(u ** 2 + v ** 2) * MS_KE_KNOT
    simpan_gambar(raster_peta(ke_warna(np.nan_to_num(knot), PALET_ANGIN), kisi), gambar)
    tulis_velocity_json(u, v, kisi, run, fstep, velocity)

    keterangan = _keterangan_dasar(kunci, run, fstep, kisi)
    keterangan.update({
        "unscale": lapisan["unscale"],
        "units": "m/s",
        "data_image": png_data.name,
        "preview_image": gambar.name,
        "velocity_json": velocity.name,
        "speed_knots_max": round(float(np.nanmax(knot)), 1),
    })
    (folder / f"{nama}.json").write_text(json.dumps(keterangan, indent=2))
    return keterangan


def olah_skalar(berkas_grib: Path, kunci: str, run: dt.datetime, fstep: int,
                folder: Path = OUTPUT_DIR) -> dict:
    """Olah satu GRIB skalar menjadi satu gambar dan satu berkas keterangan."""
    lapisan = LAYERS[kunci]
    nilai, kisi = baca_skalar(berkas_grib, lapisan.get("filter_keys"))
    # Ke satuan tampilan. Kali dulu baru tambah, jadi Kelvin ke Celsius memakai
    # offset dan Pascal ke hektopascal memakai to_unit.
    nilai = nilai * float(lapisan.get("to_unit", 1.0)) + float(lapisan.get("offset", 0.0))
    return tulis_bingkai_skalar(nilai, kisi, kunci, run,
                                run + dt.timedelta(hours=fstep), f"f{fstep:03d}", folder)


def tulis_bingkai_skalar(nilai: np.ndarray, kisi: dict, kunci: str, run: dt.datetime,
                         valid: dt.datetime, akhiran: str,
                         folder: Path = OUTPUT_DIR, tambahan: dict | None = None) -> dict:
    """Gambar dan tulis keterangan untuk array skalar yang nilainya sudah siap.

    Dipakai dua jalur, bingkai biasa dari satu GRIB, dan akumulasi hujan harian
    yang nilainya hasil penjumlahan beberapa GRIB.
    """
    palet = PALET.get(kunci)
    if palet is None:
        raise KeyError(f"Palet untuk '{kunci}' belum ada. Tambahkan di PALET pada render.py.")

    nama = f"{kunci}_{run:%Y%m%d_%H}_{akhiran}"
    gambar = folder / f"{nama}_preview.webp"
    simpan_gambar(raster_peta(ke_warna(nilai, palet), kisi), gambar)

    fstep = int((valid - run).total_seconds() // 3600)
    keterangan = _keterangan_dasar(kunci, run, fstep, kisi)
    keterangan.update({
        "valid_time": valid.strftime("%Y-%m-%dT%H:00:00Z"),
        "units": LAYERS[kunci]["units"],
        "preview_image": gambar.name,
        "value_max": round(float(np.nanmax(nilai)), 2),
    })
    if tambahan:
        keterangan.update(tambahan)
    (folder / f"{nama}.json").write_text(json.dumps(keterangan, indent=2))
    return keterangan
