'use strict'
const $ = (id) => document.getElementById(id),
  clamp = (x, a, b) => Math.min(b, Math.max(a, x))
const paths = {
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6',
  info: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 11v6M12 7h.01',
  plus: 'M4 12h16M12 4v16',
  minus: 'M4 12h16',
  down: 'M5 9l7 7 7-7',
  close: 'M6 6l12 12M18 6L6 18',
  center:
    'M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0M12 1v5m0 12v5M1 12h5m12 0h5M14 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  wind: 'M2 8h9a3 3 0 1 0-3-3M2 12h17a2.8 2.8 0 1 0-3-3M5 16h8a2.8 2.8 0 1 1-3 3',
  temp: 'M15 13V5a3 3 0 0 0-6 0v8a5 5 0 1 0 6 0M12 9v8m6-10h3m-3 4h2',
  rain: 'M5 14a4 4 0 0 1 1-8 6 6 0 0 1 11.5 1.5A3.6 3.6 0 0 1 19 14M9 13l-2 5m7-5-3 8m7-5-2 5',
  rh: 'M12 2C8 7 4.5 10 4.5 14.5a7.5 7.5 0 0 0 15 0C19.5 10 16 7 12 2ZM9 17l6-6m-5.5.5h.01m5 5h.01',
  cloud: 'M6 18a4 4 0 1 1 .2-8A6 6 0 0 1 18 10a4 4 0 0 1 0 8Z',
  cape: 'M13 2L4 14h7l-1 8 9-12h-7l1-8Z',
  cin: 'M12 3l8 3.5v5.5c0 4.5-3.4 8.3-8 9.5-4.6-1.2-8-5-8-9.5V6.5L12 3Zm-3 9h6',
  mslp: 'M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18Zm0-9l4-4M12 12h.01',
  radiation: 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm0-13v2m0 14v2M3 12h2m14 0h2m-2.6-6.4-1.4 1.4M7 17l-1.4 1.4m12.8 0L17 17M7 7 5.6 5.6',
  motion: 'M2 14q5-8 10-3t10-3M2 19q5-8 10-3t10-3M2 9q5-8 10-3t10-3',
}
const icon = (k) =>
  '<svg width="21" height="21" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="' +
  paths[k] +
  '"/></svg>'
