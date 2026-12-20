"""Open-Meteo spatial benchmark, no raw data persisted. 10 fields, 3h, global + Indonesia."""
import argparse, concurrent.futures as cf, gzip, json, math, os, sys, time
from datetime import datetime, timezone
from pathlib import Path
import numpy as np
import scipy.special
import fsspec
from omfiles import OmFileReader
sys.path.insert(0,os.getenv('PROJECT_PATH',str(Path.cwd())))
from backend.sumber import Ranges, session
from backend.rolling import FIELD_SPECS, model_fields, window as regional_window
B=Path(os.getenv('BENCH_OUTPUT','benchmark-results'));B.mkdir(parents=True,exist_ok=True)
H=3600; D=86400; S=3*H; F=model_fields('gfs')
D13='ncep_gfs013';D25='ncep_gfs025'
PRIMARY=[f for f in F if f not in ['pressure_msl','cape','convective_inhibition']]
ALT=[f for f in F if f not in PRIMARY]
ACC=['precipitation','shortwave_radiation']
ROOT='https://openmeteo.s3.us-west-2.amazonaws.com/'
# Native full Gaussian grid: exact Legendre-root latitudes; longitude spacing 360/3072.
LAT13=np.degrees(np.arcsin(scipy.special.roots_legendre(1536)[0]))
assert abs(LAT13[0]+89.912125)<.003
LON13=-180+np.arange(3072)*360/3072
LAT25=-90+np.arange(721)*.25;LON25=-180+np.arange(1440)*.25
GLAT=LAT25;GLON=np.r_[LON25,180]
RLAT=-16+np.arange(math.ceil(28/.13)+1)*.13
RLON=90+np.arange(math.ceil(56/.13)+1)*.13
def nearest(centers,target):
 i=np.searchsorted(centers,target).clip(1,len(centers)-1);return np.where(np.abs(centers[i]-target)<np.abs(centers[i-1]-target),i,i-1)
def lonidx(lons,target):
 return np.rint((target+180)*len(lons)/360).astype(int)%len(lons)
IDX={}
for domain,lat,lon in [(D13,LAT13,LON13),(D25,LAT25,LON25)]:
 IDX[domain]=(nearest(lat,GLAT),lonidx(lon,GLON),nearest(lat,RLAT),lonidx(lon,RLON))
def iso(t):return datetime.fromtimestamp(t,timezone.utc).strftime('%Y-%m-%dT%H:%MZ')
def url(domain,cycle,valid):
 c=datetime.fromtimestamp(cycle,timezone.utc);v=datetime.fromtimestamp(valid,timezone.utc)
 return ROOT+f'data_spatial/{domain}/{c:%Y/%m/%d/%H00Z}/{v:%Y-%m-%dT%H%M}.om'
def read_file(domain,cycle,valid,fields,global_requested=True):
 t=time.monotonic();bytes_=0;gets=0;heads=0
 def hook(r,*args,**kwargs):
  nonlocal bytes_,gets,heads
  if r.request.method=='GET' and r.status_code==206:
   bytes_+=int(r.headers.get('Content-Length','0'));gets+=1
  elif r.request.method=='HEAD':heads+=1
  return r
 gy,gx,ry,rx=IDX[domain]
 out={}; details={}
 with session() as s:
  s.hooks['response'].append(hook)
  u=url(domain,cycle,valid);fs=Ranges(u,s)
  with OmFileReader(fsspec.core.OpenFile(fs,u,mode='rb')) as root:
   for f in fields:
    tick=time.monotonic();x=root.get_child_by_name(f)
    if x is None or tuple(x.shape)!=((1536,3072) if domain==D13 else (721,1440)):
     raise ValueError('Field/shape tidak sesuai: '+f)
    if global_requested:
     a=x[:,:]
     g=a[np.ix_(gy,gx)]
     r=a[np.ix_(ry,rx)]
    else:
     a=x[int(ry.min()):int(ry.max())+1,int(rx.min()):int(rx.max())+1]
     g=None;r=a[np.ix_(ry-ry.min(),rx-rx.min())]
    if not np.isfinite(r).all() or (g is not None and not np.isfinite(g).all()):
     raise ValueError(f'Nilai hilang {domain} {f} {iso(valid)}')
    out[f]=(g,r);details[f]=dict(seconds=round(time.monotonic()-tick,3),source_shape=list(x.shape),scale=float(x.scale_factor))
 return out,dict(domain=domain,cycle=iso(cycle),valid=iso(valid),url=u,source_object_bytes=fs.length,transfer_bytes=bytes_,get_requests=gets,head_requests=heads,wall_seconds=time.monotonic()-t,fields=details)
