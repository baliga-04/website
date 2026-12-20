const {chromium} = require('playwright')
const assert = require('node:assert/strict')
const path = require('node:path')
const base = process.env.MAP_URL || 'http://127.0.0.1:8125/website/'

async function test(browser, mobile) {
  const viewport = mobile ? {width:390, height:844} : {width:1366, height:768}
  const p = await browser.newPage({viewport,hasTouch:mobile,reducedMotion:'no-preference',timezoneId:'Asia/Jakarta'})
  const errors = []
  p.on('pageerror', e=>errors.push(e.message))
  const click = s => mobile ? p.locator(s).first().tap() : p.locator(s).first().click()
  const settled = () => p.waitForFunction(()=>!cameraMove && !dockMotion && h===map.clientHeight)
  const check = async (fn, name) => {
    assert.ok(await p.evaluate(fn),name)
    console.log('PASS',viewport.width,name)
  }
  const shot = async name => {
    if (process.env.SHOTS) await p.screenshot({path:path.join(process.env.SHOTS,name+'-'+viewport.width+'.png')})
  }
  await p.goto(base,{waitUntil:'domcontentloaded'})
  await p.waitForFunction(()=>grid?.key==='gfs' && lastMap && cities.length && provinceParts.length,null,{timeout:100000})
  await p.evaluate(()=>document.fonts.ready)
  await p.fill('#search','-5.3971, 105.2668')
  await p.evaluate(()=>{
    window.framesSeen=[]
    function record(t) {
      if (cameraMove) framesSeen.push([Math.round(t),cameraMove.position.z,z])
      if (!framesSeen.length || cameraMove) requestAnimationFrame(record)
    }
    requestAnimationFrame(record)
  })
  await p.locator('#search').press('Enter')
  await settled()
  const frames = await p.evaluate(()=>framesSeen)
  console.log('Jumlah bingkai dan rentang waktu',frames.length,frames.at(-1)?.[0]-frames[0]?.[0])
  assert.ok(frames.some(([,scale,end])=>scale>1 && scale<end))
  assert.ok(frames.every(([,scale],i)=>i===0 || frames[i-1][1]<=scale))
  await check(()=>pinned&&Math.abs(lon-105.2668)<.00001&&Math.abs(lat+5.3971)<.00001,'lokasi dan zoom halus')
  await p.evaluate(()=>{window.prevZoom=z; $('plus').click();$('plus').click();$('minus').click()})
  await settled()
  await check(()=>Math.abs(z-prevZoom*1.4)<1e-7,'zoom beruntun')
  await p.evaluate(()=>{$('minus').click();map.dispatchEvent(new WheelEvent('wheel',{deltaY:-32,clientX:220,clientY:230}))})
  await check(()=>!cameraMove&&Number.isFinite(lon),'roda tetikus mengambil alih')
  await click('#layers [data-index="1"]')
  await p.evaluate(()=>{$('forecast-size').click();window.animated=!!dockMotion})
  await settled()
  await check(()=>animated&&$('dock').dataset.mode==='full'&&$('detail').offsetHeight>0,'panel lengkap')
  await p.evaluate(()=>{$('collapse').click();$('collapse').click();$('collapse').click()})
  await settled()
  await check(()=>$('dock').classList.contains('mini')&&!$('detail').offsetHeight&&!$('detail').inert,'tutup berulang')
  await click('#collapse')
  await settled()
  await check(()=>!$('dock').classList.contains('mini')&&$('detail').offsetHeight>0,'buka kembali')
  await click('#view-trend')
  await click('#trend [data-step]:nth-child(5)')
  await p.waitForTimeout(330)
  await check(()=>step%8===4 && $('time').value===String(step) && document.querySelector('#trend [aria-pressed=true] b').innerText===amountText(rows[step][1]),'grafik, jam dan nilai hujan')
  await check(()=>{
    const rail = document.querySelector('.time-rail')
    const thumb = getComputedStyle(rail,'::after')
    return Math.abs(parseFloat(thumb.left)-rail.clientWidth*step/(times.length-1))<1 &&
      Math.abs(rail.getBoundingClientRect().top+parseFloat(thumb.top)-$('time').getBoundingClientRect().top-$('time').clientHeight/2)<1
  },'posisi penunjuk waktu')
  await shot('tren')
  await click('#help')
  await check(()=>$('modal').open,'dialog keterangan')
  await p.keyboard.press('Escape')
  await p.evaluate(()=>{$('plus').click();$('forecast-size').click()})
  await p.emulateMedia({reducedMotion:'reduce'})
  await settled()
  await check(()=>{ $('minus').click(); $('collapse').click(); return lessMotion.matches&&!cameraMove&&!dockMotion&&$('dock').classList.contains('mini') },'gerak dikurangi saat berjalan')
  await click('#collapse')
  await click('#view-trend')
  await p.emulateMedia({reducedMotion:'no-preference'})
  await click('#national')
  await settled()
  await check(()=>z===1&&h===map.clientHeight&&map.clientWidth===w,'kembali nasional')
  await shot('nasional')
  await p.evaluate(()=>{
    choose(freePoint(-5.3971,105.2668))
    stopCamera()
    choose(freePoint(-2.5337,140.7181))
    window.farMove = !!cameraMove
  })
  await settled()
  await check(()=>farMove && Math.abs(selected.lon-140.7181)<.001 && document.querySelector('.pin'),'pindah antarpulau')
  await p.evaluate(()=>{
    $('plus').click()
    window.zoomBeforeTouch = cameraMove.position.z
  })
  const box = await p.locator('#map').boundingBox()
  await p.mouse.move(box.x+box.width*.48,box.y+box.height*.56)
  await p.mouse.down()
  await p.mouse.move(box.x+box.width*.54,box.y+box.height*.57,{steps:3})
  await p.mouse.up()
  await check(()=>!cameraMove&&z>=zoomBeforeTouch&&Number.isFinite(lon),'geser saat animasi')
  assert.deepEqual(errors,[])
  await p.close()
}

;(async()=>{
  const b = await chromium.launch({channel:'chrome'})
  try {
    await test(b,false)
    await test(b,true)
  } finally {await b.close()}
})().catch(e=>{console.error(e); process.exitCode=1})
