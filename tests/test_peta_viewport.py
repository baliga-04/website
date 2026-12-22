"""Uji geometri peta saat data prakiraan belum tersedia, tanpa jaringan."""

import os
from pathlib import Path
import unittest

from playwright.sync_api import sync_playwright


BASE = 'https://peta-uji.invalid/website/'
ROOT = Path(__file__).resolve().parents[1] / 'frontend'
SCREENS = [(1920, 1080), (1600, 900), (1366, 768), (1280, 720), (1230, 565),
           (768, 1024), (430, 932), (390, 844), (360, 800), (844, 390)]


def local_only(route):
    url = route.request.url.split('?')[0]
    if url.startswith(BASE):
        path = (ROOT / (url[len(BASE):] or 'index.html')).resolve()
        if path.is_relative_to(ROOT) and path.is_file():
            return route.fulfill(path=path)
    route.abort()


class TestPetaViewport(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()

    def page(self, dpr=1, init_script=None):
        page = self.browser.new_page(reduced_motion='reduce', device_scale_factor=dpr)
        self.addCleanup(page.close)
        page.route('**/*', local_only)
        if init_script:
            page.add_init_script(init_script)
        page.set_default_timeout(8000)
        page.goto(BASE)
        page.wait_for_function('islands.length && boundaries.length && k > 0')
        return page

    def test_site_name(self):
        page = self.page()
        self.assertEqual(page.title(), 'atmus · ITERA')
        for width in (320, 390, 651, 768, 900, 1280, 1920):
            with self.subTest(width=width):
                page.set_viewport_size({'width': width, 'height': 800})
                self.assertTrue(page.locator('header .brand div').evaluate('''el => {
                    const range = document.createRange()
                    range.selectNodeContents(el.firstChild)
                    const name = range.getBoundingClientRect()
                    const search = document.querySelector('.lookup').getBoundingClientRect()
                    return range.toString() === 'atmus' && name.width > 0 && name.height > 0 &&
                        name.left >= 0 && name.right <= innerWidth &&
                        (name.right <= search.left || name.bottom <= search.top)
                }'''))
        page.click('#help')
        self.assertEqual(page.locator('#dialog-body h2').first.inner_text(), 'atmus')

    def test_opening_bounds(self):
        page = self.page(init_script='globalThis.multiWeather = true')
        for width, height in SCREENS:
            with self.subTest(size=(width, height)):
                page.set_viewport_size({'width': width, 'height': height})
                page.wait_for_function('w === map.clientWidth && h === map.clientHeight && w > 0 && h > 0')
                self.assertTrue(page.evaluate('''worldMode() && toLon(0)<=60 && toLon(w)>=158 &&
                    toLat(h)<=-45 && toLat(0)>=30'''))
        page.click('#plus')
        self.assertTrue(page.evaluate('regionalPoint(lat,lon) && !openingView'))
        page.click('#world-view')
        self.assertTrue(page.evaluate('worldMode() && z===1 && lon===0 && lat===0'))
        page.click('#national')
        self.assertTrue(page.evaluate("model==='gfs' && z===1"))
        page.reload()
        page.wait_for_function('k > 0')
        self.assertTrue(page.evaluate("model==='gfs' && z===1"))

    def test_migrate_unmoved_view(self):
        page = self.page(init_script="""globalThis.multiWeather=true
            localStorage.setItem('itera.peta.v1', JSON.stringify({
                version:1, model:'ifs', zoom:1, center:[118,-2], layer:'cloud'
            }))""")
        self.assertTrue(page.evaluate("worldMode() && worldModel==='ifs' && layer===4 && !!openingView"))

    def test_national_fit(self):
        page = self.page(1.25)
        page.evaluate("""async () => {
          const geo = await (await fetch('data/idn_provinces.geojson')).json()
          window.provinceVertices = geo.features.flatMap(({geometry:g}) =>
            (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).flat(2))
        }""")
        for width, height in SCREENS:
            with self.subTest(size=(width, height)):
                page.set_viewport_size({'width': width, 'height': height})
                page.wait_for_function('w === map.clientWidth && h === map.clientHeight && w > 0 && h > 0')
                bad = page.evaluate("""() => {
                  const errors = []
                  for (const ctx of [surface,air]) {
                    if (ctx.canvas.width !== Math.round(w*devicePixelRatio) ||
                        ctx.canvas.height !== Math.round(h*devicePixelRatio)) errors.push('DPR')
                  }
                  // Semua simpul provinsi dan titik Sabang serta Merauke.
                  const frame = map.getBoundingClientRect()
                  const ui = [...document.querySelectorAll(
                    '#layers,#layer-menu,#tools,#status,#bmkg-layer,#cyclone-layer,#scale,#credits'
                  )].map(el => el.getBoundingClientRect()).filter(r => r.width && r.height)
                  for (const [x,y] of [...window.provinceVertices,[95.32,5.89],[140.4,-8.5]]) {
                    const u=xpos(x), v=ypos(y)
                    if (!(u>=0 && v>=0 && u<=w && v<=h)) errors.push([x,y,'terpotong'])
                    if (Math.abs(toLon(u)-x)>1e-6 || Math.abs(toLat(v)-y)>1e-6)
                      errors.push([x,y,'proyeksi'])
                    const sx=frame.left+u, sy=frame.top+v
                    if (ui.some(r=>sx>r.left && sx<r.right && sy>r.top && sy<r.bottom))
                      errors.push([x,y,'tertutup'])
                    if (errors.length >= 3) break
                  }
                  return errors
                }""")
                self.assertEqual(bad, [])

    def test_coastlines_beyond_forecast(self):
        page = self.page()
        page.set_viewport_size({'width': 390, 'height': 844})
        page.wait_for_function('w === map.clientWidth && h === map.clientHeight')
        # Australia dan Samudra Hindia di selatan batas 16°LS harus berbeda
        # secara visual walau tidak ada warna prakiraan, tile, atau akses AWS.
        result = page.evaluate("""() => {
          const pixel = lon => [...surface.getImageData(xpos(lon),ypos(-24.5),1,1).data]
          return {land:pixel(128),sea:pixel(109),coordinates:[xpos(128),ypos(-24.5),w,h]}
        }""")
        x, y, w, h = result['coordinates']
        self.assertTrue(0 < x < w and 0 < y < h)
        self.assertEqual(result['land'][3], 255)
        self.assertEqual(result['sea'][3], 255)
        self.assertNotEqual(result['land'][:3], result['sea'][:3])

    def test_marker_survives_resize_and_panel(self):
        page = self.page(2)
        page.evaluate("choose(freePoint(-5.3971,105.2668))")
        for width, height in [(1366,768), (390,844), (844,390), (1230,565)]:
            with self.subTest(size=(width, height)):
                page.set_viewport_size({'width':width, 'height':height})
                page.click('#collapse')
                page.wait_for_function('w === map.clientWidth && h === map.clientHeight')
                self.assertTrue(page.evaluate("""() => {
                  const box = map.getBoundingClientRect(), pin = map.querySelector('.pin').getBoundingClientRect()
                  return Math.abs(pin.left+pin.width/2 - box.left-xpos(105.2668)) < 1 &&
                         Math.abs(pin.top+pin.height/2 - box.top-ypos(-5.3971)) < 1 && z > 1
                }"""))


if __name__ == '__main__':
    unittest.main()
