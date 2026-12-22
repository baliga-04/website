"""Open-Meteo Open Data: dua domain, satu siklus dan resampling untuk dua grid.
Metode dan range reader mengikuti benchmark aktual; tidak menyimpan OM mentah.
"""
import time, math
from datetime import datetime, timezone
import numpy as np
import scipy.special
import fsspec
from omfiles import OmFileReader
from .sumber import Ranges, session, WEST, SOUTH, EAST, NORTH
from .rolling import FIELD_SPECS, model_fields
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
REGIONAL_STEP=.13
RLAT=SOUTH+np.arange(math.ceil((NORTH-SOUTH)/REGIONAL_STEP)+1)*REGIONAL_STEP
RLON=WEST+np.arange(math.ceil((EAST-WEST)/REGIONAL_STEP)+1)*REGIONAL_STEP
# Tambahkan simpul di sekeliling grid lama agar angka Indonesia tetap identik.
FINE_BOUNDS=(60,-45,158,30)
X0=math.ceil((WEST-FINE_BOUNDS[0])/REGIONAL_STEP)
Y0=math.ceil((SOUTH-FINE_BOUNDS[1])/REGIONAL_STEP)
FINE_LON=WEST+np.arange(-X0,math.ceil((FINE_BOUNDS[2]-WEST)/REGIONAL_STEP)+1)*REGIONAL_STEP
FINE_LAT=SOUTH+np.arange(-Y0,math.ceil((FINE_BOUNDS[3]-SOUTH)/REGIONAL_STEP)+1)*REGIONAL_STEP
def nearest(centers,target):
 i=np.searchsorted(centers,target).clip(1,len(centers)-1);return np.where(np.abs(centers[i]-target)<np.abs(centers[i-1]-target),i,i-1)
def lonidx(lons,target):
 return np.rint((target+180)*len(lons)/360).astype(int)%len(lons)
IDX={}
FINE_IDX={}
for domain,lat,lon in [(D13,LAT13,LON13),(D25,LAT25,LON25)]:
 IDX[domain]=(nearest(lat,GLAT),lonidx(lon,GLON),nearest(lat,RLAT),lonidx(lon,RLON))
 FINE_IDX[domain]=(*IDX[domain][:2],nearest(lat,FINE_LAT),lonidx(lon,FINE_LON))

def common_nodes(axis, origin):
 # Koordinat dalam perseratus derajat menghindari galat modulo desimal.
 ticks=np.rint((axis-origin)*100).astype(int)
 fine=np.flatnonzero(ticks%25==0)
 return ticks[fine]//25,fine

def shared_indices(lats,lons):
 gy,fy=common_nodes(lats,-90)
 gx,fx=common_nodes(lons,-180)
 return np.ix_(gy,gx),np.ix_(fy,fx),len(gy)*len(gx)

SHARED=shared_indices(RLAT,RLON)
FINE_SHARED=shared_indices(FINE_LAT,FINE_LON)
def iso(t):return datetime.fromtimestamp(t,timezone.utc).strftime('%Y-%m-%dT%H:%MZ')
def url(domain,cycle,valid):
 c=datetime.fromtimestamp(cycle,timezone.utc);v=datetime.fromtimestamp(valid,timezone.utc)
 return ROOT+f'data_spatial/{domain}/{c:%Y/%m/%d/%H00Z}/{v:%Y-%m-%dT%H%M}.om'
def read_file(domain,cycle,valid,fields,global_requested=True,expanded=False):
 t=time.monotonic();bytes_=0;gets=0;heads=0
 def hook(r,*args,**kwargs):
  nonlocal bytes_,gets,heads
  if r.request.method=='GET' and r.status_code==206:
   bytes_+=int(r.headers.get('Content-Length','0'));gets+=1
  elif r.request.method=='HEAD':heads+=1
  return r
 gy,gx,ry,rx=(FINE_IDX if expanded else IDX)[domain]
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
 # Compare endpoints at source precision. A float32 sample at -0.2 mm
 # widens to -0.20000000298, but the next lower sample must still fail.
 if v.dtype.kind=='f':
  lo,hi=v.dtype.type(lo).item(),v.dtype.type(hi).item()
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
 if mask is not None:
  if mask.all():raise ValueError(f"{f} kosong satu frame")
  qv[mask]=-32768
 return qv,dict(min=lo_v,max=hi_v,**q)
def aggregate(f,a):
 # Fungsi ini khusus tiga sampel per jam. Jangan menjumlahkan lagi
 # akumulasi yang sudah berbentuk satu langkah 3 atau 6 jam.
 if f not in ACC or len(a)!=3 or any(x.shape!=a[0].shape for x in a):
  raise ValueError('Butuh tiga bidang per jam dengan bentuk sama')
 if f=='precipitation':
  for x in a:
   # Nilai kosong merambat ke pemeriksaan akhir dan menggagalkan paket.
   # NaN tidak boleh menutupi pelanggaran batas di sel lain.
   if np.any(x<-.2) or np.any(x>1500):raise ValueError('Hujan per jam di luar rentang')
  return sum(np.maximum(x,0) for x in a)
 for x in a:
  if x.min()<-50 or x.max()>1600:raise ValueError("Radiasi per jam di luar rentang")
 invalid=np.logical_or.reduce([x<-5 for x in a])
 return np.where(invalid,-6,sum(np.maximum(x,0) for x in a)/3)

