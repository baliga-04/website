"""Build in a fresh CI directory. Never publish a partial snapshot."""
from concurrent.futures import ThreadPoolExecutor
import hashlib, itertools, json, os, shutil, time
from pathlib import Path
import numpy as np
from . import gfs_open as g, ecmwf_spatial as e, adaptive as codec, rolling as r

SITE=Path('_site')
MODE='zstd-adaptive'
MAX_SITE_BYTES=800_000_000
FINE_CELLS=64
IFS_FINE_CELLS=112
IFS_PREVIEW_STRIDE=5
EDGE=dict(west=44,south=-65,nx=69,ny=66,res=2)

def fine_catalog(model='gfs'):
    if model=='ifs':
        ny,nx=e.REGION_SHAPE
        return dict(bounds=[90,-16,146,12],west=90,south=-16,nx=nx,ny=ny,
                    res=.1,cells=IFS_FINE_CELLS,days=[])
    if model!='gfs':
        raise ValueError('Unsupported fine model')
    return dict(bounds=g.FINE_BOUNDS,west=round(float(g.FINE_LON[0]),2),
                south=round(float(g.FINE_LAT[0]),2),nx=len(g.FINE_LON),ny=len(g.FINE_LAT),
                res=g.REGIONAL_STEP,cells=FINE_CELLS,days=[])

def save_fine_day(folder, index, batch, data, pool, *, model='gfs'):
    """One shared node on each seam. The final row and column may be shorter."""
    spec=fine_catalog(model)
    cells=spec['cells']
    if data.ndim!=4 or data.shape[1:]!=(len(batch),spec['ny'],spec['nx']):
        raise ValueError(f'{model} fine geometry')
    if model=='gfs' and data.shape[0]!=len(g.F):
        raise ValueError('GFS fine fields')
    if model=='ifs' and not len(e.CORE)<=data.shape[0]<=len(e.CORE)+len(e.OPTIONAL):
        raise ValueError('IFS fine fields')
    def tile(origin):
        y,x=origin
        name=f'fine/{index}/{y//cells:02}-{x//cells:02}-@.bin'
        return save(folder,name,data[:,:,y:y+cells+1,x:x+cells+1])
    origins=itertools.product(range(0,data.shape[2]-1,cells),range(0,data.shape[3]-1,cells))
    return dict(first=batch[0],count=len(batch),hashes=list(pool.map(tile,origins)))

def ifs_preview(frame):
    # Keep both endpoints and all fields, including regional-only CIN.
    return frame[...,::IFS_PREVIEW_STRIDE,::IFS_PREVIEW_STRIDE].copy()

def indonesia_preview(frame):
    # Satu dari empat simpul per sumbu. Salin agar seluruh bidang dapat dilepas.
    return frame[:,g.Y0:g.Y0+217:4,g.X0:g.X0+433:4].copy()

def edge_preview(overview):
    """Exact nodes of the 1° overview, from 44°E to 180°E and 65°S to 65°N."""
    if overview.shape[-2:]!=(181,361):
        raise ValueError('Overview geometry')
    y,x=EDGE['south']+90,EDGE['west']+180
    stride=EDGE['res']
    return overview[...,y:y+EDGE['ny']*stride:stride,x:x+EDGE['nx']*stride:stride]

def save_grids(root,name,*arrays):
    # Each grid remains an independent adaptive stream. One digest covers the
    # complete response, including the preview when present.
    parts=[codec.encode(a,MODE) for a in arrays]
    blob=b''.join(parts)
    digest=hashlib.sha256(blob).hexdigest()
    path=root/name.replace('@',digest[:16])
    path.parent.mkdir(parents=True,exist_ok=True)
    path.write_bytes(blob)
    disk=path.read_bytes()
    if hashlib.sha256(disk).hexdigest()!=digest:
        raise ValueError(str(path))
    start=0
    for a,part in zip(arrays,parts):
        end=start+len(part)
        if not np.array_equal(codec.decode(disk[start:end],a.shape,MODE),a):
            raise ValueError(str(path))
        start=end
    return digest,len(parts[0])

def save(root,name,a):
    return save_grids(root,name,a)[0]

def save_regional(root,reg,arr,edge,fields):
    if arr.shape[:2]!=(len(reg['fields']),reg['count']):
        raise ValueError('Regional timing')
    if edge.shape!=(len(fields),reg['count'],EDGE['ny'],EDGE['nx']):
        raise ValueError('Regional edge geometry')
    m=reg['model']
    digest,offset=save_grids(root,m+'-@.bin',arr,edge)
    reg.update(file=m+'-'+digest[:16]+'.bin',sha256=digest,
               edge=dict(EDGE,offset=offset,fields=list(fields)))

def meta(m, now, ref, fields, times, res):
    step=r.STEPS[m]
    if not 0<=now-ref<108000 or any(b-a!=step*3600 for a,b in zip(times,times[1:])):
        raise ValueError('Cycle or time gap')
    return dict(model=m,codec=MODE,built=now,run=ref,first=times[0],step=step,
                count=len(times),cycleEnd=times[-1]+step*3600,missing=-32768,
                cycles=[g.cycle_for(t,ref) for t in times],fields=list(fields),resolution=res)

