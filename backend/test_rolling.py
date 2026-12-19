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
    arrays=[data if f!='pressure_msl' else np.full((len(times),r.NY,r.NX),1010.0,dtype='f4') for f in r.model_fields(key)]
    return now,times,arrays,now+10*r.DAY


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
                cycle,times,arrays,end=example(key,now)
                return cycle,times[:-1],arrays,end
            with self.assertRaises(ValueError):
                r.build(site,T,fail)
            self.assertFalse(site.exists())

    def test_corrupt(self):
        with tempfile.TemporaryDirectory() as p:
            site=Path(p)/'public'
            def bad(key,now):
                cycle,times,arrays,end=example(key,now)
                arrays[0][0,0,0]=np.nan
                return cycle,times,arrays,end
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
            return np.full((len(times),1,1),1010.0 if n=='pressure_msl' else 1.0,dtype='f4')
        with patch.object(r,'metadata',return_value=meta),patch.object(r,'variable',side_effect=read),patch.object(r,'NY',1),patch.object(r,'NX',1):
            _,_,v,_=r.collect('gfs',T)
            self.assertTrue(np.all(v[1]==3))
            self.assertEqual(len(v), len(r.model_fields('gfs')))

    def test_short_ifs_cycle_with_valid_rolling_data(self):
        # Kasus 16 Desember, IFS 06 UTC berhenti lebih awal dari arsip bergulir.
        now = T + 13*r.HOUR
        meta = dict(last_run_initialisation_time=T+6*r.HOUR,
                    temporal_resolution_seconds=10800,
                    data_end_time=T+6*r.DAY+9*r.HOUR)
        def read(k,m,n,times):
            self.assertEqual(k,'ifs')
            self.assertEqual(times[-1]-m['data_end_time'],30*r.HOUR)
            return np.full((len(times),1,1),1010.0 if n=='pressure_msl' else 1.0,dtype='f4')
        with tempfile.TemporaryDirectory() as folder, patch.object(r,'metadata',return_value=meta), \
             patch.object(r,'variable',side_effect=read), patch.object(r,'NY',1), patch.object(r,'NX',1):
            detail = r.pack('ifs',now,Path(folder))
            self.assertEqual(detail['cycleEnd'],meta['data_end_time'])
            self.assertEqual(detail['count'],len(r.window(now,3)))
            self.assertEqual(detail['fields'],r.model_fields('ifs'))
            self.assertTrue((Path(folder)/detail['file']).exists())

    def test_short_cycle_with_missing_last_value(self):
        meta = dict(last_run_initialisation_time=T,
                    temporal_resolution_seconds=10800,data_end_time=T+6*r.DAY)
        def read(k,m,n,times):
            values = np.full((len(times),1,1),1010.0 if n=='pressure_msl' else 1.0,dtype='f4')
            if n == 'precipitation':
                values[-1,0,0] = np.nan
            return values
        with tempfile.TemporaryDirectory() as folder, patch.object(r,'metadata',return_value=meta), \
             patch.object(r,'variable',side_effect=read), patch.object(r,'NY',1), patch.object(r,'NX',1):
            with self.assertRaisesRegex(ValueError,'ifs precipitation'):
                r.pack('ifs',T,Path(folder))
            self.assertFalse(list(Path(folder).glob('*.bin')))

    def test_expired_forecast(self):
        meta = dict(last_run_initialisation_time=T,data_end_time=T)
        with patch.object(r,'metadata',return_value=meta), patch.object(r,'variable') as get:
            with self.assertRaisesRegex(ValueError,'cakupan prakiraan'):
                r.collect('ifs',T)
            get.assert_not_called()

    def test_quality_mask(self):
        for field in ('cape', 'shortwave_radiation'):
            qc = {}
            a = np.array([[[-6.,-1.,0.,11.]]])
            spec = r.FIELD_SPECS[field]
            out = r.encode_field(field,a,spec,qc)
            self.assertEqual(out.tolist(), [[[-32768,0,0,11*spec['scale']]]])
            self.assertEqual(qc[field]['masked'], 1)
            self.assertEqual(qc[field]['roundedToZero'], 1)
            with self.assertRaises(ValueError):
                r.encode_field(field,a[:,:,:1],spec,{})

    def test_cin_sign_preserved(self):
        field = 'convective_inhibition'
        a = np.array([[[-50.,0.,120.]]])
        qc = {}
        out = r.encode_field(field,a,r.FIELD_SPECS[field],qc)
        np.testing.assert_array_equal(out,a)
        self.assertEqual(qc[field],dict(negative=1,positive=1))

    def test_cloud_layers(self):
        meta = dict(last_run_initialisation_time=T,temporal_resolution_seconds=21600,
                    data_end_time=T+10*r.DAY)
        levels = dict(cloud_cover_low=50,cloud_cover_mid=40,cloud_cover_high=30)
        def read(k,m,n,times):
            return np.full((len(times),1,1),levels.get(n,1.),dtype='f4')
        with patch.object(r,'metadata',return_value=meta), patch.object(r,'variable',side_effect=read):
            arrays = r.collect('aifs',T)[2]
            np.testing.assert_allclose(arrays[r.model_fields('aifs').index('cloud_cover')],79)
            levels['cloud_cover_high'] = 130
            with self.assertRaisesRegex(ValueError,'Lapisan awan'):
                r.collect('aifs',T)

    def test_rain_before_aggregation(self):
        with patch.object(r, 'NY', 1), patch.object(r, 'NX', 1):
            for bad in (-1., np.nan, np.inf, 1501.):
                with self.assertRaisesRegex(ValueError, 'precipitation'):
                    r.hourly_rain(np.array([2., bad, 2.])[:, None, None], 1)
            a = np.array([1., -.1, 2., 0., 2., 4.])[:, None, None]
            np.testing.assert_array_equal(r.hourly_rain(a, 2).ravel(), [3., 6.])

    def test_reject_overflow(self):
        with self.assertRaisesRegex(ValueError, 'int16'):
            r.encode_field('temperature_2m', np.array([4000.]), {'scale': 10}, {})

    def test_physical_ranges_after_decode(self):
        from . import verify as checks
        with patch.object(checks, 'NY', 1), patch.object(checks, 'NX', 2):
            def test(field, values, masked=0):
                model = dict(missing=-32768, quality={field: dict(masked=masked)})
                checks.verify_values(np.array(values, dtype='<i2').tobytes(), model, 1, [field])
            test('relative_humidity_2m', [0, 1000])
            test('convective_inhibition', [-20, 30])
            test('cape', [-32768, 45], 1)
            for field, values in [('relative_humidity_2m', [1001, 0]), ('cloud_cover', [-1, 0]),
                                  ('precipitation', [-1, 5]), ('wind_u_component_10m', [-32768, 5]),
                                  ('pressure_msl', [5000, 10100]), ('cape', [-32768, 45]),
                                  ('shortwave_radiation', [-10, 60])]:
                with self.subTest(field=field), self.assertRaises(ValueError):
                    test(field, values)
