"""Smoke browser on the actual verified site built by Actions, not a fixture."""
import json
import os
from pathlib import Path
import unittest
from playwright.sync_api import sync_playwright

SITE=Path(os.getenv('SITE_PATH','_site')).resolve()
BASE='https://snapshot-uji.invalid/'

@unittest.skipUnless((SITE/'global-data/index.json').is_file(),'Build aktual belum ada')
class TestSnapshot(unittest.TestCase):
    def test_actual_snapshot(self):
        meta=json.loads((SITE/'global-data/index.json').read_text())
        with sync_playwright() as pw:
            browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--disable-gpu','--disable-dev-shm-usage'])
            page=browser.new_page(viewport={'width':1280,'height':800},reduced_motion='reduce')
            page.set_default_timeout(45000)
            errors=[]
            page.on('pageerror',lambda e:errors.append(str(e)))
            def route(r):
                url=r.request.url.split('?')[0]
                if url.startswith(BASE):
                    path=(SITE/(url[len(BASE):] or 'index.html')).resolve()
                    if path.is_file() and path.is_relative_to(SITE):return r.fulfill(path=path)
                return r.abort()
            page.route('**/*',route)
            page.add_init_script(f'Date.now=()=>{meta["built"]}*1000')
            page.goto(BASE)
            self.assertEqual(page.locator('#model option').all_text_contents(),['GFS','ECMWF IFS','ECMWF AIFS'])
            page.wait_for_function("grid?.key==='gfs' && grid.shape.res===.13 && lastMap")
            self.assertEqual(page.evaluate('times.length'),56)
            self.assertTrue(page.evaluate('selected.empty && !rows[step]'))
            page.click('#world-view')
            page.wait_for_function("grid?.key==='world' && lastMap")
            self.assertEqual(page.input_value('#model'),'gfs')
            self.assertEqual(page.evaluate('grid.overviews.size'),1)
            self.assertEqual(page.evaluate('times.length'),56)
            self.assertFalse(page.locator('#layers [data-index="7"]').is_disabled())
            page.evaluate("z=6;lon=-90;lat=35;pickPoint(xpos(-90),ypos(35));paint()")
            page.wait_for_function('rows[step]?.resolution===.25')
            page.evaluate("z=10;lon=110;lat=-3;pickPoint(xpos(110),ypos(-3));paint()")
            page.wait_for_function('rows[step]?.resolution===.13')
            page.evaluate('focusMap(true)')
            page.wait_for_function('rows[step]?.resolution===1')
            # Uji transisi pengguna pada snapshot aktual, dengan skala cukup untuk
            # seluruh viewport dan frame yang berada dalam kedua periode.
            page.evaluate("z=18;lon=117;lat=-3;pickPoint(xpos(117),ypos(-3));go(nearest(Date.now()+3*H));paint()")
            at=page.evaluate('times[step]')
            page.click('#plus')
            page.wait_for_function("model==='gfs' && grid?.key==='gfs' && lastMap")
            self.assertEqual(page.input_value('#model'),'gfs')
            self.assertEqual(page.evaluate('times[step]'),at)
            self.assertAlmostEqual(page.evaluate('selected.lon'),117,places=3)
            self.assertAlmostEqual(page.evaluate('selected.lat'),-3,places=3)
            self.assertIn(page.evaluate('zone()'),('WIB','WITA','WIT'))
            self.assertGreater(page.evaluate('z'),1)
            page.click('#world-view')
            page.wait_for_function("grid?.key==='world' && lastMap")
            self.assertEqual(page.input_value('#model'),'gfs')
            page.click('#national')
            page.wait_for_function("grid?.key==='gfs' && lastMap")
            self.assertEqual(page.evaluate('grid.shape.res'),.13)
            self.assertEqual(errors,[],errors)
            browser.close()
