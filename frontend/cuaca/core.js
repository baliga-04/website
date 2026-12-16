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
    'mm / 1 jam',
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
                ? 'Hujan petir'
                : c === 82 || c === 65
                  ? 'Hujan lebat'
                  : c >= 80
                    ? 'Hujan lokal'
                    : 'Hujan'
function glyph(c, h) {
  if (c == null) return '–'
  const night = h >= 18 || h < 6,
    rain = c >= 50,
    dark = c >= 60
  const sun = night
    ? '<path fill="#8797c3" d="M20 4a10 10 0 1 0 11 14Q17 18 20 4"/>'
    : '<circle cx="21" cy="14" r="8" fill="#ffbd31"/><path d="M21 2v2m0 20v2M9 14h2m20 0h2M13 6l1 1m14 14 1 1m-1-15 1-1M13 22l1-1" stroke="#efa322" stroke-width="2" stroke-linecap="round"/>'
  return (
    '<svg viewBox="0 0 36 36" role="img" aria-label="' +
    weather(c) +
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
const MODELS = { gfs: 'GFS', ifs: 'ECMWF IFS', aifs: 'ECMWF AIFS' }
const SOURCE = { gfs: 'gfs_global', ifs: 'ecmwf_ifs025', aifs: 'ecmwf_aifs025_single' }
const ZONES = { 7: 'WIB', 8: 'WITA', 9: 'WIT' }
const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
const remote = 'https://baliga-04.github.io/website/rolling-data/'
const nx = 225,
  ny = 113,
  N = nx * ny,
  W = 90,
  S = -16,
  E = 146,
  T = 12
const samples = new Map()
let indexData,
  sourceBase,
  grid,
  point,
  model = 'gfs',
  layer = 0,
  step = 0,
  selected = {
    name: 'Simawang',
    path: 'Tanah Datar, Sumatera Barat',
    lat: -0.578,
    lon: 100.562,
    code: '13.04.03.2001',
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
const zone = () => ZONES[selected.offset],
  interval = (m = model) => (m === 'aifs' ? 6 : 3)
const shift = (t) => new Date(t + selected.offset * H)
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
const mid = (t) => Math.floor((t + selected.offset * H) / D) * D - selected.offset * H
let msgTimer
function toast(text) {
  clearTimeout(msgTimer)
  $('message').textContent = text
  $('message').hidden = false
  msgTimer = setTimeout(() => ($('message').hidden = true), 6500)
}
async function getJSON(url, ms = 20000) {
  const r = await fetch(url, { signal: AbortSignal.timeout(ms), cache: 'no-store' })
  if (!r.ok) throw Error('HTTP ' + r.status)
  return r.json()
}
async function catalog() {
  for (const base of local ? ['rolling-data/', remote] : ['rolling-data/']) {
    try {
      const info = await getJSON(base + 'index.json', 15000)
      if (
        info.version !== 2 ||
        info.width !== nx ||
        info.height !== ny ||
        String(info.bounds) !== '90,-16,146,12' ||
        !Number.isFinite(info.built)
      )
        throw Error('Katalog rusak')
      for (const m in MODELS) {
        const c = info.models[m]
        if (
          !c ||
          !Number.isInteger(c.first) ||
          !Number.isInteger(c.run) ||
          !Number.isInteger(c.count) ||
          c.count < 60 ||
          c.count > 128 ||
          c.step !== interval(m) ||
          !Array.isArray(c.fields) ||
          c.fields.length < 6 ||
          !new RegExp('^' + m + '-[a-f0-9]{16}[.]bin$').test(c.file)
        )
          throw Error('Model tidak lengkap')
      }
      return { base, info }
    } catch (e) {
      console.warn('Katalog', base, e.message)
    }
  }
  throw Error('Belum ada publikasi grid')
}
async function fetchGrid(m, meta, base) {
  if (grid?.meta.file === meta.file) return grid
  const r = await fetch(base + meta.file, { signal: AbortSignal.timeout(90000) })
  if (!r.ok) throw Error('Grid belum tersedia')
  const bytes = await r.arrayBuffer()
  if (crypto.subtle) {
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (b) =>
      b.toString(16).padStart(2, '0'),
    ).join('')
    if (hash !== meta.sha256) throw Error('Checksum grid tidak cocok')
  }
  const buf = await new Response(
    new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')),
  ).arrayBuffer()
  if (buf.byteLength !== meta.count * N * meta.fields.length * 2) throw Error('Ukuran grid tidak cocok')
  return { key: m, meta, values: new Int16Array(buf) }
}
function offset(t) {
  if (!grid || grid.key !== model) return -1
  const i = (t - grid.meta.first * 1000) / (H * grid.meta.step)
  return Number.isInteger(i) && i >= 0 && i < grid.meta.count ? i * N : -1
}
function fieldIndex(name) {
  return grid?.meta.fields ? grid.meta.fields.indexOf(name) : -1
}
// Nilai mentah CIN bertanda disimpan di paket. Peta menunjukkan besar hambatan.
function gridValue(name, raw) {
  if (raw === -32768) return NaN
  if (name === 'convective_inhibition') return Math.abs(raw)
  return raw / (FIELD_SCALE[name] || 10)
}
function fromGrid(p, t) {
  const o = offset(t)
  if (o < 0) return null
  const gx = (p.lon - W) * 4, gy = (p.lat - S) * 4
  if (!Number.isFinite(gx) || !Number.isFinite(gy) ||
      gx < 0 || gy < 0 || gx > nx - 1 || gy > ny - 1) return null
  const x = Math.min(nx - 2, Math.floor(gx)), y = Math.min(ny - 2, Math.floor(gy))
  const fx = gx - x, fy = gy - y
  const mix = (a, b, f) => f === 0 ? a : f === 1 ? b : a * (1 - f) + b * f
  const at = (name) => {
    const k = fieldIndex(name)
    if (k < 0) return null
    const base = o + y * nx + x + k * N * grid.meta.count
    const get = (i) => gridValue(name, grid.values[base + i])
    const value = mix(mix(get(0), get(1), fx), mix(get(nx), get(nx + 1), fx), fy)
    return Number.isFinite(value) ? value : null
  }
  const u = at('wind_u_component_10m'),
    v = at('wind_v_component_10m')
  return [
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
}
function period() {
  const start = mid(Date.now()) - 7 * D,
    unit = interval() * H
  times = []
  for (let t = Math.ceil(start / unit) * unit; t < start + 15 * D; t += unit) times.push(t)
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
async function atPoint(p) {
  const key = p.lat + ',' + p.lon
  const hit = samples.get(key)
  if (hit && Date.now() - hit.at < 900000) return hit
  const q = new URLSearchParams({
    latitude: p.lat,
    longitude: p.lon,
    timezone: 'GMT',
    past_days: 8,
    forecast_days: 9,
    models: Object.values(SOURCE).join(','),
    hourly: pointFields.join(','),
  })
  const h = (await getJSON('https://api.open-meteo.com/v1/forecast?' + q)).hourly
  if (!h?.time?.length) throw Error('Deret tidak tersedia')
  const data = { h, at: Date.now(), idx: new Map(h.time.map((s, i) => [Date.parse(s + 'Z'), i])) }
  if (samples.size >= 10) samples.delete(samples.keys().next().value)
  samples.set(key, data)
  return data
}
function sample(m, t, span = interval(m)) {
  if (!point) return null
  const i = point.idx.get(t)
  if (i === undefined || i < span - 1) return null
  const fields = pointFields.map((k) => point.h[k + '_' + SOURCE[m]])
  if (![0, 1, 2, 3, 4, 6].every((idx) => fields[idx] && Number.isFinite(fields[idx][i]))) return null
  const result = fields.map((a) => (a && Number.isFinite(a[i]) ? a[i] : null))
  const rain = fields[1].slice(i - span + 1, i + 1)
  if (rain.length !== span || !rain.every((v, j) =>
    Number.isFinite(v) && v >= 0 && point.idx.get(t - (span - 1 - j) * H) === i - span + 1 + j
  )) return null
  result[1] = rain.reduce((a, b) => a + b, 0)
  for (const j of [8, 9]) if (result[j] < 0) result[j] = null
  if (result[10] != null) result[10] = Math.abs(result[10])
  return result
}
async function loadPoint(background = false) {
  const id = ++pointRev,
    p = selected
  if (!background) {
    point = null
    refreshRows()
  }
  try {
    const result = await atPoint(p)
    if (id !== pointRev) return
    point = result
  } catch (e) {
    if (id !== pointRev) return
    point = null
    toast('API titik belum tersedia. Angka grid ditampilkan jika ada.')
  }
  refreshRows()
}
async function loadMap(update = false) {
  const id = ++gridRev,
    m = model
  try {
    if (!update && indexData) {
      let next
      try {
        next = await fetchGrid(m, indexData.models[m], sourceBase)
      } catch (e) {
        // Versi Pages dapat berganti saat pengguna beralih model.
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
      const { info, base } = await catalog()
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
        : 'Grid belum tersedia. Peta dasar dan prakiraan titik tetap dapat digunakan.',
    )
  }
  refreshRows()
}
