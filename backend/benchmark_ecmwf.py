"""Read-only 7-day ECMWF OM spatial benchmark; no production data or deployment.
Run at repo root: python -m backend.benchmark_ecmwf --output _ecmwf_report
"""
import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import gzip
import hashlib
import json
from pathlib import Path
import time
import traceback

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
CAP = 755_000_000
BASELINE = 403_260_000  # previous measured whole GFS+regional IFS/AIFS snapshot
GFS_GLOBAL, GFS_REGION = 356_630_000, 28_690_000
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
    # IFS0.25/0.1 punya keluaran 3 jam dalam horizon benchmark; AIFS 6 jam.
    # HRES native per jam sampai lead 90h (kemudian 3 jam hingga 144h).
    if domain=='ecmwf_ifs' and valid-cycle>144*H:raise ValueError('HRES melebihi horizon langkah 3 jam')
    if domain=='ecmwf_ifs' and valid-cycle<=90*H:
        return [(valid-2*H,1),(valid-H,1),(valid,1)]
    return [(valid,6 if domain==AIFS else 3)]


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


def optional_coverage(stats,plan):
    result={}
    for f in OPTIONAL:
        if f not in plan:continue
        qc=[x['qc'][f] for x in stats]
        points=sum(x['points'] for x in qc)
        invalid=sum(x['encodedMissing'] for x in qc)
        result[f]=dict(points=points,sourceNaN=sum(x['sourceNaN'] for x in qc),
                       encodedMissing=invalid,coverage=(points-invalid)/points,
                       allMissingFrames=sum(x['encodedMissing']==x['points'] for x in qc))
    return result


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


def pack_alt(a):
    """Lossless row predictor with uint16 modular difference + byte shuffle + gzip."""
    u=np.ascontiguousarray(a,dtype='<i2').view('<u2')
    d=np.empty_like(u);d[...,0]=u[...,0];d[...,1:]=u[...,1:]-u[...,:-1]
    byte=d.reshape(-1).view('u1').reshape(-1,2)
    raw=byte[:,0].tobytes()+byte[:,1].tobytes()
    return gzip.compress(raw,compresslevel=3,mtime=0)


def unpack_alt(blob,shape):
    raw=gzip.decompress(blob);n=int(np.prod(shape))
    if len(raw)!=n*2:raise ValueError('Panjang codec salah')
    src=np.frombuffer(raw,dtype='u1'); byte=np.empty((n,2),dtype='u1')
    byte[:,0]=src[:n];byte[:,1]=src[n:]
    d=byte.reshape(-1).view('<u2').reshape(shape)
    return np.cumsum(d,axis=-1,dtype=np.uint16).view('<i2')


def measure(a):
    a=np.ascontiguousarray(a,dtype='<i2');raw=a.tobytes()
    start=time.monotonic(); z=gzip.compress(raw,compresslevel=3,mtime=0);base_s=time.monotonic()-start
    start=time.monotonic();alt=pack_alt(a);alt_s=time.monotonic()-start
    if gzip.decompress(z)!=raw or not np.array_equal(unpack_alt(alt,a.shape),a):raise ValueError('Roundtrip lossless gagal')
    return dict(gzip=len(z),delta_shuffle=len(alt),gzip_seconds=base_s,delta_seconds=alt_s,
                hash_gzip=hashlib.sha256(z).hexdigest(),hash_delta=hashlib.sha256(alt).hexdigest())


def measure_day(data):
    if data.shape[-2:]!=GLOBAL_SHAPE:raise ValueError('Global shape salah')
    overview=data[:,:,::4,::4]
    results=[measure(overview)];sizes=[]
    previous_north={}
    for y in range(12):
        east=first=None
        for x in range(24):
            t=data[:,:,60*y:60*y+61,60*x:60*x+61]
            if not np.array_equal(t[:,:,::4,::4],overview[:,:,15*y:15*y+16,15*x:15*x+16]):raise ValueError('Overview salah')
            if x==0:first=t[...,0].copy()
            elif not np.array_equal(t[...,0],east):raise ValueError('Seam timur/barat salah')
            if y and not np.array_equal(t[...,0,:],previous_north[x]):raise ValueError('Seam utara/selatan salah')
            if x==23 and not np.array_equal(t[...,-1],first):raise ValueError('Dateline salah')
            east=t[...,-1].copy();previous_north[x]=t[...,-1,:].copy()
            m=measure(t);results.append(m);sizes.append(m['gzip'])
    total={k:sum(x[k] for x in results) for k in ('gzip','delta_shuffle','gzip_seconds','delta_seconds')}
    # Conservative manifest budget, same format class as production.
    total['gzip']+=sum(66 for _ in results)+1024;total['delta_shuffle']+=sum(66 for _ in results)+1024
    total.update(tiles=288,median_tile_bytes=int(np.median(sizes)),max_tile_bytes=max(sizes))
    return total