def build(m, now, pool, network):
    step=r.STEPS[m]
    local=e.window(now,step,True)
    times=sorted(set(local)|set(e.window(now,step)))
    folder=SITE/'global-data'/m
    if m=='gfs':
        ref=g.choose_cycle(now,times)
        fields=g.F
    else:
        src=e.get_meta(e.IFS if m=='ifs' else e.AIFS)
        high=e.get_meta('ecmwf_ifs') if m=='ifs' else src
        ref=min(src['reference'],high['reference'])
        e.check_forecast(src,ref,times)
        fields=e.field_plan(src)[0]
        if m=='ifs':
            e.check_forecast(high,ref,local)
            regional=e.field_plan(high)[0]
    world=meta(m,now,ref,fields,times,.25)
    world.update(version=3,days=[])
    if m=='gfs':
        world['fine']=fine_catalog()
    elif m=='ifs':
        regional_fine=fine_catalog('ifs')
    region=[]
    edges=[]
    for i,(_,group) in enumerate(itertools.groupby(times,lambda t:t//86400)):
        batch=list(group)
        def read(t):
            if m=='gfs':
                a,b,_=g.frame(t,ref,network,True,expanded=True)
            else:
                a=e.frame(src,ref,t,False,fields)[0]
                b=None
                if t in local:
                    b=e.frame(high,ref,t,True,regional)[0] if m=='ifs' else a[:,296:409,1080:1305].copy()
            return a,b
        frames=list(pool.map(read,batch))
        if m=='gfs':
            fine=np.stack([b for _,b in frames],axis=1)
            world['fine']['days'].append(save_fine_day(folder,i,batch,fine,pool))
            del fine
            region.extend(indonesia_preview(b) for t,(_,b) in zip(batch,frames) if t in local)
        elif m=='ifs':
            # Only local frames have the 0.10° fields. Their UTC day indices can
            # differ from the global catalog near a local midnight.
            local_batch=[t for t in batch if t in local]
            if local_batch:
                fine=np.stack([b for t,(_,b) in zip(batch,frames) if t in local],axis=1)
                days=regional_fine['days']
                days.append(save_fine_day(folder,len(days),local_batch,fine,pool,model='ifs'))
                region.extend(ifs_preview(b) for t,(_,b) in zip(batch,frames) if t in local)
                del fine
        else:
            region.extend(b for t,(_,b) in zip(batch,frames) if t in local)
        a=np.stack([v[0] for v in frames],axis=1)
        del frames
        if a.shape!=(len(fields),len(batch),721,1441) or not np.array_equal(a[...,0],a[...,-1]):
            raise ValueError('Global geometry')
        overview=a[:,:,::4,::4]
        preview=save(folder,f'overview/{i}-@.bin',overview)
        # Copy only the local slots of the cropped view; do not retain a whole
        # global day or fill out local dates with another model's data.
        crop=edge_preview(overview)
        edges.extend(crop[:,j].copy() for j,t in enumerate(batch) if t in local)
        del crop,overview
        def tile(j):
            y,x=divmod(j,24)
            return save(folder,f'tiles/{i}/{y:02}-{x:02}-@.bin',a[:,:,y*60:y*60+61,x*60:x*60+61])
        hashes=list(pool.map(tile,range(288)))
        world['days'].append(dict(first=batch[0],count=len(batch),overview=preview,hashes=hashes))
        del a
        print(m,e.iso(batch[0]),len(batch),'frames verified',flush=True)
    (folder/'index.json').write_text(json.dumps(world))
    res,shape={'gfs':(.52,(55,109)),'ifs':(.5,(57,113)),'aifs':(.25,(113,225))}[m]
    reg=meta(m,now,ref,regional if m=='ifs' else fields,local,res)
    if m=='gfs':
        reg['fine']=world['fine']
    elif m=='ifs':
        reg['fine']=regional_fine
    arr=np.stack(region,axis=1)
    if arr.shape!=(len(reg['fields']),len(local),*shape):raise ValueError('Regional geometry')
    save_regional(SITE/'rolling-data',reg,arr,np.stack(edges,axis=1),fields)
    return reg

def main():
    now=int(time.time())
    shutil.copytree('frontend',SITE,ignore=shutil.ignore_patterns('rolling-data','output','global-data','*.bak','__pycache__'))
    index=SITE/'index.html'
    index.write_text(index.read_text().replace('<meta charset="utf-8" />','<meta charset="utf-8" /><script>globalThis.multiWeather=true</script>'))
    with ThreadPoolExecutor(4) as pool,ThreadPoolExecutor(16) as net:
        models={m:build(m,now,pool,net) for m in r.STEPS}
    (SITE/'rolling-data/index.json').write_text(json.dumps(dict(version=5,built=now,models=models)))
    (SITE/'rolling-data/version.json').write_text(json.dumps(dict(built=now)))
    size=sum(p.stat().st_size for p in SITE.rglob('*') if p.is_file())
    print(f'::notice::Ukuran situs {size/1e6:.2f} MB, batas {MAX_SITE_BYTES/1e6:.0f} MB')
    if 'GITHUB_STEP_SUMMARY' in os.environ:
        with open(os.environ['GITHUB_STEP_SUMMARY'],'a') as f:
            print(f'### GFS + IFS + AIFS\n\nUkuran situs {size/1e6:.2f} MB / {MAX_SITE_BYTES/1e6:.0f} MB',file=f)
    if size>MAX_SITE_BYTES:raise ValueError('Ukuran situs melebihi batas')

if __name__=='__main__':main()