def quant(f,v):
 spec=FIELD_SPECS[f];lo,hi=spec['lo'],spec['hi']
 lo_v=float(v.min());hi_v=float(v.max())
 if not np.isfinite(v).all() or lo_v<lo or hi_v>hi:
  raise ValueError(f'{f} range {lo_v}..{hi_v}, beyond {lo}..{hi}')
 q={}
 if f in ['cape','shortwave_radiation']:
  mask=v<-5;q.update(masked=int(mask.sum()),roundedToZero=int(((v<0)&~mask).sum()))
 else:mask=None
 if f=='convective_inhibition':q.update(negative=int((v<0).sum()),positive=int((v>0).sum()))
 value=np.clip(v,spec.get('clip_min',lo),spec.get('clip_max',hi))
 qv=np.rint(value*spec['scale'])
 if qv.min()<=-32768 or qv.max()>32767:raise ValueError('int16 overflow')
 qv=qv.astype('<i2')
 if mask is not None:qv[mask]=-32768
 return qv,dict(min=lo_v,max=hi_v,**q)
def pack_frame(valid,ref,executor,global_requested=True):
 tick=time.monotonic();cycle=min(ref,((valid-1)//(6*H))*(6*H))
 # All 3 hourly values from one common cycle; valid hour 3 or >=6.
 jobs=[(D13,cycle,valid,PRIMARY),(D25,cycle,valid,ALT),(D13,cycle,valid-H,ACC),(D13,cycle,valid-2*H,ACC)]
 results=list(executor.map(lambda x:read_file(*x,global_requested),jobs))
 main={**results[0][0],**results[1][0]}
 # Hujan jumlah 3 jam, radiasi mean tiga interval hourly.
 for f in ACC:
  arrays=[main[f],results[2][0][f],results[3][0][f]]
  def combine(a): 
   if f=='precipitation':
    for x in a:
     if x.min()<-.2 or x.max()>1500:raise ValueError('Hujan per jam di luar rentang')
    return sum(np.maximum(x,0) for x in a)
   return sum(a)/3
  main[f]=tuple(combine([x[i] for x in arrays]) if all(x[i] is not None for x in arrays) else None for i in (0,1))
 qg=[];qr=[];qc={}
 for f in F:
  g,r=main[f]; encoded_r,qcr=quant(f,r);qr.append(encoded_r)
  if g is not None:
   encoded_g,qcg=quant(f,g);qg.append(encoded_g)
   # 0.13 vs 0.25 common nodes every 3.25 deg. Same interpolation rule + source.
   gcommon=encoded_g[np.ix_(np.arange(9)*13+296,np.arange(18)*13+1080)]
   rcommon=encoded_r[np.ix_(np.arange(9)*25,np.arange(18)*25)]
   if not np.array_equal(gcommon,rcommon):raise ValueError('Shared grid point mismatch '+f)
  else:qcg=None
  qc[f]={'global':qcg,'regional':qcr}
 files=[r[1] for r in results]
 stats=dict(valid=iso(valid),cycle=iso(cycle),global_requested=global_requested,wall_seconds=time.monotonic()-tick,transfer_bytes=sum(r['transfer_bytes'] for r in files),get_requests=sum(r['get_requests'] for r in files),fields=qc,files=files,coincident_points=(162 if global_requested else 0))
 print('FRAME',stats['valid'],'cycle',stats['cycle'],'global',global_requested,'MB',round(stats['transfer_bytes']/1e6,2),'seconds',round(stats['wall_seconds'],2),flush=True)
 return np.stack(qg) if qg else None,np.stack(qr),stats
def pack_tiles(frames):
 t=time.monotonic(); arr=np.stack(frames,axis=1)
 if not np.array_equal(arr[...,0],arr[...,-1]):raise ValueError('Seam dateline')
 sizes=[]
 for y in range(12):
  for x in range(24):
   a=arr[:,:,60*y:60*y+61,60*x:60*x+61];raw=a.tobytes()
   blob=gzip.compress(raw,compresslevel=3,mtime=0)
   assert gzip.decompress(blob)==raw
   sizes.append(len(blob))
 return sum(sizes),float(np.median(sizes)),time.monotonic()-t,arr[:,:,::4,::4].copy()
def main():
 p=argparse.ArgumentParser()
 p.add_argument('--mode',choices=['sample','full'],default='sample')
 p.add_argument('--now',type=int,default=int(time.time()))
 p.add_argument('--workers',type=int,default=12)
 args=p.parse_args()
 now=args.now
 meta={}
 for d in [D13,D25]:
  with session() as s:
   r=s.get(ROOT+f'data_spatial/{d}/latest.json',timeout=30);r.raise_for_status();meta[d]=r.json()
 refs=[int(datetime.fromisoformat(meta[d]['reference_time'].replace('Z','+00:00')).timestamp()) for d in [D13,D25]]
 if refs[0]!=refs[1]:raise RuntimeError('Domain belum sinkron; tunggu siklus sama untuk benchmark')
 ref=refs[0]
 assert set(PRIMARY)<=set(meta[D13]['variables']) and set(ALT)<=set(meta[D25]['variables'])
 gw=np.arange(now//D*D-3*D,now//D*D+4*D,S,dtype='int64'); rw=regional_window(now,3)
 union=np.union1d(gw,rw)
 print('REFERENCE',iso(ref),'global',len(gw),iso(int(gw[0])),iso(int(gw[-1])),'regional',len(rw),iso(int(rw[0])),iso(int(rw[-1])), 'union',len(union),flush=True)
 # Forecast horizon coverage on the common current run (including prior 2 hours).
 for d in meta:
  vt=set(meta[d]['valid_times'])
  absent=[iso(int(t-i*H)) for t in union if t>ref for i in range(3) if iso(int(t-i*H)) not in vt]
  if absent:raise ValueError('Forecast coverage incomplete '+str(absent[:4]))
 started=time.monotonic()
 result=dict(mode=args.mode,reference=iso(ref),global_count_expected=len(gw),regional_count_expected=len(rw),union_count_expected=len(union),regional_shape=[len(RLAT),len(RLON)],regional_bounds=[float(RLON[0]),float(RLON[-1]),float(RLAT[0]),float(RLAT[-1])],global_shape=[721,1441],fields=F,frames=[],groups=[])
 if args.mode=='sample':
  # 3-hr test includes history/now, mid-window and near horizon.
  selected=[int(gw[10]),ref+S,int(gw[-1])]
  groups=[[t] for t in selected]
 else:
  groups=[list(map(int,gw[i:i+8])) for i in range(0,56,8)]
  extra=[int(t) for t in rw if t not in set(map(int,gw))]
  if extra:groups.append(extra)
 reg={};overviews=[]
 out=B/('result-'+args.mode+'.json')
 def checkpoint():
  result['elapsed_seconds']=time.monotonic()-started
  out.write_text(json.dumps(result,indent=2))
 with cf.ThreadPoolExecutor(max_workers=args.workers) as requests_pool,cf.ThreadPoolExecutor(max_workers=max(1,args.workers//4)) as frame_pool:
  for group in groups:
   tick=time.monotonic();global_requested=args.mode=='sample' or group[0] in gw
   frames=[]
   for t,(g,r,stat) in zip(group,frame_pool.map(lambda t:pack_frame(t,ref,requests_pool,global_requested),group)):
    result['frames'].append(stat)
    if g is not None:frames.append(g)
    if t in rw or args.mode=='sample':reg[t]=r
    checkpoint()
   if frames:
    size,med,secs,ov=pack_tiles(frames);overviews.append(ov)
    result['groups'].append(dict(count=len(frames),tile_bytes=size,median_tile_bytes=med,compress_and_verify_seconds=secs,wall_seconds=time.monotonic()-tick))
    print('GROUP',len(frames),'tile MB',size/1e6,'median tile KB',med/1e3,'tile sec',round(secs,2),flush=True)
    checkpoint()
 # global overview and regional field-major compression, no network blobs stored.
 if overviews:
  raw=np.concatenate(overviews,axis=1).tobytes();z=gzip.compress(raw,compresslevel=3,mtime=0);assert gzip.decompress(z)==raw;result['overview_bytes']=len(z)
 a=np.stack([reg[t] for t in sorted(reg)],axis=1)
 raw=a.tobytes();z=gzip.compress(raw,compresslevel=3,mtime=0);assert gzip.decompress(z)==raw
 result['regional_bytes']=len(z);result['regional_count']=len(reg)
 result['global_tile_bytes']=sum(g['tile_bytes'] for g in result['groups'])
 result['global_bytes']=result['global_tile_bytes']+result['overview_bytes']
 result['transfer_bytes']=sum(f['transfer_bytes'] for f in result['frames'])
 result['complete']=True
 checkpoint()
 print('RESULT',json.dumps({k:v for k,v in result.items() if k not in ('frames','groups')}),flush=True)
if __name__=='__main__':main()
