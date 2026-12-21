"""Run on the built site, including actual decoder paths and all predictor IDs."""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import hashlib, functools, json, os, threading, struct, base64
from pathlib import Path
import numpy as np
from playwright.sync_api import sync_playwright
from backend import adaptive

class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*args):pass

site=Path('_site')
catalog=json.loads((site/'rolling-data/index.json').read_text())
handler=functools.partial(Quiet,directory=str(site))
server=ThreadingHTTPServer(('127.0.0.1',0),handler)
threading.Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_port}/'
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--disable-dev-shm-usage'])
    p=browser.new_page(viewport={'width':1280,'height':800},reduced_motion='reduce')
    p.set_default_timeout(45000)
    errors=[]
    fine_requests=[]
    p.on('request',lambda req:fine_requests.append(req.url) if '/gfs/fine/' in req.url else None)
    p.on('pageerror',lambda err:errors.append(str(err)))
    p.on('console',lambda msg:print(msg.text[:200],flush=True) if msg.type=='warning' else None)
    p.route('**/*',lambda route:route.continue_() if route.request.url.startswith(base) else route.abort())
    p.add_init_script(f'Date.now=()=>{catalog["built"]}*1000')
    p.goto(base)
    a=np.random.default_rng(1).integers(-32768,32768,(3,13,17),dtype=np.int16)
    a[0,0,:3]=[-32768,0,32767]
    blocks=[]
    for i,kind in enumerate(adaptive.TRANSFORMS):
        b=adaptive.zpack(a,kind)
        blocks.append(struct.pack('<BI',i,len(b))+b)
    actual=p.evaluate("""async data=>Array.from(new Int16Array(await unpackWeather(
       Uint8Array.from(atob(data),v=>v.charCodeAt(0)).buffer,[8,3,13,17])))""",
       base64.b64encode(b''.join(blocks)).decode())
    assert actual==a.flatten().tolist()*8
    p.wait_for_function("worldMode() && grid?.meta.model==='gfs' && lastMap")
    assert p.evaluate('toLon(0)<=60 && toLon(w)>=158 && toLat(h)<=-45 && toLat(0)>=30')
    assert not fine_requests, 'Fine data downloaded before zoom'
    for _ in range(7):
        p.click('#plus')
    p.wait_for_function("grid?.key==='gfs' && lastMap && interpAt(lat,lon)?.resolution===.13")
    snapshot=p.evaluate("""async ()=>{
        const s=finePointSpec(grid.meta,{lon,lat},times[step]), tile=cachedWeather(s)
        const bytes=await crypto.subtle.digest('SHA-256',tile.values)
        return [s.url,tile.meta.count,tile.shape.ny,tile.shape.nx,
                Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,'0')).join('')]
    }""")
    name,count,ny,nx,digest=snapshot
    fine=adaptive.decode((site/name).read_bytes(),(10,count,ny,nx),'zstd-adaptive')
    assert hashlib.sha256(fine).hexdigest()==digest, 'GFS 0.13 Python/browser mismatch'
    assert len(fine_requests)<120, 'Unnecessary full-day GFS download'
    p.click('#national')
    # Full-width ID view with the forecast panel open. Both margins are
    # outside the original 90..146 grid and inside the Indo-Pacific tiles.
    p.set_viewport_size({'width':1280,'height':579})
    p.evaluate("layer=1;pickPoint(xpos(106.754),ypos(-4.924));refreshRows()")
    p.wait_for_function("model==='gfs' && z===1 && h===map.clientHeight && toLon(0)<82 && toLon(w)>153")
    p.wait_for_function("""[82,153].every(x=>interpAt(-4,x)?.resolution===.13
        && Number.isFinite(interpAt(-4,x).val)
        && worldFineVector({lon:x,lat:-4},times[step])?.every(Number.isFinite))""")
    assert p.evaluate("""[82,153].every(x=>{
        showProbe(xpos(x),ypos(-4))
        return !probe.hidden && probe.textContent.includes('0,13°')
    })""")
    print('PASS GFS ID, rain and wind across both margins',flush=True)
    p.set_viewport_size({'width':1280,'height':800})
    p.evaluate('layer=0;refreshRows()')
    for m,res in [('gfs',.13),('ifs',.1),('aifs',.25)]:
        print('Testing',m,flush=True)
        if m!='gfs':p.select_option('#model',m)
        ready=f"grid?.key==='{m}'&&lastMap&&interpAt(lat,lon)?.resolution==={res}"
        p.wait_for_function(ready)
        reg=catalog['models'][m]
        packed=(site/'rolling-data'/reg['file']).read_bytes()
        ny,nx={'gfs':(55,109),'ifs':(281,561),'aifs':(113,225)}[m]
        raw=adaptive.decode(packed,(len(reg['fields']),reg['count'],ny,nx),'zstd-adaptive')
        digest=p.evaluate("""async ()=>Array.from(new Uint8Array(await crypto.subtle.digest(
          'SHA-256',grid.values))).map(v=>v.toString(16).padStart(2,'0')).join('')""")
        assert digest==hashlib.sha256(raw).hexdigest(),m+' Python/browser mismatch'
        del raw,packed
        p.click('#world-view')
        globe=f"worldMode()&&grid?.meta.model==='{m}'&&lastMap"
        p.wait_for_function(globe)
        assert p.input_value('#model')==m
        assert p.evaluate('times.length')==(28 if m=='aifs' else 56)
        assert p.evaluate("hasLayer(layers.findIndex(a=>a[6]==='convective_inhibition'))")==('convective_inhibition' in p.evaluate('grid.meta.fields'))
        if m=='gfs':
            p.evaluate('z=24;lon=145;lat=-35;paint();pickPoint(w/2,h/2)')
            p.wait_for_function("rows[step]?.resolution===.13 && rows.every(r=>r?.resolution===.13)")
            assert p.evaluate('worldMode() && Number.isFinite(rows[step][0])')
            assert p.evaluate('finePointSpec(grid.meta,{lon:159,lat:-35},times[step])===null')
            print('PASS GFS 0.13 Australia, seven-day point series',flush=True)
        p.evaluate('z=6;lon=0;lat=30;pickPoint(xpos(0),ypos(30));paint()')
        p.wait_for_function('rows[step]?.resolution===.25&&Number.isFinite(rows[step][0])')
        p.evaluate('z=18;lon=117;lat=-3;pickPoint(xpos(117),ypos(-3));go(nearest(Date.now()+3*H));paint()')
        at=p.evaluate('times[step]')
        p.click('#plus')
        p.wait_for_function(ready)
        assert p.input_value('#model')==m and p.evaluate('times[step]')==at
        p.evaluate('z=1;paint();zoom(.8)')
        p.wait_for_function(globe)
        assert p.input_value('#model')==m
        p.click('#national')
        p.wait_for_function(ready)
        print('PASS',m,res,flush=True)
    p.click('#world-view')
    p.wait_for_function(globe)
    p.select_option('#model','ifs')
    p.wait_for_function("grid?.meta.model==='ifs'&&worldMode()&&lastMap")
    assert not errors,errors
    browser.close()
server.shutdown()
