"""Baca irisan Indonesia dari rolling timeseries Open-Meteo di AWS Open Data."""
import time
import fsspec
import numpy as np
import requests
from omfiles import OmFileReader
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

ROOT = 'https://openmeteo.s3.us-west-2.amazonaws.com/data/'
DOMAINS = {'gfs':'ncep_gfs013','ifs':'ecmwf_ifs025','aifs':'ecmwf_aifs025_single'}
ALT_DOMAINS = {
    'gfs': {
        'cape': 'ncep_gfs025',
        'convective_inhibition': 'ncep_gfs025',
        'pressure_msl': 'ncep_gfs025',
    }
}
# Batas data Indonesia. Cakupan tampilan awal diatur di frontend/cuaca/peta.js.
WEST, SOUTH, EAST, NORTH = 90, -16, 146, 12
NX, NY = 1+4*(EAST-WEST), 1+4*(NORTH-SOUTH)


def session():
    s = requests.Session()
    retry = Retry(total=3, backoff_factor=1.1, status_forcelist=[429,500,502,503,504])
    s.mount('https://', HTTPAdapter(max_retries=retry))
    return s


def metadata(key):
    with session() as s:
        r = s.get(ROOT+DOMAINS[key]+'/static/meta.json',timeout=35)
        r.raise_for_status()
        return r.json()


class Ranges(fsspec.AbstractFileSystem):
    """Gabungkan ribuan baca kecil menjadi beberapa rentang berurutan.
    Tidak menulis file global ke disk. ETag mencegah campuran dua versi.
    """
    cachable = False

    def __init__(self, url, client):
        super().__init__()
        self.client = client
        r = client.head(url, timeout=45)
        r.raise_for_status()
        self.length = int(r.headers['Content-Length'])
        self.etag = r.headers.get('ETag')
        self.blocks = []

    def info(self, path, **kwargs):
        return {'name':path,'type':'file','size':self.length}

    def cat_file(self, path, start=None, end=None, **kwargs):
        if not 0 <= start < end <= self.length:
            raise ValueError('Indeks berkas OM di luar batas')
        for pos, block in reversed(self.blocks):
            if pos <= start and pos+len(block) >= end:
                return block[start-pos:end-pos]
        if end == self.length:
            # Indeks dan footer ada di akhir.
            a,b = max(0,min(start,end-2**21)),end
        else:
            a,b = start,min(self.length,max(end,start+2**22))
        headers = {'Range':f'bytes={a}-{b-1}', 'Accept-Encoding':'identity'}
        if self.etag:
            headers['If-Match'] = self.etag
        with self.client.get(path,headers=headers,timeout=65,stream=True) as r:
            r.raise_for_status()
            if r.status_code != 206 or r.headers.get('Content-Range')!=f'bytes {a}-{b-1}/{self.length}':
                raise ValueError('Server tidak mengembalikan rentang OM yang diminta')
            data = r.content
        if len(data) != b-a:
            raise IOError('Potongan OM tidak lengkap')
        self.blocks.append((a,data))
        if len(self.blocks)>4:
            self.blocks.pop(1)
        return data[start-a:end-a]


def crop(reader):
    ny,nx,_ = reader.shape
    if (ny,nx)==(721,1440):
        return reader[(SOUTH+90)*4:(NORTH+90)*4+1,(WEST+180)*4:(EAST+180)*4+1,:]
    if (ny,nx)!=(1536,3072):
        raise ValueError(f'Grid tidak didukung {reader.shape}')
    # NCEP Gaussian, ambil pusat sel terdekat ke grid keluaran 0,25°.
    # Pada lintang Indonesia posisi paralel Gaussian hampir seragam.
    y = np.rint((ny-1)/2+np.linspace(SOUTH,NORTH,NY)*(ny+.5)/180).astype(int)
    x = np.rint((np.linspace(WEST,EAST,NX)+180)*nx/360).astype(int)
    block = reader[int(y.min()):int(y.max())+1,int(x.min()):int(x.max())+1,:]
    return block[(y-y.min())[:,None],(x-x.min())[None,:],:]


def variable(key, meta, var, times):
    step = meta['temporal_resolution_seconds']
    length = meta['chunk_time_length']
    if np.any(times%step):
        raise ValueError('Langkah waktu tidak sejajar')
    domain = ALT_DOMAINS.get(key, {}).get(var, DOMAINS[key])
    indices = times//step
    chunks = indices//length
    out = np.empty((len(times),NY,NX),dtype='f4')
    with session() as client:
        for n in np.unique(chunks):
            url = f'{ROOT}{domain}/{var}/chunk_{n}.om'
            for attempt in range(3):
                try:
                    fs = Ranges(url,client)
                    with OmFileReader(fsspec.core.OpenFile(fs,url,mode='rb')) as reader:
                        if reader.shape[-1]!=length:
                            raise ValueError(f'Panjang waktu berubah {reader.shape}')
                        area = crop(reader)
                    mask = chunks==n
                    out[mask] = area.transpose(2,0,1)[indices[mask]%length]
                    del fs,area
                    break
                except Exception as e:
                    print('Gagal membaca', key,var,n,str(e)[:190],flush=True)
                    if attempt==2:
                        raise
                    time.sleep(3+attempt*5)
    return out
