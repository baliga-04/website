"""Verify source alignment, overlaps, short edge tiles and the fallback grid."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import hashlib
import json
import tempfile
import unittest
from unittest.mock import patch

import numpy as np

from backend import adaptive, gfs_open as g, multimodel as build


class GfsTiles(unittest.TestCase):
    def test_async_publication_uses_one_complete_archive(self):
        ref=21000*86400
        def source(t):
            return dict(reference_time=g.iso(t),completed=True,variables=g.F,
                        valid_times=[g.iso(t+i*g.H) for i in (1,2,3)])
        archives={d:source(ref) for d in (g.D13,g.D25)}
        def read(domain,cycle=None):
            if cycle is None:return source(ref+(6*g.H if domain==g.D13 else 0))
            self.assertEqual(cycle,ref)
            return archives[domain]
        with patch.object(g,'cycle_meta',read),patch.object(g.time,'sleep'):
            args=(ref+11*g.H,[ref+3*g.H])
            self.assertEqual(g.choose_cycle(*args),ref)
            archives[g.D13]['valid_times'].pop(0)
            with self.assertRaisesRegex(ValueError,'Cakupan'):g.choose_cycle(*args)
            archives[g.D13]=source(ref+6*g.H)
            with self.assertRaisesRegex(ValueError,'Arsip'):g.choose_cycle(*args)
            archives[g.D13]=source(ref)
            archives[g.D25]['completed']=False
            with self.assertRaises(RuntimeError):g.choose_cycle(*args)

    def test_sampling(self):
        self.assertEqual(g.FINE_BOUNDS, (60, -45, 158, 30))
        self.assertEqual((len(g.FINE_LAT), len(g.FINE_LON)), (579, 756))
        np.testing.assert_array_equal(g.FINE_LON[g.X0:g.X0+432], g.RLON)
        np.testing.assert_array_equal(g.FINE_LAT[g.Y0:g.Y0+217], g.RLAT)
        for domain in (g.D13, g.D25):
            gy, gx, fy, fx = g.FINE_IDX[domain]
            np.testing.assert_array_equal(fy[g.Y0:g.Y0+217], g.IDX[domain][2])
            np.testing.assert_array_equal(fx[g.X0:g.X0+432], g.IDX[domain][3])
            world, fine, count = g.FINE_SHARED
            self.assertEqual(count, 690)
            np.testing.assert_array_equal(gy[world[0]], fy[fine[0]])
            np.testing.assert_array_equal(gx[world[1]], fx[fine[1]])

    def test_all_seams_and_last_tile(self):
        f = build.fine_catalog()
        self.assertEqual((f['west'], f['south'], f['cells']), (59.97, -45.12, 64))
        y, x = np.indices((f['ny'], f['nx']))
        a = np.stack([(x + y*19 + i*100).astype('<i2') for i in range(10)])
        preview = build.indonesia_preview(a)
        self.assertEqual(preview.shape, (10, 55, 109))
        np.testing.assert_array_equal(preview[:, :, :108], a[:, 224:441:4, 231:663:4])
        visits = np.zeros(a.shape[1:], dtype='u1')
        with tempfile.TemporaryDirectory() as tmp, ThreadPoolExecutor(3) as pool:
            root = Path(tmp)
            meta = build.save_fine_day(root, 2, [10800], a[:, None], pool)
            self.assertEqual(len(meta['hashes']), 120)
            for i, digest in enumerate(meta['hashes']):
                row, col = divmod(i, 12)
                blob = (root/f'fine/2/{row:02}-{col:02}-{digest[:16]}.bin').read_bytes()
                self.assertEqual(hashlib.sha256(blob).hexdigest(), digest)
                y, x = row*64, col*64
                expected = a[:, None, y:y+65, x:x+65]
                decoded = adaptive.decode(blob, expected.shape, build.MODE)
                np.testing.assert_array_equal(decoded, expected)
                visits[y:y+65, x:x+65] += 1
        self.assertEqual(decoded.shape, (10, 1, 3, 52))
        self.assertTrue(np.all(visits >= 1))
        self.assertTrue(np.all(visits[64::64, 64::64] == 4))


class IfsTiles(unittest.TestCase):
    def test_regional_preview_and_tile_seams(self):
        f = build.fine_catalog('ifs')
        self.assertEqual(f['bounds'], [90, -16, 146, 12])
        self.assertEqual((f['west'], f['south'], f['res'], f['cells']), (90, -16, .1, 112))
        y, x = np.indices((281, 561))
        a = np.stack([(x + y*19 + i*100).astype('<i2') for i in range(10)])
        a[-1] *= -1  # Signed regional CIN is not part of the global IFS grid.
        data = np.stack([a, a+1], axis=1)
        preview = build.ifs_preview(data)
        self.assertEqual(preview.shape, (10, 2, 57, 113))
        np.testing.assert_array_equal(preview, data[:, :, ::5, ::5])
        self.assertFalse(np.shares_memory(preview, data))
        visits = np.zeros((281, 561), dtype='u1')
        with tempfile.TemporaryDirectory() as tmp, ThreadPoolExecutor(3) as pool:
            root = Path(tmp)
            day = build.save_fine_day(root, 0, [64800, 75600], data, pool, model='ifs')
            self.assertEqual((day['first'], day['count'], len(day['hashes'])), (64800, 2, 15))
            for i, digest in enumerate(day['hashes']):
                row, col = divmod(i, 5)
                blob = (root/f'fine/0/{row:02}-{col:02}-{digest[:16]}.bin').read_bytes()
                self.assertEqual(hashlib.sha256(blob).hexdigest(), digest)
                y, x = row*112, col*112
                expected = data[:, :, y:y+113, x:x+113]
                decoded = adaptive.decode(blob, expected.shape, build.MODE)
                np.testing.assert_array_equal(decoded, expected)
                visits[y:y+113, x:x+113] += 1
        self.assertEqual(decoded.shape, (10, 2, 57, 113))
        self.assertTrue(np.all(visits >= 1))
        self.assertTrue(np.all(visits[112::112, 112:-1:112] == 4))

    def test_ifs_only_local_dates_in_fine_catalog(self):
        # Global starts on the previous UTC day. The two local frames straddle
        # another midnight and use two fine directories, numbered from zero.
        e = build.e
        def window(now, step, regional=False):
            return [162000, 172800] if regional else list(range(75600, 162000, 10800))
        def source(domain):
            fields = e.CORE + (e.OPTIONAL if domain == 'ecmwf_ifs' else [])
            return dict(domain=domain, reference=172800, variables=fields, valid_times=[172800])
        def frame(meta, ref, t, regional, plan):
            shape = e.REGION_SHAPE if regional else e.GLOBAL_SHAPE
            return (np.broadcast_to(np.int16(t//10800), (len(plan), *shape)),)
        def save(root, name, data):
            if name.startswith('fine/'):
                self.assertEqual(data.shape[:2], (10, 1))
                self.assertEqual(data[9, 0, 0, 0], 15+int(name.split('/')[1]))
            return 'a'*64
        with tempfile.TemporaryDirectory() as tmp, ThreadPoolExecutor(2) as pool, \
             patch.object(build, 'SITE', Path(tmp)), patch.object(build, 'save', save), \
             patch.multiple(e, window=window, get_meta=source, frame=frame):
            path = Path(tmp)/'global-data/ifs/index.json'
            path.parent.mkdir(parents=True)
            reg = build.build('ifs', 172800, pool, None)
            world = json.loads(path.read_text())
            packed = (Path(tmp)/'rolling-data'/reg['file']).read_bytes()
        edge = reg['edge']
        self.assertEqual(edge['fields'], world['fields'])
        self.assertNotIn('edge', world)
        self.assertNotIn('convective_inhibition', edge['fields'])
        preview = adaptive.decode(packed[:edge['offset']], (10, 2, 57, 113), build.MODE)
        outside = adaptive.decode(packed[edge['offset']:], (8, 2, 66, 69), build.MODE)
        np.testing.assert_array_equal(preview[9, :, 0, 0], [15, 16])
        np.testing.assert_array_equal(outside[0, :, 0, 0], [15, 16])
        self.assertNotIn('fine', world)
        self.assertNotIn('convective_inhibition', world['fields'])
        self.assertEqual(reg['fields'], e.CORE+e.OPTIONAL)
        self.assertEqual(reg['resolution'], .5)
        self.assertEqual([(d['first'], d['count']) for d in reg['fine']['days']],
                         [(162000, 1), (172800, 1)])


class RegionalEdges(unittest.TestCase):
    def test_world_nodes_and_bounds(self):
        y, x = np.indices((721, 1441))
        overview = np.stack([x, y])[:, ::4, ::4]
        crop = build.edge_preview(overview)
        self.assertEqual(crop.shape, (2, 66, 69))
        self.assertTrue(np.shares_memory(crop, overview))
        np.testing.assert_array_equal(crop[0, 0, :], np.arange(896, 1441, 8))
        np.testing.assert_array_equal(crop[1, :, 0], np.arange(100, 621, 8))
        with self.assertRaises(ValueError):
            build.edge_preview(overview[:, :, :-1])

    def test_both_streams_are_verified_and_hashed_together(self):
        rng = np.random.default_rng(5)
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            for model, ny, nx, count in [('gfs', 55, 109, 10), ('ifs', 57, 113, 9), ('aifs', 113, 225, 8)]:
                with self.subTest(model=model):
                    fields = list(g.F[:count])
                    regional = list(g.F) if model=='ifs' else fields
                    reg = dict(model=model, count=2, fields=regional)
                    values = rng.integers(-400, 400, (len(regional), 2, ny, nx), dtype='<i2')
                    data = rng.integers(-400, 400, (count, 2, 66, 69), dtype='<i2')
                    build.save_regional(root, reg, values, data, fields)
                    edge = reg['edge']
                    self.assertEqual((edge['west'], edge['south'], edge['res']), (44, -65, 2))
                    self.assertEqual((edge['nx'], edge['ny'], edge['fields']), (69, 66, fields))
                    packed = (root/reg['file']).read_bytes()
                    self.assertEqual(hashlib.sha256(packed).hexdigest(), reg['sha256'])
                    self.assertEqual(reg['file'], model+'-'+reg['sha256'][:16]+'.bin')
                    a = adaptive.decode(packed[:edge['offset']], values.shape, build.MODE)
                    b = adaptive.decode(packed[edge['offset']:], data.shape, build.MODE)
                    np.testing.assert_array_equal(a, values)
                    np.testing.assert_array_equal(b, data)
                    with self.assertRaises(ValueError):
                        build.save_regional(root, reg, values, data[:, :1], fields)
