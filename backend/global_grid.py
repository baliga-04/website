"""GFS Open-Meteo 0,25° global dan 0,13° regional dalam satu snapshot.
Overview/tiles per hari UTC; cache hanya hari historis dengan asal siklus identik.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor
import gzip
import hashlib
import json
from pathlib import Path
import re
import shutil
import tempfile
import time
import numpy as np
from . import gfs_open as om, rolling as r

ROOT = r.ROOT
H, D, STEP = 3600, 86400, 10800
NX, NY, OX, OY = 1441, 721, 361, 181
TILE, CELLS, COLS, ROWS = 15, 61, 24, 12
DAYS, PER_DAY, COUNT = 7, 8, 56
BOUNDS = [-180,-90,180,90]
FIELDS = list(om.F)
CAP = 450_000_000
RNY,RNX=len(om.RLAT),len(om.RLON)
CACHE_SCHEMA=om.METHOD
HASH=re.compile(r'[a-f0-9]{64}')

def window(now):
    first=int(now)//D*D-3*D
    return list(range(first,first+DAYS*D,STEP))

def tile_name(day,x,y,digest):
    return f'tiles/{day}/{y:02d}-{x:02d}-{digest[:16]}.bin'

def overview_name(day,digest):
    return f'overview/{day}-{digest[:16]}.bin'

def put(folder,raw,filename):
    blob=gzip.compress(raw,compresslevel=3,mtime=0)
    digest=hashlib.sha256(blob).hexdigest()
    path=folder/filename(digest); path.parent.mkdir(parents=True,exist_ok=True)
    path.write_bytes(blob)
    return digest,len(blob)

def block(path,digest,shape):
    if not isinstance(digest,str) or not HASH.fullmatch(digest):
        raise ValueError('Hash tidak valid')
    blob=path.read_bytes()
    if hashlib.sha256(blob).hexdigest()!=digest: raise ValueError('Hash salah: '+path.name)
    size=int(np.prod(shape))*2
    with gzip.open(path,'rb') as f: raw=f.read(size+1)
    if len(raw)!=size: raise ValueError('Panjang data salah')
    a=np.frombuffer(raw,dtype='<i2').reshape(shape)
    check_values(a)
    return a

def check_values(a):
    for name,v in zip(FIELDS,a):
        spec=r.FIELD_SPECS[name]; missing=v==-32768
        if missing.any() and (name not in ('cape','shortwave_radiation') or missing.all(axis=(-2,-1)).any()):
            raise ValueError('Sel kosong '+name)
        lo=spec.get('clip_min',spec['lo'])*spec['scale']; hi=spec.get('clip_max',spec['hi'])*spec['scale']
        if (((v<lo)|(v>hi))&~missing).any(): raise ValueError('Batas '+name)

def cycle_list(first,ref,count=PER_DAY):
    return [om.cycle_for(first+i*STEP,ref) for i in range(count)]

def verify_day(folder,d,day,regional=None):
    """Verifikasi hari lengkap; cek seam, overview, dan titik berimpit bila regional ada."""
    if len(day['hashes'])!=COLS*ROWS: raise ValueError('Jumlah tile salah')
    digest=day['overview']
    overview=block(folder/overview_name(d,digest),digest,(len(FIELDS),PER_DAY,OY,OX))
    expected={overview_name(d,digest)}
    if not np.array_equal(overview[...,0],overview[...,-1]): raise ValueError('Seam overview')
    north={}
    for y in range(ROWS):
        west=first=None
        for x in range(COLS):
            digest=day['hashes'][y*COLS+x]; name=tile_name(d,x,y,digest);expected.add(name)
            a=block(folder/name,digest,(len(FIELDS),PER_DAY,CELLS,CELLS))
            if x==0: first=a[...,0].copy()
            elif not np.array_equal(west,a[...,0]): raise ValueError('Seam timur/barat')
            if x==COLS-1 and not np.array_equal(first,a[...,-1]): raise ValueError('Seam dateline')
            if y and not np.array_equal(north[x],a[...,0,:]): raise ValueError('Seam lintang')
            west=a[...,-1].copy();north[x]=a[...,-1,:].copy()
            if not np.array_equal(a[:,:,::4,::4],overview[:,:,15*y:15*y+16,15*x:15*x+16]):
                raise ValueError('Overview/tile tidak konsisten')
            if regional is not None:
                # .13 dan .25 berimpit tiap 3.25°; cek seluruh titik berimpit.
                gy=np.arange(9)*13+296; gx=np.arange(18)*13+1080
                iy=np.flatnonzero((gy>=60*y)&(gy<=60*y+60))
                ix=np.flatnonzero((gx>=60*x)&(gx<=60*x+60))
                if len(iy) and len(ix):
                    for j,reg in regional.items():
                        if not np.array_equal(a[:,j][:,gy[iy]-60*y][:,:,gx[ix]-60*x],
                                              reg[:,iy*25][:,:,ix*25]):
                            raise ValueError('Data regional/global berbeda pada titik berimpit')
    return expected

def inspect_package(folder,regional_data=None):
    folder=Path(folder); m=json.loads((folder/'index.json').read_text())
    if (m['version']!=3 or m['source']!=om.SOURCE or m['method']!=om.METHOD or
        m['domains']!=om.DOMAINS_BY_FIELD or m['bounds']!=BOUNDS or
        (m['width'],m['height'])!=(OX,OY) or m['fields']!=FIELDS or
        m['step']!=3 or m['count']!=COUNT or m['first']!=window(m['built'])[0] or
        m['cycleEnd']<m['first']+COUNT*STEP or m['run']%21600 or
        not 0<=m['built']-m['run']<30*H or m['missing']!=-32768 or
        m['tileSize']!=TILE or m['tileCells']!=CELLS or len(m['days'])!=DAYS or
        m['resolution']!=.25 or m['overviewMethod']!='sample-exact-node'):
        raise ValueError('Katalog global tidak valid')
    expected={'index.json'}
    for d,day in enumerate(m['days']):
        first=m['first']+d*D
        if day['first']!=first or day['cycles']!=cycle_list(first,m['run']):
            raise ValueError('Asal siklus/hari salah')
        reg={j:regional_data[t] for j,t in enumerate(range(first,first+D,STEP)) if regional_data and t in regional_data}
        expected|=verify_day(folder,d,day,reg)
    actual={p.relative_to(folder).as_posix() for p in folder.rglob('*') if p.is_file()}
    size=sum((folder/p).stat().st_size for p in actual)
    if actual!=expected or size>CAP:raise ValueError('Paket global tidak bersih atau terlalu besar')
    print(f'GFS 0,25° OK: {COUNT} frame, {DAYS*ROWS*COLS} tile-hari, {size/1e6:.2f} MB; hash, seam, overview, grid berimpit lulus',flush=True)
    return m

def copy_day(src,sd,dest,dd,day):
    paths=[(overview_name(sd,day['overview']),overview_name(dd,day['overview']))]
    for y in range(ROWS):
        for x in range(COLS):
            h=day['hashes'][y*COLS+x]
            paths.append((tile_name(sd,x,y,h),tile_name(dd,x,y,h)))
    for a,b in paths:
        p=dest/b;p.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(src/a,p)

def cache_read(prior,first,cycles,dest,day_index):
    if prior is None: return None
    src=prior/str(first)
    if not (src/'day.json').is_file(): return None
    try:
        m=json.loads((src/'day.json').read_text()); day=m['day']
        if m['schema']!=CACHE_SCHEMA or day['first']!=first or day['cycles']!=cycles: return None
        reg=block(src/'regional.bin',m['regionalHash'],(len(FIELDS),PER_DAY,RNY,RNX))
        verify_day(src,0,day,{i:reg[:,i] for i in range(PER_DAY)})
        copy_day(src,0,dest,day_index,day)
        return day,reg
    except (OSError,KeyError,TypeError,ValueError,EOFError) as e:
        print(f'Cache {first} diabaikan: {e}',flush=True)
        # Tidak meninggalkan file parsial ketika penyalinan gagal.
        shutil.rmtree(dest/'tiles'/str(day_index),ignore_errors=True)
        for p in (dest/'overview').glob(f'{day_index}-*.bin'):p.unlink()
        return None

def cache_write(target,first,day,src,d,reg):
    if target is None: return
    dst=target/str(first);dst.mkdir(parents=True)
    copy_day(src,d,dst,0,day)
    digest,_=put(dst,reg.tobytes(),lambda h:'regional.bin')
    (dst/'day.json').write_text(json.dumps(dict(schema=CACHE_SCHEMA,day=day,regionalHash=digest)))

def build_gfs(site,now,prior=None,history=None,reader=om.frame,cycle_selector=om.choose_cycle,workers=24):
    started=time.monotonic(); global_times=window(now); regional_times=list(map(int,r.window(now,3)))
    union=sorted(set(global_times)|set(regional_times)); cycle=cycle_selector(now,union)
    if not 0<=now-cycle<30*H or cycle%21600: raise ValueError('Siklus tidak valid')
    if history is not None: history.mkdir(parents=True,exist_ok=False)
    dest=site/'global-data';dest.mkdir(); reg={};days=[];transferred=0;reused=0
    with ThreadPoolExecutor(max_workers=workers) as network,ThreadPoolExecutor(max_workers=max(1,workers//4)) as pool:
        for d in range(DAYS):
            first=global_times[d*PER_DAY]; tt=global_times[d*PER_DAY:(d+1)*PER_DAY]
            cycles=cycle_list(first,cycle)
            cached=cache_read(prior,first,cycles,dest,d) if first+D<=cycle else None
            if cached:
                day,regional=cached;reused+=1
            else:
                result=list(pool.map(lambda t:reader(t,cycle,network,True),tt))
                data=np.stack([x[0] for x in result],axis=1)
                regional=np.stack([x[1] for x in result],axis=1)
                transferred+=sum(x[2] for x in result);del result
                if data.shape!=(len(FIELDS),PER_DAY,NY,NX) or regional.shape!=(len(FIELDS),PER_DAY,RNY,RNX):
                    raise ValueError('Bentuk frame salah')
                hashes=[];size=0
                for y in range(ROWS):
                    for x in range(COLS):
                        tile=data[:,:,60*y:60*y+CELLS,60*x:60*x+CELLS]
                        digest,n=put(dest,tile.tobytes(),lambda h:tile_name(d,x,y,h));hashes.append(digest);size+=n
                ov,n=put(dest,data[:,:,::4,::4].tobytes(),lambda h:overview_name(d,h));del data
                day=dict(first=first,cycles=cycles,hashes=hashes,overview=ov)
                print(f'Hari {d+1}/7: tiles+overview {(size+n)/1e6:.2f} MB',flush=True)
            for j,t in enumerate(tt):
                if t in regional_times:reg[t]=regional[:,j].copy()
            days.append(day)
            if first+D<=cycle:cache_write(history,first,day,dest,d,regional)
        extras=[t for t in regional_times if t not in reg]
        for t,(_,regional,n) in zip(extras,pool.map(lambda t:reader(t,cycle,network,False),extras)):
            reg[t]=regional;transferred+=n
    end=max(union)+STEP
    meta=dict(version=3,source=om.SOURCE,method=om.METHOD,domains=om.DOMAINS_BY_FIELD,
              bounds=BOUNDS,width=OX,height=OY,built=int(now),run=int(cycle),cycleEnd=end,
              first=global_times[0],count=COUNT,step=3,fields=FIELDS,missing=-32768,
              resolution=.25,tileSize=TILE,tileCells=CELLS,days=days,overviewMethod='sample-exact-node',
              historyDaysReused=reused,transferBytes=transferred)
    (dest/'index.json').write_text(json.dumps(meta,separators=(',',':')))
    a=np.stack([reg[t] for t in regional_times],axis=1)
    check_values(a)
    qc={f:dict(masked=int((a[i]==-32768).sum())) for i,f in enumerate(FIELDS) if f in ('cape','shortwave_radiation')}
    digest,n=put(site/'rolling-data',a.tobytes(),lambda h:'gfs-'+h[:16]+'.bin')
    inspect_package(dest,reg)
    print(f'Open-Meteo: transfer sumber {transferred/1e9:.3f} GB; hari historis digunakan ulang {reused}; regional {n/1e6:.2f} MB; durasi {time.monotonic()-started:.1f} detik',flush=True)
    return dict(**om.REGIONAL_GRID,source=om.SOURCE,method=om.METHOD,domains=om.DOMAINS_BY_FIELD,
                quality=qc,missing=-32768,file='gfs-'+digest[:16]+'.bin',sha256=digest,
                run=cycle,cycleEnd=end,first=regional_times[0],step=3,count=len(regional_times),
                fields=FIELDS,cycles=[om.cycle_for(t,cycle) for t in regional_times])

def build_site(output,now,prior=None,history=None):
    r.build(output,now,gfs_builder=lambda site,t:build_gfs(site,t,prior,history))

if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('--output',type=Path,default=ROOT/'_site')
    p.add_argument('--verify',action='store_true')
    p.add_argument('--now',type=int,default=int(time.time()))
    p.add_argument('--prior',type=Path)
    p.add_argument('--history',type=Path)
    args=p.parse_args()
    if args.verify:
        from .verify import verify
        verify(args.output,require_gfs=True)
    else:build_site(args.output,args.now,args.prior,args.history)
