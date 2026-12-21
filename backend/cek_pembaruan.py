"""Preflight jadwal tanpa dependensi build. Hanya baca metadata, jangan unduh grid."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from http.client import HTTPException
import json
import os
import re
import time
from urllib.request import Request, urlopen


PAGES = "https://baliga-04.github.io/website/"
S3 = "https://openmeteo.s3.us-west-2.amazonaws.com/data_spatial/"
GFS = ("ncep_gfs013", "ncep_gfs025")
IFS = ("ecmwf_ifs", "ecmwf_ifs025")
AIFS = "ecmwf_aifs025_single"
HOUR, DAY = 3600, 86400
STEPS = {"gfs": 3, "ifs": 3, "aifs": 6}
FIELDS = ["temperature_2m", "precipitation", "relative_humidity_2m",
          "wind_u_component_10m", "wind_v_component_10m", "cloud_cover",
          "pressure_msl", "shortwave_radiation"]
OPTIONAL = ["cape", "convective_inhibition"]
HASH = re.compile("[0-9a-f]{64}")


def read_json(url):
    request = Request(url, headers={"Cache-Control": "no-cache", "Accept": "application/json"})
    with urlopen(request, timeout=15) as response:
        return json.loads(response.read(1_000_000))


def reference(info):
    stamp = datetime.fromisoformat(info["reference_time"].replace("Z", "+00:00"))
    if stamp.tzinfo is None or stamp.timestamp() % (6 * HOUR):
        raise ValueError("Siklus tidak valid")
    return int(stamp.timestamp())


def required_window(now, step, zones):
    # Sama dengan rolling.window dan period() di peramban. Ujung kanan eksklusif.
    midnights = [(now + z * HOUR) // DAY * DAY - z * HOUR for z in zones]
    unit = step * HOUR
    first, end = min(midnights) - 3 * DAY, max(midnights) + 4 * DAY
    return ((first + unit - 1) // unit * unit, (end + unit - 1) // unit * unit)


def valid_days(days, start, end, step, tiles, overview=False):
    if len(days) != (end - 1) // DAY - start // DAY + 1:
        return False
    for day in days:
        count = day["count"]
        if (day["first"] != start or type(count) is not int or count < 1
                or start % DAY + count * step * HOUR > DAY
                or len(day["hashes"]) != tiles
                or not all(HASH.fullmatch(h) for h in day["hashes"])
                or (overview and not HASH.fullmatch(day["overview"]))):
            return False
        start += count * step * HOUR
    return start == end


def current(model, reg, world, built, ref, now):
    step = STEPS[model]
    if not 0 <= now - ref < DAY or ref > built:
        return False
    for meta, zones in ((reg, (7, 8, 9)), (world, (0, 7, 8, 9))):
        first, end = required_window(now, step, zones)
        if (meta["model"] != model or meta["built"] != built or meta["run"] != ref
                or meta["codec"] != "zstd-adaptive" or meta["step"] != step
                or meta["missing"] != -32768 or meta["fields"][:8] != FIELDS
                or len(set(meta["fields"])) != len(meta["fields"])
                or not set(meta["fields"][8:]).issubset(OPTIONAL)
                or meta["first"] > first or meta["cycleEnd"] < end
                or meta["first"] % (step * HOUR) or not 168 <= meta["count"] * step <= 192
                or meta["cycleEnd"] != meta["first"] + meta["count"] * step * HOUR):
            return False
        times = range(meta["first"], meta["cycleEnd"], step * HOUR)
        if meta["cycles"] != [min(ref, (t - 1) // 21600 * 21600) for t in times]:
            return False
    if (world["version"] != 3 or world["resolution"] != .25
            or not valid_days(world["days"], world["first"], world["cycleEnd"], step, 288, True)
            or reg["resolution"] != {"gfs": .52, "ifs": .5, "aifs": .25}[model]
            or not HASH.fullmatch(reg["sha256"]) or reg["file"] != model + "-" + reg["sha256"][:16] + ".bin"):
        return False
    if "edge" in reg and (reg["edge"]["fields"] != world["fields"] or reg["edge"]["offset"] <= 0):
        return False
    if model == "aifs":
        return True
    # GFS memakai seluruh jendela global. IFS rinci hanya berisi jam regional.
    fine = reg["fine"]
    shape = (fine["bounds"], fine["west"], fine["south"], fine["nx"], fine["ny"], fine["res"], fine["cells"])
    if model == "gfs":
        if (world["fine"] != fine or reg["fields"] != FIELDS + OPTIONAL or world["fields"] != reg["fields"]
                or shape != ([60, -45, 158, 30], 59.97, -45.12, 756, 579, .13, 64)):
            return False
        return valid_days(fine["days"], world["first"], world["cycleEnd"], step, 120)
    return (shape == ([90, -16, 146, 12], 90, -16, 561, 281, .1, 112)
            and valid_days(fine["days"], reg["first"], reg["cycleEnd"], step, 15))


def check(now, fetch=read_json):
    """Return (should_build, reason). Kesalahan pemeriksaan diteruskan ke validasi penuh."""
    try:
        with ThreadPoolExecutor(max_workers=5) as pool:
            def origin(domain):
                return fetch(S3 + domain + "/latest.json")

            gfs13, gfs25 = pool.map(origin, GFS)
            a, b = reference(gfs13), reference(gfs25)
            if a != b or any(info.get("completed") is False for info in (gfs13, gfs25)):
                stamps = [datetime.fromtimestamp(t, timezone.utc).strftime("%d/%m %HZ") for t in (a, b)]
                return False, (f"GFS013 ({stamps[0]}) dan GFS025 ({stamps[1]}) belum serempak dan lengkap. "
                               "Publikasi dipertahankan sampai pemeriksaan berikutnya.")
            ecmwf = list(pool.map(origin, (*IFS, AIFS)))
            if any(info.get("completed") is False for info in ecmwf):
                raise ValueError("Metadata ECMWF belum siap")
            local, global_, single = map(reference, ecmwf)
            refs = {"gfs": a, "ifs": min(local, global_), "aifs": single}

            def catalog(folder):
                return fetch(f"{PAGES}{folder}/index.json?check={now}")

            paths = ["rolling-data"] + ["global-data/" + m for m in STEPS]
            regional, *worlds = pool.map(catalog, paths)
        built = regional["built"]
        if regional["version"] != 5 or not 0 <= now - built < DAY:
            return True, "Versi atau umur publikasi memerlukan build penuh."
        for model, world in zip(STEPS, worlds):
            if not current(model, regional["models"][model], world, built, refs[model], now):
                return True, f"Perbarui {model.upper()} karena siklus, cakupan waktu atau katalog berubah."
        return False, "Ketiga model masih sesuai dan mencakup tujuh hari di UTC, WIB, WITA dan WIT."
    except (OSError, HTTPException, ValueError, TypeError, KeyError, AttributeError, OverflowError) as error:
        return True, f"Pemeriksaan metadata gagal ({type(error).__name__}). Jalankan validasi penuh."


def main():
    build, reason = check(int(time.time()))
    result = "should_build=" + str(build).lower()
    print(result, reason, sep="\n")
    if "GITHUB_OUTPUT" in os.environ:
        with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as out:
            print(result, file=out)
    if "GITHUB_STEP_SUMMARY" in os.environ:
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as out:
            print("### Pemeriksaan jadwal\n\n" + reason, file=out)


if __name__ == "__main__":
    main()
