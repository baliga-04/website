from datetime import datetime, timezone
import json
import fsspec
import numpy as np
from omfiles import OmFileReader
from .sumber import Ranges, session
from . import rolling as r, gfs_open as g

H, D = 3600, 86400
ROOT = 'https://openmeteo.s3.us-west-2.amazonaws.com/'
IFS, AIFS = 'ecmwf_ifs025', 'ecmwf_aifs025_single'
HIGH = ('ecmwf_ifs01', 'ecmwf_ifs')
CORE = list(r.BASE_FIELDS) + ['cloud_cover','pressure_msl','shortwave_radiation']
OPTIONAL = ['cape','convective_inhibition']
GLOBAL_SHAPE = (721,1441)
REGION_SHAPE = (281,561)


def iso(t): return datetime.fromtimestamp(int(t),timezone.utc).strftime('%Y-%m-%dT%H:%MZ')
def epoch(s): return int(datetime.fromisoformat(s.replace('Z','+00:00')).timestamp())
def window(now, step, regional=False):
    if regional:return list(map(int,r.window(now,step)))
    first=now//D*D-3*D
    return list(range(first,first+7*D,step*H))


def get_meta(domain):
    with session() as s:
        res=s.get(ROOT+f'data_spatial/{domain}/latest.json',timeout=30)
        res.raise_for_status(); m=res.json()
    if m.get('completed') is False:raise ValueError('latest.json belum selesai')
    ref=epoch(m['reference_time'])
    if ref%(6*H):raise ValueError('Siklus tidak sejajar 6 jam')
    coverage=sorted({epoch(t) for t in m['valid_times']})
    if not coverage:raise ValueError('Metadata tidak punya waktu valid')
    return dict(domain=domain,reference=ref,valid_times=coverage,variables=sorted(m['variables']),crs_wkt=m.get('crs_wkt',''),last_modified=m.get('last_modified_time'))


def field_plan(meta):
    avail=set(meta['variables']); plan={}; missing=[]
    for f in CORE+OPTIONAL:
        if f in avail:plan[f]=[f]
        elif f=='cloud_cover' and {'cloud_cover_low','cloud_cover_mid','cloud_cover_high'}<=avail:
            plan[f]=['cloud_cover_low','cloud_cover_mid','cloud_cover_high']
        elif f=='relative_humidity_2m' and {'temperature_2m','dew_point_2m'}<=avail:
            plan[f]=['temperature_2m','dew_point_2m']
        else:missing.append(f)
    if set(CORE)&set(missing):raise ValueError('Parameter inti hilang: '+', '.join(set(CORE)&set(missing)))
    return plan,missing


def source_times(domain,cycle,valid,meta):
    # IFS 0,25° sudah 3 jam, AIFS sudah 6 jam. HRES beralih dari 1 ke
    # 3 jam sesudah +90 jam. Batas ini hanya berlaku untuk data spatial.
    span=6 if domain==AIFS else 3
    if cycle%(6*H) or valid%(span*H) or valid<=cycle:
        raise ValueError('Interval ECMWF tidak sejajar siklus')
    if domain=='ecmwf_ifs' and valid-cycle>144*H:raise ValueError('HRES melebihi horizon langkah 3 jam')
    if domain=='ecmwf_ifs' and valid-cycle<=90*H:
        return [(valid-2*H,1),(valid-H,1),(valid,1)]
    return [(valid,span)]


def check_forecast(meta,ref,times):
    if ref!=meta['reference']:return # cycle lama akan diverifikasi lewat file eksplisit
    coverage=set(meta['valid_times'])
    for t in times:
        if t>ref:
            if any(v not in coverage for v,_ in source_times(meta['domain'],ref,t,meta)):
                raise ValueError(f"{meta['domain']} siklus {iso(ref)} tidak mencakup {iso(t)}")


