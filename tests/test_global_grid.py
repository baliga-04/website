"""Uji tanpa jaringan; satu paket lengkap sintetis, tidak diterbitkan."""
import gzip
import json
from pathlib import Path
import tempfile
import unittest
from datetime import datetime, timezone
import numpy as np
from backend import global_grid as g

NOW=int(datetime(2026,12,19,17,45,tzinfo=timezone.utc).timestamp())

def index(lead,wrong=False):
    lines=[]
    for i,(field,(var,level,_,_)) in enumerate(g.FIELDS.items()):
        desc=f'{lead} hour fcst'
        if field=='precipitation': desc=f'{lead-6 if not wrong else 0}-{lead} hour acc fcst'
        if field=='shortwave_radiation': desc=f'{lead-6}-{lead} hour ave fcst'
        lines.append(f'{i+1}:{i*100}:d=2026121900:{var}:{level}:{desc}:')
    for i in range(3): lines.append(f'{i+9}:{(i+8)*100}:d=2026121900:OTHER:surface:anl:')
    return ('\n'.join(lines)+'\n').encode()

class GlobalTests(unittest.TestCase):
    def test_window_and_plan(self):
        times=g.window(NOW)
        self.assertEqual(len(times),28)
        self.assertEqual(times[-1]-times[0],27*g.STEP)
        cycle=NOW//g.STEP*g.STEP-g.STEP
        self.assertEqual(g.plan(cycle,cycle),(cycle-g.STEP,6))
        self.assertEqual(g.plan(cycle+2*g.STEP,cycle),(cycle,12))
        self.assertIn('pgrb2.0p25.f012',g.file_url(cycle,12))

    def test_select_ranges(self):
        r=g.ranges(index(12),12)
        self.assertEqual(len(r),8)
        self.assertEqual(r['precipitation'],(100,200))
        with self.assertRaises(ValueError): g.ranges(index(12,True),12)

    def test_cycle_fallback(self):
        times=g.window(NOW); calls=[]
        def get(url):
            calls.append(url)
            if len(calls)==1: raise OSError('not ready')
            lead=int(url.split('.f')[-1].split('.')[0])
            return index(lead)
        c=g.choose_cycle(NOW,times,get)
        self.assertEqual(c,(NOW-g.STEP)//g.STEP*g.STEP-g.STEP)

    def test_encoding(self):
        a=np.full((g.NY,g.NX),100.4)
        self.assertEqual(g.encode('relative_humidity_2m',a).max(),1000)
        with self.assertRaises(ValueError): g.encode('wind_u_component_10m',a*100)
        with self.assertRaises(ValueError): g.encode('precipitation',np.ones((2,3)))

    def test_full_package_and_corruption(self):
        vals=[20,1,80,3,-4,65,1012,250]
        sample=np.stack([g.encode(f,np.full((g.NY,g.NX),v)) for f,v in zip(g.FIELDS,vals)])
        # Bentuk variasi spasial dan seam: uji subset overview + overlap.
        sample[0,:,:-1]+=np.arange(g.NX-1)[None,:]%101
        sample[0,:,-1]=sample[0,:,0]
        cycle=(NOW-g.STEP)//g.STEP*g.STEP
        with tempfile.TemporaryDirectory() as d:
            out=Path(d)/'global-data'
            g.build(out,NOW,lambda t,c:sample,lambda n,t:cycle)
            meta=g.inspect_package(out)
            self.assertEqual(meta['count'],28)
            self.assertEqual(meta['first'],g.window(NOW)[0])
            p=out/meta['file']
            self.assertEqual(len(gzip.decompress(p.read_bytes())),8*28*g.OY*g.OX*2)
            self.assertEqual(sum(len(d['hashes']) for d in meta['days']),2016)
            self.assertEqual(len(list((out/'tiles').rglob('*.bin'))),2016)
            tile=out/g.tile_name(0,0,0,meta['days'][0]['hashes'][0])
            old=tile.read_bytes()
            tile.write_bytes(old+b'x')
            with self.assertRaises(ValueError):g.inspect_package(out)
            tile.write_bytes(old)
            (out/'old.bin').touch()
            with self.assertRaises(ValueError):g.inspect_package(out)
            (out/'old.bin').unlink()
            with p.open('ab') as f:f.write(b'x')
            with self.assertRaises(ValueError):g.inspect_package(out)
