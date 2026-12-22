"""Pengujian paket sintetis penuh, cache historis dan konsistensi kedua grid."""
import json
import tempfile
from pathlib import Path
from datetime import datetime,timezone
import unittest
import numpy as np
from backend import global_grid as g, gfs_open as om, rolling as r
from backend.verify import verify

NOW=int(datetime(2026,12,19,17,45,tzinfo=timezone.utc).timestamp())
CYCLE=NOW//21600*21600
VALUES=[20,1,80,3,-4,65,1012,250,1500,80]

def make(shape):
    return np.stack([om.quant(f,np.full(shape,v,dtype='f4'))[0] for f,v in zip(g.FIELDS,VALUES)])

class GlobalTests(unittest.TestCase):
    def test_window_and_cycle(self):
        t=g.window(NOW)
        self.assertEqual(len(t),56)
        self.assertEqual(t[-1]-t[0],55*g.STEP)
        self.assertEqual(om.cycle_for(CYCLE,CYCLE),CYCLE-21600)
        self.assertEqual(om.cycle_for(CYCLE+10800,CYCLE),CYCLE)
        self.assertEqual(om.cycle_for(CYCLE-10800,CYCLE),CYCLE-21600)
        self.assertEqual(om.REGIONAL_GRID['width'],432)
        self.assertEqual(om.REGIONAL_GRID['height'],217)
        self.assertEqual(om.REGIONAL_GRID['bounds'],[90,-16,146.03,12.08])
        np.testing.assert_allclose(om.REGIONAL_GRID['bounds'],
                                   [om.RLON[0],om.RLAT[0],om.RLON[-1],om.RLAT[-1]])
        for domain in (om.D13,om.D25):
            gy,gx,ry,rx=om.IDX[domain]
            np.testing.assert_array_equal(gy[np.arange(9)*13+296],ry[np.arange(9)*25])
            np.testing.assert_array_equal(gx[np.arange(18)*13+1080],rx[np.arange(18)*25])
    def test_aggregation(self):
        a=[np.array([[1.,2.]]) for _ in range(3)]
        np.testing.assert_array_equal(om.aggregate('precipitation',a),[[3,6]])
        np.testing.assert_array_equal(om.aggregate('shortwave_radiation',a),[[1,2]])
        self.assertEqual(om.aggregate('shortwave_radiation',[np.array([[-8.]]),np.array([[60.]]),np.array([[60.]])])[0,0],-6)
        with self.assertRaises(ValueError):om.aggregate('precipitation',[np.array([[-1.]])]*3)
        with self.assertRaises(ValueError):om.aggregate('shortwave_radiation',[np.array([[1601.]])]*3)
    def test_precipitation_qc_respects_source_precision(self):
        # IFS returns -0.2 as float32, slightly below -0.2 when widened.
        for dtype in (np.float32, np.float64):
            with self.subTest(dtype=dtype):
                values=np.array([-.2, 170.4, 1500],dtype=dtype)
                encoded,stats=om.quant('precipitation',values)
                np.testing.assert_array_equal(encoded,[0,1704,15000])
                self.assertEqual(stats['min'],float(values[0]))
                for invalid in (np.nextafter(values[0],dtype(-np.inf)),
                                np.nextafter(values[-1],dtype(np.inf)),np.nan,np.inf):
                    with self.assertRaises(ValueError):
                        om.quant('precipitation',np.array([invalid],dtype=dtype))
    def test_encoding(self):
        self.assertEqual(om.quant('relative_humidity_2m',np.full((2,2),100.4))[0].max(),1000)
        self.assertEqual(om.quant('cape',np.full((2,2),1500))[0].max(),1500)
        with self.assertRaises(ValueError):om.quant('precipitation',np.full((2,2),-1))
        with self.assertRaises(ValueError):om.quant('cape',np.full((2,2),-8))
    def test_package_cache_and_corruption(self):
        world=make((g.NY,g.NX)); regional=make((g.RNY,g.RNX))
        calls=[]
        def reader(t,c,net,global_requested):
            calls.append((t,global_requested))
            # sample varies by time but shared by the two grids
            w=world.copy() if global_requested else None;reg=regional.copy()
            if w is not None:w[0]+=t//10800%8
            reg[0]+=t//10800%8
            return w,reg,100
        def fake_other(key,now):
            t=r.window(now,r.STEPS[key]);shape=(len(t),r.NY,r.NX)
            a=[np.full(shape,1010 if f=='pressure_msl' else 1,dtype='f4') for f in r.model_fields(key)]
            return CYCLE,t,a,now+8*r.DAY
        with tempfile.TemporaryDirectory() as tmp:
            tmp=Path(tmp);prev=tmp/'prior'
            site=tmp/'first'
            r.build(site,NOW,fake_other,gfs_builder=lambda s,t:g.build_gfs(s,t,history=prev,reader=reader,cycle_selector=lambda n,u:CYCLE))
            verify(site,require_gfs=True)
            m=json.loads((site/'global-data/index.json').read_text())
            self.assertEqual(m['count'],56)
            self.assertEqual(m['historyDaysReused'],0)
            self.assertEqual(sum(len(d['hashes']) for d in m['days']),2016)
            self.assertEqual(len(list((site/'global-data/overview').glob('*.bin'))),7)
            first_count=len(calls)
            # Same calendar and new cycle: three complete historical days reused.
            calls.clear(); site2=tmp/'second'
            r.build(site2,NOW+3600,fake_other,gfs_builder=lambda s,t:g.build_gfs(s,t,prior=prev,reader=reader,cycle_selector=lambda n,u:CYCLE))
            m2=json.loads((site2/'global-data/index.json').read_text())
            self.assertEqual(m2['historyDaysReused'],3)
            self.assertEqual(first_count-len(calls),24)
            verify(site2,require_gfs=True)
            # Date advances: cache uses epoch day, not ordinal index.
            moved=tmp/'moved';moved.mkdir()
            day=m['days'][1]
            cached=g.cache_read(prev,day['first'],day['cycles'],moved,0)
            self.assertIsNotNone(cached)
            self.assertEqual(cached[0]['first'],m['first']+g.D)
            self.assertTrue((moved/g.overview_name(0,day['overview'])).is_file())
            bad=regional.copy();bad[0]+=100
            with self.assertRaisesRegex(ValueError,'berimpit'):
                g.verify_day(moved,0,day,{0:bad})
            # Corrupt cache day: reject and fall back (not reuse corrupted data).
            d0=prev/str(g.window(NOW)[0]);p=d0/g.overview_name(0,m['days'][0]['overview'])
            p.write_bytes(p.read_bytes()+b'x')
            dest=tmp/'test-cache';dest.mkdir()
            self.assertIsNone(g.cache_read(prev,m['first'],m['days'][0]['cycles'],dest,0))
            # Corrupt published tile: reject snapshot.
            tile=site2/'global-data'/g.tile_name(0,0,0,m2['days'][0]['hashes'][0])
            tile.write_bytes(tile.read_bytes()+b'x')
            with self.assertRaises(ValueError):verify(site2,require_gfs=True)

if __name__=='__main__':unittest.main()
