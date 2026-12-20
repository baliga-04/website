"""Bandingkan paket regional dengan berkas OM siklus sama dan Forecast API."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
import hashlib
import json
from pathlib import Path

import fsspec
import numpy as np
from omfiles import OmFileReader
import requests

from backend import adaptive, gfs_open as g
from backend.sumber import Ranges, session


POINTS = {
    "Bandar Lampung": (-5.3971, 105.2668), "Kalianda": (-5.7270, 105.5928),
    "Jakarta": (-6.1754, 106.8272), "Bandung": (-6.9175, 107.6191),
    "Surabaya": (-7.2575, 112.7521), "Makassar": (-5.1477, 119.4327),
    "Medan": (3.5952, 98.6722), "Jayapura": (-2.5337, 140.7181),
}


def native(url):
    # Baca irisan asli sebelum resampling supaya simpul API bisa diuji juga.
    y, x = g.IDX[g.D13][2:]
    with session() as s:
        with OmFileReader(fsspec.core.OpenFile(Ranges(url, s), url, mode="rb")) as root:
            var = root.get_child_by_name("precipitation")
            if tuple(var.shape) != (1536, 3072):
                raise ValueError("Geometri GFS013 berubah")
            return var[y.min():y.max()+1, x.min():x.max()+1].copy()


def forecast(hours):
    params = {
        "latitude": ",".join(str(p[0]) for p in POINTS.values()),
        "longitude": ",".join(str(p[1]) for p in POINTS.values()),
        "timezone": "GMT", "start_hour": hours[0], "end_hour": hours[-1],
        "models": "gfs_global,ecmwf_ifs025,ecmwf_aifs025_single",
        "hourly": "precipitation,weather_code",
    }
    res = requests.get("https://api.open-meteo.com/v1/forecast", params=params, timeout=45)
    res.raise_for_status()
    return dict(url=res.url, date=res.headers["Date"], data=res.json())


def audit(root, end, saved=None):
    meta = json.loads((root / "index.json").read_text())["models"]["gfs"]
    i, rem = divmod(end - meta["first"], 3 * g.H)
    if rem or not 0 <= i < meta["count"] or meta["step"] != 3 or meta["resolution"] != .13:
        raise ValueError("Waktu atau grid tidak cocok")
    run = meta["cycles"][i]
    blob = (root / meta["file"]).read_bytes()
    if hashlib.sha256(blob).hexdigest() != meta["sha256"]:
        raise ValueError("Checksum paket salah")
    shape = (len(meta["fields"]), meta["count"], len(g.RLAT), len(g.RLON))
    grid = adaptive.decode(blob, shape, meta["codec"])[meta["fields"].index("precipitation"), i]
    times = [end - h*g.H for h in (2, 1, 0)]
    hours = [g.iso(t)[:-1] for t in times]
    api = json.loads(saved.read_text()) if saved else forecast(hours)
    urls = [g.url(g.D13, run, t) for t in times]
    with ThreadPoolExecutor(3) as pool:
        raw = np.stack(list(pool.map(native, urls)))
    y, x = g.IDX[g.D13][2:]
    regional = raw[:, y[:, None]-y.min(), x-x.min()]
    expected = np.rint(regional.astype("f8").clip(min=0).sum(axis=0) * 10)
    np.testing.assert_array_equal(grid, expected)
    points = []
    for (name, (lat, lon)), result in zip(POINTS.items(), api["data"], strict=True):
        key = "precipitation_gfs_global"
        if (result["hourly"]["time"] != hours or result["utc_offset_seconds"] != 0 or
                result["hourly_units"][key] != "mm"):
            raise ValueError("Jam atau satuan API tidak sesuai")
        a, b = result["latitude"], result["longitude"]
        r, c = g.nearest(g.LAT13, a)-y.min(), g.lonidx(g.LON13, b)-x.min()
        j, k = int((lat+16)/.13), int((lon-90)/.13)
        corners = grid[j:j+2, k:k+2].flatten().tolist()
        points.append(dict(name=name, lat=lat, lon=lon, cell=[a, b],
                           api=result["hourly"][key], native=raw[:, r, c].astype(float).round(3).tolist(),
                           corners=corners))
    return dict(run=g.iso(run), valid=g.iso(end), hourly=hours, urls=urls, sha256=meta["sha256"],
                nodes=grid.size, query=api["url"], received=api["date"], points=points)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path, help="Direktori rolling-data versi 5")
    parser.add_argument("end", help="Jam akhir UTC, misalnya 2026-12-21T09:00Z")
    parser.add_argument("--saved", type=Path, help="Salinan JSON jawaban bertanda waktu dari forecast()")
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    if not args.end.endswith("Z"):
        parser.error("Gunakan penanda UTC Z")
    data = audit(args.root, int(datetime.fromisoformat(args.end).timestamp()), args.saved)
    payload = json.dumps(data, ensure_ascii=False, indent=2)
    if args.output:
        args.output.write_text(payload + "\n", encoding="utf-8")
    else:
        print(payload)
