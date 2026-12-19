"""GFS 0,25° dari GRIB2 NOAA. Ambil hanya message variabel terpilih via HTTP Range.
Produk global 7 tanggal UTC, 6 jam, tiles harian dan overview 1°. Tidak menulis GRIB mentah ke disk.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import gzip
import hashlib
import json
from pathlib import Path
import re
import shutil
import tempfile
import time
from urllib.request import Request, urlopen

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
AWS = 'https://noaa-gfs-bdp-pds.s3.amazonaws.com/'
H, D, STEP = 3600, 86400, 6 * 3600
# +180 adalah salinan kolom -180, untuk interpolasi mulus di batas dateline.
NX, NY = 1441, 721
OX, OY = 361, 181
TILE, CELLS, COLS, ROWS = 15, 61, 24, 12
DAYS, COUNT = 7, 28
BOUNDS = [-180, -90, 180, 90]
FIELDS = {
    'temperature_2m': ('TMP', '2 m above ground', -95, 75),
    'precipitation': ('APCP', 'surface', 0, 1500),
    'relative_humidity_2m': ('RH', '2 m above ground', 0, 100),
    'wind_u_component_10m': ('UGRD', '10 m above ground', -180, 180),
    'wind_v_component_10m': ('VGRD', '10 m above ground', -180, 180),
    'cloud_cover': ('TCDC', 'entire atmosphere', 0, 100),
    'pressure_msl': ('PRMSL', 'mean sea level', 850, 1100),
    'shortwave_radiation': ('DSWRF', 'surface', 0, 1600),
}
CAP = 350_000_000  # batas keseluruhan global (overview + tile + katalog)
MAX_AGE = 30 * H


def window(now):
    start = int(now) // D * D - 3 * D
    return list(range(start, start + DAYS * D, STEP))


def file_url(cycle, lead):
    t = datetime.fromtimestamp(cycle,timezone.utc)
    return AWS+f'gfs.{t:%Y%m%d}/{t:%H}/atmos/gfs.t{t:%H}z.pgrb2.0p25.f{lead:03d}'


def plan(valid, cycle):
    # Masa lampau: prakiraan 6 jam dari siklus sebelumnya, bukan observasi.
    if valid <= cycle:
        return valid-STEP, 6
    return cycle, (valid-cycle)//H


def retrieve(url, start=None, end=None):
    headers={'User-Agent':'ITERA-PetaCuaca/1.0', 'Accept-Encoding':'identity'}
    if start is not None:
        headers['Range']=f'bytes={start}-{end-1}'
    req=Request(url,headers=headers)
    for attempt in range(3):
        try:
            with urlopen(req,timeout=35) as r:
                if start is not None:
                    if r.status!=206 or not re.fullmatch(f'bytes {start}-{end-1}/[0-9]+',r.headers.get('Content-Range','')):
                        raise ValueError('Sumber tidak mengembalikan range yang diminta')
                    size=end-start
                else:
                    size=1_000_000
                data=r.read(size+1)
            if (start is not None and len(data)!=size) or len(data)>size:
                raise ValueError('Panjang respons tidak sesuai')
            return data
        except (OSError,ValueError) as e:
            if attempt==2: raise
            time.sleep(attempt+1)


def ranges(index, lead):
    entries=[]
    for line in index.decode('ascii').splitlines():
        parts=line.split(':')
        if len(parts)>=7 and parts[1].isdigit():
            entries.append((int(parts[1]),*parts[3:6]))
    if len(entries)<10 or any(a[0]>=b[0] for a,b in zip(entries,entries[1:])):
        raise ValueError('Indeks GRIB tidak lengkap atau offset ganda')
    selected={}
    for field,(var,level,_,_) in FIELDS.items():
        phrase=f'{lead} hour fcst'
        if field=='precipitation': phrase=f'{lead-6}-{lead} hour acc fcst'
        elif field=='shortwave_radiation': phrase=f'{lead-6}-{lead} hour ave fcst'
        # Pada f006 GFS dapat menyediakan dua pesan akumulasi identik (interval
        # enam jam dan sejak awal siklus); pilih pertama dengan interval tepat.
        for i,(offset,v,l,p) in enumerate(entries[:-1]):
            if (v,l,p)==(var,level,phrase):
                end=entries[i+1][0]
                if not 16<end-offset<8_000_000:
                    raise ValueError('Ukuran message GRIB tidak wajar')
                selected[field]=(offset,end)
                break
        if field not in selected:
            raise ValueError(f'Tidak ada {field} dengan interval {phrase}')
    return selected


def decode(message, field, cycle, lead):
    import eccodes as ec
    g=ec.codes_new_from_message(message)
    try:
        if ec.codes_get(g,'gridType')!='regular_ll' or (ec.codes_get_long(g,'Ni'),ec.codes_get_long(g,'Nj'))!=(NX-1,NY):
            raise ValueError('Grid GFS global asli bukan 1440 × 721')
        init=datetime.fromtimestamp(cycle,timezone.utc)
        valid=datetime.fromtimestamp(cycle+lead*H,timezone.utc)
        for key,val in [('dataDate',int(init.strftime('%Y%m%d'))),('dataTime',int(init.strftime('%H%M'))),
                        ('validityDate',int(valid.strftime('%Y%m%d'))),('validityTime',int(valid.strftime('%H%M'))),
                        ('endStep',lead)]:
            if ec.codes_get_long(g,key)!=val: raise ValueError(f'Waktu GRIB {key} tidak cocok')
        if field in ('precipitation','shortwave_radiation') and ec.codes_get_long(g,'startStep')!=lead-6:
            raise ValueError('Interval hujan/radiasi tidak cocok')
        if ec.codes_get_long(g,'numberOfMissing')!=0:
            raise ValueError('Message GRIB memuat sel kosong')
        for key,val in [('latitudeOfFirstGridPointInDegrees',90),
                        ('latitudeOfLastGridPointInDegrees',-90),
                        ('longitudeOfFirstGridPointInDegrees',0),
                        ('longitudeOfLastGridPointInDegrees',359.75),
                        ('iDirectionIncrementInDegrees',.25),('jDirectionIncrementInDegrees',.25),
                        ('iScansNegatively',0),('jScansPositively',0),
                        ('jPointsAreConsecutive',0),('alternativeRowScanning',0)]:
            if abs(float(ec.codes_get(g,key))-val)>1e-6:
                raise ValueError(f'Koordinat / scan GRIB tidak cocok: {key}')
        v=ec.codes_get_values(g)
        if v.size!=(NX-1)*NY: raise ValueError('Jumlah grid salah')
        units=ec.codes_get(g,'units')
        if field=='temperature_2m':
            if units!='K': raise ValueError(f'Satuan suhu {units}')
            v=v-273.15
        elif field=='pressure_msl':
            if units!='Pa': raise ValueError(f'Satuan tekanan {units}')
            v=v/100
        elif field=='precipitation':
            if units=='m': v=v*1000
            elif units not in ('kg m**-2','kg m-2','mm'): raise ValueError(f'Satuan hujan {units}')
        elif field in ('relative_humidity_2m','cloud_cover'):
            if units!='%': raise ValueError(f'Satuan persentase {units}')
        elif field.startswith('wind_'):
            if units not in ('m s**-1','m s-1','m/s'): raise ValueError(f'Satuan angin {units}')
        elif field=='shortwave_radiation':
            if units not in ('W m**-2','W m-2','W/m**2'): raise ValueError(f'Satuan radiasi {units}')
        a=np.empty((NY,NX),dtype='f4')
        a[:,:-1]=np.roll(v.reshape(NY,NX-1)[::-1],(NX-1)//2,axis=1)
        a[:,-1]=a[:,0]
        return a
    finally:
        ec.codes_release(g)


def choose_cycle(now, times, get=retrieve):
    # Beri waktu penerbitan minimal 6 jam; pastikan lead terakhir sudah tersedia.
    first=(int(now)-STEP)//STEP*STEP
    for candidate in range(first,first-3*STEP,-STEP):
        try:
            lead=(times[-1]-candidate)//H
            ranges(get(file_url(candidate,lead)+'.idx'),lead)
            return candidate
        except (OSError,ValueError) as e:
            print('Siklus belum siap',candidate,str(e)[:120],flush=True)
    raise RuntimeError('Tidak ada siklus GFS global lengkap yang baru')


def read_frame(valid, cycle, get=retrieve, decoder=decode):
    init,lead=plan(valid,cycle)
    url=file_url(init,lead)
    selected=ranges(get(url+'.idx'),lead)
    a=[]
    for field,(start,end) in selected.items():
        data=get(url,start,end)
        if not data.startswith(b'GRIB') or data[-4:]!=b'7777':
            raise ValueError('Message bukan GRIB2 utuh')
        a.append(encode(field,decoder(data,field,init,lead)))
    return np.stack(a)


def encode(field,a):
    _,_,lo,hi=FIELDS[field]
    if a.shape!=(NY,NX) or not np.isfinite(a).all():
        raise ValueError(f'{field} grid tidak lengkap')
    tolerance=1 if field in ('relative_humidity_2m','cloud_cover','shortwave_radiation') else .1 if field=='precipitation' else 0
    if a.min()<lo-tolerance or a.max()>hi+tolerance:
        raise ValueError(f'{field} di luar batas: {a.min()}, {a.max()}')
    return np.rint(np.clip(a,lo,hi)*10).astype('<i2')


def tile_name(day, x, y, digest):
    return f'tiles/{day}/{y:02d}-{x:02d}-{digest[:16]}.bin'


def put(folder, raw, filename):
    blob=gzip.compress(raw,compresslevel=3,mtime=0)
    digest=hashlib.sha256(blob).hexdigest()
    path=folder/filename(digest)
    path.parent.mkdir(parents=True,exist_ok=True)
    path.write_bytes(blob)
    return digest, len(blob)


def get_block(path, digest, shape):
    raw=path.read_bytes()
    if hashlib.sha256(raw).hexdigest()!=digest: raise ValueError(f'Hash tidak cocok: {path.name}')
    size=int(np.prod(shape))*2
    with gzip.open(path,'rb') as f:
        data=f.read(size+1)
    if len(data)!=size: raise ValueError('Ukuran dekompresi salah')
    a=np.frombuffer(data,dtype='<i2').reshape(shape)
    for (name,(_,_,lo,hi)),block in zip(FIELDS.items(),a):
        if block.min()<lo*10 or block.max()>hi*10:
            raise ValueError('Nilai tile tidak valid: '+name)
    return a


def inspect_package(folder):
    folder=Path(folder)
    m=json.loads((folder/'index.json').read_text())
    if (m['version']!=2 or m['source']!='NOAA GFS' or m['bounds']!=BOUNDS or
        (m['width'],m['height'])!=(OX,OY) or m['fields']!=list(FIELDS) or
        m['step']!=6 or m['count']!=COUNT or m['first']!=window(m['built'])[0] or
        m['cycleEnd']!=m['first']+COUNT*STEP or m['run']%STEP or
        not 0<=m['built']-m['run']<MAX_AGE or m['missing']!=-32768 or
        m['tileSize']!=TILE or m['tileCells']!=CELLS or len(m['days'])!=DAYS or
        m['resolution']!=.25 or m['overviewMethod']!='sample-exact-node'):
        raise ValueError('Katalog global tidak valid')
    if not re.fullmatch(r'[a-f0-9]{64}',m['sha256']) or m['file']!='world-'+m['sha256'][:16]+'.bin':
        raise ValueError('Nama overview tidak valid')
    overview=get_block(folder/m['file'],m['sha256'],(len(FIELDS),COUNT,OY,OX))
    expected={'index.json',m['file']}
    if not np.array_equal(overview[...,0],overview[...,-1]): raise ValueError('Seam overview rusak')
    for d,day in enumerate(m['days']):
        if day['first']!=m['first']+d*D or len(day['hashes'])!=COLS*ROWS:
            raise ValueError('Hari/tile tidak lengkap')
        prev_north={}
        for y in range(ROWS):
            prev_east=first_west=None
            for x in range(COLS):
                digest=day['hashes'][y*COLS+x]
                if not re.fullmatch(r'[a-f0-9]{64}',digest): raise ValueError('Hash tile tidak valid')
                name=tile_name(d,x,y,digest); expected.add(name)
                a=get_block(folder/name,digest,(len(FIELDS),4,CELLS,CELLS))
                if x==0: first_west=a[...,0].copy()
                elif not np.array_equal(prev_east,a[...,0]): raise ValueError('Seam timur/barat rusak')
                if x==COLS-1 and not np.array_equal(first_west,a[...,-1]): raise ValueError('Seam dateline rusak')
                if y and not np.array_equal(prev_north[x],a[...,0,:]): raise ValueError('Seam lintang rusak')
                prev_east=a[...,-1].copy(); prev_north[x]=a[...,-1,:].copy()
                if not np.array_equal(a[:,:,::4,::4],overview[:,4*d:4*d+4,15*y:15*y+16,15*x:15*x+16]):
                    raise ValueError('Overview dan tile tidak konsisten')
    actual={p.relative_to(folder).as_posix() for p in folder.rglob('*') if p.is_file()}
    if actual!=expected: raise ValueError('Berkas hilang atau data lama tersisa')
    size=sum((folder/p).stat().st_size for p in actual)
    if size>CAP: raise ValueError(f'Paket global melebihi {CAP} byte')
    print(f'GFS 0,25° OK: {COUNT} frame, {DAYS*COLS*ROWS} tile-hari, {size/1e6:.2f} MB; SHA256, batas nilai, seam dan overview lulus',flush=True)
    return m


def build(folder, now=None, reader=read_frame, cycle_selector=choose_cycle):
    now=int(time.time()) if now is None else int(now)
    times=window(now)
    cycle=cycle_selector(now,times)
    folder=Path(folder)
    if folder.exists(): raise FileExistsError('Folder global harus baru')
    folder.parent.mkdir(parents=True,exist_ok=True)
    started=time.monotonic()
    with tempfile.TemporaryDirectory(dir=folder.parent) as tmp:
        dest=Path(tmp)
        overview=np.empty((len(FIELDS),COUNT,OY,OX),dtype='<i2')
        days=[]; total=0
        # Empat frame per batch: RAM tidak bertambah sesuai panjang rolling window.
        with ThreadPoolExecutor(max_workers=4) as ex:
            for d in range(DAYS):
                tick=time.monotonic()
                day_times=times[d*4:d*4+4]
                frames=list(ex.map(lambda t:reader(t,cycle),day_times))
                if any(a.shape!=(len(FIELDS),NY,NX) or a.dtype!=np.dtype('<i2') for a in frames):
                    raise ValueError('Frame global salah dimensi/tipe')
                data=np.stack(frames,axis=1)
                del frames
                fetched=time.monotonic()-tick
                # Titik 1° persis pada grid 0,25°; bukan rata-rata area.
                overview[:,d*4:d*4+4]=data[:,:,::4,::4]
                hashes=[]; size=0
                for y in range(ROWS):
                    for x in range(COLS):
                        tile=data[:,:,60*y:60*y+CELLS,60*x:60*x+CELLS]
                        digest,n=put(dest,tile.tobytes(),lambda h:tile_name(d,x,y,h))
                        hashes.append(digest); size+=n
                days.append(dict(first=day_times[0],hashes=hashes))
                total+=size
                del data
                print(f'Hari {d+1}/{DAYS} | download+decode {fetched:.1f}s | tile {time.monotonic()-tick-fetched:.1f}s | {size/1e6:.2f} MB',flush=True)
                if total>CAP: raise ValueError('Paket tile melebihi batas')
        digest,_=put(dest,overview.tobytes(),lambda h:'world-'+h[:16]+'.bin')
        meta=dict(version=2,source='NOAA GFS',bounds=BOUNDS,width=OX,height=OY,
                  built=now,run=cycle,cycleEnd=times[-1]+STEP,first=times[0],count=COUNT,
                  step=6,fields=list(FIELDS),missing=-32768,file='world-'+digest[:16]+'.bin',sha256=digest,
                  resolution=.25,tileSize=TILE,tileCells=CELLS,days=days,overviewMethod='sample-exact-node')
        (dest/'index.json').write_text(json.dumps(meta,separators=(',',':')),encoding='utf8')
        inspect_package(dest)
        shutil.move(str(dest),str(folder))
        print(f'Total build global {time.monotonic()-started:.1f} detik',flush=True)


if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('--output',type=Path,default=ROOT/'_site/global-data')
    p.add_argument('--verify',action='store_true')
    p.add_argument('--now',type=int,help='Waktu UTC Unix yang sama untuk grid regional dan global')
    args=p.parse_args()
    if args.verify: inspect_package(args.output)
    else: build(args.output,args.now)
