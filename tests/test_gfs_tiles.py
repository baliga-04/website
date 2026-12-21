"""Verify source alignment, overlaps, short edge tiles and the fallback grid."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import hashlib
import tempfile
import unittest

import numpy as np

from backend import adaptive, gfs_open as g, multimodel as build


class GfsTiles(unittest.TestCase):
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
