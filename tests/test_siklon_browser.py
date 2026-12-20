"""UI smoke test, synthetic data only; optional Playwright."""
import json
import os
import unittest
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]/'frontend'
URL='https://uji.invalid/'
NOW=1797732000
FEED='https://raw.githubusercontent.com/baliga-04/website/data-siklon/siklon.json'
def fixture(status='ok'):
    b=dict(status='ok',issued=NOW-3600,expires=NOW+3600,transport='JTWC',url='https://www.metoc.navy.mil/jtwc/products/abioweb.txt')
    a=dict(b,basin='indian')
    c=dict(b,basin='pacific')
    s=dict(a,id='90S',name='Invest 90S',kind='invest',lat=-6,lon=113,analysis=NOW-7200,
           wind_min=20,wind_max=25,pressure=1005,potential='MEDIUM')
    t=dict(s,id='04S',name='UJI',kind='cyclone',lat=-20,lon=131,category='TROPICAL STORM',potential=None)
    if status=='partial': c=dict(basin='pacific',status='unavailable')
    return dict(version=1,checked=NOW,status=status,basins=[a,c],systems=[s,t])

class TestUI(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pw=sync_playwright().start()
        cls.browser=cls.pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
    @classmethod
    def tearDownClass(cls):
        cls.browser.close(); cls.pw.stop()
    def page(self,d,viewport=None,timezone_id=None):
        p=self.browser.new_page(timezone_id=timezone_id or 'UTC',viewport=viewport or {'width':1280,'height':800},reduced_motion='reduce')
        self.addCleanup(p.close)
        p.set_default_timeout(8000)
        errors=[]
        p.on('pageerror',lambda e:errors.append(str(e)))
        self.addCleanup(lambda:self.assertFalse(errors,errors))
        def route(r):
            u=r.request.url.split('?')[0]
            if u==FEED:
                return r.fulfill(status=200,body=json.dumps(d),content_type='application/json',headers={'Access-Control-Allow-Origin':'*'})
            if u.startswith(URL):
                path=ROOT/(u[len(URL):] or 'index.html')
                if path.is_file() and path.resolve().is_relative_to(ROOT): return r.fulfill(path=path)
            r.abort()
        p.route('**/*',route)
        p.add_init_script(f'Date.now=()=>{NOW}*1000')
        if timezone_id: p.add_init_script('globalThis.multiWeather=true')
        p.goto(URL)
        p.wait_for_function("document.querySelector('#cyclone-list b').innerText!=='…'")
        return p

    def test_device_clock(self):
        for tz,label,wall,gfs,aifs in [
            ('Asia/Jakarta','WIB','15.41','16.00','13.00'),
            ('Asia/Makassar','WITA','16.41','17.00','14.00'),
            ('Asia/Jayapura','WIT','17.41','18.00','15.00'),
            ('UTC','UTC','08.41','09.00','06.00')]:
            with self.subTest(tz=tz):
                p=self.page(fixture(),timezone_id=tz)
                p.evaluate("Date.now=()=>Date.parse('2026-12-20T08:41Z');updateClock();update()")
                self.assertIn(wall+' '+label,p.inner_text('#live-time'))
                p.click('#world-view')
                for model,stamp in [('gfs',gfs),('aifs',aifs),('ifs',gfs)]:
                    p.select_option('#model',model)
                    self.assertIn(stamp+' '+label,p.inner_text('#map-time'))
                    self.assertIn(label,p.inner_text('#keys'))
                    self.assertEqual(p.evaluate('utcDaySamples().length'),7 if tz=='UTC' else 8)
                if label=='WIB':
                    p.evaluate("Date.now=()=>Date.parse('2026-12-20T09:15Z')")
                    p.select_option('#model','aifs')
                    self.assertIn('19.00 WIB',p.inner_text('#map-time'))
                    p.evaluate('go(0)')
                    before=p.inner_text('#map-time')
                    p.wait_for_function("document.querySelector('#live-time').textContent.includes('16.15')")
                    self.assertEqual(p.inner_text('#map-time'),before)
                    p.click('#now')
                    self.assertIn('19.00 WIB',p.inner_text('#map-time'))
                for width in (320,390,768,1280):
                    p.set_viewport_size({'width':width,'height':800})
                    self.assertTrue(p.evaluate("""() => {
                        const b=id=>document.getElementById(id).getBoundingClientRect()
                        return b('map-time').right<=b('now').left &&
                          (innerWidth>650 || b('map-time').bottom<=b('time').top+12) &&
                          document.querySelector('#map-time').scrollWidth<=b('when').width+1
                    }"""),width)
                p.close()

    def test_toggle_points_detail_timeline(self):
        p=self.page(fixture())
        self.assertEqual(p.locator('#cyclone-list b').inner_text(),'2')
        self.assertTrue(p.evaluate('selected.empty && rows.every(v=>v===null)'))
        self.assertNotIn('Simawang',p.inner_text('#summary'))
        self.assertTrue(p.is_disabled('#extra'))
        self.assertEqual(p.locator('.cyclone-marker:visible').count(),0)
        p.click('#cyclone-layer')
        self.assertEqual(p.locator('.cyclone-marker:visible').count(),2)
        self.assertTrue(p.evaluate('worldMode() && !cycloneView'))
        self.assertFalse(p.is_visible('#cyclone-domain'))
        self.assertNotIn('04S',p.inner_text('#cyclone-markers'))
        p.click('#cyclone-list')
        self.assertIn('2 area',p.inner_text('#cyclone-panel'))
        self.assertNotIn('UJI',p.inner_text('#cyclone-panel'))
        self.assertNotIn('90S',p.inner_text('#cyclone-panel'))
        p.locator('.cyclone-row').first.click()
        self.assertIn('20–25 kt',p.inner_text('#cyclone-panel'))
        self.assertIn('belum diverifikasi dengan BMKG',p.inner_text('#cyclone-panel'))
        p.click('.cyclone-region')
        self.assertFalse(p.is_visible('#modal'))
        self.assertEqual(p.evaluate('times[step]'),(NOW-7200)*1000)
        p.click('#now')
        self.assertEqual(p.locator('.cyclone-marker:visible').count(),0)
        p.evaluate('go(0)')
        self.assertEqual(p.locator('.cyclone-marker:visible').count(),0)
        p.click('#cyclone-layer')
        self.assertEqual(p.get_attribute('#cyclone-layer','aria-checked'),'true')
        p.click('#cyclone-layer')
        self.assertEqual(p.locator('.cyclone-marker:visible').count(),0)

    def test_select_device_explicitly(self):
        p=self.page(fixture())
        p.context.grant_permissions(['geolocation'])
        p.context.set_geolocation({'latitude':-5.35,'longitude':105.31})
        self.assertTrue(p.evaluate('selected.empty'))
        p.click('#use-device')
        p.wait_for_function('selected.device===true')
        self.assertAlmostEqual(p.evaluate('selected.lon'),105.31,places=4)
        self.assertIn('Lokasi saya',p.inner_text('#summary'))
        self.assertFalse(p.is_disabled('#extra'))

    def test_off_hour(self):
        d=fixture()
        d['systems']=d['systems'][:1]
        d['systems'][0]['analysis']=NOW-3600
        p=self.page(d)
        p.click('#cyclone-layer')
        self.assertIn('persis sama',p.inner_text('#tc-no-time'))
        self.assertFalse(p.locator('.cyclone-marker:visible').count())

    def test_stale_and_partial(self):
        d=fixture()
        d['checked']=NOW-4*3600
        p=self.page(d)
        self.assertEqual(p.locator('#cyclone-list b').inner_text(),'?')
        p.click('#cyclone-list')
        self.assertIn('kedaluwarsa',p.inner_text('#cyclone-panel'))
        p=self.page(fixture('partial'))
        p.click('#cyclone-list')
        self.assertIn('belum lengkap',p.inner_text('#cyclone-panel'))
    def test_expiry_and_mobile(self):
        p=self.page(fixture(),{'width':390,'height':844})
        p.click('#cyclone-layer')
        p.click('#cyclone-list')
        self.assertTrue(p.is_visible('#cyclone-panel'))
        p.click('#close')
        p.evaluate(f'Date.now=()=>{NOW+3601}*1000;window.cycloneLayer.draw()')
        self.assertEqual(p.locator('.cyclone-marker:visible').count(),0)
        self.assertEqual(p.locator('#cyclone-list b').inner_text(),'?')