document.querySelectorAll('[data-icon]').forEach((e) => (e.innerHTML = icon(e.dataset.icon)))
const FIELD_SCALE = { cape: 1, convective_inhibition: 1 }
const layers = [
  [
    'Angin',
    'km/jam',
    3,
    'wind',
    [0, 4, 8, 12, 18, 25, 35],
    ['#383b96', '#2a5cb1', '#168dc2', '#17b5b4', '#43ca91', '#e7cf4b', '#f2774e'],
    'wind',
  ],
  [
    'Hujan',
    'mm',
    1,
    'rain',
    [0, 0.2, 0.5, 1, 2, 5, 10],
    ['#4e6b87', '#396fc4', '#2095ea', '#0dbecb', '#2fc18c', '#ffba46', '#f24b65'],
    'precipitation',
  ],
  [
    'Suhu',
    '°C',
    0,
    'temp',
    [16, 20, 24, 26, 28, 30, 34],
    ['#6249af', '#4068bc', '#14a1c5', '#199e95', '#73b969', '#f0ae42', '#ed5c50'],
    'temperature_2m',
  ],
  [
    'RH',
    '%',
    2,
    'rh',
    [40, 50, 60, 70, 80, 90, 100],
    ['#bc753c', '#dfae64', '#95bf7d', '#31b19b', '#0f8ab0', '#355db3', '#473d93'],
    'relative_humidity_2m',
  ],
  [
    'Awan',
    '%',
    6,
    'cloud',
    [0, 20, 40, 60, 80, 100],
    ['#135594', '#266dad', '#4e84ac', '#6996b6', '#95b2c6', '#c8d9e3'],
    'cloud_cover',
  ],
  [
    'MSLP',
    'hPa',
    7,
    'mslp',
    [1000, 1004, 1008, 1010, 1012, 1016, 1020],
    ['#5f3ea8', '#3366c2', '#1fa0c9', '#3bb88d', '#b8cc52', '#efa13b', '#d9483b'],
    'pressure_msl',
  ],
  [
    'Radiasi',
    'W/m²',
    8,
    'radiation',
    [0, 100, 250, 450, 650, 850, 1050],
    ['#243554', '#395a8a', '#2f8ab8', '#5ec289', '#e6cb45', '#f58833', '#eb4034'],
    'shortwave_radiation',
  ],
  [
    'CAPE',
    'J/kg',
    9,
    'cape',
    [0, 300, 600, 1000, 1500, 2500, 3500],
    ['#3c4e6b', '#2b7bb9', '#25b39c', '#8ccf5b', '#f4c63d', '#f07138', '#c92a42'],
    'cape',
  ],
  [
    'CIN',
    'J/kg',
    10,
    'cin',
    [0, 10, 25, 50, 100, 200, 400],
    ['#2389b8', '#3fb4a5', '#88c973', '#e7cb53', '#eb8d44', '#c94c4c', '#7b326e'],
    'convective_inhibition',
  ],
]
const num = (v) => (Number.isFinite(v) ? v.toLocaleString('id-ID', { maximumFractionDigits: 1 }) : '–')
const fmt = (v, l) => (l === 1 && v >= 10 ? '10+' : l >= 5 ? v.toLocaleString('id-ID', { useGrouping: false, maximumFractionDigits: 1 }) : num(v))
const weather = (c) =>
  c == null
    ? 'Tanpa kode cuaca'
    : [71,73,75,77,85,86].includes(c)
      ? 'Salju'
    : c === 0
      ? 'Cerah'
      : c < 3
        ? 'Cerah berawan'
        : c === 3
          ? 'Berawan'
          : c < 50
            ? 'Berkabut'
            : c < 60
              ? 'Gerimis'
              : c >= 95
                ? 'Badai petir'
                : c === 82 || c === 65
                  ? 'Hujan lebat'
                  : c >= 80
                    ? 'Hujan lokal'
                    : 'Hujan'
function glyph(c, h, description) {
  if (c == null) return '–'
  if ([71,73,75,77,85,86].includes(c)) return '<span role="img" aria-label="Salju">❄</span>'
  const night = h >= 18 || h < 6,
    rain = c >= 50,
    dark = c >= 60
  const sun = night
    ? '<path fill="#8797c3" d="M20 4a10 10 0 1 0 11 14Q17 18 20 4"/>'
    : '<circle cx="21" cy="14" r="8" fill="#ffbd31"/><path d="M21 2v2m0 20v2M9 14h2m20 0h2M13 6l1 1m14 14 1 1m-1-15 1-1M13 22l1-1" stroke="#efa322" stroke-width="2" stroke-linecap="round"/>'
  return (
    '<svg viewBox="0 0 36 36" role="img" aria-label="' +
    (description || weather(c)) +
    '">' +
    (c < 3 || c === 80 || c === 51 ? sun : '') +
    (c > 0
      ? '<path d="M8 24a5.3 5.3 0 1 1 .8-10.6A8 8 0 0 1 24 15a4.6 4.6 0 1 1 1 9Z" fill="' +
        (dark ? '#7288a2' : '#a0b4c9') +
        '"/><path d="M11 24a4 4 0 1 1 2-7.5A6 6 0 0 1 24 17a3.6 3.6 0 1 1 2 7Z" fill="' +
        (dark ? '#92a6ba' : '#c0d2e2') +
        '"/>'
      : '') +
    (rain
      ? '<path d="M10 27l-2 4m9-4-3 6m10-6-2 4" stroke="#0f91e4" stroke-width="2.6" stroke-linecap="round"/>'
      : '') +
    (c >= 95 ? '<path d="M18 18l-7 9h5l-2 7 9-10h-6l4-6Z" fill="#ffc135"/>' : '') +
    '</svg>'
  )
}
const H = 3600000,
  D = 24 * H,
  rad = Math.PI / 180
