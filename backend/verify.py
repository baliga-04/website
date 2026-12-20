"""Validasi paket lengkap, termasuk hash dan batas waktu lokal per model."""
from pathlib import Path
import json
import hashlib
import gzip
import numpy as np
from .sumber import WEST, SOUTH, EAST, NORTH
from .rolling import FIELD_SPECS, ROOT, STEPS, HOUR, DAY, NX, NY, model_fields, window


def verify_values(payload, model, steps, fields, dims=None):
    """Baca kembali int16 persis seperti yang akan ditampilkan oleh browser."""
    ny,nx=dims or (NY,NX)
    if len(payload) != steps * ny * nx * len(fields) * 2:
        raise ValueError('Jumlah sel tidak sesuai')
    if model.get('missing') != -32768:
        raise ValueError('Penanda data kosong tidak sesuai')
    blocks = np.frombuffer(payload, dtype='<i2').reshape(len(fields), steps, ny, nx)
    for field, block in zip(fields, blocks):
        spec = FIELD_SPECS[field]
        lower = spec.get('clip_min', spec['lo']) * spec['scale']
        upper = spec.get('clip_max', spec['hi']) * spec['scale']
        missing = block == -32768
        allowed = field in ('cape', 'shortwave_radiation')
        if missing.any() and (not allowed or missing.all(axis=(1, 2)).any()):
            raise ValueError(f'{field} tidak lengkap')
        if allowed and model.get('quality', {}).get(field, {}).get('masked') != int(missing.sum()):
            raise ValueError(f'{field} jumlah sel kosong berbeda dari katalog')
        if (((block < lower) | (block > upper)) & ~missing).any():
            raise ValueError(f'{field} di luar batas setelah dekode')


def verify(site, require_gfs=False):
    d = site/'rolling-data'
    meta = json.loads((d/'index.json').read_text())
    now = meta['built']
    if meta['version'] not in (3,4) or (meta['width'],meta['height'])!=(NX,NY) or set(meta['models'])!=set(STEPS):
        raise ValueError('Katalog tidak lengkap')
    if meta.get('bounds') != [WEST, SOUTH, EAST, NORTH]:
        raise ValueError('Koordinat grid tidak sesuai')
    if (site/'data/output').exists() or not (site/'index.html').exists():
        raise ValueError('Paket tidak bersih')
    if require_gfs and meta['version']!=4:raise ValueError('Katalog GFS baru diperlukan')
    expected = {'index.json'}
    reg=None
    for key,step in STEPS.items():
        model = meta['models'][key]
        fields = model_fields(key)
        times = window(now,step)
        if (model['first'],model['step'],model['count'])!=(times[0],step,len(times)):
            raise ValueError('Waktu tidak sesuai')
        if not 0 <= now - model['run'] < 30 * HOUR or model['cycleEnd'] <= now:
            raise ValueError('Siklus model kedaluwarsa atau belum tersedia saat publikasi')
        if model.get('fields') != fields:
            raise ValueError('Daftar parameter tidak sesuai')
        for zone in (7,8,9):
            delta = (times+zone*HOUR)//DAY-(now+zone*HOUR)//DAY
            for date in range(-3,4):
                if np.count_nonzero(delta==date)!=24//step:
                    raise ValueError('Jam lokal tidak lengkap')
        filename = key+'-'+model['sha256'][:16]+'.bin'
        expected.add(filename)
        raw = (d/filename).read_bytes()
        if model['file']!=filename or hashlib.sha256(raw).hexdigest()!=model['sha256']:
            raise ValueError('Berkas rusak')
        payload=gzip.decompress(raw)
        dims=None
        if key=='gfs' and meta['version']==4:
            from . import gfs_open as om
            if any(model.get(k)!=v for k,v in om.REGIONAL_GRID.items()) or model.get('domains')!=om.DOMAINS_BY_FIELD or model.get('method')!=om.METHOD or model.get('source')!=om.SOURCE:
                raise ValueError('Grid GFS regional salah')
            if model.get('cycles')!=[om.cycle_for(t,model['run']) for t in times]:
                raise ValueError('Siklus regional tidak konsisten')
            dims=(model['height'],model['width'])
        verify_values(payload,model,len(times),fields,dims)
        if dims:
            a=np.frombuffer(payload,dtype='<i2').reshape(len(fields),len(times),*dims)
            reg={int(t):a[:,i] for i,t in enumerate(times)}
        print(key,'OK',len(times),'langkah UTC',len(fields),'parameter',len(raw),'byte')
    if {p.name for p in d.iterdir()}!=expected:
        raise ValueError('Data lama tersisa')
    if reg is not None:
        from .global_grid import inspect_package
        g=inspect_package(site/'global-data',reg)
        if (g['built'],g['run'],g['cycleEnd'])!=(meta['built'],meta['models']['gfs']['run'],meta['models']['gfs']['cycleEnd']):
            raise ValueError('Publikasi regional dan global berbeda')


if __name__=='__main__':
    verify(ROOT/'_site')
