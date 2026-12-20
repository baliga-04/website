"""Build in a fresh CI directory. Never publish a partial snapshot."""
from concurrent.futures import ThreadPoolExecutor
import hashlib, itertools, json, os, shutil, time
from pathlib import Path
import numpy as np
from . import gfs_open as g, ecmwf_spatial as e, adaptive as codec, rolling as r

SITE=Path('_site')
MODE='zstd-adaptive'

def save(root, name, a):
    blob=codec.encode(a,MODE)
    digest=hashlib.sha256(blob).hexdigest()
    path=root/name.replace('@',digest[:16])
    path.parent.mkdir(parents=True,exist_ok=True)
    path.write_bytes(blob)
    disk=path.read_bytes()
    if hashlib.sha256(disk).hexdigest()!=digest or not np.array_equal(codec.decode(disk,a.shape,MODE),a):
        raise ValueError(str(path))
    return digest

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
    region=[]
    for i,(_,group) in enumerate(itertools.groupby(times,lambda t:t//86400)):
        batch=list(group)
        def read(t):
            if m=='gfs':
                a,b,_=g.frame(t,ref,network,True)
            else:
                a=e.frame(src,ref,t,False,fields)[0]
                b=None
                if t in local:
                    b=e.frame(high,ref,t,True,regional)[0] if m=='ifs' else a[:,296:409,1080:1305].copy()
            return a,b
        frames=list(pool.map(read,batch))
        region.extend(b for t,(_,b) in zip(batch,frames) if t in local)
        a=np.stack([v[0] for v in frames],axis=1)
        del frames
        if a.shape!=(len(fields),len(batch),721,1441) or not np.array_equal(a[...,0],a[...,-1]):
            raise ValueError('Global geometry')
        preview=save(folder,f'overview/{i}-@.bin',a[:,:,::4,::4])
        def tile(j):
            y,x=divmod(j,24)
            return save(folder,f'tiles/{i}/{y:02}-{x:02}-@.bin',a[:,:,y*60:y*60+61,x*60:x*60+61])
        hashes=list(pool.map(tile,range(288)))
        world['days'].append(dict(first=batch[0],count=len(batch),overview=preview,hashes=hashes))
        del a
        print(m,e.iso(batch[0]),len(batch),'frames verified',flush=True)
    (folder/'index.json').write_text(json.dumps(world))
    res,shape={'gfs':(.13,(217,432)),'ifs':(.10,(281,561)),'aifs':(.25,(113,225))}[m]
    reg=meta(m,now,ref,regional if m=='ifs' else fields,local,res)
    arr=np.stack(region,axis=1)
    if arr.shape!=(len(reg['fields']),len(local),*shape):raise ValueError('Regional geometry')
    digest=save(SITE/'rolling-data',m+'-@.bin',arr)
    reg.update(file=m+'-'+digest[:16]+'.bin',sha256=digest)
    return reg

def main():
    now=int(time.time())
    shutil.copytree('frontend',SITE,ignore=shutil.ignore_patterns('rolling-data','output','global-data','*.bak','__pycache__'))
    index=SITE/'index.html'
    index.write_text(index.read_text().replace('<meta charset="utf-8" />','<meta charset="utf-8" /><script>globalThis.multiWeather=true</script>'))
    with ThreadPoolExecutor(4) as pool,ThreadPoolExecutor(16) as net:
        models={m:build(m,now,pool,net) for m in r.STEPS}
    (SITE/'rolling-data/index.json').write_text(json.dumps(dict(version=5,built=now,models=models)))
    size=sum(p.stat().st_size for p in SITE.rglob('*') if p.is_file())
    print('Site MB',size/1e6)
    if 'GITHUB_STEP_SUMMARY' in os.environ:
        with open(os.environ['GITHUB_STEP_SUMMARY'],'a') as f:
            print(f'### GFS + IFS + AIFS\n\nUkuran situs {size/1e6:.2f} MB / 700 MB',file=f)
    if size>700_000_000:raise ValueError('Site exceeds 700 MB')

if __name__=='__main__':main()
