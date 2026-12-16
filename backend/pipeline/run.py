"""
Penjalan pipeline, dari mengunduh sampai menulis catalog.json.

Jalankan dari akar repo:

    python3 -m backend.pipeline.run

Tidak ada path yang perlu disunting. Letak folder dihitung sendiri dari posisi
berkas ini, lihat config.py.
"""
from __future__ import annotations

import datetime as dt
import json

import numpy as np

from .config import FORECAST_STEPS, LAYERS, OUTPUT_DIR, RAW_DIR
from .render import baca_skalar, olah_angin, olah_skalar, tulis_bingkai_skalar
from .riwayat import gabung
from .unduh import run_terbaru, unduh_grib


def nama_variabel(lapisan: dict) -> list[str]:
    """Variabel GRIB yang perlu diminta untuk satu lapisan."""
    if lapisan["kind"] == "vector":
        return [lapisan["u_var"], lapisan["v_var"]]
    return [lapisan["var"]]


def bersihkan(kunci: str) -> None:
    """Hapus keluaran lama milik satu lapisan.

    Tanpa ini, bingkai dari run kemarin ikut terbawa ke catalog.json dan
    slidernya berisi campuran dua run.
    """
    for p in OUTPUT_DIR.glob(f"{kunci}_*"):
        p.unlink()


def olah_lapisan_biasa(kunci: str, run: dt.datetime, langkah: list[int]) -> list[dict]:
    """Unduh dan olah seluruh langkah prakiraan untuk satu lapisan."""
    lapisan = LAYERS[kunci]
    hasil: list[dict] = []
    for fstep in langkah:
        try:
            grib = unduh_grib(run, fstep, lapisan["grib_level"], nama_variabel(lapisan))
            if lapisan["kind"] == "vector":
                ket = olah_angin(grib, kunci, run, fstep)
                angka = f"maksimum {ket['speed_knots_max']} knot"
            else:
                ket = olah_skalar(grib, kunci, run, fstep)
                angka = f"maksimum {ket['value_max']} {ket['units']}"
            grib.unlink(missing_ok=True)
        except Exception as e:
            # Satu langkah yang gagal tidak boleh menjatuhkan seluruh lapisan.
            # Yang paling sering terjadi, satu langkah belum terbit di NOMADS.
            print(f"  ! lewati f{fstep:03d}: {e}")
            continue
        hasil.append(ket)
        print(f"  f{fstep:03d}  {ket['valid_time']}  {angka}")
    return hasil


def olah_hujan_harian(kunci: str, run: dt.datetime, langkah: list[int]) -> list[dict]:
    """Jumlahkan empat interval APCP 6 jam yang tepat menutup satu hari UTC."""
    import eccodes as ec
    lapisan = LAYERS[kunci]
    hasil, bagian = [], {}
    for step in langkah:
        if step == 0 or step % 6:
            continue
        try:
            grib = unduh_grib(run, step, lapisan["grib_level"], ["APCP"])
            with grib.open("rb") as f:
                gid = ec.codes_grib_new_from_file(f)
                if gid is None:
                    raise ValueError("APCP kosong")
                try:
                    bounds = tuple(ec.codes_get_long(gid, k) for k in ("startStep", "endStep"))
                    if bounds != (step-6, step) or ec.codes_get(gid, "stepType") != "accum":
                        raise ValueError(f"Periode APCP tidak sesuai {bounds}")
                finally:
                    ec.codes_release(gid)
            nilai, kisi = baca_skalar(grib, lapisan["filter_keys"])
            grib.unlink(missing_ok=True)
            start = run + dt.timedelta(hours=step-6)
            bagian.setdefault(start.date(), {})[start.hour] = (nilai, kisi)
        except Exception as exc:
            print(f"APCP f{step:03d} dilewati, {exc}")
    for day, data in sorted(bagian.items()):
        if set(data) != {0, 6, 12, 18}:
            continue
        valid=dt.datetime.combine(day, dt.time(), tzinfo=dt.timezone.utc)
        hasil.append(tulis_bingkai_skalar(sum(v[0] for v in data.values()),data[0][1],kunci,
                     run,valid,day.strftime("%Y%m%d"),tambahan={"period_hours":24}))
    return hasil