const multi=globalThis.multiWeather===true
let worldModel="gfs"
const MODELS = { gfs: 'GFS', ifs: 'ECMWF IFS', aifs: 'ECMWF AIFS', world: 'GFS' }
const REGIONAL_MODELS = ['gfs','ifs','aifs']
const SOURCE = { gfs: 'gfs_global', ifs: 'ecmwf_ifs025', aifs: 'ecmwf_aifs025_single' }
const ZONES = { 0: 'UTC', 7: 'WIB', 8: 'WITA', 9: 'WIT' }
const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
const remote = 'https://baliga-04.github.io/website/rolling-data/'
const nx = 225,
  ny = 113,
  N = nx * ny,
  W = 90,
  S = -16,
  E = 146,
  T = 12
const WORLD_FIELDS = ['temperature_2m','precipitation','relative_humidity_2m','wind_u_component_10m','wind_v_component_10m','cloud_cover','pressure_msl','shortwave_radiation','cape','convective_inhibition']
const GFS_METHOD='om-spatial-gaussian-nearest-3h-v1'
const GFS_DOMAINS=Object.fromEntries(WORLD_FIELDS.map(f=>[f,['pressure_msl','cape','convective_inhibition'].includes(f)?'ncep_gfs025':'ncep_gfs013']))
const WORLD = {west:-180,south:-90,east:180,north:90,nx:361,ny:181,res:1}
const NATIONAL = {west:W,south:S,east:E,north:T,nx,ny,res:.25}
const REGIONAL_FINE={west:90,south:-16,east:146.03,north:12.08,nx:432,ny:217,res:.13}
const GFS_PREVIEW={west:W,south:S,east:146.16,north:12.08,nx:109,ny:55,res:.52}
function shapeOf(key,meta) {
  if(key==='world')return WORLD
  if(key==='ifs'&&meta?.fine)return {...NATIONAL,nx:113,ny:57,res:.5}
  if(key==='ifs'&&meta?.resolution===.1)return {...NATIONAL,nx:561,ny:281,res:.1}
  if(key==='gfs'&&meta?.fine)return GFS_PREVIEW
  if(key==='gfs'&&meta?.resolution===.13)return REGIONAL_FINE
  return NATIONAL
}
const dataShape=d=>d?.shape||shapeOf(d?.key,d?.meta)
const resolutionText=res=>res===.1?'0,10°':res===.13?'0,13°':res===.25?'0,25°':res===.5?'0,50°':res===.52?'0,52°':res===1?'1°':res===2?'2°':'–'
const sameDomains=m=>m&&WORLD_FIELDS.every(f=>m[f]===GFS_DOMAINS[f])&&Object.keys(m).length===WORLD_FIELDS.length
const plannedCycle=(t,run)=>Math.min(run,Math.floor((t-1)/21600)*21600)
const fineMeta=c=>c?.width===432&&c.height===217&&c.resolution===.13&&String(c.bounds)==='90,-16,146.03,12.08'&&c.source==='Open-Meteo GFS'&&c.method===GFS_METHOD&&sameDomains(c.domains)&&Array.isArray(c.cycles)&&c.cycles.length===c.count&&c.cycles.every((v,i)=>v===plannedCycle(c.first+i*10800,c.run))
const worldMode = () => model==='world'
const samples = new Map()
let indexData,
  sourceBase,
  grid,
  point,
  model = 'gfs',
  layer = 0,
  step = 0,
  selected = {
    empty: true,
    name: 'Belum ada lokasi',
    path: 'Pilih titik di peta atau gunakan lokasi perangkat',
    lat: null, lon: null, code: '',
    offset: 7,
  }
let times = [],
  rows = [],
  playing = null,
  following = true,
  pinned = false,
  pointRev = 0,
  gridRev = 0
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';')
// Hanya zona yang tercakup kalender data. Timestamp sumber tetap UTC.
const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone
const deviceOffset = ({'Asia/Jakarta':7,'Asia/Pontianak':7,'Asia/Makassar':8,
  'Asia/Ujung_Pandang':8,'Asia/Jayapura':9})[deviceZone] || 0