def high_indices(shape):
    """Grid regular 0.1 or native O1280 flattened, conventions as omfiles GaussianGrid.
    O1280 scans north->south, first longitude 0; nearest of adjacent rows.
    """
    lat=-16+np.arange(281)/10; lon=90+np.arange(561)/10
    if shape==(1801,3600):
        y=np.rint((lat+90)*10).astype(int); x=np.rint((lon+180)*10).astype(int)
        return ('regular',y,x)
    if shape in ((1,6599680),(6599680,)):
        rows=np.arange(2560); count=20+4*np.minimum(rows,2559-rows)
        offset=np.r_[0,np.cumsum(count)]; assert offset[-1]==6599680
        dy=180/2560.5
        pos=1279.5-lat/dy; y=np.floor(pos).astype(int).clip(0,2558)
        idx=[]; distances=[]
        for yy in (y,y+1):
            dx=360/count[yy]; xx=np.rint(lon[None,:]/dx[:,None]).astype(int)
            lat0=(1279.5-yy)*dy; lon0=xx*dx[:,None]
            idx.append(offset[yy,None]+xx%count[yy,None])
            distances.append((lat0[:,None]-lat[:,None])**2+(lon0-lon[None,:])**2)
        return ('gaussian',np.where(distances[0]<distances[1],idx[0],idx[1]),None)
    raise ValueError(f'Grid HRES belum didukung: {shape}; tidak diinterpolasi dari 0.25')


_MAPS={}
def subset(child,regional):
    shape=tuple(child.shape)
    if not regional:
        if shape!=(721,1440):raise ValueError(f'Grid global tidak sesuai: {shape}')
        a=np.asarray(child[:,:],dtype='f4')
        return np.concatenate((a,a[:,:1]),axis=1)
    if shape not in _MAPS:_MAPS[shape]=high_indices(shape)
    kind,y,x=_MAPS[shape]
    if kind=='regular':
        a=np.asarray(child[int(y.min()):int(y.max())+1,int(x.min()):int(x.max())+1],dtype='f4')
        return a[np.ix_(y-y.min(),x-x.min())]
    start,end=int(y.min()),int(y.max())+1
    a=np.asarray(child[0,start:end] if len(shape)==2 else child[start:end],dtype='f4').reshape(-1)
    return a[y-start]


def read_object(domain,cycle,valid,fields,regional):
    counts={'bytes':0,'get':0,'head':0}; shapes={}
    def hook(res,*args,**kwargs):
        if res.request.method=='HEAD':counts['head']+=1
        elif res.request.method=='GET':
            counts['get']+=1;counts['bytes']+=int(res.headers.get('Content-Length','0'))
        return res
    url=g.url(domain,cycle,valid); out={}
    with session() as s:
        s.hooks['response'].append(hook)
        fs=Ranges(url,s)
        with OmFileReader(fsspec.core.OpenFile(fs,url,mode='rb')) as root:
            for f in fields:
                c=root.get_child_by_name(f)
                if c is None:raise ValueError(f'{domain} {iso(valid)} parameter {f} tidak ada')
                shapes[f]=list(c.shape);out[f]=subset(c,regional)
                if np.isinf(out[f]).any() or (f not in OPTIONAL and np.isnan(out[f]).any()):
                    raise ValueError(f'{domain} {iso(valid)} {f}: nilai bukan finite')
    return out,counts,shapes


def derived(name,values):
    if len(values)==1:return values[0]
    if name=='cloud_cover':
        if any(a.min()<-1 or a.max()>105 for a in values):raise ValueError('Lapisan awan di luar batas')
        return 100*(1-np.prod([1-np.clip(x,0,100)/100 for x in values],axis=0))
    if name=='relative_humidity_2m':
        t,td=values
        return 100*np.exp(17.625*td/(243.04+td)-17.625*t/(243.04+t))
    raise ValueError(name)


def quant_field(f,a):
    """Preserve missing optional diagnostics; never replace them with physical zero."""
    a=np.asarray(a)
    if f not in OPTIONAL:
        return g.quant(f,a)
    if np.isinf(a).any():
        raise ValueError(f'{f}: infinity pada sumber')
    missing=np.isnan(a)
    good=~missing
    q=np.full(a.shape,-32768,dtype='<i2')
    if good.any():
        v=a[good]
        # CAPE values below QC tolerance are already masked by the production quantizer.
        # An entirely masked optional frame is allowed and counted, not invented.
        if f=='cape' and (v<-5).all():
            spec=r.FIELD_SPECS[f]
            if v.min()<spec['lo'] or v.max()>spec['hi']:
                raise ValueError(f'{f}: nilai di luar rentang')
            stat=dict(min=float(v.min()),max=float(v.max()),masked=int(v.size),roundedToZero=0)
        else:
            q[good],stat=g.quant(f,v)
    else:
        stat=dict(min=None,max=None)
    stat.update(sourceNaN=int(missing.sum()),encodedMissing=int((q==-32768).sum()),points=int(q.size))
    return q,stat


