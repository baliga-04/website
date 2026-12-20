"""Actual seven-day Open-Meteo benchmark. No production or weather artifacts."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import gzip
import hashlib
import itertools
import json
from pathlib import Path
import struct
import threading
import time
import traceback
import numpy as np
import zstandard as zstd
from . import gfs_open as g, rolling as r, benchmark_ecmwf as e

CODECS = ('gzip3','gzip-xy','zstd7','zstd-xy','zstd-txy','zstd-adaptive')
SCENARIOS = ('GFS global','GFS Indonesia','IFS global','IFS Indonesia','AIFS global')
H, D = 3600,86400
MISS = -32768
SOFT, HARD = 700_000_000,755_000_000
# Allow space for additional catalog/hash metadata + future browser decoder.
RESERVE = 2_000_000
_ZSTD = threading.local()
def compressor():
    if not hasattr(_ZSTD,'encoder'):_ZSTD.encoder=zstd.ZstdCompressor(level=7)
    return _ZSTD.encoder
def decompressor():
    if not hasattr(_ZSTD,'decoder'):_ZSTD.decoder=zstd.ZstdDecompressor()
    return _ZSTD.decoder
# Transform ID is stable and included in adaptive payload. All predictors reset
# inside independent tile/day packages, with uint16 wraparound.
TRANSFORMS = ('raw','bytes','x','xy','t','txy','xy-bit','txy-bit')
AXES = {'x':(-1,), 'xy':(-1,-2), 't':(-3,), 'txy':(-3,-1,-2)}

def as_i16(a):
    if a.dtype.kind!='i' or a.dtype.itemsize!=2:raise ValueError('expected quantized int16')
    return np.ascontiguousarray(a,dtype='<i2')

def diff_axis(a,axis):
    a=np.moveaxis(a,axis,-1); out=np.empty_like(a)
    out[...,0]=a[...,0]
    np.subtract(a[...,1:],a[...,:-1],out=out[...,1:])
    return np.moveaxis(out,-1,axis)

def zig(a):
    return (a<<1) ^ (np.uint16(0)-(a>>15))

def unzig(a):
    return (a>>1) ^ (np.uint16(0)-(a&1))

def transform(a,kind):
    u=as_i16(a).view('<u2')
    if kind=='raw':return u.tobytes()
    base=kind.removesuffix('-bit')
    if base!='bytes':
        for axis in AXES[base]:u=diff_axis(u,axis)
        u=zig(u)
    flat=np.ascontiguousarray(u,dtype='<u2').reshape(-1)
    if kind.endswith('-bit'):
        # One padded bitplane per bit, little bit order. No dropped values.
        return b''.join(np.packbits((flat>>b)&1,bitorder='little').tobytes() for b in range(16))
    return flat.view('u1').reshape(-1,2).T.copy().tobytes()

def transform_size(shape,kind):
    n=int(np.prod(shape))
    return 16*((n+7)//8) if kind.endswith('-bit') else n*2

def inverse(raw,shape,kind):
    n=int(np.prod(shape))
    if len(raw)!=transform_size(shape,kind):raise ValueError('transform length')
    if kind=='raw':return np.frombuffer(raw,dtype='<i2').reshape(shape)
    if kind.endswith('-bit'):
        stride=(n+7)//8
        u=np.zeros(n,dtype='<u2')
        for b in range(16):
            bits=np.unpackbits(np.frombuffer(raw,dtype='u1',count=stride,offset=b*stride),
                               count=n,bitorder='little')
            u |= bits.astype('<u2')<<b
    else:
        u=np.frombuffer(raw,dtype='u1').reshape(2,n).T.copy().reshape(-1).view('<u2')
    u=u.reshape(shape)
    base=kind.removesuffix('-bit')
    if base!='bytes':
        u=unzig(u)
        for axis in reversed(AXES[base]):
            u=np.cumsum(u,axis=axis,dtype=np.uint16).astype('<u2',copy=False)
    return u.view('<i2')

def zpack(a,kind):return compressor().compress(transform(a,kind))
def zunpack(blob,shape,kind):
    raw=decompressor().decompress(blob,max_output_size=transform_size(shape,kind))
    return inverse(raw,shape,kind)

def encode(a,codec):
    if codec=='gzip3':return gzip.compress(as_i16(a).tobytes(),compresslevel=3,mtime=0)
    if codec=='gzip-xy':return gzip.compress(transform(a,'xy'),compresslevel=3,mtime=0)
    if codec=='zstd7':return zpack(a,'raw')
    if codec=='zstd-xy':return zpack(a,'xy')
    if codec=='zstd-txy':return zpack(a,'txy')
    if codec=='zstd-adaptive':
        blocks=[]
        # Choose predictor independently for each field, on the same exact cells.
        # Header B+I (transform ID, compressed byte count) charged to the payload.
        for field in a:
            winner=None
            for i,kind in enumerate(TRANSFORMS):
                blob=zpack(field,kind)
                if winner is None or len(blob)<len(winner[1]):winner=(i,blob)
            i,blob=winner
            blocks.append(struct.pack('<BI',i,len(blob))+blob)
        return b''.join(blocks)
    raise ValueError(codec)

def decode(blob,shape,codec):
    if codec in ('gzip3','gzip-xy'):
        return inverse(gzip.decompress(blob),shape,'raw' if codec=='gzip3' else 'xy')
    if codec in ('zstd7','zstd-xy','zstd-txy'):
        return zunpack(blob,shape,{'zstd7':'raw','zstd-xy':'xy','zstd-txy':'txy'}[codec])
    if codec=='zstd-adaptive':
        out=np.empty(shape,dtype='<i2'); at=0
        for i in range(shape[0]):
            if at+5>len(blob):raise ValueError('truncated header')
            idx,size=struct.unpack_from('<BI',blob,at);at+=5
            if idx>=len(TRANSFORMS) or size==0 or at+size>len(blob):raise ValueError('invalid field block')
            out[i]=zunpack(blob[at:at+size],shape[1:],TRANSFORMS[idx]);at+=size
        if at!=len(blob):raise ValueError('trailing bytes')
        return out
    raise ValueError(codec)

def measure_block(a):
    a=as_i16(a)
    if a.ndim!=4 or not all(a.shape):raise ValueError('expected [field,time,lat,lon]')
    plain=a.tobytes()
    candidates={}
    for codec in CODECS:
        t=time.perf_counter(); blob=encode(a,codec); enc=time.perf_counter()-t
        t=time.perf_counter(); back=decode(blob,a.shape,codec); dec=time.perf_counter()-t
        if back.dtype!=np.dtype('<i2') or back.shape!=a.shape or back.tobytes()!=plain:
            raise ValueError('NON-LOSSLESS '+codec)
        candidates[codec]=(len(blob),enc,dec)
        del blob,back
    return len(plain),hashlib.sha256(plain).digest(),candidates

class Metrics:
    def __init__(self):
        self.raw=0;self.blocks=0;self.max_raw=0
        self.rows={k:[] for k in (*CODECS,'mixed-best')}
        self.hist={k:0 for k in CODECS}
        self.hash=hashlib.sha256()
    def add(self,a):self.record(measure_block(a))
    def record(self,result):
        nbytes,digest,candidates=result
        self.hash.update(digest)
        self.raw+=nbytes;self.max_raw=max(self.max_raw,nbytes);self.blocks+=1
        for codec in CODECS:self.rows[codec].append(candidates[codec])
        winner=min(CODECS,key=lambda c:candidates[c][0])
        # Charge one byte per package for mixed codec selection, in addition to
        # the external catalog reserve. The codec-specific measure is untouched.
        n,enc,dec=candidates[winner]
        self.rows['mixed-best'].append((n+1,enc,dec));self.hist[winner]+=1
    def report(self):
        if not self.blocks:raise ValueError('no blocks')
        out={}
        for codec,rows in self.rows.items():
            a=np.array(rows)
            out[codec]=dict(bytes=int(a[:,0].sum()),encode_seconds=float(a[:,1].sum()),
                            decode_seconds=float(a[:,2].sum()),max_block_bytes=int(a[:,0].max()),
                            median_block_bytes=float(np.median(a[:,0])),
                            decode_p95_ms=float(np.percentile(a[:,2],95)*1000),
                            verified_blocks=len(rows))
        return dict(raw_bytes=self.raw,packages=self.blocks,max_raw_block_bytes=self.max_raw,
                    raw_package_sha256_chain=self.hash.hexdigest(),mixed_codec_counts=self.hist,codecs=out)

def windows(now,step):
    utc=e.window(now,step)
    local=list(map(int,r.window(now,step)))
    # To keep zoom changes working at the local/UTC boundary while preserving
    # all 7 calendar dates in both views, keep the union (not a longer UI window).
    return sorted(set(utc)|set(local)),local,utc

def day_groups(times):
    return [list(group) for _,group in itertools.groupby(times,key=lambda t:t//D)]

def global_day(a,metrics,pool=None):
    if a.shape[-2:]!=(721,1441) or not np.array_equal(a[...,0],a[...,-1]):
        raise ValueError('global grid/dateline mismatch')
    # Same full-resolution 15-degree tile layout and exact 1-degree overview
    # as deployed GFS. Overview is preview only, not replacement for full grid.
    overview=a[:,:,::4,::4]
    blocks=[overview]
    for y in range(12):
        for x in range(24):
            tile=a[:,:,60*y:60*y+61,60*x:60*x+61]
            if tile.shape[-2:]!=(61,61) or not np.array_equal(tile[:,:,::4,::4],overview[:,:,15*y:15*y+16,15*x:15*x+16]):
                raise ValueError('tile geometry mismatch')
            blocks.append(tile)
    if pool is None:
        for block in blocks:metrics.add(block)
    else:
        # All arrays are read-only views, and only small metric records return.
        # Accumulate in original order, so hash chain stays deterministic.
        for result in pool.map(measure_block,blocks):metrics.record(result)

def scenario(metrics,times,fields,res,ref,step,transfer,seconds,**meta):
    info=metrics.report()
    info.update(status='ok',resolution=res,reference=e.iso(ref),step_hours=step,
                frame_count=len(times),valid_times=[e.iso(t) for t in times],
                fields=list(fields),missing_parameters=[f for f in e.CORE+e.OPTIONAL if f not in fields],
                transfer_bytes=int(transfer),elapsed_seconds=seconds,**meta)
    return info

def benchmark_gfs(now,workers):
    start=time.monotonic();gt,rt,utc=windows(now,3)
    ref=g.choose_cycle(now,gt)
    world=Metrics();local=Metrics();reg={};transfer=0
    with ThreadPoolExecutor(max_workers=workers*4) as network, ThreadPoolExecutor(max_workers=workers) as pool:
        for batch in day_groups(gt):
            a=list(pool.map(lambda t:g.frame(t,ref,network,True),batch))
            data=np.stack([x[0] for x in a],axis=1)
            if data.shape!=(len(g.F),len(batch),721,1441):raise ValueError('GFS global shape')
            for t,(_,v,n) in zip(batch,a):
                transfer+=n
                if t in rt:reg[t]=v
            del a
            global_day(data,world,pool);del data
            print('GFS global',e.iso(batch[0]),'frames',len(batch),'packages',world.blocks,flush=True)
    if sorted(reg)!=rt:raise ValueError('GFS Indonesia incomplete')
    regional=np.stack([reg[t] for t in rt],axis=1)
    if regional.shape!=(len(g.F),len(rt),len(g.RLAT),len(g.RLON)):raise ValueError('GFS regional shape')
    local.add(regional); seconds=time.monotonic()-start
    # GFS read builds both grids once. Do not charge the same transfer twice.
    return {'GFS global':scenario(world,gt,g.F,.25,ref,3,transfer,seconds,
                              utc_frames=len(utc),boundary_frames=len(gt)-len(utc),shared_transfer_with='GFS Indonesia'),
            'GFS Indonesia':scenario(local,rt,g.F,.13,ref,3,0,0,
                              shared_transfer_with='GFS global',bounds=g.REGIONAL_GRID['bounds'])}

def benchmark_ecmwf(meta,ref,now,regional,workers):
    start=time.monotonic();domain=meta['domain'];step=6 if domain==e.AIFS else 3
    gt,rt,utc=windows(now,step);times=rt if regional else gt
    if not 0<=now-ref<30*H:raise ValueError('stale cycle')
    e.check_forecast(meta,ref,times);plan,missing=e.field_plan(meta)
    metrics=Metrics();arrays=[];stats=[]
    with ThreadPoolExecutor(max_workers=workers) as pool:
        for batch in day_groups(times):
            results=list(pool.map(lambda t:e.frame(meta,ref,t,regional,plan),batch))
            data=np.stack([v[0] for v in results],axis=1);stats.extend(v[1] for v in results)
            expected=e.REGION_SHAPE if regional else e.GLOBAL_SHAPE
            if data.shape!=(len(plan),len(batch),*expected):raise ValueError('ECMWF shape')
            del results
            if regional:arrays.append(data)
            else:global_day(data,metrics,pool)
            print(domain,'Indonesia' if regional else 'global',e.iso(batch[0]),'frames',len(batch),flush=True)
    if regional:metrics.add(np.concatenate(arrays,axis=1))
    if len(stats)!=len(times):raise ValueError('ECMWF incomplete')
    conversions=sorted({x['qc']['pressure_msl']['unit_conversion'] for x in stats
                        if 'unit_conversion' in x['qc'].get('pressure_msl',{})})
    if len(conversions)>1:raise ValueError('MSLP unit changed between frames')
    # Preserve prior benchmark's optional-field and raw-range diagnostics.
    raw={}
    for x in stats:
        for hour,fields in x.get('raw_audit',{}).items():
            for f,q in fields.items():
                p=raw.setdefault(f,dict(min=None,max=None,sourceNaN=0,sourceInf=0,points=0))
                if q['min'] is not None:p['min']=q['min'] if p['min'] is None else min(p['min'],q['min'])
                if q['max'] is not None:p['max']=q['max'] if p['max'] is None else max(p['max'],q['max'])
                for k in ('sourceNaN','sourceInf','points'):p[k]+=q[k]
    return scenario(metrics,times,plan,.10 if regional else .25,ref,step,
                    sum(x['transfer']['bytes'] for x in stats),time.monotonic()-start,
                    utc_frames=None if regional else len(utc),boundary_frames=0 if regional else len(gt)-len(utc),
                    domain=domain,optional_coverage=e.optional_coverage(stats,plan),
                    unit_conversions=conversions,raw_source_ranges=raw,
                    bounds=[90,-16,146,12] if regional else [-180,-90,180,90])

def asset_bytes():
    # Same exclusions as rolling.build; exclude old model data replaced by tested
    # packages. Catalog and decoder additions separately budgeted by RESERVE.
    root=r.ROOT/'frontend'
    return sum(p.stat().st_size for p in root.rglob('*') if p.is_file()
               and not any(x in ('output','rolling-data','global-data','__pycache__') for x in p.relative_to(root).parts)
               and not p.name.endswith('.bak'))

def summary(report):
    ls=['# Benchmark kompresi GFS, IFS, AIFS','',
        f"Waktu acuan: {report['reference_utc']}. Pengujian data aktual, bukan deployment.",
        'Window: 3 hari historis + hari ini + 3 hari prakiraan. Tile regional/Asia memakai tile global; AIFS Indonesia tidak diduplikasi.',
        'Frame batas tambahan: menjaga tujuh tanggal lokal Indonesia dan tujuh tanggal UTC sekaligus. Grid global 0,25°, GFS Indonesia 0,13°, IFS Indonesia 0,10°.',
        'Codec mengembalikan byte int16 yang identik, termasuk sentinel -32768. Tidak ada kuantisasi tambahan.', '',
        '| Dataset | Status | Grid | Jam | Frame (tambahan batas) | Paket | Gzip3 MB | Terbaik MB | Codec terbaik |',
        '|---|---|---:|---:|---:|---:|---:|---:|---|']
    for name in SCENARIOS:
        x=report['scenarios'].get(name,{})
        if x.get('status')!='ok':
            ls.append(f"| {name} | {x.get('status','belum diuji')} | — | — | — | — | — | — | — |");continue
        best=min(x['codecs'],key=lambda k:x['codecs'][k]['bytes'])
        ls.append(f"| {name} | OK | {x['resolution']:.2f}° | {x['step_hours']} | {x['frame_count']} (+{x['boundary_frames'] if 'boundary_frames' in x else 0}) | {x['packages']} | {x['codecs']['gzip3']['bytes']/1e6:.2f} | {x['codecs'][best]['bytes']/1e6:.2f} | {best} |")
    for name,x in report['scenarios'].items():
        if x.get('status')!='ok':ls.append(f"- {name}: {x.get('error','—')}");continue
        ls.append(f"- {name}: siklus {x['reference']}; parameter {', '.join(x['fields'])}; tidak tersedia: {', '.join(x['missing_parameters']) or '—'}. Transfer {x['transfer_bytes']/1e9:.3f} GB; durasi {x['elapsed_seconds']:.1f}s.")
        if x.get('shared_transfer_with'):ls.append(f"  Transfer/durasi GFS dihitung gabungan, bukan dua kali.")
        for f,q in x.get('optional_coverage',{}).items():
            ls.append(f"  {f}: {100*q['coverage']:.2f}% valid; {q['allMissingFrames']} frame kosong.")
    ls.extend(['','## Hasil codec per dataset','',
               '| Dataset | Codec | MB | Jumlah waktu encode (s) | Jumlah waktu decode (s) | P95 decode/paket (ms) | Paket lulus |',
               '|---|---|---:|---:|---:|---:|---:|'])
    for name,x in report['scenarios'].items():
        if x.get('status')!='ok':continue
        for k,m in x['codecs'].items():
            ls.append(f"| {name} | {k} | {m['bytes']/1e6:.2f} | {m['encode_seconds']:.2f} | {m['decode_seconds']:.2f} | {m['decode_p95_ms']:.2f} | {m['verified_blocks']} |")
    if all(report['scenarios'].get(k,{}).get('status')=='ok' for k in SCENARIOS):
        xs=[report['scenarios'][k] for k in SCENARIOS]
        costs={k:sum(x['codecs'][k]['bytes'] for x in xs) for k in (*CODECS,'mixed-best')}
        base=costs['gzip3'];assets=report['asset_bytes'];reserve=report['reserve_bytes']
        ls.extend(['','## Total ukuran publikasi (estimasi)','',
                   f'Aset frontend aktual {assets/1e6:.2f} MB + cadangan katalog/decoder {reserve/1e6:.2f} MB. Paket IFS/AIFS lama tidak dihitung dua kali.',
                   f'Batas backend saat ini {SOFT/1e6:.0f} MB dan guard workflow {HARD/1e6:.0f} MB.',
                   '| Codec | Data MB | Estimasi situs MB | Hemat vs gzip3 | Status 700 MB | Status 755 MB |',
                   '|---|---:|---:|---:|---|---|'])
        for k,n in costs.items():
            size=n+assets+reserve
            ls.append(f"| {k} | {n/1e6:.2f} | {size/1e6:.2f} | {(1-n/base)*100:.2f}% | {'OK' if size<=SOFT else 'LEWAT'} | {'OK' if size<=HARD else 'LEWAT'} |")
        best=min(costs,key=costs.get)
        ls.append(f"- Terbaik terukur: {best}, {(costs[best]+assets+reserve)/1e6:.2f} MB estimasi situs. Pemilihan codec belum menjadi keputusan produksi.")
    else:ls.extend(['','## Total ukuran publikasi belum dapat disimpulkan: ada dataset gagal/belum diuji.'])
    ls.extend(['','Catatan: lossless terhadap int16 pipeline yang sudah ada, bukan data mentah float. Semua resolusi/interval dipertahankan. Tidak menguji akurasi meteorologis, unit hujan/radiasi, performa browser, atau deployment. Waktu encode/decode adalah jumlah durasi per paket (dapat tumpang tindih antar worker), bukan waktu dinding atau waktu browser. Durasi model adalah waktu dinding termasuk pengambilan data. Codec alternatif membutuhkan decoder dan uji browser sebelum dipublikasikan. mixed-best memilih codec per paket, overhead 1 byte/paket ikut dihitung; waktu encode mixed hanya codec terpilih, bukan seluruh proses pemilihan. Satu pengukuran bukan jaminan ukuran semua siklus.'])
    return '\n'.join(ls)+'\n'

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--output',type=Path,required=True)
    parser.add_argument('--now',type=int,default=int(time.time()))
    parser.add_argument('--workers',type=int,default=4)
    args=parser.parse_args()
    if not 1<=args.workers<=6:parser.error('workers must be 1..6')
    args.output.mkdir(parents=True,exist_ok=True)
    report=dict(reference_utc=e.iso(args.now),asset_bytes=asset_bytes(),reserve_bytes=RESERVE,scenarios={},audit={})
    def save():
        (args.output/'benchmark.json').write_text(json.dumps(report,ensure_ascii=False,indent=2,allow_nan=False))
        (args.output/'summary.md').write_text(summary(report))
    def attempt(names,fn):
        try:report['scenarios'].update(fn())
        except Exception as ex:
            traceback.print_exc()
            for name in names:
                report['scenarios'][name]=dict(status='failed',error=str(ex))
                if isinstance(ex,e.FrameQCError):report['scenarios'][name]['qc_failure']=ex.diagnostic
        save()
    # Independent model retrieval; no need for model runs to have the same
    # initialization time, but high and low grids of each model share one cycle.
    attempt(SCENARIOS[:2],lambda:benchmark_gfs(args.now,args.workers))
    for domain in (e.IFS,'ecmwf_ifs',e.AIFS):
        try:report['audit'][domain]=e.get_meta(domain)
        except Exception as ex:report['audit'][domain]=dict(error=str(ex))
        save()
    def get(domain):
        m=report['audit'][domain]
        if 'error' in m:raise RuntimeError(m['error'])
        return m
    def ifs_ref():
        return min(get(e.IFS)['reference'],get('ecmwf_ifs')['reference'])
    # Use the HRES source actually passed in run 50583308957, not 404 ifs01.
    attempt(['IFS global'],lambda:{'IFS global':benchmark_ecmwf(get(e.IFS),ifs_ref(),args.now,False,args.workers)})
    attempt(['IFS Indonesia'],lambda:{'IFS Indonesia':benchmark_ecmwf(get('ecmwf_ifs'),ifs_ref(),args.now,True,args.workers)})
    attempt(['AIFS global'],lambda:{'AIFS global':benchmark_ecmwf(get(e.AIFS),get(e.AIFS)['reference'],args.now,False,args.workers)})
    save();print(summary(report),flush=True)
    return 0 if all(report['scenarios'].get(k,{}).get('status')=='ok' for k in SCENARIOS) else 1

if __name__=='__main__':raise SystemExit(main())
