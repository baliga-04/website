// Jalankan pada pratinjau lokal dengan Chrome dan koneksi ke JMA.
const {chromium} = require('playwright')
const assert = require('node:assert/strict')
const path = require('node:path')
const url = process.env.MAP_URL || 'http://127.0.0.1:8125/website/'
async function check() {
  const browser = await chromium.launch({channel:'chrome'})
  const page = await browser.newPage({timezoneId:'Asia/Jakarta', reducedMotion:'no-preference',
    viewport:{width:1366,height:800}})
  const errors=[], requests=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('request',r=>{if(r.url().startsWith('https://www.jma.go.jp/'))requests.push(r.url())})
  const wait = fn => page.waitForFunction(fn,null,{timeout:45000})
  const click = s => page.locator(s).first().click({timeout:9000})
  const shot = async name => {
    if (process.env.SHOTS) await page.screenshot({path:path.join(process.env.SHOTS,'sat-'+name+'.png')})
  }
  const frame = () => wait(() => $('sat-images').firstChild && !$('sat-play').disabled &&
    /Terbaru|Riwayat|Citra lama/.test($('sat-clock').querySelector('small').textContent))
  const test = async (fn,msg) => {
    assert.ok(await page.evaluate(fn),msg)
    console.log('PASS',msg)
  }
  async function sample(kind,length) {
    const data = await page.evaluate(({kind,length}) => new Promise(resolve=>{
      const phases=new Set(), deltas=[], scans=new Set()
      let last, start, blank=0
      function measure(now) {
        start ??= now
        if(last) deltas.push(now-last)
        last=now
        const el = kind==='citra' ? $('sat-images').children[1] : $('blend')
        if (kind==='citra' && !$('sat-images').firstChild) blank++
        const opacity = el && !el.hidden ? Number(getComputedStyle(el).opacity) : 1
        if (opacity>.001 && opacity<.999) phases.add(opacity.toFixed(3))
        scans.add(kind==='citra' ? $('sat-clock').querySelector('time').dateTime : step)
        if (now-start < length) return requestAnimationFrame(measure)
        deltas.sort((a,b)=>a-b)
        resolve({scans:scans.size,blank,phases:phases.size,frames:deltas.length,
          median:deltas[Math.floor(deltas.length*.5)].toFixed(1),
          p95:deltas[Math.floor(deltas.length*.95)].toFixed(1)})
      }
      requestAnimationFrame(measure)
    }),{kind,length})
    console.log(kind,JSON.stringify(data))
    assert.ok(data.phases>5 && data.scans>1 && data.blank===0)
  }
  try {
    await page.goto(url,{waitUntil:'domcontentloaded'})
    await wait(()=>lastMap && cities.length && provinceParts.length && grid?.key==='gfs')
    assert.equal(requests.length,0)
    await click('#play-speed')
    await click('#play')
    await sample('model',3100)
    await click('#play')
    await test(()=>!playing && $('blend').hidden && !$('now').matches('[aria-pressed=true]'),'jeda animasi model')
    const state=await page.evaluate(()=>[model,layer,times[step],following])
    await click('#sat-toggle')
    await frame()
    await test(()=>$('sat-images').firstChild.width>0 && $('sat-legend').dataset.channel==='infra' &&
      !playing && !flowFrame && getComputedStyle($('dock')).display==='none' &&
      document.querySelectorAll('.city span').length===0 && Number($('sat-time').max)>3,'observasi terpisah dari angka model')
    await shot('inframerah')
    const last=await page.locator('#sat-clock time').getAttribute('datetime')
    assert.ok(Date.parse(last)<=Date.now()+60000)
    await page.selectOption('#sat-range','1')
    await frame()
    await test(()=>+$('sat-time').max<=6,'rentang satu jam')
    await click('#sat-play')
    await wait(()=>$('sat-images').children.length===2)
    await sample('citra',3150)
    await click('#sat-play')
    const paused=await page.locator('#sat-clock time').getAttribute('datetime')
    await page.waitForTimeout(800)
    assert.equal(await page.locator('#sat-clock time').getAttribute('datetime'),paused)
    await test(()=>$('sat-images').children.length===1,'jeda pada satu observasi utuh')
    await page.selectOption('#sat-range','6')
    await page.locator('#sat-time').press('Home')
    await frame()
    await test(()=>+$('sat-time').max>6 && +$('sat-time').value===0,'geser ke awal rentang enam jam')
    await click('#sat-speed')
    await test(()=>$('sat-speed').textContent==='2×','kecepatan dua kali')
    for (const value of ['visible','vapor','color']) {
      await page.selectOption('#sat-channel',value)
      await page.waitForFunction(v => $('sat-legend').dataset.channel===v,value,{timeout:30000})
      await frame()
      assert.ok(Date.parse(await page.locator('#sat-clock time').getAttribute('datetime'))<Date.parse(last))
      console.log('PASS kanal',value)
    }
    await click('#sat-latest')
    await wait(()=>$('sat-latest').getAttribute('aria-pressed')==='true' && /Terbaru|Citra lama/.test($('sat-clock').textContent))
    await shot('komposit')
    await click('#sat-info')
    await test(()=>$('modal').open && $('dialog-body').textContent.includes('Japan Meteorological Agency'),'informasi sumber')
    await click('#close')
    await page.fill('#search','-5.3971, 105.2668')
    await page.locator('#search').press('Enter')
    await wait(()=>!cameraMove && pinned && !!document.querySelector('.pin') && z>1)
    await page.waitForTimeout(600)
    await frame()
    await test(()=>satellite.active && Math.abs(lon-105.2668)<.001 && Math.abs(lat+5.3971)<.001,'pencarian koordinat dan zoom')
    await click('#national')
    await wait(()=>!cameraMove && z===1)
    for(const [width,height] of [[390,844],[320,568],[844,390],[1280,720]]) {
      await page.setViewportSize({width,height})
      await page.waitForTimeout(450)
      await frame()
      await test(()=>['sat-time','sat-channel','sat-latest','sat-return','sat-toggle','sat-speed','sat-play','sat-range','sat-info']
        .every(id=>{
          const item=$(id), b=item.getBoundingClientRect()
          return b.left>=0 && b.right<=innerWidth+1 && b.bottom<=innerHeight+1 && b.width>0 && item.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2))
        }),'kontrol '+width)
      await shot(String(width))
    }
    await page.route('**/B08/TBB/**',r=>r.abort())
    await page.selectOption('#sat-channel','vapor')
    await wait(()=>$('sat-clock').textContent.includes('gagal dimuat'))
    await test(()=>$('sat-channel').value==='color' && $('sat-images').children.length===1,'kegagalan jaringan mempertahankan citra dan kanal terakhir')
    await page.unroute('**/B08/TBB/**')
    await click('#sat-latest')
    await frame()
    await click('#sat-return')
    assert.deepEqual(await page.evaluate(()=>[model,layer,times[step],following]),state)
    await test(()=>!satellite.active && !$('sat-images').childElementCount && getComputedStyle($('dock')).display!=='none','waktu dan lapisan prakiraan pulih')
    await click('#sat-toggle')
    await click('#layers [data-index="1"]')
    await test(()=>!satellite.active && layer===1,'klik lapisan saat citra dimuat')
    await page.emulateMedia({reducedMotion:'reduce'})
    await click('#play')
    await page.waitForFunction(n=>step!==n,await page.evaluate(()=>step))
    await test(()=>$('blend').hidden,'kurangi gerakan')
    await click('#play')
    assert.deepEqual(errors,[])
  } finally {await browser.close()}
}
check().catch(error=>{console.error(error);process.exitCode=1})
