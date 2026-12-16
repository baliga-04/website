"""Validasi paket lengkap, termasuk hash dan batas waktu lokal per model."""
from pathlib import Path
import json
import hashlib
import gzip
import numpy as np
from .rolling import ROOT, STEPS, HOUR, DAY, NX, NY, model_fields, window


def verify(site):
    d = site/'rolling-data'
    meta = json.loads((d/'index.json').read_text())
    now = meta['built']
    if meta['version']!=2 or (meta['width'],meta['height'])!=(NX,NY) or set(meta['models'])!=set(STEPS):
        raise ValueError('Katalog tidak lengkap')
    if (site/'data/output').exists() or not (site/'index.html').exists():
        raise ValueError('Paket tidak bersih')
    expected = {'index.json'}
    for key,step in STEPS.items():
        model = meta['models'][key]
        fields = model_fields(key)
        times = window(now,step)
        if (model['first'],model['step'],model['count'])!=(times[0],step,len(times)):
            raise ValueError('Waktu tidak sesuai')
        if model.get('fields') != fields:
            raise ValueError('Daftar parameter tidak sesuai')
        for zone in (7,8,9):
            delta = (times+zone*HOUR)//DAY-(now+zone*HOUR)//DAY
            for date in range(-7,8):
                if np.count_nonzero(delta==date)!=24//step:
                    raise ValueError('Jam lokal tidak lengkap')
        filename = key+'-'+model['sha256'][:16]+'.bin'
        expected.add(filename)
        raw = (d/filename).read_bytes()
        if model['file']!=filename or hashlib.sha256(raw).hexdigest()!=model['sha256']:
            raise ValueError('Berkas rusak')
        if len(gzip.decompress(raw))!=len(times)*NY*NX*len(fields)*2:
            raise ValueError('Jumlah sel tidak sesuai')
        print(key,'OK',len(times),'langkah UTC',len(fields),'parameter',len(raw),'byte')
    if {p.name for p in d.iterdir()}!=expected:
        raise ValueError('Data lama tersisa')


if __name__=='__main__':
    verify(ROOT/'_site')
