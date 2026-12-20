const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm')
process.env.TZ='UTC'
const src=['core','validasi','wilayah','weather-tiles'].map(f=>fs.readFileSync('frontend/cuaca/'+f+'.js','utf8')).join('\n')
vm.runInNewContext(src+`
let z=1
model='world'
period()
assert.equal(times.length,56)
assert.equal(interval(),3)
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
const m={version:3,source:'Open-Meteo GFS',method:GFS_METHOD,domains:GFS_DOMAINS,width:361,height:181,bounds:[-180,-90,180,90],
 step:3,count:56,missing:-32768,built:t,run:t-21600,first:t-3*86400,cycleEnd:t+4*86400,
 fields:WORLD_FIELDS,resolution:.25,tileCells:61,tileSize:15,overviewMethod:'sample-exact-node',days:Array.from({length:7},(_,i)=>({first:t-3*86400+i*86400,overview:'a'.repeat(64),cycles:Array.from({length:8},(_,j)=>plannedCycle(t-3*86400+i*86400+j*10800,t-21600)),hashes:Array(288).fill('b'.repeat(64))}))}
assert.ok(validWorldMeta(m))
assert.ok(!validWorldMeta({...m,count:55}))
assert.ok(!validWorldMeta({...m,fields:m.fields.slice().reverse()}))
assert.ok(!validWorldMeta({...m,first:m.first+1}))
assert.ok(!validWorldMeta({...m,days:m.days.slice(1)}))
assert.deepEqual(tileCoords({lat:90,lon:180}),{x:23,y:11})
assert.deepEqual(tileCoords({lat:-90,lon:-180}),{x:0,y:0})
assert.equal(tileCoords({lat:91,lon:0}),null)
grid={key:'world',meta:m,base:'global-data/',overviews:new Map(),overviewPending:new Map(),overviewFailed:new Map()}
z=4
weatherCatalogKey='test'
const query={lat:-.1,lon:179.9}, ts=m.first*1000+6*H
const spec=weatherSpec(query,ts)
assert.equal(spec.url,'global-data/tiles/0/05-23-bbbbbbbbbbbbbbbb.bin')
const fine={key:'worldTile',shape:{west:165,south:-15,nx:61,ny:61,res:.25},meta:{first:m.first,count:8,step:3,fields:WORLD_FIELDS},values:new Int16Array(10*8*61*61)}
fine.values.fill(240,0,8*61*61);fine.values.fill(30,3*8*61*61,4*8*61*61);fine.values.fill(40,4*8*61*61,5*8*61*61)
weatherCache.set(spec.id,fine)
assert.equal(fromGrid(query,ts)[0],24)
assert.equal(fromGrid(query,ts)[3],18)
assert.equal(fromGrid(query,ts).resolution,.25)
assert.deepEqual(worldFineVector(query,ts),[30,40])
let lon=110,lat=-3
z=9
const shape=REGIONAL_FINE, rmeta={...m,first:m.first,count:1,step:3,fields:WORLD_FIELDS}
autoRegionalOwner=grid
autoRegional={key:'gfs',shape,meta:rmeta,values:new Int16Array(shape.nx*shape.ny*10)}
autoRegional.values.fill(270,0,shape.nx*shape.ny)
assert.equal(fromGrid({lon:110,lat:-3},m.first*1000)[0],27)
assert.equal(fromGrid({lon:110,lat:-3},m.first*1000).resolution,.13)
z=1
assert.equal(weatherTileAt(query,ts),null)

model='gfs'
assert.equal(interval(),3)
assert.equal(zone(),'WIB')
period()
assert.equal(times.length,56)
`,{assert,Date,console,location:{hostname:'localhost'},document:{querySelectorAll:()=>[]}})
console.log('Uji grid global, UTC, waktu dan metadata lulus.')
