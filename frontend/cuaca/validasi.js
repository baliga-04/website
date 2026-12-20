// Batas teknis data setelah dekode. Sel kosong tidak boleh berubah menjadi nol.
const limits = {
  temperature_2m: [-95, 75], precipitation: [0, 1500], relative_humidity_2m: [0, 100],
  wind_u_component_10m: [-180, 180], wind_v_component_10m: [-180, 180],
  wind_speed_10m: [0, Math.hypot(180, 180) * 3.6], wind_direction_10m: [0, 360],
  cloud_cover: [0, 100], pressure_msl: [850, 1100], shortwave_radiation: [0, 1600],
  cape: [0, 15000], convective_inhibition: [-2000, 5000],
}
const wmoCodes = new Set([0,1,2,3,45,48,51,53,55,56,57,61,63,65,66,67,71,73,75,77,80,81,82,85,86,95,96,99])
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

// Sumber yang sama untuk pin, ringkasan, tabel, grafik dan perbandingan.
// Angka kode ikon grid hanya memilih gambar. Tidak disajikan sebagai kode WMO.
function gridRow(p, t, g) {
  const row = fromGrid(p, t, g)
  if (!row) return null
  row.isGrid = true
  const rain = row[1], cloud = row[6]
  if (rain != null && cloud != null) {
    row[5] = rain >= 0.05 ? 61 : cloud >= 75 ? 3 : cloud >= 25 ? 2 : 0
    row.description = rain >= 0.05 ? 'Ada hujan' : 'Awan ' + num(cloud) + '%'
  }
  return row
}
function describe(row) {
  if (!row) return 'Data belum tersedia'
  return row.description || (row[5] == null ? 'Tanpa ikon' : weather(row[5]))
}
function sourceName() { return worldMode() ? (!rows[step]?'Grid belum tersedia':'Grid ' + resolutionText(rows[step].resolution)) : preferPoint ? 'API titik' : model==='gfs'&&grid?.key==='gfs'?'Grid '+resolutionText(dataShape(grid).res):'Grid peta' }
function selectedRow(t) {
  return preferPoint ? sample(model, t) : gridRow(selected, t, grid)
}

// Simpan deret untuk titik saja. Dua grid tambahan dilepas setelah dibaca.
const seriesCache = new Map()
async function seriesFor(m, p, info, base) {
  const meta = info.models[m]
  const key = [meta.file, p.lat, p.lon].join('/')
  if (seriesCache.has(key)) return seriesCache.get(key)
  const pending = (async () => {
    const g = await fetchGrid(m, meta, base)
    const data = new Map()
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
  if (interval(m) === 3) {
    const before = read(t - dt)
    row[1] = Number.isFinite(before?.[1]) && Number.isFinite(end[1]) ? before[1] + end[1] : null
  }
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
