// Jalankan dari akar repositori dengan node tests/grid.cjs
const assert = require('node:assert/strict')
const read = (file) => require('node:fs').readFileSync('frontend/cuaca/' + file + '.js', 'utf8')
const probe = read('peta').split('function interpAt')[1].split('function showProbe')[0]
const provinces = JSON.parse(require('node:fs').readFileSync('frontend/data/idn_provinces.geojson','utf8'))
const helpers = ['core','validasi','wilayah'].map(read).join('\n')
require('node:vm').runInNewContext(helpers + '\nfunction interpAt' + probe + `
const fields = ['temperature_2m','wind_u_component_10m','wind_v_component_10m','convective_inhibition','cape']
const values = new Int16Array(fields.length*N)
grid = {key:'gfs', meta:{count:1, first:0, step:3, fields}, values}
times = [0]
for (const [j,i] of [0,1,nx,nx+1].entries()) {
  values[i] = 200+20*j
  values[N+i] = 30
  values[2*N+i] = 40
  values[3*N+i] = j%2 ? -60 : 40
}
values[4*N+1] = -32768
const p = {lat:S+.125,lon:W+.125}
const row = fromGrid(p,0)
assert.equal(row[0],23)
assert.equal(row[3],18)
assert.equal(row[10],50)
assert.equal(row[9],null)
assert.equal(row[1],null)
assert.equal(fromGrid({lat:S,lon:W},0)[9],0)
assert.equal(fromGrid({lat:T,lon:E},0)[4],null)
assert.equal(fromGrid({lat:T+1,lon:E},0),null)
assert.equal(fromGrid(p,H),null)
for (layer=0;layer<layers.length;layer++)
  assert.equal(interpAt(p.lat,p.lon).val,row[layers[layer][2]])
point={idx:new Map(),h:{}}
for(let j=0;j<6;j++) point.idx.set(j*H,j)
for(const f of pointFields) point.h[f+'_gfs_global']=[1,2,3,4,5,6]
assert.equal(sample('gfs',5*H)[1],15)
assert.equal(sample('gfs',5*H,6)[1],21)
point.idx.delete(3*H)
assert.equal(sample('gfs',5*H)[1],null)
assert.equal(sample('gfs',5*H)[0],6)
assert.equal(checked('relative_humidity_2m',101),null)
assert.equal(checked('wind_direction_10m',361),null)
assert.equal(checked('shortwave_radiation',-1),null)
assert.equal(checked('cape',-6),null)
assert.equal(checked('convective_inhibition',-55),55)
assert.equal(checked('cloud_cover',0),0)
assert.equal(checked('pressure_msl',100),null)
assert.equal(checked('precipitation',null),null)
assert.equal(checked('weather_code',999),null)
assert.equal(checked('wind_speed_10m',-1),null)
assert.equal(checked('temperature_2m',Infinity),null)
const api = {utc_offset_seconds:0, hourly_units:{time:'iso8601',temperature_2m:'°C',wind_speed_10m:'m/s'},
  hourly:{time:['2026-12-17T23:00','2026-12-18T00:00'],temperature_2m:[-900,27],wind_speed_10m:[10,10]}}
const clean = checkedHourly(api,['']).h
assert.equal(clean.wind_speed_10m,undefined)
assert.equal(clean.temperature_2m[0],null)
assert.equal(clean.temperature_2m[1],27)
assert.throws(()=>checkedHourly({...api,utc_offset_seconds:3600},['']))
api.hourly.time[1] = api.hourly.time[0]
assert.throws(()=>checkedHourly(api,['']))
const t = Date.UTC(2026,11,18)
const three = new Map([[t-3*H,[24,1.1,81,5]],[t,[24.7,2.1,82,6]]])
for (const m of ['gfs','ifs']) {
  const row = compareAt(m,t,x=>three.get(x))
  assert.equal(row[0],24.7)
  assert.equal(row[1],3.2)
  assert.equal(row[2],82)
  assert.equal(three.get(t)[1],2.1)
  assert.equal(compareAt(m,t-3*H,x=>three.get(x))[1],null)
}
assert.equal(compareAt('aifs',t,x=>three.get(x))[1],2.1)
assert.equal(compareAt('aifs',t-3*H,x=>three.get(x)),null)
assert.equal(bmkgTime({utc_datetime:'2026-12-18 00:00:00'},7),t)
assert.equal(bmkgTime({local_datetime:'2026-12-18 09:00:00'},9),t)
assert.ok(Number.isNaN(bmkgTime({local_datetime:'2026-02-31 00:00:00'},7)))
const meta = {first:0,run:0,count:57,step:3,cycleEnd:90000,missing:-32768,
  fields:fieldsFor('gfs'),sha256:'a'.repeat(64),file:'gfs-aaaaaaaaaaaaaaaa.bin'}
assert.ok(validMeta('gfs',meta,100))
assert.ok(!validMeta('gfs',{...meta,fields:meta.fields.slice().reverse()},100))
assert.ok(!validMeta('gfs',{...meta,first:123},100))
assert.ok(!validMeta('gfs',{...meta,missing:0},100))
let cities = []
indexProvinces(provinces)
for(const [lat,lon,z] of [[-8.34,114.8,8],[-8.2,114.34,7],[-3.31,114.59,8],
  [-2.2,113.92,7],[-2.53,140.7,9],[-6.17,106.83,7],[-.578,100.562,7],[-3.7,128.18,9]]) {
  assert.equal(zoneAt(lat,lon)?.offset,z,lat+','+lon)
  assert.equal(freePoint(lat,lon).offset,z)
}
assert.equal(zoneAt(-14,104), null)
assert.ok(freePoint(-14,104).uncertain)
assert.equal(offsetFor('65.01'),8)
assert.equal(offsetFor('96.01'),9)
const square = (a,b) => [[a,a],[a,b],[b,b],[b,a],[a,a]]
indexProvinces({features:[{properties:{name:'Uji',kode:'51'},
  geometry:{type:'Polygon',coordinates:[square(0,5),square(1,2)]}}]})
assert.equal(zoneAt(1.5,1.5),null)
assert.equal(zoneAt(0,2),null)
assert.equal(zoneAt(3,3).offset,8)
for(const z of [7,8,9]) {
  selected.empty=false
  selected.offset=z
  assert.equal(clock(t), '0'+z+'.00')
  assert.equal(mid(t),t-z*H)
  for(model of ['gfs','ifs','aifs']) {
    period()
    assert.equal(times.length,7*24/interval())
    assert.ok(times.every(x=>x%(interval()*H)===0))
  }
}
`, {assert,provinces,document:{querySelectorAll:()=>[]},location:{hostname:'localhost'}})
console.log('Uji grid, sumber, waktu, parameter, dan zona lulus.')