const zone = () => ZONES[timeOffset()],
  interval = (m = model) => ((m==='world'?worldModel:m) === 'aifs' ? 6 : 3)
const regionalOffset = p => p.empty ? (deviceOffset || 7) : p.offset
const timeOffset = () => worldMode() ? (multi ? deviceOffset : 0) : regionalOffset(selected)
// Tujuh tanggal lokal bisa melintasi delapan paket harian UTC.
const utcDaySamples = () => times.filter((t,i) => !i || Math.floor(t/D)!==Math.floor(times[i-1]/D))
const shift = (t) => new Date(t + timeOffset() * H)
const day = (t) =>
  shift(t).toLocaleDateString('id-ID', {
    timeZone: 'UTC',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  })
const clock = (t) => shift(t).toISOString().slice(11, 16).replace(':', '.')
const stamp = (t) => day(t) + ' · ' + clock(t) + ' ' + zone()
const nearest = (t) => times.reduce((a, v, i) => (Math.abs(v - t) < Math.abs(times[a] - t) ? i : a), 0)
const mid = (t) => Math.floor((t + timeOffset() * H) / D) * D - timeOffset() * H
let msgTimer
function toast(text) {
  clearTimeout(msgTimer)
  $('message').textContent = text
  $('message').hidden = false
  msgTimer = setTimeout(() => ($('message').hidden = true), 6500)
}
function requestSignal(ms, signal) {
  const timeout = AbortSignal.timeout(ms)
  return signal && AbortSignal.any ? AbortSignal.any([timeout, signal]) : timeout
}
async function getJSON(url, ms = 20000, signal) {
  // Hanya geometri dan indeks statis yang mengikuti cache HTTP peramban.
  const r = await fetch(url, { signal: requestSignal(ms, signal), cache: url.startsWith('data/') ? 'default' : 'no-store' })
  if (!r.ok) throw Error('HTTP ' + r.status)
  return r.json()
}
const pendingCatalogs=new Map()
function catalog(built) {
  if(!pendingCatalogs.has(built)){
    pendingCatalogs.set(built,readCatalog(built).finally(()=>pendingCatalogs.delete(built)))
  }
  return pendingCatalogs.get(built)
}
async function readCatalog(built) {
  for (const base of local ? ['rolling-data/', remote] : ['rolling-data/']) {
    try {
      const info = await getJSON(base+'index.json'+(built?'?v='+built:''),15000)
      if(multi){
        if(info.version!==5||!REGIONAL_MODELS.every(m=>checkMulti(m,info.models[m],info.built,false)))throw Error('Snapshot regional rusak')
        return {base,info}
      }
      if (
        ![3,4].includes(info.version) ||
        info.width !== nx ||
        info.height !== ny ||
        String(info.bounds) !== '90,-16,146,12' ||
        !Number.isFinite(info.built)
      )
        throw Error('Katalog rusak')
      for (const m of REGIONAL_MODELS) {
        const c = info.models[m]
        if (!validMeta(m, c, info.built) || (m==='gfs'&&info.version===4&&!fineMeta(c))) throw Error('Model tidak lengkap')
      }
      return { base, info }
    } catch (e) {
      console.warn('Katalog', base, e.message)
    }
  }
  throw Error('Belum ada publikasi grid')
}
function validWorldMeta(c) {
  const hash=h=>typeof h==='string'&&/^[a-f0-9]{64}$/.test(h)
  return c && c.version===3 && c.source==='Open-Meteo GFS' && c.method===GFS_METHOD && sameDomains(c.domains) && c.width===361 && c.height===181 &&
    String(c.bounds)==='-180,-90,180,90' && c.step===3 && c.count===56 && c.missing===-32768 &&
    [c.built,c.run,c.first,c.cycleEnd].every(Number.isSafeInteger) &&
    c.run<=c.built && c.built-c.run<30*3600 && c.run%21600===0 &&
    c.first===Math.floor(c.built/86400)*86400-3*86400 &&
    c.cycleEnd>=c.first+56*10800 && c.cycleEnd<=c.first+56*10800+86400 &&
    JSON.stringify(c.fields)===JSON.stringify(WORLD_FIELDS) &&
    c.resolution===.25 && c.tileCells===61 && c.tileSize===15 && c.overviewMethod==='sample-exact-node' &&
    Array.isArray(c.days) && c.days.length===7 && c.days.every((d,i)=>d && d.first===c.first+i*86400 &&
      hash(d.overview) && Array.isArray(d.cycles) && d.cycles.length===8 && d.cycles.every((v,j)=>v===plannedCycle(d.first+j*10800,c.run)) &&
      Array.isArray(d.hashes) && d.hashes.length===288 && d.hashes.every(hash))
}
async function worldCatalog(m=worldModel,built) {
  if(multi){
    const base='global-data/'+m+'/'
    const info=await getJSON(base+'index.json'+(built?'?v='+built:''))
    if(!checkMulti(m,info,info.built,true))throw Error('Katalog global rusak')
    return {info,base}
  }
  const bases=local?['global-data/','https://baliga-04.github.io/website/global-data/']:['global-data/']
  for(const base of bases) try {
    const info=await getJSON(base+'index.json',15000)
    if(!validWorldMeta(info)) throw Error('Katalog global rusak')
    return {info,base}
  } catch(e){console.warn('Katalog global',base,e.message)}
  throw Error('Belum ada paket GFS global')
}
const pendingGrids = new Map()
function fetchGrid(m, meta, base) {
  const key = [base, m, meta.sha256, meta.built].join('|')
  if (!pendingGrids.has(key)) {
    const job = readGrid(m, meta, base).finally(() => pendingGrids.delete(key))
    pendingGrids.set(key, job)
  }
  return pendingGrids.get(key)
}
async function readGrid(m, meta, base) {
  if (grid?.key===m && grid.base===base && grid.meta.file===meta.file && grid.meta.built===meta.built) return grid
  // Katalog selalu diperiksa ulang. Berkas dengan hash di URL aman digunakan kembali.
  const immutable=meta.sha256 && meta.file.endsWith('-'+meta.sha256.slice(0,16)+'.bin')
  const r = await fetch(base + meta.file, { signal: AbortSignal.timeout(90000), cache:immutable?'force-cache':'no-store' })
  if (!r.ok) throw Error('Grid belum tersedia')
  const bytes = await r.arrayBuffer()
  if (crypto.subtle) {
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (b) =>
      b.toString(16).padStart(2, '0'),
    ).join('')
    if (hash !== meta.sha256) throw Error('Checksum grid tidak cocok')
  }
  const shape=shapeOf(m,meta)
  // Kedua aliran sudah lolos satu checksum. Jangan tampilkan satu sisi
  // sambil menunggu katalog lain atau mencampur data terbitan sebelumnya.
  const edge=meta.edge
  if(edge&&edge.offset>=bytes.byteLength)throw Error('Pratinjau tepi terpotong')
  const body=edge?bytes.slice(0,edge.offset):bytes
  const buf = meta.codec ? await unpackWeather(body,[meta.fields.length,meta.count,shape.ny,shape.nx]) : await new Response(
    new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')),
  ).arrayBuffer()
  if (buf.byteLength !== meta.count * shape.nx * shape.ny * meta.fields.length * 2) throw Error('Ukuran grid tidak cocok')
  const data={key:m,meta,base,shape,values:new Int16Array(buf)}
  if(edge){
    const {west,south,nx,ny,res,fields}=edge
    const raw=await unpackWeather(bytes.slice(edge.offset),[fields.length,meta.count,ny,nx])
    if(raw.byteLength!==fields.length*meta.count*nx*ny*2)throw Error('Ukuran pratinjau tepi tidak cocok')
    data.edge={key:'edge',meta:{...meta,fields,resolution:res},values:new Int16Array(raw),
      shape:{west,south,nx,ny,res,east:west+(nx-1)*res,north:south+(ny-1)*res}}
  }
  return data
}
function offset(t, data = grid) {
  if (!data) return -1
  const i = (t - data.meta.first * 1000) / (H * data.meta.step)
  const g=dataShape(data)
  return Number.isInteger(i) && i >= 0 && i < data.meta.count ? i * g.nx * g.ny : -1
}
function fieldIndex(name) {
  return grid?.meta.fields ? grid.meta.fields.indexOf(name) : -1
}
// Nilai mentah CIN bertanda disimpan di paket. Peta menunjukkan besar hambatan.
function gridValue(name, raw) {
  if (raw === -32768) return NaN
  return checked(name, raw / (FIELD_SCALE[name] || 10)) ?? NaN
}
function fromGrid(p, t, data = grid) {
  if(p.empty)return null
  if(data===grid && data && (multi||data.meta.fine||data.key==='world'&&data.meta.version===3)) {
    const detail=detailAt(p,t)
    if(detail)return fromGrid(p,t,detail)
    if(data.key==='world'){
      const overview=worldOverviewAt(t)
      return overview?fromGrid(p,t,overview):null
    }
    if(!regionalPoint(p.lat,p.lon))return null
  }
  const o = offset(t, data)
  if (o < 0) return null
  const {west,south,res,nx,ny}=dataShape(data), N=nx*ny
  let gx = (p.lon - west) / res, gy = (p.lat - south) / res
  if (!Number.isFinite(gx) || !Number.isFinite(gy) ||
      gx < -1e-8 || gy < -1e-8 || gx > nx - 1+1e-8 || gy > ny - 1+1e-8) return null
  // Pada simpul tepat, galat desimal 0,13° tak boleh menyeret tetangga kosong.
  const align = (v, max) => Math.abs(v - Math.round(v)) < 1e-10 ? Math.round(v) : clamp(v, 0, max)
  gx=align(gx,nx-1);gy=align(gy,ny-1)
  const x = Math.min(nx - 2, Math.floor(gx)), y = Math.min(ny - 2, Math.floor(gy))
  const fx = gx - x, fy = gy - y
  const mix = (a, b, f) => f === 0 ? a : f === 1 ? b : a * (1 - f) + b * f
  const at = (name) => {
    const k = data.meta.fields.indexOf(name)
    if (k < 0) return null
    const base = o + y * nx + x + k * N * data.meta.count
    const get = (i) => gridValue(name, data.values[base + i])
    const value = mix(mix(get(0), get(1), fx), mix(get(nx), get(nx + 1), fx), fy)
    return Number.isFinite(value) ? value : null
  }
  const u = at('wind_u_component_10m'),
    v = at('wind_v_component_10m')
  const row = [
    at('temperature_2m'),
    at('precipitation'),
    at('relative_humidity_2m'),
    u == null || v == null ? null : Math.hypot(u, v) * 3.6,
    u == null || v == null || (!u && !v) ? null : (Math.atan2(-u, -v) / rad + 360) % 360,
    null,
    at('cloud_cover'),
    at('pressure_msl'),
    at('shortwave_radiation'),
    at('cape'),
    at('convective_inhibition'),
  ]
  if(multi||data.key==='world'||data.key==='worldTile'||data.key==='worldOverview'||data.key==='gfs') row.resolution=dataShape(data).res
  return row
}
function period() {
  const start = mid(Date.now()) - 3 * D,
    unit = interval() * H
  times = []
  for (let t = Math.ceil(start / unit) * unit; t < start + 7 * D; t += unit) times.push(t)
}
const pointFields = [
  'temperature_2m',
  'precipitation',
  'relative_humidity_2m',
  'wind_speed_10m',
  'wind_direction_10m',
  'weather_code',
  'cloud_cover',
  'pressure_msl',
  'shortwave_radiation',
  'cape',
  'convective_inhibition',
]
// Koordinat perangkat tetap lokal pada mode grid. Kurangi presisi untuk API eksternal.
function apiCoords(p) {
  return p.device ? {latitude: +p.lat.toFixed(2), longitude: +p.lon.toFixed(2)}
    : {latitude: p.lat, longitude: p.lon}
}
async function atPoint(p,signal) {
  const coords = apiCoords(p)
  const key = coords.latitude + ',' + coords.longitude
  const hit = samples.get(key)
  if (hit && Date.now() - hit.at < 900000) return hit
  const q = new URLSearchParams({
    ...coords,
    timezone: 'GMT',
    past_days: 4,
    forecast_days: 5,
    models: Object.values(SOURCE).join(','),
    hourly: pointFields.join(','),
  })
  const response = await getJSON('https://api.open-meteo.com/v1/forecast?' + q,20000,signal)
  const data = checkedHourly(response, Object.values(SOURCE).map(id => '_' + id))
  if (samples.size >= 10) samples.delete(samples.keys().next().value)
  samples.set(key, data)
  return data
}
function sample(m, t, span = interval(m)) {
  if (!point || !SOURCE[m] || !Number.isInteger(span) || span < 1 || span > 6) return null
  const i = point.idx.get(t)
  if (i === undefined) return null
  const fields = pointFields.map((k) => point.h[k + '_' + SOURCE[m]])
  const result = fields.map((a, j) => checked(pointFields[j], a?.[i]))
  // Tiap sampel berakhir di timestamp API. Periksa tiap indeks, termasuk lubang dalam array.
  let total = 0
  for (let hour = 0; hour < span; hour++) {
    const index = point.idx.get(t - hour * H)
    const mm = index === undefined ? null : checked('precipitation', fields[1]?.[index])
    if (mm == null) total = null
    else if (total != null) total += mm
    const code = index === undefined ? null : checked('weather_code', fields[5]?.[index])
    if (code >= 95) result.thunder = code
  }
  result[1] = total
  if (![0,1,2,3].some(j => Number.isFinite(result[j]))) return null
  if (!result[3]) result[4] = null
  return result
}
let pointController
async function loadPoint(background = false) {
  pointController?.abort()
  const id = ++pointRev,
    p = selected
  if (!background) {
    point = null
    refreshRows()
  }
  if (!preferPoint || worldMode() || p.empty) return
  pointController = new AbortController()
  try {
    const result = await atPoint(p,pointController.signal)
    if (id !== pointRev) return
    point = result
  } catch (e) {
    if (id !== pointRev) return
    point = null
    if (preferPoint) toast('API titik belum tersedia. Pilih Grid peta melalui tombol sumber.')
  }
  refreshRows()
}
function gridNotice(loading) {
  const box = $('notice')
  if (!box) return
  box.hidden = !!grid && grid.key === model
  box.classList.toggle('failed',!loading)
  box.querySelector('span').textContent = loading ? 'Memuat ' + MODELS[model] + '…' : 'Grid belum tersedia'
  box.querySelector('button').hidden = loading
}
async function loadMap(update = false,built) {
  gridNotice(true)
  const id = ++gridRev,
    m = model
  if (m==='world') {
    try {
      const {info,base}=await worldCatalog(worldModel,built)
      if(id!==gridRev)return
      if(grid?.key==='world'&&grid.meta.built>info.built)throw Error('Katalog global lama')
      const same=grid?.key==='world'&&grid.meta.built===info.built&&grid.meta.run===info.run&&grid.base===base
      const next=same?grid:worldOwner(info,base)
      await loadWorldDay(next,times[step])
      if(id!==gridRev)return
      grid=next
      if ($('message').textContent.startsWith('Grid global belum terbit')) $('message').hidden=true
    } catch(e){
      if(id!==gridRev)return
      if(grid?.key!=='world')grid=null
      toast(grid?'Pembaruan global tertunda. Paket terakhir ditampilkan.':'Grid global belum terbit. Peta dasar dunia tetap tersedia.')
    }
    gridNotice(false)
    refreshRows()
    return
  }
  try {
    if (!update && indexData) {
      let next
      try {
        next = await fetchGrid(m, indexData.models[m], sourceBase)
      } catch (e) {
        // Versi Pages dapat berganti saat pengguna beralih model.
        if (id !== gridRev) return
        const fresh = await catalog()
        if (id !== gridRev) return
        if (fresh.info.models[m].file === indexData.models[m].file) throw e
        next = await fetchGrid(m, fresh.info.models[m], fresh.base)
        if (id !== gridRev) return
        indexData = fresh.info
        sourceBase = fresh.base
      }
      if (id !== gridRev) return
      grid = next
    } else {
      const { info, base } = await catalog(built)
      if (id !== gridRev) return
      if(grid?.key===m&&grid.meta.built>info.built)throw Error('Katalog regional lama')
      const next = await fetchGrid(m, info.models[m], base)
      if (id !== gridRev) return
      indexData = info
      sourceBase = base
      grid = next
    }
  } catch (e) {
    if (id !== gridRev) return
    if (grid?.key !== model) grid = null
    toast(
      grid
        ? 'Pembaruan tertunda. Grid terakhir dipertahankan.'
        : 'Grid belum tersedia. Pilih API titik melalui tombol sumber untuk melihat prakiraan.',
    )
  }
  gridNotice(false)
  refreshRows()
}

