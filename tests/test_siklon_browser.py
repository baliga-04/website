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
    def page(self,d,viewport=None):
        p=self.browser.new_page(viewport=viewport or {'width':1280,'height':800},reduced_motion='reduce')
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
        p.goto(URL)
        p.wait_for_function("document.querySelector('#cyclone-list b').innerText!=='…'")
        return p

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