def benchmark(meta,now,regional=False,ref=None,workers=4):
    domain=meta['domain'];step=6 if domain==AIFS else 3
    times=window(now,step,regional);ref=meta['reference'] if ref is None else ref
    if not 0<=now-ref<30*H:raise ValueError('Siklus lebih dari 30 jam / di masa depan')
    check_forecast(meta,ref,times); plan,missing=field_plan(meta)
    start=time.monotonic(); days=[]; stats=[]; reg=[]; hard=24//step
    print(f'BEGIN {domain} regional={regional} cycle={iso(ref)} frames={len(times)} fields={list(plan)} missing={missing}',flush=True)
    with ThreadPoolExecutor(max_workers=workers) as ex:
        for i in range(0,len(times),hard):
            tt=times[i:i+hard];tick=time.monotonic()
            arr=list(ex.map(lambda t:frame(meta,ref,t,regional,plan),tt)); stats.extend(x[1] for x in arr)
            data=np.stack([x[0] for x in arr],axis=1);del arr
            download=time.monotonic()-tick
            if regional:reg.append(data)
            else:days.append(measure_day(data))
            trans=sum(x['transfer']['bytes'] for x in stats[-len(tt):])
            print(f'{domain} hari/grup {i//hard+1}: {len(tt)} frame, {trans/1e6:.2f} MB transfer, {download:.1f}s'+(f", gzip {days[-1]['gzip']/1e6:.2f} MB, lossless {days[-1]['delta_shuffle']/1e6:.2f} MB" if not regional else ''),flush=True)
    if regional:m=measure(np.concatenate(reg,axis=1));days=[m]
    conversions=sorted({x['qc']['pressure_msl']['unit_conversion'] for x in stats
                        if 'unit_conversion' in x['qc'].get('pressure_msl',{})})
    if len(conversions)>1:raise ValueError(f'Konvensi satuan pressure_msl berubah antar frame: {conversions}')
    result=dict(status='ok',domain=domain,regional=regional,reference=iso(ref),frame_count=len(times),step_hours=step,fields=list(plan),missing=missing,field_plan=plan,optional_coverage=optional_coverage(stats,plan),unit_conversions=conversions,
                gzip_bytes=sum(x['gzip'] for x in days),lossless_bytes=sum(x['delta_shuffle'] for x in days),tile_days=0 if regional else sum(x['tiles'] for x in days),
                transfer_bytes=sum(x['transfer']['bytes'] for x in stats),get_requests=sum(x['transfer']['get'] for x in stats),head_requests=sum(x['transfer']['head'] for x in stats),
                elapsed_seconds=time.monotonic()-start,codec_seconds={k:sum(x[k] for x in days) for k in ('gzip_seconds','delta_seconds')},days=days,frames=stats)
    for f,q in result['optional_coverage'].items():
        print(f"QC {domain} {f}: valid {100*q['coverage']:.2f}%; NaN {q['sourceNaN']}/{q['points']}; frame kosong {q['allMissingFrames']}/{len(times)}",flush=True)
    print(f"RESULT {domain} regional={regional}: {result['frame_count']} frame | gzip {result['gzip_bytes']/1e6:.2f} MB | lossless {result['lossless_bytes']/1e6:.2f} MB | transfer {result['transfer_bytes']/1e9:.3f} GB | {result['elapsed_seconds']:.1f}s",flush=True)
    return result


