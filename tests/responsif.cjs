// Sesuaikan ukuran viewport dan DPR dalam Chrome uji, tanpa menyentuh profil utama.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const fs=require('node:fs'), path=require('node:path')
const url=process.env.MAP_URL||'http://127.0.0.1:8123/'
const root=process.env.SHOTS
const sizes=[[1920,1080],[1600,900],[1366,768],[1280,720],[768,1024],[430,932],[390,844],[360,800]]
async function test() {
  const browser=await chromium.launch({channel:'chrome'})
  const faults=[]
  try {
    const ctx=await browser.newContext({reducedMotion:'reduce',timezoneId:'Asia/Jakarta'})
    const p=await ctx.newPage()
    const cdp=await ctx.newCDPSession(p)
    p.on('pageerror',e=>faults.push(e.message))
    await p.goto(url,{waitUntil:'domcontentloaded'})
    await p.waitForFunction(()=>typeof grid!=='undefined' && grid?.key==='gfs' && lastMap && cities.length && provinceParts.length,null,{timeout:50000})
    await p.evaluate(()=>document.fonts.ready)
    for(const mode of ['national','compact','full']) {
      if(mode==='compact') {
        await p.locator('#search').fill('-5.3971, 105.2668')
        await p.locator('#search').press('Enter')
      }
      if(mode==='full') await p.locator('#forecast-size').click()
      for(const [x,y] of sizes) for(const scale of [1,1.25,1.5,.8,.9,1.1]) {
        const width=Math.floor(x/scale),height=Math.floor(y/scale)
        await cdp.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:scale,mobile:false})
        await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(done)))))
        const errs=await p.evaluate(mode=>{
          const issues=[]
          const rect=e=>e.getBoundingClientRect()
          const items=['.brand','#search','#warnings','#model','#help','.identcloud','#settings','#layer-menu','#bmkg-layer','#cyclone-layer','#cyclone-list','#status','#scale','#now','#play','#play-speed','#time','#collapse']
          if(mode!=='national') items.push('#extra','#forecast-size','#source','#view-trend')
          if(document.documentElement.scrollWidth>innerWidth||document.documentElement.scrollHeight>innerHeight) issues.push('overflow')
          if(w!==map.clientWidth||h!==map.clientHeight||!lastMap) issues.push('canvas')
          const nodes=items.map(s=>[s,document.querySelector(s)])
          const meet=(a,b)=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>1 && Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1
          for(const [i,[sel,el]] of nodes.entries()){
            if(!el) { issues.push(sel+' missing'); continue }
            const a=rect(el)
            if(!a.width||!a.height||a.x<-.5||a.right>innerWidth+.5||a.bottom>innerHeight+.5)issues.push(sel+' outside')
            const front=document.elementFromPoint(a.left+a.width/2,a.top+a.height/2)
            if(sel!=='.brand' && !el.contains(front)) issues.push(sel+' covered '+(front?.id||front?.className||front?.localName))
            for(const [other,node] of nodes.slice(i+1)) if(node&&meet(a,rect(node))) issues.push(sel+' intersects '+other)
          }
          if(meet(rect($('when')),rect($('time')))) issues.push('timeline wrap')
          if(rect($('ticks')).bottom>rect(document.querySelector('.timeline')).bottom+1)issues.push('days outside')
          if(mode==='national'){
            const behind=provinceParts.some(p=>p.rings[0].some(([x,y])=>{
              const a=xpos(x),b=ypos(y)
              return a<0||a>w||b<0||b>h||mapControls.some(([l,t,r,bb])=>a>=l&&a<=r&&b>=t&&b<=bb)
            }))
            if(behind)issues.push('province hidden')
          }
          if(meet(rect($('credits')),rect($('scale')))) issues.push('credits')
          if(mode!=='national') {
            const pin=document.querySelector('.pin')
            if(!pin)issues.push('marker')
            else for(const sel of ['#tools','.map-keys','#scale','#layer-panel'])if(meet(rect(pin),rect(document.querySelector(sel))))issues.push('marker '+sel)
          }
          return issues
        },mode)
        const label=mode+'-'+x+'x'+y+'-'+scale*100
        if(errs.length)faults.push([label,errs])
        console.log(label,width+'x'+height,errs.length?errs.join(', '):'PASS')
        if(root&&(errs.length||([360,390,1366].includes(x)&&scale===1)||x===360&&scale===1.5)) {
          fs.mkdirSync(root,{recursive:true})
          const shot = await cdp.send('Page.captureScreenshot',{format:'png'})
          fs.writeFileSync(path.join(root,label+'.png'),Buffer.from(shot.data,'base64'))
        }
      }
    }
  } finally {await browser.close()}
  assert.deepEqual(faults,[])
}
test().catch(e=>{console.error(e.message);process.exitCode=1})
