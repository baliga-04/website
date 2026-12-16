"""Simpan jendela GFS secara terpisah dari keluaran Pages yang selalu diganti."""
from __future__ import annotations

import datetime as dt
import json
import shutil
from pathlib import Path

from .config import AKAR, OUTPUT_DIR

CACHE = AKAR / "backend" / "data" / "riwayat-gfs"
BERKAS = ("preview_image", "velocity_json", "data_image")


def file_frame(frame):
    return [frame[k] for k in BERKAS if frame.get(k)]


def gabung(cat, cache=CACHE, output=OUTPUT_DIR):
    """Satu nilai per waktu berlaku. Prioritas pada run paling baru.

    Cache juga menampung +6 dan +9 agar satu siklus yang terlewat masih
    bisa diisi dari prakiraan sebelumnya. Tidak ada nilai hasil interpolasi.
    """
    run = dt.datetime.fromisoformat(cat["run_time"].replace("Z", "+00:00"))
    cutoff = (run - dt.timedelta(hours=72)).strftime("%Y-%m-%dT%H:%M:%SZ")
    cache.mkdir(parents=True, exist_ok=True)
    idx = cache / "index.json"
    old = {}
    if idx.is_file():
        try:
            prev = json.loads(idx.read_text())
            if prev["region"] == cat["region"] and prev["run_time"] <= cat["run_time"]:
                old = prev["layers"]
        except (ValueError, KeyError, OSError, TypeError):
            print("Riwayat tidak terbaca, mulai dari siklus saat ini.")
    saved = {"region":cat["region"], "run_time":cat["run_time"], "layers":{}}
    keep = set()
    for key, layer in cat["layers"].items():
        by_time = {}
        now = {f["valid_time"]:f for f in layer["frames"]}
        for frame in old.get(key, []):
            t = frame["valid_time"]
            if not (cutoff <= t < cat["run_time"]) or t in now:
                continue
            names = file_frame(frame)
            if not names or not all(Path(n).name == n and n.startswith(key+"_")
                                    and (cache/n).is_file() for n in names):
                continue
            for name in names:
                shutil.copy2(cache/name, output/name)
            by_time[t] = frame
        for t, frame in now.items():
            frame["source_run"] = cat["run_time"]
            by_time[t] = frame
        layer["frames"] = [by_time[t] for t in sorted(by_time)]
        saved["layers"][key] = []
        for frame in layer["frames"]:
            if frame["forecast_step_hours"] > (24 if key=="rain_accum_surface" else 9):
                continue
            saved["layers"][key].append(frame)
            for name in file_frame(frame):
                keep.add(name)
                if frame["source_run"] == cat["run_time"]:
                    shutil.copy2(output/name,cache/name)
    tmp = cache/"index.tmp"
    tmp.write_text(json.dumps(saved,allow_nan=False))
    tmp.replace(idx)
    for p in cache.iterdir():
        if p.is_file() and p.name not in keep and p.suffix in (".webp",".json",".png") and p!=idx:
            p.unlink()