def summary(report):
    mode='regional saja, global hanya audit metadata' if report.get('regional_only') else 'semua skenario'
    lines=['# Benchmark ECMWF IFS dan AIFS','',f"Waktu acuan: {report['reference_utc']}; mode: {mode}; pengujian aktual OM, bukan deployment.",'',
           '| Skenario | Status | Frame | Gzip MB | Lossless MB | Transfer GB | Durasi (detik) |','|---|---|---:|---:|---:|---:|---:|']
    for name,x in report['scenarios'].items():
        if name.startswith('IFS regional ecmwf_') and x['status']=='ok':continue
        if x['status']=='ok':lines.append(f"| {name} ({x['domain']}) | OK | {x['frame_count']} | {x['gzip_bytes']/1e6:.2f} | {x['lossless_bytes']/1e6:.2f} | {x['transfer_bytes']/1e9:.3f} | {x['elapsed_seconds']:.1f} |")
        else:lines.append(f"| {name} | {x['status']} | — | — | — | — | — |")
    for name,x in report['scenarios'].items():
        if name.startswith('IFS regional ecmwf_') and x['status']=='ok':continue
        if x['status']=='ok':lines.append(f"- {name}: siklus {x['reference']}; parameter: {', '.join(x['fields'])}; tidak tersedia: {', '.join(x['missing']) or '—'}.")
        else:lines.append(f"- {name}: {x.get('error','—')}")
    for name,x in report['scenarios'].items():
        if name.startswith('IFS regional ecmwf_') and x['status']=='ok':continue
        if x.get('unit_conversions'):lines.append(f"- Satuan {name} MSLP: {', '.join(x['unit_conversions'])}. Rentang mentah tiap parameter ada di benchmark.json.")
        for f,q in x.get('optional_coverage',{}).items():
            lines.append(f"- QC {name} {f}: valid {100*q['coverage']:.2f}%; NaN sumber {q['sourceNaN']}/{q['points']}; frame seluruhnya kosong {q['allMissingFrames']}/{x['frame_count']}. Sentinel -32768 = tidak tersedia, bukan 0.")
    for d,x in report['audit'].items():
        lines.append(f"- Audit {d}: {x.get('error') or ('siklus '+iso(x['reference'])+'; '+str(len(x['variables']))+' variabel')}")
    names=['IFS global','AIFS global','IFS regional']
    if all(report['scenarios'].get(k,{}).get('status')=='ok' for k in names):
        items=[report['scenarios'][k] for k in names]
        lines+=['','## Anggaran penyimpanan (perkiraan konservatif)',f'- Baseline seluruh situs dari run sebelumnya: {BASELINE/1e6:.2f} MB; batas workflow {CAP/1e6:.0f} MB.']
        for label,k in [('gzip','gzip_bytes'),('codec lossless','lossless_bytes')]:
            estimate=BASELINE+sum(x[k] for x in items)
            lines.append(f"- {label}: {estimate/1e6:.2f} MB; {'DALAM BATAS' if estimate<=CAP else 'MELAMPAUI BATAS'}. Tidak mengurangi paket ECMWF regional lama sehingga konservatif.")
    elif report.get('regional_only') and report['scenarios'].get('IFS regional',{}).get('status')=='ok':
        x=report['scenarios']['IFS regional']
        # Actual measurements from run 50582279504; not from this run.
        lines+=['','## Anggaran perkiraan dengan hasil global benchmark sebelumnya',
                '- Global sebelumnya (run 50582279504; siklus 2026-12-19T18:00Z): IFS gzip 335.09 MB / alternatif 350.29 MB; AIFS gzip 136.66 MB / alternatif 127.37 MB.',
                '- Ini perbandingan lintas run, bukan snapshot gabungan terverifikasi.']
        for label,global_mb in [('gzip',335.09+136.66),('codec terbaik terukur',335.09+127.37)]:
            regional=x['gzip_bytes'] if label=='gzip' else min(x['gzip_bytes'],x['lossless_bytes'])
            estimate=BASELINE+global_mb*1e6+regional
            minimum=GFS_GLOBAL+GFS_REGION+global_mb*1e6+regional
            lines.append(f"- {label}: {minimum/1e6:.2f} MB data numerik saja; {estimate/1e6:.2f} MB konservatif (termasuk paket regional ECMWF lama); batas {CAP/1e6:.0f} MB.")

    else:lines+=['','## Anggaran: belum dapat disimpulkan karena ada skenario yang tidak lengkap.']
    lines += ['','AIFS regional memakai tile global 0.25°, tidak ada paket duplikat. Interval AIFS tetap 6 jam; tidak menciptakan hujan 3 jam.',
              'Global mencakup tujuh tanggal UTC, regional IFS tujuh tanggal lokal; tambahan frame batas zona waktu global saat tampilan lokal perlu dihitung saat implementasi.',
              'Ukuran numerik diukur dengan kompresi nyata dan roundtrip byte-exact. Katalog dihitung konservatif; belum menguji hosting/browser atau akurasi terhadap observasi.',
              'Data sumber interval asli OM (hujan dan radiasi) diasumsikan seperti pipeline regional; verifikasi semantik unit/siklus diperlukan sebelum implementasi produksi. Codec alternatif belum didukung browser produksi.']
    return '\n'.join(lines)+'\n'


