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
FIELDS = ['temperature_2m','precipitation','relative_humidity_2m',
          'wind_u_component_10m','wind_v_component_10m']


def window(now, step):
    """Gabungan tujuh tanggal sebelum & sesudah hari lokal ketiga zona Indonesia."""
    limits = []
    for zone in (7,8,9):
        start = (int(now)+zone*HOUR)//DAY*DAY-zone*HOUR
        limits.append((start-7*DAY, start+8*DAY))
    interval = step*HOUR
    first = -(-min(x[0] for x in limits)//interval)*interval
    return np.arange(first,max(x[1] for x in limits),interval,dtype=np.int64)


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
            arr = variable(key,m,name,hours).reshape(len(times),3,NY,NX).sum(axis=1)
        else:
            arr = variable(key,m,name,times)
        print(key, name, float(np.nanmin(arr)),float(np.nanmax(arr)),flush=True)
        return arr
    names = FIELDS+(['cloud_cover_low','cloud_cover_mid','cloud_cover_high'] if key=='aifs' else ['cloud_cover'])
    with ThreadPoolExecutor(max_workers=3) as executor:
        arrays = list(executor.map(fetch,names))
    if key=='aifs':
        # Perkiraan tutupan total dengan asumsi tumpang tindih acak antar lapisan.
        a,b,c = arrays[5:]
        arrays[5:] = [100*(1-(1-a/100)*(1-b/100)*(1-c/100))]
    if metadata(key)['last_run_initialisation_time']!=cycle:
        raise RuntimeError('Siklus berubah saat dibaca, ulangi')
    return cycle, times, arrays, end


def pack(key, now, folder, read=collect):
    cycle,times,arrays,end = read(key,now)
    step = STEPS[key]
    if not np.array_equal(times,window(now,step)) or len(arrays)!=6:
        raise ValueError('Rentang waktu atau parameter tidak lengkap')
    # Native OM: °C, mm/interval, %, m/s, m/s, %. Urutan [variabel,waktu,LS→LU,BT].
    limits = [(-95,75),(-.2,1500),(-1,105),(-180,180),(-180,180),(-1,105)]
    zipped = folder/(key+'.tmp')
    with gzip.open(zipped,'wb',compresslevel=3) as f:
        for i,(a,(lo,hi)) in enumerate(zip(arrays,limits)):
            field = (FIELDS + ['cloud_cover'])[i]
            if a.shape != (len(times), NY, NX):
                raise ValueError(f'{key} {field} dimensi grid tidak lengkap')
            invalid = (~np.isfinite(a) | (a < lo) | (a > hi)).any(axis=(1, 2))
            if invalid.any():
                bad = datetime.fromtimestamp(int(times[invalid.argmax()]), timezone.utc)
                raise ValueError(f'{key} {field} hilang/di luar batas pada {bad}, publikasi dibatalkan')
            if i in (2,5):
                a = a.clip(0,100)
            if i==1:
                a = a.clip(0)
            f.write(np.rint(a*10).astype('<i2').tobytes())
    digest = hashlib.sha256(zipped.read_bytes()).hexdigest()
    name = f'{key}-{digest[:16]}.bin'
    zipped.rename(folder/name)
    print(name,flush=True)
    return dict(file=name,sha256=digest,run=int(cycle),cycleEnd=int(end),first=int(times[0]),step=step,count=len(times))


def build(output, now, read=collect):
    if output.exists():
        raise FileExistsError('Gunakan folder hasil baru dan kosong')
    output.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(dir=output.parent) as tmp:
        site=Path(tmp)/'site'
        shutil.copytree(ROOT/'frontend',site,ignore=shutil.ignore_patterns('output','rolling-data','*.bak','__pycache__'))
        d=site/'rolling-data'
        d.mkdir()
        models={}
        for k in DOMAINS:
            models[k]=pack(k,now,d,read)
        info=dict(version=1,built=int(now),bounds=[WEST,SOUTH,EAST,NORTH],width=NX,height=NY,models=models)
        (d/'index.json').write_text(json.dumps(info))
        size=sum(p.stat().st_size for p in site.rglob('*') if p.is_file())
        print('Ukuran situs', round(size/1e6,2),'MB',flush=True)
        if size>700_000_000:
            raise RuntimeError('Ukuran situs >700 MB')
        site.rename(output)


if __name__=='__main__':
    t=int(time.time())
    print('Waktu acuan UTC',datetime.fromtimestamp(t,timezone.utc),flush=True)
    build(ROOT/'_site',t)