class FrameQCError(ValueError):
    def __init__(self,diagnostic):
        self.diagnostic=diagnostic
        super().__init__('QC '+diagnostic['valid']+': '+json.dumps(diagnostic['errors'],ensure_ascii=False))


def raw_range(array):
    a=np.asarray(array)
    finite=np.isfinite(a)
    v=a[finite]
    return dict(min=float(v.min()) if v.size else None,
                max=float(v.max()) if v.size else None,
                sourceNaN=int(np.isnan(a).sum()),sourceInf=int(np.isinf(a).sum()),
                points=int(a.size))


def normalize_source(domain,field,array):
    """Only apply an explicitly supported conversion. Do not infer other units."""
    a=np.asarray(array)
    if domain!='ecmwf_ifs' or field!='pressure_msl':
        return a,None
    # Run 50582945778 observed 100750..102040 (Pa) in this source.
    # The ordinary global IFS/AIFS fields already pass the hPa validator.
    spec=r.FIELD_SPECS[field]
    if not np.isfinite(a).all():
        raise ValueError('pressure_msl: non-finite')
    lo,hi=float(a.min()),float(a.max())
    if spec['lo']*100<=lo and hi<=spec['hi']*100:
        return a/100.,'Pa -> hPa'
    if spec['lo']<=lo and hi<=spec['hi']:
        return a,'hPa -> hPa (sudah normal)'
    raise ValueError(f'pressure_msl: rentang sumber {lo}..{hi}; satuan campuran/tidak dikenal')


def frame(meta,ref,valid,regional,plan):
    domain=meta['domain'];cycle=g.cycle_for(valid,ref)
    # Tidak mundur diam-diam ke run berbeda bila data hilang.
    ts=source_times(domain,cycle,valid,meta)
    last=sorted({f for names in plan.values() for f in names})
    acc=['precipitation','shortwave_radiation']
    data=[];counts={'bytes':0,'get':0,'head':0};shapes={}
    for t,_ in ts:
        fields=last if t==valid else acc
        vals,info,ss=read_object(domain,cycle,t,fields,regional)
        data.append(vals);shapes.update(ss)
        for k in counts:counts[k]+=info[k]
    output=[]; qc={}; errors={}
    # Audit all original field ranges, including each hourly accumulation.
    raw_audit={iso(t):{f:raw_range(a) for f,a in values.items()}
               for (t,_),values in zip(ts,data)} if regional else {}
    for f,raw in plan.items():
        try:
            if f in acc and len(data)>1:a=g.aggregate(f,[x[f] for x in data])
            else:a=derived(f,[data[-1][x] for x in raw])
            a,unit=normalize_source(domain,f,a)
            # Same physical QC and quantisation as GFS production.
            q,stat=quant_field(f,a)
            if unit:stat['unit_conversion']=unit
            output.append(q);qc[f]=stat
        except ValueError as e:
            errors[f]=str(e)
    if errors:
        # Collect every QC error in this frame rather than fail on only the first.
        # Raw ranges remain in the exception/log even when the benchmark cannot finish.
        diagnostic=dict(domain=domain,valid=iso(valid),cycle=iso(cycle),
                        errors=errors,raw=raw_audit)
        print('QC_FAILED '+json.dumps(diagnostic,ensure_ascii=False),flush=True)
        raise FrameQCError(diagnostic)
    out=np.stack(output)
    if out.shape[1:]!=(REGION_SHAPE if regional else GLOBAL_SHAPE):raise ValueError('Bentuk frame tidak sesuai')
    if not regional and not np.array_equal(out[...,0],out[...,-1]):raise ValueError('Dateline tidak kontinu')
    return out,dict(valid=iso(valid),cycle=iso(cycle),shape=shapes,transfer=counts,qc=qc,raw_audit=raw_audit)
