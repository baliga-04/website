// Jalankan dari akar repositori dengan node tests/grid.cjs
const assert = require('node:assert/strict')
const read = (file) => require('node:fs').readFileSync('frontend/cuaca/' + file + '.js', 'utf8')
const probe = read('peta').split('function interpAt')[1].split('function showProbe')[0]
require('node:vm').runInNewContext(read('core') + '\nfunction interpAt' + probe + `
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
assert.equal(sample('gfs',5*H),null)
`, {assert,document:{querySelectorAll:()=>[]},location:{hostname:'localhost'}})
console.log('Uji grid dan interval hujan lulus.')
