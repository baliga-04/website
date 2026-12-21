"""Uji preflight jadwal tanpa akses jaringan atau dependensi pemrosesan grid."""
from datetime import datetime, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from backend import cek_pembaruan as check


H = 3600
D = 24 * H
T = 21000 * D
SHA = "a" * 64


def source(t):
    return {"reference_time": datetime.fromtimestamp(t, timezone.utc).isoformat(), "completed": True}


def days(meta, size):
    t, step = meta["first"], meta["step"] * H
    out = []
    while t < meta["cycleEnd"]:
        end = min(meta["cycleEnd"], (t // D + 1) * D)
        out.append(dict(first=t, count=(end-t)//step, hashes=[SHA]*size, overview=SHA))
        t = end
    return out


def fixture(built=T, run=T-6*H):
    docs = {check.S3 + d + "/latest.json": source(run) for d in (*check.GFS, *check.IFS, check.AIFS)}
    regional = {"built": built, "version": 5, "models": {}}
    docs["rolling-data"] = regional
    for model, step in check.STEPS.items():
        grids = []
        for zones in ((7, 8, 9), (0, 7, 8, 9)):
            first, end = check.required_window(built, step, zones)
            times = range(first, end, step*H)
            fields = check.FIELDS + (check.OPTIONAL if model == "gfs" else [])
            grids.append(dict(model=model, built=built, run=run, codec="zstd-adaptive", fields=fields,
                              step=step, first=first, cycleEnd=end, count=len(times), missing=-32768,
                              cycles=[min(run, (t-1)//21600*21600) for t in times]))
        reg, world = grids
        reg.update(resolution={"gfs": .52, "ifs": .5, "aifs": .25}[model], sha256=SHA,
                   file=f"{model}-{SHA[:16]}.bin")
        world.update(version=3, resolution=.25, days=days(world, 288))
        if model == "gfs":
            world["fine"] = reg["fine"] = dict(bounds=[60,-45,158,30], west=59.97, south=-45.12,
                                                nx=756, ny=579, res=.13, cells=64, days=days(world,120))
        if model == "ifs":
            reg["fine"] = dict(bounds=[90,-16,146,12], west=90, south=-16, nx=561, ny=281,
                               res=.1, cells=112, days=days(reg,15))
        regional["models"][model] = reg
        docs[f"global-data/{model}"] = world
    return docs


def decide(docs, now=T):
    def fetch(url):
        if url.startswith(check.PAGES):
            url = url[len(check.PAGES):].split("/index.json?check=")[0]
        return docs[url]
    return check.check(now, fetch)


class CheckUpdates(unittest.TestCase):
    def test_window_matches_all_four_local_calendars(self):
        for hour in range(24):
            now = T + hour*H + 720
            for zones in [(7, 8, 9), (0, 7, 8, 9)]:
                for step in (3, 6):
                    with self.subTest(hour=hour, step=step, zones=zones):
                        slots = set()
                        for zone in zones:
                            day = (now//H + zone) // 24
                            slots.update(T + t*H for t in range(-96, 120, step)
                                         if day-3 <= (T//H + t + zone)//24 <= day+3)
                        bounds = check.required_window(now, step, zones)
                        self.assertEqual(set(range(*bounds, step*H)), slots)

    def test_current_and_ifs_common_cycle(self):
        docs = fixture()
        self.assertFalse(decide(docs)[0])
        docs[check.S3 + check.IFS[0] + "/latest.json"] = source(T)
        self.assertFalse(decide(docs)[0], "IFS masih memakai siklus bersama")
        docs[check.S3 + check.IFS[1] + "/latest.json"] = source(T)
        self.assertTrue(decide(docs)[0])

    def test_transition_and_new_cycles(self):
        docs = fixture()
        for domain in check.GFS:
            docs[check.S3 + domain + "/latest.json"] = source(T)
        self.assertTrue(decide(docs)[0])
        docs = fixture()
        docs[check.S3 + check.AIFS + "/latest.json"] = source(T)
        self.assertTrue(decide(docs)[0])
        docs = fixture()
        docs[check.S3 + check.GFS[0] + "/latest.json"] = source(T)
        del docs["rolling-data"]
        build, reason = decide(docs)
        self.assertFalse(build)
        self.assertIn("GFS025", reason)
        self.assertIn("berikutnya", reason)

    def test_utc_and_local_midnight_even_without_new_cycle(self):
        self.assertTrue(decide(fixture(), T+15*H)[0], "WIT mulai hari baru")
        self.assertTrue(decide(fixture(T-H, T-6*H), T)[0], "UTC mulai hari baru")
        self.assertFalse(decide(fixture(T+15*H, T+6*H), T+15*H)[0])
        self.assertTrue(decide(fixture(run=T-D))[0], "Siklus usang")

    def test_missing_corrupt_or_mismatched_catalog(self):
        for key in ("rolling-data", "global-data/ifs"):
            docs = fixture()
            del docs[key]
            self.assertTrue(decide(docs)[0])
        docs = fixture()
        docs["global-data/gfs"]["built"] -= 1
        self.assertTrue(decide(docs)[0])
        docs = fixture()
        docs["global-data/aifs"]["days"][0]["hashes"].pop()
        self.assertTrue(decide(docs)[0])
        docs = fixture()
        docs["rolling-data"]["models"]["ifs"]["fine"]["days"][-1]["hashes"][0] = "rusak"
        self.assertTrue(decide(docs)[0])

    def test_network_failure_runs_full_validation(self):
        def offline(url):
            raise TimeoutError()
        self.assertTrue(check.check(T, offline)[0])

    def test_github_outputs(self):
        with TemporaryDirectory() as folder:
            output = Path(folder)/"result"
            summary = Path(folder)/"summary"
            with patch.dict("os.environ", {"GITHUB_OUTPUT": str(output), "GITHUB_STEP_SUMMARY": str(summary)}):
                for build in (False, True):
                    with patch.object(check, "check", return_value=(build, "Alasan")):
                        check.main()
            self.assertEqual(output.read_text().splitlines(), ["should_build=false", "should_build=true"])
            self.assertEqual(summary.read_text().count("Alasan"), 2)


if __name__ == "__main__":
    unittest.main()