def frame(valid,ref,executor,global_requested=True,expanded=False):
 tick=time.monotonic();cycle=cycle_for(valid,ref)
 if valid%S or cycle%(6*H) or not S<=valid-cycle<=120*H:
  raise ValueError('Interval GFS di luar cakupan tiga sampel per jam')
 # All 3 hourly values from one common cycle; valid hour 3 or >=6.
 jobs=[(D13,cycle,valid,PRIMARY),(D25,cycle,valid,ALT),(D13,cycle,valid-H,ACC),(D13,cycle,valid-2*H,ACC)]
 results=list(executor.map(lambda x:read_file(*x,global_requested,expanded),jobs))
 shared_global,shared_regional,shared_count=FINE_SHARED if expanded else SHARED
 main={**results[0][0],**results[1][0]}
 # Hujan jumlah 3 jam, radiasi mean tiga interval hourly.
 for f in ACC:
  arrays=[main[f],results[2][0][f],results[3][0][f]]
  main[f]=tuple(aggregate(f,[x[i] for x in arrays]) if all(x[i] is not None for x in arrays) else None for i in (0,1))
 qg=[];qr=[];qc={}
 for f in F:
  g,r=main[f]; encoded_r,qcr=quant(f,r);qr.append(encoded_r)
  if g is not None:
   encoded_g,qcg=quant(f,g);qg.append(encoded_g)
   # 0.13 vs 0.25 common nodes every 3.25 deg. Same interpolation rule + source.
   gcommon=encoded_g[shared_global]
   rcommon=encoded_r[shared_regional]
   if not np.array_equal(gcommon,rcommon):raise ValueError('Shared grid point mismatch '+f)
  else:qcg=None
  qc[f]={'global':qcg,'regional':qcr}
 files=[r[1] for r in results]
 stats=dict(valid=iso(valid),cycle=iso(cycle),global_requested=global_requested,wall_seconds=time.monotonic()-tick,transfer_bytes=sum(r['transfer_bytes'] for r in files),get_requests=sum(r['get_requests'] for r in files),fields=qc,files=files,coincident_points=(shared_count if global_requested else 0))
 print('FRAME',stats['valid'],'cycle',stats['cycle'],'global',global_requested,'MB',round(stats['transfer_bytes']/1e6,2),'seconds',round(stats['wall_seconds'],2),flush=True)
 return np.stack(qg) if qg else None,np.stack(qr),stats["transfer_bytes"]

DOMAINS_BY_FIELD = {f: D13 if f in PRIMARY else D25 for f in F}
REGIONAL_GRID = dict(width=len(RLON),height=len(RLAT),resolution=REGIONAL_STEP,
                     bounds=[WEST,SOUTH,round(float(RLON[-1]),2),round(float(RLAT[-1]),2)])
SOURCE = 'Open-Meteo GFS'
METHOD = 'om-spatial-gaussian-nearest-3h-v1'

def cycle_for(valid, ref):
    return min(ref, (int(valid)-1)//(6*H)*(6*H))

def cycle_meta(domain, ref=None):
    path='latest.json' if ref is None else datetime.fromtimestamp(ref,timezone.utc).strftime('%Y/%m/%d/%H00Z/meta.json')
    with session() as s:
        r=s.get(ROOT+f'data_spatial/{domain}/{path}',timeout=35)
        r.raise_for_status()
        return r.json()

def cycle_reference(info):
    stamp=datetime.fromisoformat(info['reference_time'].replace('Z','+00:00'))
    if stamp.tzinfo is None or stamp.timestamp()%(6*H):
        raise ValueError('Siklus GFS tidak sejajar')
    return int(stamp.timestamp())

def choose_cycle(now, times):
    # Bila salah satu domain lebih dulu diperbarui, periksa arsip siklus
    # terakhir yang sama. Semua URL frame tetap menyebut siklus secara eksplisit.
    for attempt in range(3):
        meta={domain:cycle_meta(domain) for domain in (D13,D25)}
        refs={d:cycle_reference(info) for d,info in meta.items()}
        ref=min(refs.values())
        if not 0<=now-ref<30*H or max(refs.values())>now:
            raise ValueError('Siklus GFS di luar rentang')
        if refs[D13]!=refs[D25]:
            for d in (D13,D25):
                meta[d]=cycle_meta(d,ref)
                if cycle_reference(meta[d])!=ref:
                    raise ValueError('Arsip GFS berbeda siklus')
            print('Kedua domain GFS menggunakan arsip bersama',iso(ref),flush=True)
        if all(info.get('completed') is True for info in meta.values()):
            if not set(PRIMARY)<=set(meta[D13]['variables']) or not set(ALT)<=set(meta[D25]['variables']):
                raise ValueError('Parameter GFS tidak lengkap')
            # Tiga sampel per interval hujan/radiasi, termasuk dua jam sebelumnya.
            for domain in (D13,D25):
                coverage=set(meta[domain]['valid_times'])
                if any(iso(int(t-i*H)) not in coverage for t in times if t>ref for i in (range(3) if domain==D13 else (0,))):
                    raise ValueError('Cakupan GFS tidak lengkap')
            return ref
        if attempt<2: time.sleep(30)
    raise RuntimeError('Siklus GFS013/025 belum sama dan lengkap; pertahankan publikasi sebelumnya')
