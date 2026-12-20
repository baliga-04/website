import gzip
import struct
import threading
import numpy as np
import zstandard as zstd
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
