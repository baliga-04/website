// Batas teknis data setelah dekode. Sel kosong tidak boleh berubah menjadi nol.
const limits = {
  temperature_2m: [-95, 75], precipitation: [0, 1500], relative_humidity_2m: [0, 100],
  wind_u_component_10m: [-180, 180], wind_v_component_10m: [-180, 180],
  wind_speed_10m: [0, Math.hypot(180, 180) * 3.6], wind_direction_10m: [0, 360],
  cloud_cover: [0, 100], pressure_msl: [850, 1100], shortwave_radiation: [0, 1600],
  cape: [0, 15000], convective_inhibition: [-2000, 5000],
}
const wmoCodes = new Set([0,1,2,3,45,48,51,53,55,56,57,61,63,65,66,67,71,73,75,77,80,81,82,85,86,95,96,97,99])
function checked(field, v) {
  if (!Number.isFinite(v)) return null
  if (field === 'weather_code') return wmoCodes.has(v) ? v : null
  const bounds = limits[field]
  if (!bounds || v < bounds[0] || v > bounds[1]) return null
  return field === 'convective_inhibition' ? Math.abs(v) : v
}
const units = ['°C', 'mm', '%', 'km/h', '°', 'wmo code', '%', 'hPa', 'W/m²', 'J/kg', 'J/kg']
function checkedHourly(data, suffixes) {
  const h = data.hourly, u = data.hourly_units
  if (data.utc_offset_seconds !== 0 || !Array.isArray(h?.time) || !h.time.length || u?.time !== 'iso8601')
    throw Error('Waktu API harus dalam UTC')
  const idx = new Map()
  let prev = -Infinity
  for (const [i,s] of h.time.entries()) {
    const t = Date.parse(s + 'Z')
    if (!Number.isFinite(t) || t % H || t <= prev || new Date(t).toISOString().slice(0,16) !== s)
      throw Error('Jam API tidak valid atau berulang')
    idx.set(t, i)
    prev = t
  }
  // Pertahankan indeks asli. Satu kolom rusak tidak menggeser jam kolom lain.
  const clean = {time: h.time}
  for (const suffix of suffixes) {
    pointFields.forEach((field, j) => {
      const k = field + suffix, a = h[k]
      if (u[k] === units[j] && Array.isArray(a) && a.length === h.time.length)
        clean[k] = a.map(v => checked(field, v))
    })
  }
  return {h: clean, idx, at: Date.now()}
}
function fieldsFor(m) {
  const fields = ['temperature_2m', 'precipitation', 'relative_humidity_2m',
    'wind_u_component_10m', 'wind_v_component_10m', 'cloud_cover', 'pressure_msl', 'shortwave_radiation']
  if (m !== 'aifs') fields.push('cape')
  if (m === 'gfs') fields.push('convective_inhibition')
  return fields
}
function validMeta(m, c, built) {
  return c && [c.first, c.run, c.count, c.cycleEnd, built].every(Number.isSafeInteger) &&
    c.run <= built && built - c.run < 30 * 3600 && c.cycleEnd > built && c.first % (interval(m) * 3600) === 0 &&
    c.count >= 7 * 24 / interval(m) && c.count <= 7 * 24 / interval(m) + 8 && c.step === interval(m) &&
    c.missing === -32768 && Array.isArray(c.fields) &&
    JSON.stringify(c.fields) === JSON.stringify(fieldsFor(m)) &&
    /^[a-f0-9]{64}$/.test(c.sha256) && c.file === m + '-' + c.sha256.slice(0, 16) + '.bin'
}

