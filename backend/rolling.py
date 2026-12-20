"""Bangun satu publikasi baru, tanpa cache riwayat atau commit data."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from datetime import datetime, timezone
import gzip
import hashlib
import json
import shutil
import tempfile
import time
import numpy as np
from .sumber import DOMAINS, WEST, SOUTH, NORTH, EAST, NY, NX, metadata, variable

ROOT = Path(__file__).resolve().parents[1]
HOUR, DAY = 3600, 86400
STEPS = {'gfs':3, 'ifs':3, 'aifs':6}
BASE_FIELDS = [
    'temperature_2m',
    'precipitation',
    'relative_humidity_2m',
    'wind_u_component_10m',
    'wind_v_component_10m',
]
MODEL_EXTRA = {
    'gfs':  ['cloud_cover', 'pressure_msl', 'shortwave_radiation', 'cape', 'convective_inhibition'],
    'ifs':  ['cloud_cover', 'pressure_msl', 'shortwave_radiation', 'cape'],
    'aifs': ['cloud_cover', 'pressure_msl', 'shortwave_radiation'],
}
FIELD_SPECS = {
    'temperature_2m':        dict(scale=10, lo=-95, hi=75),
    'precipitation':         dict(scale=10, lo=-0.2, hi=1500, clip_min=0),
    'relative_humidity_2m':  dict(scale=10, lo=-1, hi=105, clip_min=0, clip_max=100),
    'wind_u_component_10m':  dict(scale=10, lo=-180, hi=180),
    'wind_v_component_10m':  dict(scale=10, lo=-180, hi=180),
    'cloud_cover':           dict(scale=10, lo=-1, hi=105, clip_min=0, clip_max=100),
    'pressure_msl':          dict(scale=10, lo=850, hi=1100),
    'shortwave_radiation':   dict(scale=10, lo=-50, hi=1600, clip_min=0),
    'cape':                  dict(scale=1,  lo=-500, hi=15000, clip_min=0),
    'convective_inhibition': dict(scale=1,  lo=-2000, hi=5000),
}


def model_fields(key):
    return BASE_FIELDS + MODEL_EXTRA[key]


def window(now, step):
    """Gabungan tiga tanggal sebelum & sesudah hari lokal ketiga zona Indonesia."""
    limits = []
    for zone in (7,8,9):
        start = (int(now)+zone*HOUR)//DAY*DAY-zone*HOUR
        limits.append((start-3*DAY, start+4*DAY))
    interval = step*HOUR
    first = -(-min(x[0] for x in limits)//interval)*interval
    return np.arange(first,max(x[1] for x in limits),interval,dtype=np.int64)


def hourly_rain(values, count):
    """Periksa tiap jam sebelum penjumlahan agar galat tidak saling menutupi."""
    if values.shape != (3 * count, NY, NX):
        raise ValueError('gfs precipitation jam tidak lengkap')
    spec = FIELD_SPECS['precipitation']
    if not np.isfinite(values).all() or values.min() < spec['lo'] or values.max() > spec['hi']:
        raise ValueError('gfs precipitation per jam hilang/di luar batas')
    return np.maximum(values, 0).reshape(count, 3, NY, NX).sum(axis=1)


def collect(key, now):
    m = metadata(key)
    cycle = m['last_run_initialisation_time']
    if not 0 <= now-cycle < 30*HOUR:
        raise ValueError(f'Siklus {key} terlalu lama atau jam tidak sesuai')
    step = STEPS[key]
    times = window(now,step)
    # data_end_time menjelaskan cakupan siklus terbaru. Berkas OM bergulir
    # juga bisa berisi jam prakiraan dari siklus sebelumnya untuk model ini.
    end = int(m['data_end_time'])
    if end <= now:
        raise ValueError(f'{key} tidak memiliki cakupan prakiraan terkini')
    if end <= int(times[-1]):
        print(key, 'siklus pendek, periksa data aktual mulai',
              datetime.fromtimestamp(end, timezone.utc), flush=True)
    seconds = m['temporal_resolution_seconds']
    if seconds != {'gfs':3600,'ifs':10800,'aifs':21600}[key]:
        raise ValueError('Interval data berubah')
    def fetch(name):
        print(key, name, 'mulai',flush=True)
        if name=='precipitation' and seconds==3600:
            hours = (times[:,None]+np.array([-2,-1,0])*HOUR).ravel()
            arr = hourly_rain(variable(key, m, name, hours), len(times))
        else:
            arr = variable(key,m,name,times)
        print(key, name, float(np.nanmin(arr)),float(np.nanmax(arr)),flush=True)
        return arr
    fields = model_fields(key)
    names = []
    for f in fields:
        if f == 'cloud_cover' and key == 'aifs':
            names.extend(['cloud_cover_low','cloud_cover_mid','cloud_cover_high'])
        else:
            names.append(f)
    with ThreadPoolExecutor(max_workers=3) as executor:
        raw = list(executor.map(fetch,names))
    arrays = []
    idx = 0
    for f in fields:
        if f == 'cloud_cover' and key == 'aifs':
            # Perkiraan tutupan total dengan asumsi tumpang tindih acak antar lapisan.
            a,b,c = raw[idx:idx+3]
            for level in (a,b,c):
                if not np.isfinite(level).all() or level.min() < -1 or level.max() > 105:
                    raise ValueError('Lapisan awan AIFS di luar batas')
            a,b,c = (level.clip(0,100) for level in (a,b,c))
            arrays.append(100*(1-(1-a/100)*(1-b/100)*(1-c/100)))
            idx += 3
        else:
            arrays.append(raw[idx])
            idx += 1
    if metadata(key)['last_run_initialisation_time']!=cycle:
        raise RuntimeError('Siklus berubah saat dibaca, ulangi')
    return cycle, times, arrays, end


def encode_field(field, a, spec, qc):
    # Batas lama -5 dipakai sebagai toleransi operasional, bukan batas fisik.
    # Nilai lebih negatif ditandai kosong. Rentang keras tetap diperiksa pack.
    missing = None
    if field in ('cape', 'shortwave_radiation'):
        missing = a < -5
        qc[field] = dict(minimum=float(a.min()), masked=int(missing.sum()),
                         roundedToZero=int(((a < 0) & ~missing).sum()))
        if qc[field]['masked'] or qc[field]['roundedToZero']:
            print(f"::warning::{field} {qc[field]}", flush=True)
        if missing.all(axis=(1, 2)).any():
            raise ValueError(f'{field} tidak tersedia untuk satu langkah penuh')
    if field == 'convective_inhibition':
        qc[field] = dict(negative=int((a < 0).sum()), positive=int((a > 0).sum()))
    if 'clip_min' in spec or 'clip_max' in spec:
        a = a.clip(spec.get('clip_min'), spec.get('clip_max'))
    packed = np.rint(a * spec['scale'])
    if not np.isfinite(packed).all() or packed.min() <= -32768 or packed.max() > 32767:
        raise ValueError(f'{field} melampaui kapasitas int16 atau memakai kode kosong')
    result = packed.astype('<i2')
    if missing is not None:
        result[missing] = -32768
    return result


def pack(key, now, folder, read=collect):
    cycle,times,arrays,end = read(key,now)
    step = STEPS[key]
    fields = model_fields(key)
    if not np.array_equal(times,window(now,step)) or len(arrays)!=len(fields):
        raise ValueError('Rentang waktu atau parameter tidak lengkap')
    if not 0 <= now-cycle < 30*HOUR or end <= now:
        raise ValueError('Waktu siklus atau cakupan paket tidak valid')
    # Urutan tiap berkas: [variabel,waktu,LS->LU,BT].
    zipped = folder/(key+'.tmp')
    qc = {}
    with gzip.open(zipped,'wb',compresslevel=3) as f:
        for field,a in zip(fields,arrays):
            spec = FIELD_SPECS[field]
            if a.shape != (len(times), NY, NX):
                raise ValueError(f'{key} {field} dimensi grid tidak lengkap')
            invalid = (~np.isfinite(a) | (a < spec['lo']) | (a > spec['hi'])).any(axis=(1, 2))
            if invalid.any():
                bad = datetime.fromtimestamp(int(times[invalid.argmax()]), timezone.utc)
                raise ValueError(f'{key} {field} hilang/di luar batas pada {bad}, publikasi dibatalkan')
            f.write(encode_field(field, a, spec, qc).tobytes())
    digest = hashlib.sha256(zipped.read_bytes()).hexdigest()
    name = f'{key}-{digest[:16]}.bin'
    zipped.rename(folder/name)
    print(name,flush=True)
    return dict(quality=qc,missing=-32768,file=name,sha256=digest,run=int(cycle),cycleEnd=int(end),first=int(times[0]),step=step,count=len(times),fields=fields)


def build(output, now, read=collect, gfs_builder=None):
    if output.exists():
        raise FileExistsError('Gunakan folder hasil baru dan kosong')
    output.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(dir=output.parent) as tmp:
        site=Path(tmp)/'site'
        shutil.copytree(ROOT/'frontend',site,ignore=shutil.ignore_patterns('output','rolling-data','global-data','*.bak','__pycache__'))
        d=site/'rolling-data'
        d.mkdir()
        models={}
        for k in DOMAINS:
            models[k]=gfs_builder(site,now) if k=="gfs" and gfs_builder else pack(k,now,d,read)
        info=dict(version=4 if gfs_builder else 3,built=int(now),bounds=[WEST,SOUTH,EAST,NORTH],width=NX,height=NY,models=models)
        (d/'index.json').write_text(json.dumps(info))
        size=sum(p.stat().st_size for p in site.rglob('*') if p.is_file())
        print('Ukuran situs', round(size/1e6,2),'MB',flush=True)
        if size>700_000_000:
            raise RuntimeError('Ukuran situs >700 MB')
        site.rename(output)


if __name__=='__main__':
    import sys
    t=int(sys.argv[1]) if len(sys.argv)>1 else int(time.time())
    print('Waktu acuan UTC',datetime.fromtimestamp(t,timezone.utc),flush=True)
    build(ROOT/'_site',t)
