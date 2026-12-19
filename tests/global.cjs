const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm')
const src=['core','validasi','wilayah','weather-tiles'].map(f=>fs.readFileSync('frontend/cuaca/'+f+'.js','utf8')).join('\n')
vm.runInNewContext(src+`
let z=1
model='world'
period()
assert.equal(times.length,28)
assert.equal(interval(),6)
assert.equal(zone(),'UTC')
assert.equal(times[0]%(24*H),0)
const g=shapeOf(model), cells=g.nx*g.ny
const fields=['temperature_2m','wind_u_component_10m','wind_v_component_10m','pressure_msl']
const values=new Int16Array(cells*fields.length*2)
const block=2*cells
values.fill(200,0,block)
values.fill(30,block,2*block)
values.fill(40,2*block,3*block)
values.fill(10120,3*block)
grid={key:'world',meta:{count:2,first:0,step:6,fields},values}
assert.equal(fromGrid({lat:0,lon:-179.5},0)[0],20)
assert.equal(fromGrid({lat:89.9,lon:179.9},0)[3],18)
assert.equal(fromGrid({lat:90,lon:180},0)[7],1012)
assert.equal(fromGrid({lat:-90,lon:-180},6*H)[3],18)
assert.equal(fromGrid({lat:91,lon:0},0),null)
assert.equal(fromGrid({lat:0,lon:0},3*H),null)
const t=Date.UTC(2026,11,19)/1000
const m={version:2,source:'NOAA GFS',width:361,height:181,bounds:[-180,-90,180,90],
 step:6,count:28,missing:-32768,built:t,run:t-21600,first:t-3*86400,cycleEnd:t+4*86400,
 fields:WORLD_FIELDS,sha256:'a'.repeat(64),file:'world-aaaaaaaaaaaaaaaa.bin',resolution:.25,tileCells:61,tileSize:15,overviewMethod:'sample-exact-node',days:Array.from({length:7},(_,i)=>({first:t-3*86400+i*86400,hashes:Array(288).fill('b'.repeat(64))}))}
assert.ok(validWorldMeta(m))
assert.ok(!validWorldMeta({...m,count:29}))
assert.ok(!validWorldMeta({...m,fields:m.fields.slice().reverse()}))
assert.ok(!validWorldMeta({...m,first:m.first+1}))
assert.ok(!validWorldMeta({...m,days:m.days.slice(1)}))
assert.deepEqual(tileCoords({lat:90,lon:180}),{x:23,y:11})
assert.deepEqual(tileCoords({lat:-90,lon:-180}),{x:0,y:0})
assert.equal(tileCoords({lat:91,lon:0}),null)
grid={key:'world',meta:m,base:'global-data/',values:new Int16Array(0)}
z=4
weatherCatalogKey='test'
const query={lat:-.1,lon:179.9}, ts=m.first*1000+6*H
const spec=weatherSpec(query,ts)
assert.equal(spec.url,'global-data/tiles/0/05-23-bbbbbbbbbbbbbbbb.bin')
const fine={key:'worldTile',shape:{west:165,south:-15,nx:61,ny:61,res:.25},meta:{first:m.first,count:4,step:6,fields:WORLD_FIELDS},values:new Int16Array(8*4*61*61)}
fine.values.fill(240,0,4*61*61);fine.values.fill(30,3*4*61*61,4*4*61*61);fine.values.fill(40,4*4*61*61,5*4*61*61)
weatherCache.set(spec.id,fine)
assert.equal(fromGrid(query,ts)[0],24)
assert.equal(fromGrid(query,ts)[3],18)
assert.equal(fromGrid(query,ts).resolution,.25)
assert.deepEqual(worldFineVector(query,ts),[30,40])
z=1
assert.equal(weatherTileAt(query,ts),null)

model='gfs'
assert.equal(interval(),3)
assert.equal(zone(),'WIB')
period()
assert.equal(times.length,56)
`,{assert,Date,console,location:{hostname:'localhost'},document:{querySelectorAll:()=>[]}})
console.log('Uji grid global, UTC, waktu dan metadata lulus.')