def susun_katalog(run: dt.datetime, per_lapisan: dict[str, list[dict]]) -> dict:
    """Susun catalog.json dari keterangan tiap bingkai.

    Bentuk berkas ini dibaca langsung oleh frontend. Nama kuncinya tidak boleh
    diganti, lihat CLAUDE.md.
    """
    katalog = {
        "generated_at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "model": "GFS",
        "run_time": run.strftime("%Y-%m-%dT%H:00:00Z"),
        "region": None,
        "layers": {},
    }
    for kunci, bingkai in per_lapisan.items():
        if not bingkai:
            continue
        bingkai.sort(key=lambda m: m["valid_time"])
        if katalog["region"] is None:
            # Batas dibaca dari GRIB, bukan dari config, supaya gambarnya duduk
            # tepat di tempatnya walau NOMADS membulatkan tepi potongan.
            katalog["region"] = {"bounds": bingkai[0]["bounds"]}
        entri = {
            "kind": bingkai[0]["kind"],
            "level": bingkai[0]["level"],
            "units": bingkai[0]["units"],
            "frames": [],
        }
        if bingkai[0].get("unscale") is not None:
            entri["unscale"] = bingkai[0]["unscale"]
        for m in bingkai:
            b = {
                "valid_time": m["valid_time"],
                "forecast_step_hours": m["forecast_step_hours"],
                "preview_image": m["preview_image"],
            }
            for tambahan in ("data_image", "velocity_json", "speed_knots_max", "value_max"):
                if m.get(tambahan) is not None:
                    b[tambahan] = m[tambahan]
            entri["frames"].append(b)
        katalog["layers"][kunci] = entri
    return katalog


def main() -> None:
    run = run_terbaru()
    print("== Pipeline peta cuaca, model GFS ==")
    print(f"Run       : {run:%Y-%m-%d %HZ}")
    print(f"Langkah   : {FORECAST_STEPS[0]} sampai {FORECAST_STEPS[-1]} jam, "
          f"{len(FORECAST_STEPS)} langkah")
    print(f"Keluaran  : {OUTPUT_DIR}")

    per_lapisan: dict[str, list[dict]] = {}
    for kunci in LAYERS:
        print(f"\nLapisan {kunci}")
        bersihkan(kunci)
        if kunci == "rain_accum_surface":
            per_lapisan[kunci] = olah_hujan_harian(kunci, run, FORECAST_STEPS)
        else:
            per_lapisan[kunci] = olah_lapisan_biasa(kunci, run, FORECAST_STEPS)

    # Cegah deployment kosong ketika NOMADS sedang tidak tersedia.
    for key in ("temp_surface", "wind_surface", "rain_surface"):
        steps = {f["forecast_step_hours"] for f in per_lapisan[key]}
        if not {0, 3, 6, 9, 12}.issubset(steps) or max(steps) < 72:
            raise RuntimeError(f"Data inti {key} belum cukup untuk diterbitkan")
    katalog = susun_katalog(run, per_lapisan)
    w, s, e, n = katalog["region"]["bounds"]
    katalog["region"]["image_bounds"] = [w-0.125, s-0.125, e+0.125, n+0.125]
    gabung(katalog)
    (OUTPUT_DIR / "catalog.json").write_text(json.dumps(katalog, indent=2))

    jumlah = sum(len(v) for v in per_lapisan.values())
    print(f"\ncatalog.json ditulis, {len(katalog['layers'])} lapisan, {jumlah} bingkai.")
    print("Muat ulang halaman petanya.")

    # Folder GRIB mentah dikosongkan supaya tidak menumpuk antar run.
    for p in RAW_DIR.glob("*.grib2*"):
        p.unlink()


if __name__ == "__main__":
    main()
