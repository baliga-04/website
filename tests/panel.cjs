// Uji dengan server lokal multi-model. MAP_URL boleh mengarah ke pratinjau lain.
// Playwright membuka profil sementara. Tidak menyentuh sesi Chrome pengguna.
const assert = require('node:assert/strict')
const { chromium } = require('playwright')

async function checkPanel(page) {
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  const verify = async (check, label) => {
    assert.ok(await page.evaluate(check), label)
    console.log('Lulus:', label)
  }
  const waitForGrid = key => page.waitForFunction(m => grid?.key === m && !!rows[step], key, {timeout:45000})
  const resize = async (width, height) => {
    await page.setViewportSize({width, height})
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  }
  await page.goto(process.env.MAP_URL || 'http://127.0.0.1:8123/', {waitUntil:'domcontentloaded'})
  await page.evaluate(() => choose({
    name:'Kota Bandar Lampung', path:'Lampung', offset:7, lat:-5.42, lon:105.26, code:'18.71'
  }))
  await waitForGrid('gfs')
  const sameValue = () => {
    const slot = document.querySelector('.slot[aria-pressed=true]')
    const text = amountText(rows[step][1])
    return slot.dataset.t === String(step) && slot.querySelector('.rain').innerText === text &&
      $('summary').textContent.includes(text + ' mm/' + interval() + ' jam') &&
      document.querySelectorAll('.slot').length === 7 * 24 / interval()
  }
  await verify(sameValue, 'GFS, akumulasi 3 jam di tabel dan ringkasan')
  await page.click('#source')
  await verify(() => $('dialog-body').textContent.includes('3 jam hingga waktu kolom'), 'Keterangan interval')
  await page.click('#close')
  const slider = await page.locator('#time').boundingBox()
  await page.mouse.move(slider.x + 30, slider.y + 10)
  await page.mouse.down()
  await page.mouse.move(slider.x + slider.width * 0.7, slider.y + 10, {steps:5})
  await verify(() => !$('time-tip').hidden && $('time-tip').textContent === stamp(times[step]), 'Waktu saat digeser')
  await page.mouse.up()
  await verify(() => $('time-tip').hidden && $('map-time').innerText === stamp(times[step]), 'Sinkronisasi waktu peta')
  await page.click('#play-speed')
  await page.click('#play')
  await page.waitForFunction(i => i !== step, await page.evaluate(() => step))
  await page.click('#play')
  await verify(() => !playing && $('dock').dataset.speed === '2', 'Putar 2× dan jeda')
  await page.click('#now')
  await verify(() => following && step === nearest(Date.now()), 'Kini')
  await page.focus('.slot[aria-pressed=true]')
  await page.keyboard.press('ArrowRight')
  await verify(() => !following && document.activeElement.dataset.t === String(step) &&
    step === nearest(Date.now()) + 1, 'Navigasi papan ketik')
  await page.click('#extra')
  if (await page.locator('#commonTime').isVisible()) await page.click('#commonTime')
  await page.waitForFunction(() => $('result').querySelectorAll('tbody tr').length === 3 &&
    !$('result').textContent.includes('Memuat'), null, {timeout:60000})
  await verify(() => !$('result').textContent.includes('Gagal') &&
    ['GFS','ECMWF IFS','ECMWF AIFS','mm/6 jam'].every(s => $('result').textContent.includes(s)),
    'Perbandingan GFS, IFS, AIFS')
  await page.click('[data-tab="graph"]')
  await verify(() => document.querySelectorAll('#result .bars').length === 3, 'Meteogram')
  await page.click('#close')
  await page.selectOption('#model', 'aifs')
  await waitForGrid('aifs')
  await verify(sameValue, 'AIFS, akumulasi 6 jam di tabel dan ringkasan')

  for (const [width,height] of [[1230,565],[1366,768],[768,1024],[740,570],[390,844],[375,667],[320,800],[360,640]]) {
    await resize(width,height)
    for (const mode of ['full','compact']) {
      await page.evaluate(m => setForecastMode(m), mode)
      await verify(() => {
        const box = id => $(id).getBoundingClientRect()
        const time = box('map-time'), now = box('now')
        const separate = time.right <= now.left || time.bottom <= now.top
        return separate && $('map-time').scrollWidth <= box('when').width + 1 &&
          box('map').height >= 245 && document.body.scrollWidth <= innerWidth &&
          Math.abs(box('table').bottom - innerHeight) < 2
      }, width + '×' + height + ' ' + mode)
    }
  }
  const drag = async (distance, expected) => {
    // Gunakan posisi pegangan setelah animasi pelepasan sebelumnya selesai.
    await page.waitForFunction(() => !dockMotion)
    const b = await page.locator('#forecast-grip').boundingBox()
    await page.mouse.move(60, b.y + 9)
    await page.mouse.down()
    await page.mouse.move(60, b.y + 9 + distance, {steps:6})
    await page.mouse.up()
    assert.equal(await page.locator('#dock').getAttribute('data-mode'), expected)
    console.log('Lulus: geser ke', expected)
  }
  await drag(-80,'full')
  await drag(80,'compact')
  await drag(80,'mini')
  await drag(-80,'compact')
  await page.click('#forecast-size')
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('itera.peta.v1'))?.panel === 'full')
  await page.reload({waitUntil:'domcontentloaded'})
  await verify(() => $('dock').dataset.mode === 'full' && $('dock').dataset.speed === '2' &&
    model === 'aifs' && following && selected.code === '18.71', 'Pemulihan panel, model, kecepatan dan lokasi')
  await waitForGrid('aifs')
  await verify(sameValue, 'Nilai dimuat ulang')
  for (const [name,lat,lon,offset,label] of [
    ['Denpasar',-8.65,115.22,8,'WITA'], ['Jayapura',-2.53,140.72,9,'WIT']
  ]) {
    await page.evaluate(p => choose(p), {name,lat,lon,offset,path:'',code:''})
    const labels = await page.evaluate(() => [$('keys').innerText, $('map-time').innerText,
      $('time').getAttribute('aria-valuetext'), $('summary').textContent])
    assert.ok(labels.every(s => s.includes(label)), name)
    console.log('Lulus: zona waktu', name, label)
  }
  assert.deepEqual(errors, [])
}

async function run() {
  const browser = await chromium.launch({channel:process.env.PW_CHANNEL || 'chrome'})
  try {
    const page = await browser.newPage({viewport:{width:1230,height:565}, timezoneId:'Asia/Jakarta'})
    await checkPanel(page)
  } finally {
    await browser.close()
  }
}
run().catch(e => { console.error(e); process.exitCode = 1 })
