"""Terbitkan suhu udara 2 m dari satu NetCDF ERA5 bertimestamp UTC."""
import argparse
import datetime as dt
import json
import shutil
import tempfile
from pathlib import Path

import numpy as np
import xarray as xr
from scipy.interpolate import RegularGridInterpolator
from .config import OUTPUT_DIR
from .render import PALET, ke_warna, simpan_gambar
from .run import susun_katalog


def proj(y):
    return np.arcsinh(np.tan(np.deg2rad(y)))


def waktu(value):
    return dt.datetime.fromisoformat(str(value).replace("_", "T").replace("Z", "+00:00")).replace(tzinfo=dt.timezone.utc)


def impor(ds, model, out):
    key = "temp_surface"
    dim = "valid_time" if "valid_time" in ds.dims else "time"
    ds = ds.sortby("latitude").sortby("longitude")
    ds = ds.sel(latitude=slice(-19,14),longitude=slice(87,150))
    times = [waktu(np.datetime_as_string(t,unit="s")) for t in ds[dim].values]
    lat,lon=ds.latitude.values,ds.longitude.values
    data=ds.t2m.transpose(dim,"latitude","longitude")
    run=times[0]
    scale=abs(float(lon[1]-lon[0]))*111
    label="ERA5 · Arsip"
    if str(data.attrs.get("units","")).lower() not in ("k","kelvin"):
        raise ValueError("Suhu harus dalam kelvin")
    if any(t.minute or t.second or t < run for t in times) or times != sorted(set(times)):
        raise ValueError("Waktu UTC harus berurutan dan tepat pada jam penuh")
    if not 0 < scale < 500:
        raise ValueError("Periksa resolusi grid")
    w,s,e,n=map(float,[lon.min(),lat.min(),lon.max(),lat.max()])
    if e<94 or w>142 or s>7 or n< -12:
        raise ValueError("Domain tidak beririsan dengan Indonesia")
    # Leaflet meregangkan gambar dalam Mercator. Hitung sampel di baris Mercator.
    nx=max(2,min(1900,round((e-w)*111/scale)+1))
    ny=max(2,min(1450,round((n-s)*111/scale)+1))
    yy=np.degrees(np.arctan(np.sinh(np.linspace(proj(n),proj(s),ny))))
    xx=np.linspace(w,e,nx)
    y,x=np.meshgrid(yy,xx,indexing="ij")
    def sample(f):
        return RegularGridInterpolator((lat,lon),f,bounds_error=False)((y,x))
    frames=[]
    for i,t in enumerate(times):
        a=sample(data.isel({data.dims[0]:i}).values-273.15)
        if not np.isfinite(a).any():
            raise ValueError(f"Suhu tidak tersedia untuk {t}")
        rgba=ke_warna(a,PALET[key])
        if rgba.shape[2]==3:
            rgba=np.dstack((rgba,np.full(a.shape,255,dtype='uint8')))
        rgba[~np.isfinite(a),3]=0
        name=f"t2_{t:%Y%m%d%H}.webp"
        simpan_gambar(rgba,out/name,perbesar=3)
        frames.append(dict(kind="scalar",level="surface",units="°C",bounds=[w,s,e,n],
            valid_time=t.strftime("%Y-%m-%dT%H:00:00Z"),preview_image=name,
            forecast_step_hours=int((t-run).total_seconds()/3600)))
    cat=susun_katalog(run,{key:frames})
    cat.update(model=model.upper(), model_label=label, arsip=True)
    dx=(e-w)/(nx-1)/2
    dy=(proj(n)-proj(s))/(ny-1)/2
    cat["region"].update(frame_bounds=[w,s,e,n],image_bounds=[w-dx,float(np.degrees(np.arctan(np.sinh(proj(s)-dy)))),e+dx,float(np.degrees(np.arctan(np.sinh(proj(n)+dy))))])
    (out/"catalog.json").write_text(json.dumps(cat,indent=2,allow_nan=False))
    return len(frames)


if __name__=="__main__":
    arg=argparse.ArgumentParser(description=__doc__)
    arg.add_argument("model",choices=["era5"])
    arg.add_argument("file",type=Path)
    opts=arg.parse_args()
    dest=OUTPUT_DIR.parent/opts.model
    with tempfile.TemporaryDirectory(dir=dest.parent) as tmp:
        with xr.open_dataset(opts.file) as ds:
            count=impor(ds,opts.model,Path(tmp))
        dest.mkdir(exist_ok=True)
        for p in Path(tmp).glob("*.webp"):
            shutil.copy2(p,dest/p.name)
        shutil.copy2(Path(tmp)/"catalog.json",dest/"catalog.json")
        print(f"{count} waktu tersimpan di {dest}")
