import unittest
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch
from datetime import datetime,timezone
import numpy as np
from backend import benchmark_compression as b

class CompressionTests(unittest.TestCase):
    def test_all_codecs_exact_signed_missing_and_odd_shape(self):
        rng=np.random.default_rng(212)
        a=rng.integers(-32768,32768,(3,3,5,7),dtype=np.int16)
        a[0,0,0,:4]=[-32768,-32767,32767,0]
        a[1]=(-32768)
        a[2,...,:]=np.arange(7,dtype=np.int16)
        for kind in b.TRANSFORMS:
            with self.subTest(kind=kind):
                raw=b.transform(a,kind)
                np.testing.assert_array_equal(b.inverse(raw,a.shape,kind),a)
        for codec in b.CODECS:
            with self.subTest(codec=codec):
                blob=b.encode(a,codec)
                back=b.decode(blob,a.shape,codec)
                self.assertEqual(back.tobytes(),a.astype('<i2').tobytes())
                self.assertEqual(back.shape,a.shape)
    def test_degenerate_axes(self):
        for shape in [(1,1,1,1),(1,1,3,1),(1,4,1,7)]:
            a=np.full(shape,-32768,dtype='<i2')
            for codec in b.CODECS:
                np.testing.assert_array_equal(b.decode(b.encode(a,codec),shape,codec),a)
    def test_adaptive_headers(self):
        a=np.zeros((2,3,5,7),dtype='<i2')
        z=b.encode(a,'zstd-adaptive')
        for blob in (z[:-1],z+b'X',b'\xff'+z[1:]):
            with self.assertRaises(ValueError):b.decode(blob,a.shape,'zstd-adaptive')
    def test_metrics_charge_headers_and_mixed(self):
        a=np.arange(2*3*5*7,dtype='<i2').reshape(2,3,5,7)
        m=b.Metrics()
        m.add(a); m.add(a*0)
        x=m.report()
        self.assertEqual(x['raw_bytes'],a.nbytes*2)
        self.assertEqual(x['packages'],2)
        self.assertEqual(sum(x['mixed_codec_counts'].values()),2)
        for k in (*b.CODECS,'mixed-best'):self.assertEqual(x['codecs'][k]['verified_blocks'],2)
        self.assertLessEqual(x['codecs']['mixed-best']['bytes'],min(x['codecs'][k]['bytes'] for k in b.CODECS)+2)
    def test_calendar_preserves_utc_and_indonesia(self):
        for hour in (0,5,16,17,18,23):
            now=int(datetime(2026,12,20,hour,tzinfo=timezone.utc).timestamp())
            for step in (3,6):
                gt,rt,utc=b.windows(now,step)
                self.assertEqual(len(utc),7*24//step)
                self.assertTrue(set(rt)|set(utc)==set(gt))
                self.assertTrue(all(y-x==step*b.H for x,y in zip(gt,gt[1:])))
                self.assertTrue(all(len(batch)<=24//step for batch in b.day_groups(gt)))
                self.assertGreaterEqual(len(gt),len(utc))
    def test_global_day_preserves_full_tile_shape(self):
        # All original cells incl. seams remain in tiles; overview separate.
        a=np.arange(721*1441,dtype=np.int32).astype('<i2').reshape(1,1,721,1441)
        a[...,-1]=a[...,0]
        class Sink:
            def __init__(self):self.shapes=[]
            def add(self,v):self.shapes.append(v.shape)
        sink=Sink();b.global_day(a,sink)
        self.assertEqual(len(sink.shapes),289)
        self.assertEqual(sink.shapes[0],(1,1,181,361))
        self.assertTrue(all(s==(1,1,61,61) for s in sink.shapes[1:]))
        a[...,-1]+=1
        with self.assertRaises(ValueError):b.global_day(a,Sink())
    def test_summary_no_partial_total_and_correct_budget(self):
        report=dict(reference_utc='test',asset_bytes=5_000_000,reserve_bytes=2_000_000,
                    scenarios={},audit={})
        self.assertIn('belum dapat disimpulkan',b.summary(report))
        for n in b.SCENARIOS:
            m=b.Metrics();m.add(np.ones((1,1,2,2),dtype='<i2'))
            report['scenarios'][n]=b.scenario(m,[0],['temperature_2m'],.25,0,3,0,1)
        s=b.summary(report)
        self.assertIn('Total ukuran publikasi (estimasi)',s)
        self.assertIn('7.00',s)
    def test_parallel_measurement_determinism(self):
        rng=np.random.default_rng(17)
        arrays=[rng.integers(-32768,32768,(2,3,7,9),dtype=np.int16) for _ in range(8)]
        a=b.Metrics();c=b.Metrics()
        for v in arrays:a.add(v)
        with ThreadPoolExecutor(max_workers=4) as pool:
            for result in pool.map(b.measure_block,arrays):c.record(result)
        x,y=a.report(),c.report()
        self.assertEqual(x['raw_package_sha256_chain'],y['raw_package_sha256_chain'])
        self.assertEqual(x['mixed_codec_counts'],y['mixed_codec_counts'])
        self.assertEqual({k:m['bytes'] for k,m in x['codecs'].items()},
                         {k:m['bytes'] for k,m in y['codecs'].items()})
    def test_quantized_dtype_guard(self):
        with self.assertRaises(ValueError):b.Metrics().add(np.zeros((1,2,3,4),dtype=np.float32))

if __name__=='__main__':unittest.main()