let unpacker, unpackId=0
const unpackJobs=new Map()
function unpackWeather(blob,shape){
  return new Promise((resolve,reject)=>{
    if(!unpacker){
      unpacker=new Worker('cuaca/decode-worker.js?v=1')
      unpacker.onmessage=({data:{id,buf,error}})=>{
        const job=unpackJobs.get(id)
        if(!job)return
        unpackJobs.delete(id)
        error?job.reject(Error(error)):job.resolve(buf)
      }
      unpacker.onerror=()=>{
        unpacker.terminate();unpacker=null
        for(const job of unpackJobs.values())job.reject(Error('Decoder gagal'))
        unpackJobs.clear()
      }
    }
    const id=++unpackId
    unpackJobs.set(id,{resolve,reject})
    unpacker.postMessage({id,blob,shape},[blob])
  })
}
function checkMulti(m,c,built,global){
  const expected=fieldsFor(m),hash=x=>/^[a-f0-9]{64}$/.test(x)
  if(!c||c.codec!=='zstd-adaptive'||c.model!==m||c.built!==built||
    ![built,c.run,c.first,c.count,c.cycleEnd].every(Number.isSafeInteger)||
    c.run>built||built-c.run>=108000||c.step!==interval(m)||c.missing!==-32768||
    c.first%(c.step*3600)!==0||c.run%21600!==0||
    c.count<168/c.step||c.count>192/c.step||!Array.isArray(c.cycles)||c.cycles.length!==c.count||
    !c.cycles.every((v,i)=>v===plannedCycle(c.first+i*c.step*3600,c.run))||
    c.cycleEnd!==c.first+c.count*c.step*3600||
    !Array.isArray(c.fields)||String(c.fields.slice(0,8))!==String(expected.slice(0,8))||
    !c.fields.every((f,i)=>WORLD_FIELDS.includes(f)&&c.fields.indexOf(f)===i))return false
  if(c.fine && !validFineCatalog(c,global))return false
  if(c.edge){
    const e=c.edge
    if(global||e.west!==44||e.south!==-65||e.nx!==69||e.ny!==66||e.res!==2||
       !Number.isSafeInteger(e.offset)||e.offset<=0||!Array.isArray(e.fields)||
       String(e.fields.slice(0,8))!==String(expected.slice(0,8))||
       !e.fields.every((f,i)=>WORLD_FIELDS.includes(f)&&e.fields.indexOf(f)===i))return false
  }
  if(!global)return c.resolution===({gfs:c.fine ? .52 : .13,ifs:c.fine ? .5 : .1,aifs:.25})[m]&&hash(c.sha256)&&c.file===m+'-'+c.sha256.slice(0,16)+'.bin'
  if(!Array.isArray(c.days))return false
  let t=c.first
  for(const d of c.days){
    if(d.first!==t||!Number.isInteger(d.count)||d.count<1||d.count>24/c.step||
       !hash(d.overview)||d.hashes.length!==288||!d.hashes.every(hash))return false
    t+=d.count*c.step*3600
  }
  return t===c.cycleEnd&&c.resolution===.25
}
