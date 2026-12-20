"""Sampel 1 jam, akumulasi 3 dan 6 jam serta validitas per sel."""
import unittest

import numpy as np

from backend import ecmwf_spatial as e, gfs_open as g


class RainTests(unittest.TestCase):
    def test_source_timestep(self):
        def plan(domain, lead):
            return [(t//g.H, step) for t, step in e.source_times(domain, 0, lead*g.H, {})]

        self.assertEqual(plan("ecmwf_ifs", 90), [(88, 1), (89, 1), (90, 1)])
        self.assertEqual(plan("ecmwf_ifs", 93), [(93, 3)])
        self.assertEqual(plan(e.IFS, 3), [(3, 3)])
        self.assertEqual(plan(e.AIFS, 6), [(6, 6)])
        for domain, lead in [(e.IFS, 0), (e.IFS, 2), (e.AIFS, 3), ("ecmwf_ifs", 147)]:
            with self.assertRaises(ValueError):
                plan(domain, lead)
        for lead in [1, 4, 123]:
            with self.assertRaises(ValueError):
                g.frame(lead*g.H, 0, None)

    def test_hourly(self):
        a = np.array([.1, .2])
        b = np.array([.3, np.nan])
        result = g.aggregate("precipitation", [a, a, b])
        self.assertAlmostEqual(result[0], .5)
        self.assertTrue(np.isnan(result[1]))
        with self.assertRaises(ValueError):
            e.quant_field("precipitation", result)
        for bad in [[a], [a, b], [a, a, np.ones(1)], [a, b, np.array([-9, np.nan])]]:
            with self.assertRaises(ValueError):
                g.aggregate("precipitation", bad)
