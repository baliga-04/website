"""Uji peringatan di Chromium tanpa jaringan, dengan XML sintetis."""
from pathlib import Path
import os
import unittest

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1] / 'frontend'
BASE = 'https://www.bmkg.go.id/alerts/nowcast/id'
URL = 'https://uji.invalid/'
POLYGON = '-1,100 -1,101 0,101 0,100 -1,100'


def cap(key='info', kind='Alert', status='Actual', polygon=POLYGON, refs=''):
    return f"""<alert xmlns="urn:oasis:names:tc:emergency:cap:1.2">
      <identifier>{key}</identifier><references>{refs}</references>
      <msgType>{kind}</msgType><status>{status}</status><scope>Public</scope>
      <info><language>id</language><event>Contoh uji</event>
      <effective>2026-12-20T00:00:00+08:00</effective>
      <expires>2026-12-20T01:00:00+08:00</expires>
      <description>Wilayah uji &lt;img src=x&gt;</description>
      <area><areaDesc>Provinsi uji</areaDesc><polygon>{polygon}</polygon></area>
      </info></alert>"""


class TestNowcast(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()

    def setUp(self):
        self.page = self.browser.new_page(reduced_motion='reduce')
        self.page.set_default_timeout(7000)
        self.addCleanup(self.page.close)
        self.now = "2026-12-19T16:10:00Z"

    def show(self, data, fail=False):
        items = ''.join(f'<item><title>{key}</title><link>{BASE}/{key}_alert.xml</link></item>'
                        for key in data)
        feed = ('<rss><channel><title>BMKG</title><lastBuildDate>Sat, 19 Dec 2026 '
                '16:01:38 +0000</lastBuildDate>' + items + '</channel></rss>')

        def route(r):
            url = r.request.url.split('?')[0]
            if url.startswith(URL):
                path = ROOT / (url[len(URL):] or 'index.html')
                if path.is_file() and path.resolve().is_relative_to(ROOT):
                    return r.fulfill(path=path)
            if url == BASE or url.startswith(BASE + '/'):
                body = feed if url == BASE else data.get(url.split('/')[-1].split('_alert')[0])
                return r.fulfill(status=200 if body and not fail else 503, body=body or '',
                                 headers={'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/xml'})
            r.abort()
        self.page.add_init_script(f"Date.now=()=>Date.parse('{self.now}')")
        self.page.route('**/*', route)
        self.page.goto(URL)
        self.page.wait_for_function("document.querySelector('#warnings b').innerText !== '…'")
        self.page.evaluate("choose(freePoint(-.5,100.5),false)")
        self.page.click('#warnings')
        return self.page.inner_text('#warn-panel')

    def test_match_and_expire(self):
        content = self.show({'a':cap().replace('T01:00', 'T00:11')})
        self.assertIn('1 peringatan aktif mencakup', content)
        self.assertIn('WITA', content)
        self.assertEqual(self.page.locator('#warn-panel img').count(), 0)
        self.page.click('.warn-map')
        self.assertTrue(self.page.is_visible('#alert-layer'))
        self.page.evaluate("""() => {
          Date.now=()=>Date.parse('2026-12-19T16:11:00Z')
          document.dispatchEvent(new Event('visibilitychange'))
        }""")
        self.page.wait_for_function("document.querySelector('#warnings b').innerText === '0'")
        self.assertTrue(self.page.is_hidden('#alert-layer'))

    def test_empty(self):
        self.assertIn('Tidak ada peringatan aktif', self.show({}))

    def test_error(self):
        text = self.show({}, fail=True)
        self.assertIn('belum dapat diperiksa', text)
        self.assertNotIn('Tidak ada peringatan aktif', text)

    def test_partial(self):
        text = self.show({'a':cap(), 'rusak':None})
        self.assertIn('belum lengkap', text)
        self.assertIn('1 peringatan aktif mencakup', text)

    def test_geometry(self):
        text = self.show({'a':cap(polygon='salah')})
        self.assertIn('belum dapat dipastikan', text)
        self.assertEqual(self.page.locator('.warn-map').count(), 0)

    def test_cancel_and_exercise(self):
        text = self.show({'a':cap(), 'b':cap('b','Cancel',refs='test,info,2026-12-19T16:00:00Z'),
                          'c':cap('c',status='Exercise')})
        self.assertIn('Tidak ada peringatan aktif', text)

    def test_outside(self):
        text = self.show({'a':cap(polygon='-1,110 -1,111 0,111 0,110 -1,110')})
        self.assertIn('tidak tercakup', text)
        self.assertEqual(self.page.locator('.warn-match').count(), 0)
        self.assertEqual(self.page.locator('.warn-row').count(), 1)

    def test_old_feed(self):
        self.now = "2026-12-19T16:45:00Z"
        text = self.show({})
        self.assertIn('lebih dari 30 menit', text)
        self.assertNotIn('Tidak ada peringatan aktif', text)

    def layer_pixels(self):
        # Uji piksel di dalam dua rilis, satu lokasi di luar, dan satu rilis mendatang.
        return self.page.evaluate("""() => {
          const target = document.createElement('canvas')
          target.width = w
          target.height = h
          const ctx = target.getContext('2d')
          window.bmkgNowcast.draw(ctx)
          return [100.5, 126.5, 115.5, 111.5].map(x =>
            !!ctx.getImageData(xpos(x),ypos(-0.5),1,1).data[3])
        }""")

    def test_national_toggle(self):
        self.show({'a':cap(), 'b':cap('b', polygon='-1,126 -1,127 0,127 0,126 -1,126'),
                   'c':cap('c', polygon='-1,111 -1,112 0,112 0,111 -1,111').replace('T00:00','T00:30')})
        page = self.page
        page.click('#close')
        self.assertEqual(page.inner_text('#bmkg-layer b'), '2')
        self.assertEqual(self.layer_pixels(), [True, True, False, False])
        page.click('#layers [data-index="1"]')
        page.click('#plus')
        page.locator('#map').press('ArrowRight')
        self.assertEqual(self.layer_pixels(), [True, True, False, False])
        before = page.evaluate('[selected.lat,selected.lon,lon,lat,z,model,layer,step]')
        page.click('#bmkg-layer')
        self.assertEqual(page.get_attribute('#bmkg-layer','aria-checked'), 'false')
        self.assertFalse(any(self.layer_pixels()))
        self.assertEqual(page.evaluate('[selected.lat,selected.lon,lon,lat,z,model,layer,step]'),before)
        self.assertEqual(page.get_attribute('#warnings','data-state'),'hit')
        page.reload()
        page.wait_for_function("document.querySelector('#warnings b').innerText !== '…'")
        self.assertFalse(any(self.layer_pixels()))
        page.click('#bmkg-layer')
        self.assertEqual(self.layer_pixels(), [True, True, False, False])
        page.evaluate('go(step+1)')
        self.assertFalse(any(self.layer_pixels()))
        page.click('#now')
        self.assertEqual(self.layer_pixels(), [True, True, False, False])

    def test_national_missing(self):
        self.show({},fail=True)
        self.assertEqual(self.page.inner_text('#bmkg-layer b'), '?')
        self.assertFalse(any(self.layer_pixels()))

    def test_click_layer(self):
        self.show({'a':cap(), 'b':cap('b')})
        page = self.page
        page.click('#close')
        page.evaluate("lon=100.5; lat=-0.5; z=5; paint()")
        def pick():
            page.mouse.click(*page.evaluate('[w/2, h/2+map.getBoundingClientRect().top]'))
        pick()
        self.assertIn('2 peringatan', page.inner_text('#warn-tip'))
        self.assertIn('Sisa 50 menit', page.inner_text('#warn-tip'))
        self.assertAlmostEqual(page.evaluate('selected.lon'), 100.5, places=3)
        page.click('#warn-more')
        self.assertEqual(page.locator('.warn-match').count(), 2)
        self.assertTrue(page.is_visible('.warn-match .warn-original >> nth=0'))
        page.click('#close')
        page.click('#collapse')
        pick()
        self.assertTrue(page.is_visible('#warn-tip'))
        self.assertIn('mini', page.get_attribute('#dock','class'))
        page.click('#warn-dismiss')
        self.assertTrue(page.is_hidden('#warn-tip'))
        pick()
        page.click('#bmkg-layer')
        self.assertTrue(page.is_hidden('#warn-tip'))
        pick()
        self.assertTrue(page.is_hidden('#warn-tip'))
        page.click('#bmkg-layer')
        pick()
        page.evaluate('go(step+1)')
        self.assertTrue(page.is_hidden('#warn-tip'))

    def test_dissolve(self):
        # Dua persegi bersisian, lalu satu yang tumpang tindih. Bagian dalam
        # harus transparan merata tanpa garis tebal di batas bersama.
        text = cap().replace('</area>', '''
          <polygon>-1,101 -1,102 0,102 0,101 -1,101</polygon>
          <polygon>-1,100.5 0,100.5 0,101.5 -1,101.5 -1,100.5</polygon></area>''')
        self.show({'a':text})
        self.page.click('#close')
        self.page.evaluate("lon=101; lat=-.5; z=3; paint()")
        self.page.wait_for_function("""() => {
          const canvas = document.createElement('canvas')
          canvas.width = w
          canvas.height = h
          const ctx = canvas.getContext('2d')
          window.bmkgNowcast.draw(ctx)
          const alpha = x => ctx.getImageData(xpos(x),ypos(-.5),1,1).data[3]
          return alpha(100)>120 && alpha(99.5)===0 &&
            [100.25,100.5,101,101.5,101.75].every(x => alpha(x)>60 && alpha(x)<100)
        }""")

    def test_districts(self):
        text = cap().replace('Provinsi uji','Sumatera Barat').replace(
            'Wilayah uji &lt;img src=x&gt;',
            'Wilayah uji, khususnya di RAMBATAN, IV KOTO, BELUM DIKENAL.\nImbauan &lt;img src=x&gt;')
        self.show({'a':text})
        self.page.click('.warn-actions > details > summary')
        self.page.wait_for_selector('.warn-coverage dl')
        panel = self.page.inner_text('#warn-panel')
        for name in ['Kabupaten Tanah Datar','Rambatan','Kabupaten Agam','IV Koto',
                     'Kabupaten/kota belum teridentifikasi','BELUM DIKENAL']:
            self.assertIn(name, panel)
        self.page.fill('#warn-search','Tanah Datar')
        self.assertTrue(self.page.is_visible('.warn-match'))
        self.page.click('.warn-source summary')
        self.assertIn('Imbauan <img src=x>', self.page.inner_text('.warn-original'))
        self.assertEqual(self.page.locator('#warn-panel img').count(), 0)

    def test_fixed_menu(self):
        page = self.page
        self.show({})
        page.click('#close')
        for width,height in [(1230,510),(1366,768),(390,844)]:
            page.set_viewport_size({'width':width,'height':height})
            def layout():
                return page.locator('#layers button,#bmkg-layer').evaluate_all(
                    'els => els.map(e => {const r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height]})')
            before = layout()
            page.click('#collapse')
            page.wait_for_function('h === map.clientHeight')
            self.assertEqual(before,layout())

    def test_upcoming(self):
        text = self.show({'a':cap().replace('T00:00','T00:30')})
        self.assertIn('Akan berlaku', text)
        self.assertEqual(self.page.locator('.warn-map').count(), 0)


if __name__ == '__main__':
    unittest.main()
