const assert = require('node:assert/strict')
const { chromium } = require('playwright')
const fs = require('node:fs'), path = require('node:path')
const url = process.env.MAP_URL || 'http://127.0.0.1:8123/'
const root = process.env.SHOTS
async function test(browser,mobile) {
  const p=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1366,height:768}, hasTouch:mobile,
    reducedMotion:'reduce',timezoneId:'Asia/Jakarta'})
  const log=[]
  p.on('pageerror',e=>log.push(e.message))
  p.setDefaultTimeout(12500)
  const check = async (fn,label) => {
    assert.ok(await p.evaluate(fn),label)
    console.log('PASS',mobile?'ponsel':'desktop',label)
  }
  const press = s => mobile?p.locator(s).first().tap():p.locator(s).first().click()
  const shot = async n => {
    if(!root)return
    fs.mkdirSync(root,{recursive:true})
    await p.screenshot({path:path.join(root,n+(mobile?'-ponsel':'')+'.png')})
  }
  const ready = ()=>p.waitForFunction(()=>grid?.key==='gfs'&&lastMap&&cities.length&&provinceParts.length,null,{timeout:50000})
  await p.addInitScript(()=>{
    // Jangan mengubah clipboard sistem selama pengujian.
    Object.defineProperty(navigator,'clipboard',{value:{async writeText(s){window.copied=s}}})
  })
  await p.goto(url,{waitUntil:'domcontentloaded'})
  await ready()
  await p.evaluate(()=>document.fonts.ready)
  await check(()=>Array.from(document.fonts).some(f=>f.family.includes('IBM Plex Sans')&&f.status==='loaded'),'IBM Plex Sans lokal')
  await press('#settings')
  await p.selectOption('#layer-mode','expanded')
  await press('#close')
  await check(()=>$('layer-panel').dataset.mode==='expanded','preferensi tampilan')
  await press('#layer-menu')
  await press('#layer-menu')
  await press('#help')
  await check(()=>$('modal').open && $('reload'),'bantuan sumber data')
  await check(()=>{
    const t = times[step]
    const m = grid.meta
    const run = m.cycles[(t / 1000 - m.first) / (3600 * m.step)]
    const d = new Date(run * 1000).toISOString()
    const label = d.slice(8,10) + '/' + d.slice(5,7) + ' ' + d.slice(11,13) + 'Z'
    const help = $('dialog-body').textContent
    return help.includes(label) && help.includes(stamp(t)) && help.includes(stamp(t - 3 * H))
  },'siklus rujukan UTC dan rentang hujan pada jam terpilih')
  await press('#reload')
  await ready()
  for(const id of ['#status','#warnings','#cyclone-list']) {
    await press(id)
    await check(()=>$('modal').open && $('dialog-body').textContent.length>10,id+' membuka keterangan')
    await p.keyboard.press('Escape')
  }
  if(!mobile) {
    for(const n of ['Makassar','Bandar Lampung']) {
      await p.getByRole('button',{name:n,exact:true}).and(p.locator('#quick-cities button')).click()
      assert.ok(await p.evaluate(n=>selected.name.includes(n),n))
      if(n==='Makassar') {
        await p.evaluate(()=>{localStorage.removeItem('itera.peta.v1')})
        await press('#settings');await Promise.all([p.waitForEvent('domcontentloaded'),press('#reset-map')]);await ready()
      }
    }
    await check(()=>pinned&&selected.code==='18.71','pintasan kota')
  }
  await p.fill('#search','-5.3971, 105.2668')
  await press('#hits .search-item')
  await press('#layers button[data-index="1"]')
  await p.waitForTimeout(480)
  await press('#copy-coords')
  await check(()=>window.copied==='-5.3971, 105.2668','koordinat ke antarmuka clipboard uji')
  await press('#view-trend')
  await check(()=>$('table').hidden && !$('trend').hidden && $('trend').querySelectorAll('[data-step]').length===8,'tren 8 langkah')
  await press('#trend [data-day="1"]')
  await press('#trend [data-day="-1"]')
  await press('#trend [data-step]:nth-child(5)')
  await check(()=>step%8===4 && String(step)===$('time').value && document.querySelector('#trend [aria-pressed=true] b').innerText===amountText(rows[step][1]),'pilih jam grafik dan sinkronisasi hujan')
  await p.locator('#trend [aria-pressed=true]').press('ArrowRight')
  await check(()=>step%8===5,'panah grafik')
  await p.waitForTimeout(350)
  await p.reload({waitUntil:'domcontentloaded'}); await ready()
  await check(()=>$('dock').classList.contains('chart') && $('table').hidden,'pemulihan tren')
  await press('#trend [data-step]:nth-child(6)')
  await p.waitForTimeout(700); await shot('tren')
  await press('#layers button[data-index="2"]')
  await check(()=>document.querySelector('.trend-head').textContent.includes('Suhu'),'perubahan parameter grafik')
  await press('#view-trend')
  await check(()=>!$('table').hidden && $('trend').hidden,'kembali ke tabel')
  if(!mobile) {
    await p.mouse.move(510,330)
    await check(()=>!$('probe').hidden && $('scale').hasAttribute('data-probe'),'kursor dan tanda legenda')
    const z0=await p.evaluate(()=>z)
    await press('#plus'); await press('#minus')
    assert.ok(Math.abs((await p.evaluate(()=>z))-z0)<1e-6)
    const [x,y]=await p.evaluate(()=>{
      for(const x of [485,622,811,940]) for(const y of [311,357,291]) {
        const top=document.elementFromPoint(x,y)
        if(map.contains(top)&&!top.closest('button')) return [x,y]
      }
      throw Error('Area geser tidak ditemukan')
    })
    await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(x+52,y+27,{steps:6});await p.mouse.up()
    await check(()=>Math.abs(lon-selected.lon)>.01,'zoom masuk, keluar dan geser')
  }
  await press('#extra')
  for(const tab of ['graph','bmkg','era','compare']) {
    await press('[data-tab="'+tab+'"]')
    assert.equal(await p.locator('[data-tab="'+tab+'"]').getAttribute('aria-pressed'),'true')
    if(tab==='era')await p.waitForFunction(()=>!$('result').textContent.startsWith('Memuat'),null,{timeout:26000})
    console.log('PASS tab',tab,(await p.innerText('#result')).slice(0,62))
  }
  await press('[data-tab="graph"]')
  await press('[data-jump]')
  await check(()=>!$('modal').open && $('time').value===String(step),'meteogram memilih jam')
  await press('#now')
  await press('#national')
  await check(()=>z===1 && !worldMode(),'cakupan nasional')
  await p.fill('#search','51.5074, -0.1278')
  await press('#hits .search-item')
  await check(()=>worldMode() && selected.world && Math.abs(lat-51.5074)<.001,'pencarian koordinat dunia')
  await press('#national')
  await ready()
  assert.deepEqual(log,[])
  await p.close()
}
;(async()=>{const browser=await chromium.launch({channel:'chrome'})
  try {await test(browser,false);await test(browser,true)}
  finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
