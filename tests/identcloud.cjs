const {chromium}=require('playwright')
const assert=require('node:assert/strict')

async function check() {
  const browser=await chromium.launch({channel:'chrome'})
  const url=process.env.MAP_URL||'http://127.0.0.1:8125/website/'
  const page=await browser.newPage({timezoneId:'Asia/Jakarta',viewport:{width:390,height:844},reducedMotion:'reduce'})
  const errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  const at=new Date(Math.floor(Date.now()/10800000)*10800000+600000).toISOString()
  const link=(lat,lon,layer,at)=>url+'#'+new URLSearchParams({lat,lon,layer,at})
  const go=(...args)=>page.goto(link(...args),{waitUntil:'domcontentloaded'})
  const wait=()=>page.waitForFunction(()=>!location.hash && lastMap && grid?.key===model && rows[step] && pinned,null,{timeout:90000})
  try {
    await go(-5.3971,105.2668,'cloud',at)
    await wait()
    assert.ok(await page.evaluate(at=>layer===4 && selected.lat===-5.3971 && selected.lon===105.2668 && !following &&
      times[step]===Date.parse(at)-600000 && zone()==='WIB' && document.querySelector('.pin') && !preferPoint,at))
    console.log('PASS koordinat Lampung, waktu dan lapisan awan')
    await go(-2.5337,140.7181,'rain','2020-01-01T00:00:00.000Z')
    await wait()
    assert.ok(await page.evaluate(()=>layer===1 && zone()==='WIT' && step===0 && $('message').textContent.includes('di luar rentang')))
    console.log('PASS Jayapura, hujan dan waktu di luar rentang')
    await go(195,160,'wind',at)
    await page.waitForFunction(()=>$('message').textContent.includes('tidak valid'))
    assert.equal(await page.evaluate(()=>selected.lon),140.7181)
    console.log('PASS tautan salah tidak menggeser peta')
    await go(51.5074,-0.1278,'wind',at)
    await wait()
    assert.ok(await page.evaluate(()=>layer===0 && worldMode() && selected.world && selected.lat===51.5074))
    console.log('PASS dunia dan angin')
    await go(-5.3971,105.2668,'rain',at)
    await wait()
    assert.ok(await page.evaluate(()=>layer===1 && !worldMode() && selected.lat===-5.3971 && zone()==='WIB'))
    assert.deepEqual(errors,[])
    console.log('PASS kembali ke regional, tanpa exception')
  } finally {await browser.close()}
}
check().catch(e=>{console.error(e);process.exitCode=1})
