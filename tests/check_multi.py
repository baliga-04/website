"""Run on the built site, including actual decoder paths and all predictor IDs."""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import hashlib, functools, json, os, threading, struct, base64
from pathlib import Path
import numpy as np
from playwright.sync_api import sync_playwright
from backend import adaptive

class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*args):pass

def check_ecmwf_edges(page, model, resolution):
    """Keep the national grid over Melawi and use the same forecast on every margin."""
    page.set_viewport_size({'width':1280,'height':589})
    page.evaluate("layer=0;pickPoint(xpos(111.427),ypos(-1.098));refreshRows()")
    page.wait_for_function("z===1 && h===map.clientHeight && toLon(0)<82 && toLon(w)>153")
    page.wait_for_function("""[82,153].every(x=>interpAt(-4,x)?.resolution===.25
        && weatherTileAt({lon:x,lat:-4},times[step])?.paintSheet)""")
    page.wait_for_function("res=>interpAt(-1.098,111.427)?.resolution===res",arg=resolution)
    assert page.evaluate("""([key,res])=>{
        const t=times[step], owner=grid.backdrop
        if(model!==key||owner.meta.model!==key||owner.meta.run!==grid.meta.run||
           owner.meta.built!==grid.meta.built||interpAt(-1.098,111.427)?.resolution!==res)return false
        return [82,153].every(x=>{
            const pt={lon:x,lat:-4}, v=worldFineVector(pt,t), row=interpAt(pt.lat,x)
            const px=xpos(x),py=ypos(pt.lat)
            showProbe(px,py)
            // A working probe alone does not detect a clipped canvas.
            const rgb=surface.getImageData(px*surface.canvas.width/w,py*surface.canvas.height/h,1,1).data
            return !probe.hidden && probe.textContent.includes('0,25°') &&
                v?.every(Number.isFinite) && Math.abs(Math.hypot(...v)*.36-row.val)<1e-6 &&
                !(rgb[0]===25&&rgb[1]===55&&rgb[2]===72)
        })
    }""",[model,resolution]),model+' wind, probe or canvas clipped'
    page.set_viewport_size({'width':390,'height':844})
    page.evaluate('layer=1;go(nearest(times[step]+24*H));refreshRows()')
    page.wait_for_function("""w===390 && toLat(0)>20 && toLat(h)<-23 &&
        [20,-23].every(y=>interpAt(y,115)?.resolution===.25 && Number.isFinite(interpAt(y,115).val))""")
    assert page.evaluate('visibleWeather().every(s=>s.meta.model===model && s.meta.step===interval())')
    page.set_viewport_size({'width':1280,'height':800})
    page.evaluate('layer=0;go(nearest(Date.now()));refreshRows()')
    print('PASS',model,'Melawi, east/west wind and next-day north/south rain',flush=True)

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
    ifs_requests=[]
    p.on('request',lambda req:fine_requests.append(req.url) if '/gfs/fine/' in req.url else None)
    p.on('request',lambda req:ifs_requests.append(req.url) if '/ifs/fine/' in req.url else None)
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
    # Record the base-map phase synchronously, even on a fast local server.
    p.evaluate("""()=>{
        window.loadingChecks={paints:0,box:false,warning:false}
        const draw=surface.fillRect,stroke=surface.strokeRect,text=surface.fillText
        const loading=()=>model==='ifs'&&!lastMap
        surface.fillRect=function(...args){
            if(loading())loadingChecks.paints++
            return draw.apply(this,args)
        }
        surface.strokeRect=function(...args){
            if(model==='ifs'&&this.getLineDash().length)loadingChecks.box=true
            return stroke.apply(this,args)
        }
        surface.fillText=function(...args){
            if(loading()&&args[0]==='Di luar cakupan model')loadingChecks.warning=true
            return text.apply(this,args)
        }
    }""")
    for m,res in [('gfs',.13),('ifs',.1),('aifs',.25)]:
        print('Testing',m,flush=True)
        if m in ('ifs','aifs'):
            # Delay the global index beyond the first regional paint. A slow
            # connection must not leave blank strips while the center refines.
            p.set_viewport_size({'width':1280,'height':589})
            p.wait_for_function("h===map.clientHeight && toLon(0)<82 && toLon(w)>153")
            p.evaluate("""()=>{
                const original=worldCatalog
                const held=new Promise(resolve=>window.releaseIndex=resolve)
                worldCatalog=async (...args)=>{await held;return original(...args)}
                window.restoreIndex=()=>{worldCatalog=original;releaseIndex()}
            }""")
        if m!='gfs':p.select_option('#model',m)
        ready=f"grid?.key==='{m}'&&lastMap&&interpAt(lat,lon)?.resolution==={res}"
        p.wait_for_function(ready)
        reg=catalog['models'][m]
        packed=(site/'rolling-data'/reg['file']).read_bytes()
        ny,nx={'gfs':(55,109),'ifs':(57,113),'aifs':(113,225)}[m]
        edge=reg['edge']
        raw=adaptive.decode(packed[:edge['offset']],(len(reg['fields']),reg['count'],ny,nx),'zstd-adaptive')
        digest=p.evaluate("""async ()=>Array.from(new Uint8Array(await crypto.subtle.digest(
          'SHA-256',grid.values))).map(v=>v.toString(16).padStart(2,'0')).join('')""")
        assert digest==hashlib.sha256(raw).hexdigest(),m+' Python/browser mismatch'
        edge_raw=adaptive.decode(packed[edge['offset']:],(len(edge['fields']),reg['count'],edge['ny'],edge['nx']),'zstd-adaptive')
        edge_digest=p.evaluate("""async ()=>Array.from(new Uint8Array(await crypto.subtle.digest(
          'SHA-256',grid.edge.values))).map(v=>v.toString(16).padStart(2,'0')).join('')""")
        assert edge_digest==hashlib.sha256(edge_raw).hexdigest(),m+' edge decoder mismatch'
        if m in ('ifs','aifs'):
            for layer in (0,4):
                p.evaluate('i=>{layer=i;refreshRows()}',layer)
                assert p.evaluate("""!grid.backdrop&&[82,153].every(x=>{
                    const pt={lon:x,lat:-4}, row=interpAt(pt.lat,x)
                    const px=xpos(x),py=ypos(pt.lat)
                    showProbe(px,py)
                    const rgb=surface.getImageData(px*surface.canvas.width/w,py*surface.canvas.height/h,1,1).data
                    return row?.resolution===2 && Number.isFinite(row.val) && !probe.hidden &&
                        worldFineVector(pt,times[step])?.every(Number.isFinite) &&
                        !(rgb[0]===25&&rgb[1]===55&&rgb[2]===72)
                })"""),m+' missing edge before global catalog'
            p.evaluate('restoreIndex();layer=0;refreshRows()')
            print('PASS',m,'wind and cloud without global requests',flush=True)
        del raw,packed
        if m=='ifs':
            assert p.evaluate('loadingChecks.paints>0&&!loadingChecks.box&&!loadingChecks.warning'),p.evaluate('loadingChecks')
            assert reg['resolution']==.5 and reg['fine']['res']==.1
            assert len(ifs_requests)<len(reg['fine']['days'])*15, 'IFS loaded every day for every tile'
            p.wait_for_function('rows.every(row=>row?.resolution===.1)')
            name,count,ny,nx,digest=p.evaluate("""async ()=>{
                const spec=finePointSpec(grid.meta,selected,times[step]), d=cachedWeather(spec)
                const bytes=await crypto.subtle.digest('SHA-256',d.values)
                return [spec.url,d.meta.count,d.shape.ny,d.shape.nx,
                    Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,'0')).join('')]
            }""")
            decoded=adaptive.decode((site/name).read_bytes(),(len(reg['fields']),count,ny,nx),'zstd-adaptive')
            assert hashlib.sha256(decoded).hexdigest()==digest, 'IFS 0.10 Python/browser mismatch'
            assert p.evaluate("""(()=>{
                const spec=finePointSpec(grid.meta,{lon:146,lat:12},times[step])
                return spec.x===4&&spec.y===2&&spec.shape.ny===57&&spec.shape.nx===113
            })()""")
            print('PASS IFS preview, partial downloads, 0.10 decoder and forecast',flush=True)
        if m in ('ifs','aifs'):
            check_ecmwf_edges(p,m,res)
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
