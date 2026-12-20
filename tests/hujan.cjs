// node tests/hujan.cjs dari akar repositori. Data asli dan asalnya di docs/audit-hujan.md.
const assert = require('node:assert/strict')
const vm = require('node:vm')
const fs = require('node:fs')
const snapshot = require('./hujan-gfs.json')
const helpers = ['core','validasi'].map(name =>
  fs.readFileSync('frontend/cuaca/' + name + '.js', 'utf8')).join('\n')
vm.runInNewContext(helpers + `
const t = Date.parse(snapshot.valid)
const labels = ['1,9','<0,1','0','3','7','3,3','1,8','0']
const totals = [.8,.1,0,3.4,5,3.3,1.3,0]
const mmGrid = [1.866265,.092282,0,2.958096,7.017846,3.287069,1.841947,0]
const data = {key:'gfs', meta:{fields:['precipitation'],step:3,count:1,first:t/1000,resolution:.13},
  values:new Int16Array(217*432)}
for (const [i,p] of snapshot.points.entries()) {
  assert.deepEqual(p.api, p.native)
  const k = 432*Math.floor((p.lat+16)/.13) + Math.floor((p.lon-90)/.13)
  for (const [j,offset] of [0,1,432,433].entries()) data.values[k+offset] = p.corners[j]
  const row = gridRow(p,t,data)
  assert.ok(Math.abs(row[1]-mmGrid[i])<1e-6,p.name)
  assert.equal(amountText(row[1]),labels[i])
  assert.equal(describe(row),i===1?'Jejak hujan':mmGrid[i]?'Hujan ringan':'Tidak hujan')
  point=checkedHourly({utc_offset_seconds:0,hourly_units:{time:'iso8601',precipitation_gfs_global:'mm'},
    hourly:{time:snapshot.hourly,precipitation_gfs_global:p.api}},['_gfs_global'])
  assert.ok(Math.abs(sample('gfs',t)[1]-totals[i])<1e-6,p.name)
}
assert.equal(amountText(0),'0')
assert.equal(amountText(.0001),'<0,1')
assert.equal(amountText(.3/3),'0,1')
assert.equal(amountText(null),'–')
for (const span of [1,3,6]) {
  for (const [mm,status] of [[null,'Data belum tersedia'],[-1,'Data belum tersedia'],
      [0,'Tidak hujan'],[.01,'Jejak hujan'],[span/10,'Hujan ringan'],[span*5,'Hujan sedang'],
      [span*10,'Hujan lebat'],[span*20,'Hujan lebat'],[span*20+.1,'Hujan sangat lebat']])
    assert.equal(rainClass(mm,span),status)
}
assert.equal(checked('weather_code',97),97)
point.h.temperature_2m_gfs_global=[25,26,27]
point.h.weather_code_gfs_global=[97,3,0]
point.h.precipitation_gfs_global=[3,1,0]
assert.equal(describe(sample('gfs',t)),'Hujan disertai petir')
point.h.weather_code_gfs_global=[61,61,0]
assert.equal(weatherCode(sample('gfs',t)),61)
delete point.h.precipitation_gfs_global[1]
assert.equal(sample('gfs',t)[1],null)
point.h.precipitation_gfs_global[1]=null
assert.equal(sample('gfs',t)[1],null)
assert.equal(sample('ifs',t),null)
assert.equal(sample('world',t),null)
const historic = compareAt('gfs', t, time => Object.assign([25,1], {isGrid:true,cycle:time === t ? 21600 : 0}))
assert.equal(historic.mixedCycles,true)
assert.equal(historic[1],null)
assert.equal(historic[0],25)
const sameRun = compareAt('ifs', t, time => Object.assign([25,1], {isGrid:true,cycle:21600}))
assert.equal(sameRun[1],2)
data.values.fill(-32768)
data.values[433]=10
assert.equal(gridRow({lon:90.13,lat:-15.87},t,data)[1],1)
assert.equal(gridRow({lon:90.14,lat:-15.87},t,data)[1],null)
assert.equal(gridRow({lon:90.13,lat:-15.87},t-H,data),null)
const meta={model:'gfs',codec:'zstd-adaptive',built:t/1000,first:t/1000,run:Date.parse(snapshot.run)/1000,
  fields:fieldsFor('gfs'),missing:-32768,count:56,step:3,cycleEnd:t/1000+56*10800,
  resolution:.13,cycles:Array(56).fill(Date.parse(snapshot.run)/1000),
  file:'gfs-'+snapshot.sha256.slice(0,16)+'.bin',sha256:snapshot.sha256}
assert.equal(checkMulti('gfs',meta,meta.built,false),true)
meta.cycles[5]-=21600
assert.equal(checkMulti('gfs',meta,meta.built,false),false)
`, {assert,snapshot,document:{querySelectorAll:()=>[]},location:{hostname:'localhost'}})
console.log('Lulus. Delapan titik GFS, interval, data kosong, batas intensitas, petir, simpul dan siklus.')
