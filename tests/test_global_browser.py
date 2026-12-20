"""Opsional: integrasi mode dunia di Chromium, data meteorologi sintetis."""
import gzip
import hashlib
import json
import os
from pathlib import Path
import unittest
import numpy as np
from playwright.sync_api import sync_playwright
from backend import global_grid as g, gfs_open as om, rolling as rolling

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
        cycle=NOW//21600*21600
        end=max(times[-1],int(rolling.window(NOW,3)[-1]))+g.STEP
        a=np.empty((10,8,g.OY,g.OX),dtype='<i2')
        for j,v in enumerate([20,1,70,3,4,60,1010,100,1500,80]):
            a[j]=v*rolling.FIELD_SPECS[g.FIELDS[j]]['scale']
        a[0,:,0:90,:]=-100
        cls.blob=gzip.compress(a.tobytes(),compresslevel=1)
        digest=hashlib.sha256(cls.blob).hexdigest()
        cls.meta=dict(version=3,source=om.SOURCE,method=om.METHOD,domains=om.DOMAINS_BY_FIELD,
                      bounds=g.BOUNDS,width=g.OX,height=g.OY,built=NOW,run=cycle,cycleEnd=end,
                      first=times[0],count=56,step=3,fields=g.FIELDS,missing=-32768,
                      resolution=.25,tileSize=15,tileCells=61,overviewMethod='sample-exact-node')
        tile=np.empty((10,8,61,61),dtype='<i2')
        for j,v in enumerate([23,2,75,3,4,60,1010,100,1800,90]):tile[j]=v*rolling.FIELD_SPECS[g.FIELDS[j]]['scale']
        cls.tile=gzip.compress(tile.tobytes(),compresslevel=1)
        h=hashlib.sha256(cls.tile).hexdigest()
        cls.meta['days']=[dict(first=times[8*i],hashes=[h]*288,overview=digest,cycles=g.cycle_list(times[8*i],cycle)) for i in range(7)]
        models={}
        for key,step in rolling.STEPS.items():
            tt=rolling.window(NOW,step)
            meta=dict(first=int(tt[0]),count=len(tt),step=step,run=cycle,cycleEnd=end,
                      fields=rolling.model_fields(key),missing=-32768,sha256='a'*64,file=key+'-'+'a'*16+'.bin')
            if key=='gfs':
                shape=(10,len(tt),g.RNY,g.RNX)
                arr=np.empty(shape,dtype='<i2')
                for j,v in enumerate([27,3,75,3,4,60,1010,100,2000,100]):arr[j]=v*rolling.FIELD_SPECS[g.FIELDS[j]]['scale']
                cls.reg=gzip.compress(arr.tobytes(),compresslevel=1)
                digest2=hashlib.sha256(cls.reg).hexdigest()
                meta.update(om.REGIONAL_GRID,source=om.SOURCE,method=om.METHOD,domains=om.DOMAINS_BY_FIELD,
                            cycles=[om.cycle_for(t,cycle) for t in tt],sha256=digest2,file='gfs-'+digest2[:16]+'.bin')
            models[key]=meta
        cls.regmeta=dict(version=4,built=NOW,bounds=[90,-16,146,12],width=225,height=113,models=models)

    @classmethod
    def tearDownClass(cls):
        cls.browser.close();cls.pw.stop()

    def page(self,width=1280,height=800,available=True,tiles_available=True):
        p=self.browser.new_page(timezone_id='UTC',viewport={'width':width,'height':height},reduced_motion='reduce')
        self.addCleanup(p.close)
        p.set_default_timeout(12000)
        errors=[]
        p.on('pageerror',lambda e:errors.append(e.stack or str(e)))
        self.addCleanup(lambda:self.assertFalse(errors,errors))
        def route(r):
            url=r.request.url.split('?')[0]
            if url==BASE+'global-data/index.json' and available:
                return r.fulfill(status=200,body=json.dumps(self.meta),content_type='application/json')
            if url.startswith(BASE+'global-data/overview/') and available:
                return r.fulfill(status=200,body=self.blob,content_type='application/octet-stream')
            if url.startswith(BASE+'global-data/tiles/') and available:
                return r.fulfill(status=200,body=self.tile,content_type='application/octet-stream') if tiles_available else r.fulfill(status=404,body='missing')
            if url==BASE+'rolling-data/index.json' and available:
                return r.fulfill(status=200,body=json.dumps(self.regmeta),content_type='application/json')
            if url==BASE+'rolling-data/'+self.regmeta['models']['gfs']['file'] and available:
                return r.fulfill(status=200,body=self.reg,content_type='application/octet-stream')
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
        self.assertEqual(p.input_value('#model'),'gfs')
        self.assertEqual(p.evaluate('model'),'world')
        self.assertIn('UTC',p.inner_text('#map-time'))
        self.assertEqual(p.input_value('#time'),p.evaluate('String(step)'))
        self.assertFalse(p.locator('#layers [data-index="7"]').is_disabled())
        self.assertFalse(p.locator('#layers [data-index="8"]').is_disabled())
        self.assertEqual(p.evaluate("fromGrid({lat:40,lon:-100},times[step])[0]"),20)
        self.assertEqual(p.evaluate("fromGrid({lat:-40,lon:100},times[step])[0]"),-10)
        self.assertEqual(p.evaluate("fromGrid({lat:0,lon:-100},times[step])[3]"),18)
        p.evaluate("pickPoint(xpos(-90),ypos(35))")
        self.assertIn('Titik global',p.inner_text('#summary'))
        # Zoom jauh tidak meminta tile; setelah zoom, tile harian dimuat dan nilai berubah.
        self.assertEqual(p.evaluate('weatherCache.size'),0)
        self.assertEqual(p.evaluate('grid.overviews.size'),1)
        p.evaluate('z=6;lon=-90;lat=35;paint()')
        p.wait_for_function("weatherTileAt(selected,times[step]) && rows[step]?.resolution===.25")
        self.assertEqual(p.evaluate('rows[step][0]'),23)
        self.assertIn('0,25°',p.inner_text('#source'))
        p.wait_for_function("times.every(t=>weatherTileAt(selected,t))")
        p.evaluate("z=10;lon=110;lat=-3;pickPoint(xpos(110),ypos(-3));paint()")
        p.wait_for_function("autoRegional && rows[step]?.resolution===.13")
        self.assertEqual(p.evaluate('rows[step][0]'),27)
        self.assertEqual(p.evaluate('rows[step][9]'),2000)
        self.assertIn('0,13°',p.inner_text('#source'))
        p.evaluate('focusMap(true)')
        p.wait_for_function("rows[step]?.resolution===1")
        p.click('#extra')
        self.assertIn('Meteogram',p.inner_text('#tabs'))
        p.click('#close')
        p.click('#national')
        self.assertEqual(p.input_value('#model'),'gfs')
        self.assertIn(p.evaluate('zone()'),('WIB','WITA','WIT'))
        p.wait_for_function("grid?.key==='gfs' && grid.shape.res===.13")
        self.assertEqual(p.evaluate('rows[step][0]'),27)

    def test_zoom_switches_modes_without_reset(self):
        # Uji tombol + dan - sebenarnya, bukan hanya mengubah variabel zoom.
        p=self.page()
        p.wait_for_function("grid?.key==='gfs'")
        p.click('#world-view')
        p.wait_for_function("grid?.key==='world' && lastMap")
        p.evaluate("z=6;lon=117;lat=-3;pickPoint(xpos(117),ypos(-3));go(nearest(Date.now()+6*H));paint()")
        t=p.evaluate("times[step]")
        p.click('#plus')
        p.wait_for_function("autoRegional && rows[step]?.resolution===.13")
        self.assertEqual(p.input_value('#model'),'gfs')
        self.assertEqual(p.evaluate('model'),'world')
        self.assertEqual(p.locator('#model option:checked').inner_text(),'GFS')
        self.assertIn('0,13° Indonesia',p.inner_text('#status'))
        # Perbesar lagi sampai viewport seluruhnya di dalam domain.
        for _ in range(5):
            if p.evaluate('model')=='gfs':break
            p.click('#plus')
        p.wait_for_function("model==='gfs' && grid?.shape.res===.13 && lastMap")
        self.assertEqual(p.input_value('#model'),'gfs')
        self.assertIn(p.evaluate('zone()'),('WIB','WITA','WIT'))
        self.assertEqual(p.evaluate('times[step]'),t)
        self.assertAlmostEqual(p.evaluate('selected.lon'),117,places=3)
        self.assertAlmostEqual(p.evaluate('selected.lat'),-3,places=3)
        self.assertAlmostEqual(p.evaluate('lon'),117,places=2)
        self.assertAlmostEqual(p.evaluate('lat'),-3,places=2)
        self.assertGreater(p.evaluate('z'),1)
        self.assertEqual(p.evaluate('rows[step][0]'),27)
        for _ in range(15):
            if p.evaluate('model')=='world':break
            exit_lon=p.evaluate('lon')
            p.click('#minus')
        p.wait_for_function("model==='world' && grid?.key==='world' && lastMap")
        self.assertGreater(p.evaluate('z'),1)
        self.assertAlmostEqual(p.evaluate('lon'),exit_lon,places=1)
        self.assertEqual(p.evaluate('times[step]'),t)
        self.assertIn('UTC',p.inner_text('#map-time'))
        self.assertEqual(p.input_value('#model'),'gfs')
        self.assertEqual(p.evaluate('model'),'world')

    def test_zoom_outside_regional_stays_world(self):
        p=self.page()
        p.click('#world-view')
        p.wait_for_function("grid?.key==='world'")
        p.evaluate("z=10;lon=-90;lat=35;pickPoint(xpos(-90),ypos(35));paint()")
        p.click('#plus')
        p.wait_for_function("rows[step]?.resolution===.25")
        self.assertEqual(p.input_value('#model'),'gfs')
        self.assertEqual(p.evaluate('model'),'world')
        self.assertIsNone(p.evaluate('autoRegional'))
        self.assertNotIn('0,13° Indonesia',p.inner_text('#status'))

    def test_one_gfs_model_and_ecmwf_controls(self):
        p=self.page()
        self.assertEqual(p.locator('#model option').all_text_contents(),['GFS','ECMWF IFS','ECMWF AIFS'])
        self.assertEqual(p.input_value('#model'),'gfs')
        # Pada skala regional minimum ECMWF, zoom keluar tidak mengubah model.
        p.select_option('#model','ifs')
        self.assertEqual(p.evaluate('model'),'ifs')
        p.evaluate('z=1;paint();zoom(.8)')
        self.assertEqual(p.input_value('#model'),'ifs')
        self.assertTrue(p.locator('#minus').is_disabled())
        # Globe secara eksplisit memilih dunia GFS. ID harus tetap GFS,
        # bukan kembali ke model ECMWF yang dipakai sebelumnya.
        p.click('#world-view')
        p.wait_for_function("model==='world'&&grid?.key==='world'")
        self.assertEqual(p.input_value('#model'),'gfs')
        p.click('#national')
        p.wait_for_function("model==='gfs'&&grid?.key==='gfs'")
        self.assertEqual(p.input_value('#model'),'gfs')
        p.click('#world-view')
        p.wait_for_function("model==='world'&&grid?.key==='world'")
        p.select_option('#model','aifs')
        self.assertEqual(p.evaluate('model'),'aifs')
        self.assertEqual(p.input_value('#model'),'aifs')
        self.assertEqual(p.get_attribute('#world-view','aria-pressed'),'false')
        p.select_option('#model','gfs')
        p.wait_for_function("model==='gfs'&&grid?.key==='gfs'")
        self.assertEqual(p.input_value('#model'),'gfs')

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
