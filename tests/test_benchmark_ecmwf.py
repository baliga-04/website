import unittest
from datetime import datetime,timezone
import numpy as np
from backend import benchmark_ecmwf as b

class BenchmarkTests(unittest.TestCase):
    def test_windows(self):
        now=int(datetime(2026,12,20,3,tzinfo=timezone.utc).timestamp())
        self.assertEqual(len(b.window(now,3)),56)
        self.assertEqual(len(b.window(now,6)),28)
        self.assertIn(len(b.window(now,3,True)),(56,57))
        self.assertEqual(b.window(now,3)[0],now//86400*86400-3*86400)
    def test_codec_exact_signed_and_missing(self):
        a=np.array([[-32768,32767,0,-5,0],[32767,-32768,100,3,4]],dtype='<i2').reshape(1,1,2,5)
        np.testing.assert_array_equal(b.unpack_alt(b.pack_alt(a),a.shape),a)
        self.assertGreater(b.measure(a)['gzip'],0)
    def test_geometries(self):
        mode,y,x=b.high_indices((1801,3600))
        self.assertEqual(mode,'regular');self.assertEqual((len(y),len(x)),b.REGION_SHAPE)
        self.assertEqual((y[0],y[-1],x[0],x[-1]),(740,1020,2700,3260))
        mode,idx,_=b.high_indices((1,6599680))
        self.assertEqual(idx.shape,b.REGION_SHAPE);self.assertTrue((idx>=0).all() and (idx<6599680).all())
        # Inverse scan by independent cumulative row boundaries (north -> south).
        counts=[20+4*min(j,2559-j) for j in range(2560)]
        offsets=np.r_[0,np.cumsum(counts)]
        for i,j in [(0,0),(160,220),(280,560)]:
            point=int(idx[i,j]); row=int(np.searchsorted(offsets,point,side='right')-1)
            lat=(1279.5-row)*180/2560.5
            lon=(point-offsets[row])*360/counts[row]
            self.assertLess(abs(lat-(-16+i/10)),.1);self.assertLess(abs(lon-(90+j/10)),.1)
        with self.assertRaises(ValueError):b.high_indices((721,1440))
    def test_fields_and_steps(self):
        a=b.CORE.copy();a.remove('cloud_cover');a.extend(['cloud_cover_low','cloud_cover_mid','cloud_cover_high'])
        plan,missing=b.field_plan({'variables':a})
        self.assertEqual(missing,['cape','convective_inhibition']);self.assertEqual(len(plan['cloud_cover']),3)
        self.assertEqual(len(b.source_times('ecmwf_ifs',0,3*3600,{})),3)
        self.assertEqual(len(b.source_times(b.AIFS,0,6*3600,{})),1)
        with self.assertRaises(ValueError):b.field_plan({'variables':[]})
    def test_full_day_tiling(self):
        lat=np.arange(721,dtype=np.int16)[:,None]
        lon=np.arange(1440,dtype=np.int16)[None,:]
        a=(lat+lon).astype('<i2');a=np.concatenate((a,a[:,:1]),axis=1)
        a=np.stack([a,a+1])[None,:,:,:]
        out=b.measure_day(a)
        self.assertEqual(out['tiles'],288)
        self.assertGreater(out['gzip'],0);self.assertGreater(out['delta_shuffle'],0)
        a[0,0,0,-1]+=5
        with self.assertRaises(ValueError):b.measure_day(a)
    def test_no_false_success(self):
        report={'reference_utc':'test','audit':{},'scenarios':{'IFS global':{'status':'failed','error':'missing'}}}
        self.assertIn('belum dapat disimpulkan',b.summary(report))

if __name__=='__main__':unittest.main()
