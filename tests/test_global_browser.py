"""Opsional: integrasi mode dunia di Chromium, data meteorologi sintetis."""
import gzip
import hashlib
import json
import os
from pathlib import Path
import unittest
import numpy as np
from playwright.sync_api import sync_playwright
from backend import global_grid as g

ROOT=Path(__file__).resolve().parents[1]/'frontend'
BASE='https://global-uji.invalid/'
NOW=1797703500

class TestWorld(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pw=sync_playwright().start()
        cls.browser=cls.pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),
                    args=['--disable-gpu','--disable-dev-shm-usage'])
        times=g.window(NOW)
        a=np.empty((8,28,g.OY,g.OX),dtype='<i2')
        for j,v in enumerate([20,1,70,3,4,60,1010,100]):
            a[j]=v*10
        a[0,:,0:90,:]=-100
        cls.blob=gzip.compress(a.tobytes(),compresslevel=1)
        digest=hashlib.sha256(cls.blob).hexdigest()
        cls.meta=dict(version=2,source='NOAA GFS',bounds=g.BOUNDS,width=g.OX,height=g.OY,
                      built=NOW,run=(NOW-g.STEP)//g.STEP*g.STEP,cycleEnd=times[-1]+g.STEP,
                      first=times[0],count=28,step=6,fields=list(g.FIELDS),missing=-32768,
                      file='world-'+digest[:16]+'.bin',sha256=digest,
                      resolution=.25,tileSize=15,tileCells=61,overviewMethod='sample-exact-node')
        tile=np.empty((8,4,61,61),dtype='<i2')
        for j,v in enumerate([23,2,75,3,4,60,1010,100]): tile[j]=v*10
        cls.tile=gzip.compress(tile.tobytes(),compresslevel=1)
        h=hashlib.sha256(cls.tile).hexdigest()
        cls.meta['days']=[dict(first=times[4*i],hashes=[h]*288) for i in range(7)]

    @classmethod
    def tearDownClass(cls):
        cls.browser.close();cls.pw.stop()

    def page(self,width=1280,height=800,available=True,tiles_available=True):
        p=self.browser.new_page(viewport={'width':width,'height':height},reduced_motion='reduce')
        self.addCleanup(p.close)
        p.set_default_timeout(12000)
        errors=[]
        p.on('pageerror',lambda e:errors.append(e.stack or str(e)))
        self.addCleanup(lambda:self.assertFalse(errors,errors))
        def route(r):
            url=r.request.url.split('?')[0]
            if url==BASE+'global-data/index.json' and available:
                return r.fulfill(status=200,body=json.dumps(self.meta),content_type='application/json')
            if url==BASE+'global-data/'+self.meta['file'] and available:
                return r.fulfill(status=200,body=self.blob,content_type='application/octet-stream')
            if url.startswith(BASE+'global-data/tiles/') and available:
                return r.fulfill(status=200,body=self.tile,content_type='application/octet-stream') if tiles_available else r.fulfill(status=404,body='missing')
            if url.startswith(BASE):
                path=ROOT/(url[len(BASE):] or 'index.html')
                if path.is_file() and path.resolve().is_relative_to(ROOT):
                    return r.fulfill(path=path)
            return r.abort()
        p.route('**/*',route);p.add_init_script(f'Date.now=()=>{NOW}*1000')
        p.goto(BASE)
        return p

    def test_global_grid_and_return(self):
        p=self.page()
        p.click('#world-view')
        p.wait_for_function("grid?.key==='world' && worldIslands.length>150")
        self.assertEqual(p.input_value('#model'),'world')
        self.assertIn('UTC',p.inner_text('#when'))
        self.assertEqual(p.input_value('#time'),p.evaluate('String(step)'))
        self.assertTrue(p.locator('#layers [data-index="7"]').is_disabled())
        self.assertTrue(p.locator('#layers [data-index="8"]').is_disabled())
        self.assertEqual(p.evaluate("fromGrid({lat:40,lon:-100},times[step])[0]"),20)
        self.assertEqual(p.evaluate("fromGrid({lat:-40,lon:100},times[step])[0]"),-10)
        self.assertEqual(p.evaluate("fromGrid({lat:0,lon:-100},times[step])[3]"),18)
        p.evaluate("pickPoint(xpos(-90),ypos(35))")
        self.assertIn('Titik global',p.inner_text('#summary'))
        # Zoom jauh tidak meminta tile; setelah zoom, tile harian dimuat dan nilai berubah.
        self.assertEqual(p.evaluate('weatherCache.size'),0)
        p.evaluate('z=6;lon=-90;lat=35;paint()')
        p.wait_for_function("weatherTileAt(selected,times[step]) && rows[step]?.resolution===.25")
        self.assertEqual(p.evaluate('rows[step][0]'),23)
        self.assertIn('0,25°',p.inner_text('#source'))
        p.wait_for_function("times.every(t=>weatherTileAt(selected,t))")
        p.evaluate('focusMap(true)')
        p.wait_for_function("rows[step]?.resolution===1")
        p.click('#extra')
        self.assertIn('Meteogram',p.inner_text('#tabs'))
        p.click('#close')
        p.click('#national')
        self.assertEqual(p.input_value('#model'),'gfs')
        self.assertIn('WIB',p.inner_text('#when'))

    def test_tile_failure_keeps_overview(self):
        p=self.page(available=True,tiles_available=False)
        p.click('#world-view')
        p.wait_for_function("grid?.key==='world'")
        p.evaluate("pickPoint(xpos(-90),ypos(35));z=6;lon=-90;lat=35;paint()")
        p.wait_for_function("weatherFailed.size>0")
        self.assertEqual(p.evaluate('rows[step]?.resolution'),1)
        self.assertEqual(p.evaluate('rows[step][0]'),20)
        self.assertIn('1°',p.inner_text('#source'))
        self.assertTrue(p.evaluate('lastMap'))
        p.click('#national')
        self.assertEqual(p.input_value('#model'),'gfs')

    def test_mobile_missing(self):
        p=self.page(390,844,False)
        p.click('#world-view')
        p.wait_for_function("worldIslands.length>150")
        self.assertIn('grid belum tersedia',p.inner_text('#status'))
        self.assertEqual(p.get_attribute('#world-view','aria-pressed'),'true')
        self.assertTrue(p.is_visible('#national'))
        p.click('#national')
        self.assertEqual(p.input_value('#model'),'gfs')