// Batas per jam BMKG Kotim, Buletin Januari 2025 hlm. 5. Kategori memakai
// rerata interval model. Pertahankan total mm asli untuk angka dan grafik.
function rainClass(mm, hours = interval()) {
  if (!Number.isFinite(mm) || mm < 0 || !Number.isInteger(hours) || hours <= 0) return 'Data belum tersedia'
  if (mm === 0) return 'Tidak hujan'
  // Bandingkan dengan ambang akumulasi agar 0,3 / 3 tidak jatuh di bawah 0,1.
  if (mm + 1e-12 < hours / 10) return 'Jejak hujan'
  if (mm < 5 * hours) return 'Hujan ringan'
  if (mm < 10 * hours) return 'Hujan sedang'
  if (mm <= 20 * hours) return 'Hujan lebat'
  return 'Hujan sangat lebat'
}
function amountText(mm) {
  if (!Number.isFinite(mm) || mm < 0) return '–'
  return mm > 0 && mm + 1e-12 < 0.1 ? '<0,1' : num(mm)
}
function weatherCode(row, hours = interval()) {
  if (!row) return null
  const code = row.isGrid ? null : checked('weather_code', row[5])
  // Hanya sumber kode cuaca yang dapat mendukung klaim petir atau salju.
  if (row.thunder >= 95) return row.thunder
  if (code >= 95 || [71,73,75,77,85,86].includes(code)) return code
  const category = rainClass(row[1], hours)
  if (category === 'Data belum tersedia') return code
  if (category === 'Hujan ringan') return 61
  if (category === 'Hujan sedang') return 63
  if (category === 'Hujan lebat' || category === 'Hujan sangat lebat') return 65
  if (code != null && code < 50) return code
  const cloud = row[6]
  return !Number.isFinite(cloud) ? null : cloud >= 75 ? 3 : cloud >= 25 ? 2 : 0
}
function describe(row, hours = interval()) {
  if (!row) return 'Data belum tersedia'
  const code = weatherCode(row, hours)
  if (code >= 95) return row[1] > 0 ? 'Hujan disertai petir' : 'Badai petir'
  if ([71,73,75,77,85,86].includes(code)) return 'Salju'
  if (!Number.isFinite(row[1])) return code == null ? 'Data belum tersedia' : weather(code)
  return rainClass(row[1], hours)
}
// Angka kode ikon grid hanya memilih gambar. Tidak disajikan sebagai kode WMO.
function gridRow(p, t, g) {
  const row = fromGrid(p, t, g)
  if (!row) return null
  row.isGrid = true
  const meta = g?.meta
  if (meta?.cycles) row.cycle = meta.cycles[(t - meta.first * 1000) / (meta.step * H)]
  row[5] = weatherCode(row, g?.meta?.step)
  return row
}
function sourceName() {
  if (!worldMode() && preferPoint) return 'API titik'
  const res = rows[step]?.resolution ?? (!worldMode() && grid?.key === model ? dataShape(grid).res : null)
  return res ? 'Grid ' + resolutionText(res) : 'Grid belum tersedia'
}
function selectedRow(t) {
  return preferPoint ? sample(model, t) : gridRow(selected, t, grid)
}

// Simpan deret untuk titik saja. Dua grid tambahan dilepas setelah dibaca.
const seriesCache = new Map()
async function seriesFor(m, p, info, base) {
  const meta = info.models[m]
  const key = [meta.built,meta.file, p.lat, p.lon].join('/')
  if (seriesCache.has(key)) return seriesCache.get(key)
  const pending = (async () => {
    const data = new Map()
    if(meta.fine) {
      for(const day of meta.fine.days) {
        const spec=finePointSpec(meta,p,day.first*1000)
        if(!spec)throw Error('Titik di luar grid '+MODELS[m])
        const tile=cachedWeather(spec)||await fetchWeatherTile(spec,new AbortController())
        for(let i=0;i<day.count;i++){
          const t=day.first*1000+i*meta.step*H
          if(t<meta.first*1000||t>=meta.cycleEnd*1000)continue
          const row=gridRow(p,t,tile)
          if(row)row.cycle=meta.cycles[(t-meta.first*1000)/(meta.step*H)]
          data.set(t,row)
        }
      }
      return data
    }
    const g = await fetchGrid(m, meta, base)
    for (let i = 0; i < meta.count; i++) {
      const t = meta.first * 1000 + i * meta.step * H
      data.set(t, gridRow(p, t, g))
    }
    return data
  })()
  if (seriesCache.size >= 12) seriesCache.delete(seriesCache.keys().next().value)
  seriesCache.set(key, pending)
  try { return await pending }
  catch (err) { seriesCache.delete(key); throw err }
}
function compareAt(m, t, read) {
  const dt = interval(m) * H
  if (t % dt) return null
  const end = read(t)
  if (!end) return null
  const row = end.slice()
  if (end.resolution) row.resolution = end.resolution
  if (end.isGrid) row.isGrid = true
  if (end.thunder) row.thunder = end.thunder
  if (interval(m) === 3) {
    const before = read(t - dt)
    // Pada riwayat, dua interval bersebelahan bisa memiliki siklus berbeda.
    if (before && before.cycle !== end.cycle) row.mixedCycles = true
    row[1] = !row.mixedCycles && Number.isFinite(before?.[1]) && Number.isFinite(end[1])
      ? before[1] + end[1] : null
    if (before?.thunder && !row.thunder) row.thunder = before.thunder
  }
  if (row.isGrid) row[5] = weatherCode(row, 6)
  return row
}

// BMKG menyediakan waktu UTC dan lokal. Gunakan UTC agar label zona tetap benar.
function bmkgTime(v, zoneHours) {
  const parse = s => {
    if (!/^\d{4}-\d\d-\d\d[ T]\d\d:\d\d:\d\d$/.test(s)) return NaN
    const iso = s.replace(' ', 'T')
    const t = Date.parse(iso + 'Z')
    return Number.isFinite(t) && new Date(t).toISOString().slice(0,19) === iso ? t : NaN
  }
  const t = parse(v.utc_datetime)
  return Number.isFinite(t) ? t : parse(v.local_datetime) - zoneHours * H
}
