import unittest
from unittest.mock import patch
import tempfile
from pathlib import Path
import json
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
    def test_optional_missing_is_not_zero(self):
        a=np.array([[np.nan,0,-48,12]],dtype='f4')
        encoded,qc=b.quant_field('convective_inhibition',a)
        np.testing.assert_array_equal(encoded,[[-32768,0,-48,12]])
        self.assertEqual(qc['sourceNaN'],1)
        self.assertEqual(qc['encodedMissing'],1)
        np.testing.assert_array_equal(b.unpack_alt(b.pack_alt(encoded),encoded.shape),encoded)
        with self.assertRaises(ValueError):b.quant_field('temperature_2m',a)
        with self.assertRaises(ValueError):b.quant_field('convective_inhibition',np.array([np.inf]))
        with self.assertRaises(ValueError):b.quant_field('convective_inhibition',np.array([np.nan,6000]))
    def test_optional_empty_frame_and_coverage(self):
        f='convective_inhibition'
        a,q=b.quant_field(f,np.full((2,2),np.nan,dtype='f4'))
        self.assertTrue((a==-32768).all())
        _,q2=b.quant_field(f,np.array([[np.nan,0],[-30,0]],dtype='f4'))
        info=b.optional_coverage([{'qc':{f:q}},{'qc':{f:q2}}],{f:[f]})[f]
        self.assertEqual(info['coverage'],3/8)
        self.assertEqual(info['allMissingFrames'],1)
        self.assertEqual(info['sourceNaN'],5)
        a,q=b.quant_field('cape',np.array([np.nan,-6],dtype='f4'))
        self.assertTrue((a==-32768).all())
        self.assertEqual(q['encodedMissing'],2)
    def test_regional_only_does_not_download_globals(self):
        now=int(datetime(2026,12,20,3,tzinfo=timezone.utc).timestamp())
        ref=now//(6*b.H)*(6*b.H)
        def meta(d):
            if d=='ecmwf_ifs01':raise ValueError('404')
            return dict(domain=d,reference=ref,variables=b.CORE+b.OPTIONAL,
                        valid_times=list(range(ref,ref+7*b.D,b.H)))
        result=dict(status='ok',domain='ecmwf_ifs',reference=b.iso(ref),fields=b.CORE,
                    missing=b.OPTIONAL,frame_count=57,gzip_bytes=1,lossless_bytes=1,
                    transfer_bytes=1,elapsed_seconds=1)
        with tempfile.TemporaryDirectory() as temp, patch.object(b,'get_meta',side_effect=meta), \
            patch.object(b,'benchmark',return_value=result) as bench, \
            patch('sys.argv',['benchmark','--regional-only','--now',str(now),'--output',temp]), \
            patch('builtins.print'):
            self.assertEqual(b.main(),0)
            bench.assert_called_once()
            self.assertEqual(bench.call_args.args[0]['domain'],'ecmwf_ifs')
            self.assertTrue(bench.call_args.args[2])
            report=json.loads((Path(temp)/'benchmark.json').read_text())
            self.assertNotIn('IFS global',report['scenarios'])
            self.assertIn('lintas run', (Path(temp)/'summary.md').read_text())
    def test_high_res_pressure_units(self):
        pa=np.array([[100750.,102040.]],dtype='f4')
        a,unit=b.normalize_source('ecmwf_ifs','pressure_msl',pa)
        self.assertEqual(unit,'Pa -> hPa')
        np.testing.assert_allclose(a,[[1007.5,1020.4]],rtol=0,atol=.0001)
        encoded,_=b.quant_field('pressure_msl',a)
        np.testing.assert_array_equal(encoded,[[10075,10204]])
        same,unit=b.normalize_source('ecmwf_ifs','pressure_msl',a)
        np.testing.assert_array_equal(same,a)
        self.assertEqual(unit,'hPa -> hPa (sudah normal)')
        unchanged,unit=b.normalize_source(b.IFS,'pressure_msl',pa)
        self.assertIsNone(unit)
        with self.assertRaises(ValueError):b.quant_field('pressure_msl',unchanged)
        for invalid in ([1007.5,102040.],[np.nan,100750.],[1000.,1101.]):
            with self.assertRaises(ValueError):
                b.normalize_source('ecmwf_ifs','pressure_msl',np.array(invalid))
    def test_regional_frame_reports_all_qc_errors(self):
        meta=dict(domain='ecmwf_ifs')
        fields=['pressure_msl','temperature_2m','relative_humidity_2m','precipitation','shortwave_radiation']
        plan={x:[x] for x in fields}
        def read(d,c,t,names,regional):
            a={'pressure_msl':100750.,'temperature_2m':300.,
               'relative_humidity_2m':500.,'precipitation':0.,'shortwave_radiation':100.}
            return {f:np.full((2,2),a[f],dtype='f4') for f in names}, {'bytes':0,'get':0,'head':0},{}
        with patch.object(b,'read_object',side_effect=read),patch('builtins.print'):
            with self.assertRaises(b.FrameQCError) as err:b.frame(meta,0,3*b.H,True,plan)
        self.assertEqual(set(err.exception.diagnostic['errors']),{'temperature_2m','relative_humidity_2m'})
        self.assertEqual(err.exception.diagnostic['raw'][b.iso(3*b.H)]['pressure_msl']['min'],100750.)
    def test_no_false_success(self):
        report={'reference_utc':'test','audit':{},'scenarios':{'IFS global':{'status':'failed','error':'missing'}}}
        self.assertIn('belum dapat disimpulkan',b.summary(report))

if __name__=='__main__':unittest.main()
