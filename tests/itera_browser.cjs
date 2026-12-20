// Gunakan server pratinjau dengan rolling-data terbaru. Playwright hanya untuk pengujian.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const os = require('node:os'), fs = require('node:fs'), path = require('node:path')
const audit = require('./hujan-gfs.json')
const url = process.env.MAP_URL || 'http://127.0.0.1:8123/'
const key = 'itera.peta.v1'
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'itera-test-'))
let ctx, page, catalogs = 0
const errors = []
const pass = (label) => console.log('PASS', label)
const click = s => page.locator(s).click({timeout:7000})
const waitGrid = () => page.waitForFunction(() => typeof grid !== 'undefined' && grid?.key==='gfs' && lastMap && cities.length && provinceParts.length, null, {timeout:50000})
const query = async value => {
  await page.locator('#search').fill(value)
  await page.locator('#search').press('Enter')
}
const state = () => page.evaluate(() => ({
  name:selected.name, province:selected.province || '', lat:selected.lat, lon:selected.lon, zoom:z, center:[lon,lat], layer, model,
  zone:zone(), panel:$('dock').dataset.mode, pin:!!document.querySelector('.pin'), anim, unit:mapPrefs.windUnit(),
  bmkg:$('bmkg-layer').ariaChecked, cyclone:$('cyclone-layer').ariaChecked
}))
async function open() {
  ctx = await chromium.launchPersistentContext(profile, {
    channel:'chrome', headless:true, timezoneId:'Asia/Jakarta',
    viewport:{width:1366,height:768}, reducedMotion:'reduce'
  })
  page = ctx.pages()[0]
  page.on('pageerror', e=>errors.push(e.message))
  page.on('request',r=>{if(new URL(r.url()).pathname.endsWith('/rolling-data/index.json')) catalogs++})
  await page.addInitScript(() => {
    window.gpsRequests=0
    Object.defineProperty(navigator,'geolocation',{value:{getCurrentPosition(ok,bad) {
      window.gpsRequests++
      if (window.allowGPS) ok({coords:{latitude:-5.3971,longitude:105.2668,accuracy:50}})
      else bad({code:1})
    }}})
  })
  await page.goto(url,{waitUntil:'domcontentloaded'})
  await waitGrid()
}
async function reload() {
  const before = catalogs
  await page.reload({waitUntil:'domcontentloaded'})
  await waitGrid()
  assert.ok(catalogs > before, 'Katalog harus diminta ulang')
}
async function main() {
  await open()
  assert.ok(await page.evaluate(()=>selected.empty && z===1 && !document.querySelector('.pin')))
  pass('konteks baru, nasional')
  await page.keyboard.press('/')
  await page.keyboard.type('Bandar Lampung')
  await page.locator('#hits .search-item').filter({hasText:/Kota Bandar Lampung/i}).first().click()
  await click('#layers button[data-index="1"]')
  await click('#forecast-size')
  await click('#plus')
  await page.waitForTimeout(350)
  const original = await state()
  // Saat memilih waktu lain, BMKG kini dijeda. Setelah reload, kembali mengikuti jam perangkat.
  await page.locator('#time').press('ArrowRight')
  assert.equal(await page.evaluate(()=>following),false)
  console.log('Titik awal',JSON.stringify(original))
  assert.ok(original.pin && original.panel==='full' && original.layer===1 && original.zoom>1 && original.name==='Kota Bandar Lampung')
  for(let i=1;i<=5;i++) {
    await reload()
    assert.deepEqual(await state(),original)
    assert.ok(await page.evaluate(()=>following && step===nearest(Date.now())))
    pass('muat ulang '+i+', pin, kamera, layer, GFS, panel lengkap dan waktu terbaru')
  }
  await ctx.close()
  const prev=catalogs
  await open()
  assert.ok(catalogs>prev)
  assert.deepEqual(await state(),original)
  pass('buka proses Chrome baru dengan profil uji yang sama')
  await click('#forecast-size')
  for(const [mode] of [['expanded'],['hidden'],['compact']]) {
    await click('#layer-menu')
    assert.equal(await page.getAttribute('#layer-panel','data-mode'),mode)
    assert.equal(await page.isVisible('#layers'),mode!=='hidden')
  }
  for(let i=0;i<9;i++) {
    await click('#layers button[data-index="'+i+'"]')
    assert.ok(await page.evaluate(i=>layer===i && !$('scale').hidden && tilePalette.breaks.length === document.querySelectorAll('#scale .numbers div').length &&
      document.querySelector('#layers [aria-pressed=true]').dataset.index===String(i),i))
  }
  await page.locator('#scale .strip').hover()
  assert.ok(await page.getAttribute('#scale','data-reading'))
  pass('9 lapisan, 3 mode panel dan legenda interaktif')
  await click('#layers button[data-index="1"]')
  for (const raw of ['−5.3971, 105.2668','5.3971° LS 105.2668° BT','-5,3971; 105,2668','5.3971S 105.2668E']) {
    await query(raw)
    assert.ok(await page.evaluate(()=> selected.coordinate && selected.lat===-5.3971 && selected.lon===105.2668))
  }
  await query('105.2668, -5.3971')
  assert.match(await page.innerText('#hits'),/Lintang/)
  await page.locator('#search').fill('')
  assert.ok(await page.locator('#hits .search-item').count()>=2)
  await page.locator('#search').press('ArrowDown')
  await page.locator('#search').press('Enter')
  assert.equal((await state()).lat,-5.3971)
  pass('koordinat, notasi Indonesia, salah urut, riwayat dan keyboard')
  for (const p of audit.points) {
    await query(p.lat+', '+p.lon)
    const result=await page.evaluate(valid=>{
      const target=times.indexOf(Date.parse(valid))
      go(target>=0 ? target : nearest(Date.now()))
      const rain=fromGrid(selected,times[step])[1]
      return {grid:grid.meta.sha256, zone:zone(), stamp:stamp(times[step]), rain, v:amountText(rain),
        slot:document.querySelector('.slot[aria-pressed=true] .rain').innerText,
        tag:document.querySelector('.tag b')?.innerText, summary:document.querySelector('.forecast-measures span').innerText}
    },audit.valid)
    console.log(p.name,JSON.stringify(result))
    assert.equal(result.zone,p.name==='Jayapura' ? 'WIT' : p.name==='Makassar' ? 'WITA' : 'WIB')
    assert.equal(result.slot,result.v)
    assert.equal(result.tag,result.v+' mm/3 jam')
    assert.equal(result.tag,result.summary)
    if(result.grid===audit.sha256) {
      const x=(p.lon-90)/.13%1, y=(p.lat+16)/.13%1, [a,b,c,d]=p.corners
      const interpolated=((a*(1-x)+b*x)*(1-y)+(c*(1-x)+d*x)*y)/10
      assert.ok(Math.abs(result.rain-interpolated)<1e-8)
    }
  }
  pass('nilai hujan grid, pin, tabel dan ringkasan 8 lokasi')
  await click('#now')
  await click('#changeZone')
  await click('[data-zone="8"]')
  await click('#settings')
  await page.selectOption('#speed-unit','m/s')
  await click('#close')
  await click('#anim')
  await click('#bmkg-layer')
  await click('#cyclone-layer')
  await page.waitForTimeout(420)
  const prefs=await state()
  assert.ok(prefs.zone==='WITA' && prefs.anim && prefs.unit==='m/s')
  await reload()
  assert.deepEqual(await state(),prefs)
  pass('zona manual, m/s, animasi, BMKG, tropis setelah muat ulang')
  await click('#center')
  assert.match(await page.innerText('#message'),/ditolak/)
  await page.evaluate(()=>{window.allowGPS=true})
  await click('#settings')
  await click('#gps-refresh')
  assert.equal((await state()).name,'Lokasi saya')
  await reload()
  assert.equal((await state()).name,'Lokasi terakhir')
  assert.equal(await page.evaluate(()=>window.gpsRequests),0)
  pass('GPS simulasi ditolak, diizinkan dan dipulihkan tanpa permintaan berulang')
  await click('#settings')
  await click('#forget-history')
  assert.equal(await page.evaluate(()=>mapPrefs.recent.length),0)
  await Promise.all([page.waitForEvent('domcontentloaded'), click('#reset-map')])
  await waitGrid()
  assert.ok(await page.evaluate(()=>selected.empty && z===1 && layer===0 && !mapPrefs.recent.length))
  pass('hapus riwayat dan reset preferensi')
  await page.evaluate(key=>localStorage.setItem(key,'{bad'),key)
  await reload()
  assert.ok(await page.evaluate(()=>selected.empty && Number.isFinite(z)))
  await page.evaluate(key=>localStorage.setItem(key,JSON.stringify({version:1,location:{name:'x',lat:100,lon:12},model:'bad',zoom:999,center:[999,1]})),key)
  await reload()
  assert.ok(await page.evaluate(()=>selected.empty && z===1 && model==='gfs'))
  pass('penyimpanan rusak dan nilai tidak valid')
  await page.addInitScript(()=>Object.defineProperty(window,'localStorage',{get(){throw new DOMException('disabled','SecurityError')}}))
  await reload()
  await query('-5.3971, 105.2668')
  await click('#settings')
  assert.match(await page.innerText('#dialog-body'),/tidak tersedia/)
  await click('#close')
  pass('penyimpanan ditolak, pencarian tetap aktif')
  const catalog='**/rolling-data/index.json'
  await page.route(catalog,r=>r.fulfill({status:503,body:'unavailable'}))
  await page.reload({waitUntil:'domcontentloaded'})
  await page.waitForSelector('#notice.failed button')
  await page.unroute(catalog)
  await page.route(catalog,async r=>{await new Promise(resolve=>setTimeout(resolve,1200));await r.continue()})
  await click('#notice button')
  assert.match(await page.innerText('#notice'),/Memuat/)
  await waitGrid()
  assert.equal(await page.isVisible('#notice'),false)
  pass('HTTP 503, pemuatan lambat, coba lagi')
  await page.unroute(catalog)
  await page.evaluate(()=>{const item=$('model');for(const id of ['ifs','aifs','gfs']){item.value=id;item.dispatchEvent(new Event('change'))}})
  await waitGrid()
  await page.waitForFunction(()=>pendingGrids.size===0)
  assert.equal(await page.evaluate(()=>grid.key),'gfs')
  pass('pergantian model cepat, hasil terakhir dipertahankan')
  assert.deepEqual(errors,[])
  pass('tanpa exception JavaScript')
}
main().catch(err=>{console.error(err, errors);process.exitCode=1}).finally(async()=>{
  await ctx?.close()
  if (path.dirname(profile)===os.tmpdir() && path.basename(profile).startsWith('itera-test-'))
    fs.rmSync(profile,{recursive:true,force:true,maxRetries:4})
})
