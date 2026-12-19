"""Validasi paket lengkap, termasuk hash dan batas waktu lokal per model."""
from pathlib import Path
import json
import hashlib
import gzip
import numpy as np
from .sumber import WEST, SOUTH, EAST, NORTH
from .rolling import FIELD_SPECS, ROOT, STEPS, HOUR, DAY, NX, NY, model_fields, window


def verify_values(payload, model, steps, fields):
    """Baca kembali int16 persis seperti yang akan ditampilkan oleh browser."""
    if len(payload) != steps * NY * NX * len(fields) * 2:
        raise ValueError('Jumlah sel tidak sesuai')
    if model.get('missing') != -32768:
        raise ValueError('Penanda data kosong tidak sesuai')
    blocks = np.frombuffer(payload, dtype='<i2').reshape(len(fields), steps, NY, NX)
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


def verify(site):
    d = site/'rolling-data'
    meta = json.loads((d/'index.json').read_text())
    now = meta['built']
    if meta['version']!=3 or (meta['width'],meta['height'])!=(NX,NY) or set(meta['models'])!=set(STEPS):
        raise ValueError('Katalog tidak lengkap')
    if meta.get('bounds') != [WEST, SOUTH, EAST, NORTH]:
        raise ValueError('Koordinat grid tidak sesuai')
    if (site/'data/output').exists() or not (site/'index.html').exists():
        raise ValueError('Paket tidak bersih')
    expected = {'index.json'}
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
        verify_values(gzip.decompress(raw), model, len(times), fields)
        print(key,'OK',len(times),'langkah UTC',len(fields),'parameter',len(raw),'byte')
    if {p.name for p in d.iterdir()}!=expected:
        raise ValueError('Data lama tersisa')


if __name__=='__main__':
    verify(ROOT/'_site')