def main():
    p=argparse.ArgumentParser();p.add_argument('--output',type=Path,default=Path('_ecmwf_report'));p.add_argument('--now',type=int,default=int(time.time()));p.add_argument('--workers',type=int,default=4)
    p.add_argument('--regional-only',action='store_true',help='Ulangi hanya IFS regional; global diaudit tanpa unduh frame')
    args=p.parse_args(); args.output.mkdir(parents=True,exist_ok=True)
    if not 1<=args.workers<=8:p.error('workers harus 1..8')
    report=dict(reference_utc=iso(args.now),audit={},scenarios={},regional_only=args.regional_only)
    def save():
        (args.output/'benchmark.json').write_text(json.dumps(report,ensure_ascii=False,indent=2));(args.output/'summary.md').write_text(summary(report))
    for d in (IFS,AIFS,*HIGH):
        try:report['audit'][d]=get_meta(d)
        except Exception as e:report['audit'][d]={'error':str(e)};print('AUDIT',d,str(e),flush=True)
        save()
    def run(name,domain,regional=False,ref=None):
        try:
            m=report['audit'][domain]
            if 'error' in m:raise RuntimeError(m['error'])
            x=benchmark(m,args.now,regional,ref,args.workers)
        except Exception as e:
            traceback.print_exc();x=dict(status='failed',domain=domain,error=str(e))
            if isinstance(e,FrameQCError):x['qc_failure']=e.diagnostic
        report['scenarios'][name]=x;save();return x
    # Pick latest shared reference with an audited high resolution candidate,
    # so staggered 0.1-degree dissemination does not make every run fail.
    global_meta=report['audit'][IFS]; common_ref=None
    if 'error' not in global_meta:
        for d in HIGH:
            m=report['audit'][d]
            if 'error' in m:continue
            candidate=min(global_meta['reference'],m['reference'])
            if not 0<=args.now-candidate<30*H:continue
            try:field_plan(m);check_forecast(m,candidate,window(args.now,3,True));check_forecast(global_meta,candidate,window(args.now,3))
            except ValueError:continue
            common_ref=candidate;break
    if args.regional_only:
        # The prior global run is already measured; do not fetch it again.
        # Match metadata to a high-resolution candidate before testing the regional fields.
        print('MODE regional-only; global tidak diunduh ulang',flush=True)
        ref=common_ref
    else:
        global_ifs=run('IFS global',IFS,ref=common_ref);run('AIFS global',AIFS)
        if global_ifs['status']!='ok' and common_ref is not None and common_ref!=global_meta.get('reference'):
            report['scenarios']['IFS global common run']=global_ifs;save();global_ifs=run('IFS global',IFS)
        ref=epoch(global_ifs['reference']) if global_ifs['status']=='ok' else None
    if ref is not None:
        for d in HIGH:
            # Never read a future/non-existing regional reference.
            m=report['audit'][d]
            if 'error' in m or m['reference']<ref:
                report['scenarios']['IFS regional '+d]={'status':'unavailable','error':m.get('error','Siklus regional tertinggal dari global')};save();continue
            x=run('IFS regional '+d,d,True,ref)
            if x['status']=='ok':report['scenarios']['IFS regional']=x;save();break
    if 'IFS regional' not in report['scenarios']:report['scenarios']['IFS regional']={'status':'unavailable','error':'Tidak ditemukan grid resolusi tinggi yang lengkap dan satu siklus. Lihat audit kandidat.'}
    save();print(summary(report),flush=True)
    # Missing regional/global is a real failure; size over budget is an informative finding.
    required=('IFS regional',) if args.regional_only else ('IFS global','AIFS global','IFS regional')
    return 0 if all(report['scenarios'][k]['status']=='ok' for k in required) else 1

if __name__=='__main__':raise SystemExit(main())
