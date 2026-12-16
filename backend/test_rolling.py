from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import numpy as np
from . import rolling as r
from .verify import verify

T=1797379200


def example(key,now):
    times=r.window(now,r.STEPS[key])
    data=np.zeros((len(times),r.NY,r.NX),dtype='f4')
    return now,times,[data]*6


class RollingTest(unittest.TestCase):
    def test_three_zones(self):
        # Jam pergantian tanggal WIB, WITA, WIT berbeda.
        for hour in range(24):
            for step in (3,6):
                now=T+hour*r.HOUR
                times=r.window(now,step)
                self.assertLessEqual(len(times),128)
                for z in (7,8,9):
                    days=(times+z*r.HOUR)//r.DAY-(now+z*r.HOUR)//r.DAY
                    self.assertEqual([int((days==d).sum()) for d in range(-7,8)],[24//step]*15)

    def test_evict(self):
        for step in (3,6):
            a,b=[r.window(T+i*r.DAY,step) for i in (0,1)]
            n=24//step
            self.assertTrue(np.array_equal(a[n:],b[:-n]))
            self.assertTrue(set(a[:n]).isdisjoint(b))

    def test_truncated(self):
        with tempfile.TemporaryDirectory() as p:
            site=Path(p)/'public'
            def fail(key,now):
                cycle,times,arrays=example(key,now)
                return cycle,times[:-1],arrays
            with self.assertRaises(ValueError):
                r.build(site,T,fail)
            self.assertFalse(site.exists())

    def test_corrupt(self):
        with tempfile.TemporaryDirectory() as p:
            site=Path(p)/'public'
            def bad(key,now):
                cycle,times,arrays=example(key,now)
                arrays[0][0,0,0]=np.nan
                return cycle,times,arrays
            with self.assertRaises(ValueError):
                r.build(site,T,bad)
            self.assertFalse(site.exists())

    def test_end_to_end(self):
        with tempfile.TemporaryDirectory() as p:
            site=Path(p)/'public'
            r.build(site,T,example)
            verify(site)
            (site/'rolling-data'/'expired.bin').write_bytes(b'bad')
            with self.assertRaises(ValueError):
                verify(site)
            with self.assertRaises(FileExistsError):
                r.build(site,T,example)

    def test_rain(self):
        meta=dict(last_run_initialisation_time=T,temporal_resolution_seconds=3600,data_end_time=T+10*r.DAY)
        def read(k,m,n,times):
            return np.ones((len(times),1,1),dtype='f4')
        with patch.object(r,'metadata',return_value=meta),patch.object(r,'variable',side_effect=read),patch.object(r,'NY',1),patch.object(r,'NX',1):
            _,_,v=r.collect('gfs',T)
            self.assertTrue(np.all(v[1]==3))
