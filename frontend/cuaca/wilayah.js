let choiceRev = 0
// Satu permintaan per klik. Abaikan hasil terlambat setelah pengguna memilih lokasi lain.
let locating = null
function finishLocation() {
  if (!locating) return
  clearTimeout(locating.timer)
  locating = null
  const button = $('center')
  button.disabled = false
  button.removeAttribute('aria-busy')
  button.title = button.getAttribute('aria-label')
  if ($('message').textContent === 'Mencari lokasi perangkat…') $('message').hidden = true
}
function devicePoint(lat, lon, accuracy) {
  const p = freePoint(lat, lon)
  const region = p.province ? (p.name === p.province ? p.province : p.name + ' · ' + p.province) : 'Zona belum pasti'
  return {...p, device: true, name: 'Lokasi saya', path: region, accuracy}
}
function locateDevice() {
  if (locating) return
  if (!window.isSecureContext) return toast('Buka situs lewat HTTPS atau localhost untuk memakai lokasi.')
  if (!navigator.geolocation) return toast('Lokasi perangkat tidak tersedia. Cari wilayah atau klik peta.')
  choiceRev++
  const button = $('center')
  const request = {}
  locating = request
  button.disabled = true
  button.setAttribute('aria-busy', 'true')
  button.title = 'Mencari lokasi perangkat…'
  toast(button.title)
  const fail = (err) => {
    if (locating !== request) return
    finishLocation()
    if (err?.code === 1) toast('Akses lokasi ditolak. Izinkan Lokasi di setelan situs, lalu tekan tombol bidik lagi.')
    else if (err?.code === 3) toast('Waktu pencarian lokasi habis. Tekan tombol bidik untuk mencoba lagi.')
    else toast('Lokasi belum ditemukan. Aktifkan layanan lokasi perangkat atau cari wilayah secara manual.')
  }
  const found = (position) => {
    if (locating !== request) return
    const {latitude: lat, longitude: lon, accuracy} = position?.coords || {}
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return fail()
    finishLocation()
    if (lon < W || lon > E || lat < S || lat > T)
      return toast('Lokasi perangkat di luar cakupan peta. Pilih lokasi di wilayah Indonesia.')
    const p = devicePoint(lat, lon, accuracy)
    choose(p)
    const radius = Number.isFinite(accuracy) && accuracy >= 0
      ? ' · Akurasi ±' + (accuracy < 1000 ? Math.ceil(accuracy) + ' m' : num(accuracy / 1000) + ' km')
      : ''
    toast((p.uncertain ? 'Zona belum pasti. Pilih zona di ringkasan' : p.path + ' · ' + zone()) + radius)
  }
  // Batas tambahan jika dialog izin dibiarkan terbuka tanpa jawaban.
  request.timer = setTimeout(() => fail({code: 3}), 45000)
  try {
    navigator.geolocation.getCurrentPosition(found, fail, {
      enableHighAccuracy: true, maximumAge: 0, timeout: 15000,
    })
  } catch (err) {
    fail(err)
  }
}

async function village(code) {
  if (!/^\d{2}\.\d{2}\.\d{2}\.\d{4}$/.test(code)) throw Error('Pilih desa dahulu')
  for (const base of [
    'https://api.bmkg.go.id/publik/prakiraan-cuaca?adm4=',
    'https://www.bmkg.go.id/publik/cuaca/',
  ]) {
    try {
      const obj = await getJSON(base + code, 10000)
      const entry = obj.data.find((v) => v.lokasi?.adm4 === code)
      const p = entry.lokasi
      if (+p.lat >= -12 && +p.lat <= 7 && +p.lon >= 94 && +p.lon <= 142) return entry
    } catch (e) {
      console.warn('BMKG', e.message)
    }
  }
  throw Error('Kode atau koordinat belum tersedia dari BMKG.')
}
function offsetFor(code) {
  const id = +code.slice(0, 2)
  return id >= 81 ? 9 : [51, 52, 53, 63, 64, 65, 71, 72, 73, 74, 75, 76].includes(id) ? 8 : 7
}
// GeoJSON memakai [bujur, lintang]. Simpan kotak pembatas per bagian pulau.
let provinceParts = []
function indexProvinces(collection) {
  provinceParts = []
  for (const f of collection.features) {
    const g = f.geometry
    if (!g || !['Polygon', 'MultiPolygon'].includes(g.type)) continue
    for (const rings of g.type === 'Polygon' ? [g.coordinates] : g.coordinates) {
      if (!rings[0]?.length) continue
      let west = Infinity, east = -Infinity, south = Infinity, north = -Infinity
      for (const [x,y] of rings[0]) {
        west = Math.min(west, x)
        east = Math.max(east, x)
        south = Math.min(south, y)
        north = Math.max(north, y)
      }
      provinceParts.push({west, east, south, north, rings,
        name: f.properties.name, zone: offsetFor(String(f.properties.kode))})
    }
  }
}
function ringHit(x, y, ring) {
  // 0 di luar, 1 di dalam, 2 tepat pada batas.
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [a,b] = ring[j], [c,d] = ring[i]
    if (x >= Math.min(a,c) && x <= Math.max(a,c) && y >= Math.min(b,d) && y <= Math.max(b,d) &&
        Math.abs((x-a)*(d-b) - (y-b)*(c-a)) <= 1e-12) return 2
    if ((b > y) !== (d > y) && x < a + (c-a)*(y-b)/(d-b)) inside = !inside
  }
  return Number(inside)
}
function zoneAt(lat, lon) {
  let hit
  for (const part of provinceParts) {
    if (lon < part.west || lon > part.east || lat < part.south || lat > part.north) continue
    const outer = ringHit(lon, lat, part.rings[0])
    if (!outer) continue
    const holes = part.rings.slice(1).map(r => ringHit(lon, lat, r))
    if (holes.includes(1)) continue
    if (outer === 2 || holes.includes(2) || (hit && hit.offset !== part.zone)) return null
    hit = {offset: part.zone, province: part.name}
  }
  return hit || null
}
function freePoint(lat, lon) {
  const match = zoneAt(lat, lon)
  const coords = [lat,lon].map(n => n.toFixed(3).replace('.', ',') + '°').join(' · ')
  // Di luar garis pantai yang disederhanakan, zona kota sekitar (±22 km)
  // hanya acuan sementara dan tidak menentukan provinsi administratif.
  let city, distance = match ? 1.2 : .2
  const nearbyZones = new Set()
  for (const c of cities) {
    if (match && (c.offset !== match.offset || !c.path.endsWith(match.province))) continue
    const d = Math.hypot(c.lat-lat, c.lon-lon)
    if (!match && d < .2) nearbyZones.add(c.offset)
    if (d < distance) { city = c; distance = d }
  }
  if (!match && nearbyZones.size !== 1) city = null
  return {lat, lon, code: '', custom: true, path: coords, city:city?.point?.n,
    name: city ? 'Sekitar ' + city.name : match?.province || 'Titik peta',
    province: match?.province, offset: match?.offset ?? city?.offset ?? 7, uncertain: !match}
}
function zonePanel() {
  const p = selected
  const detected = zoneAt(p.lat, p.lon)
  const body = $('dialog-body')
  body.innerHTML = '<h2>Zona waktu titik</h2><p>' + esc(p.path) + '</p><p>' +
    (detected ? esc(detected.province) + ' · ' + ZONES[detected.offset] :
      'Titik di luar batas provinsi yang terbaca. ' + ZONES[freePoint(p.lat,p.lon).offset] +
      ' menjadi acuan sementara. Zona dapat mengikuti kota terdekat di pesisir. Pilih zona tampilan secara manual.') +
    '</p><div class="zone-actions">' +
    [7,8,9].map(z => '<button class="action" data-zone="' + z + '" aria-pressed="' +
      (p.offset === z) + '">' + ZONES[z] + ' (UTC+' + z + ')</button>').join('') +
    '</div><p>Pilihan berlaku untuk titik ini. Jam UTC data tetap sama.</p>'
  for (const el of body.querySelectorAll('[data-zone]')) {
    el.onclick = () => {
      if (p !== selected) return
      const at = times[step]
      p.offset = Number(el.dataset.zone)
      p.manual = true
      p.uncertain = false
      $('modal').close()
      period()
      step = nearest(at)
      refreshRows()
    }
  }
}
function worldPoint(lat,lon) {
  return {lat,lon,code:'',custom:true,world:true,offset:0,name:'Titik global',
    path:lat.toFixed(2)+'°, '+lon.toFixed(2)+'°'}
}
function choose(p, focus = true, keepDock = false) {
  if(worldMode()&&!p.world) changeModel(worldModel)
  finishLocation()
  $('center').classList.toggle('located', !!p.device)
  choiceRev++
  pinned = true
  selected = p
  window.mapPrefs?.remember(p)
  window.bmkgNowcast?.locationChanged()
  $('search').value = ''
  $('hits').replaceChildren()
  $('search').setAttribute('aria-expanded','false')
  $('search').removeAttribute('aria-activedescendant')
  $('search').blur()
  play(false)
  const at = following ? Date.now() : times[step]
  period()
  step = nearest(at)
  if (focus) focusMap()
  else paint()
  if (!keepDock && $('dock').classList.contains('mini')) $('collapse').click()
  loadPoint()
}
// Decimal degrees, latitude first. Administrative codes such as 18.71 are not pairs.
function parseCoordinates(raw) {
  const s = raw.trim().toUpperCase().replace(/−/g,'-').replace(/°/g,'')
  if (!/^[+-]?\d/.test(s) || !/[,;\s]|(?:LS|LU|BT|BB|[NSWE])/.test(s)) return null
  let pair = s.match(/^([+-]?\d+(?:\.\d+)?)\s*([NS]|LU|LS)?(?:\s*[,;]\s*|\s+)([+-]?\d+(?:\.\d+)?)\s*([EW]|BT|BB)?$/)
  if (!pair && /;|\d,\d+\s+/.test(s))
    pair = s.match(/^([+-]?\d+(?:,\d+)?)\s*([NS]|LU|LS)?(?:\s*;\s*|\s+)([+-]?\d+(?:,\d+)?)\s*([EW]|BT|BB)?$/)
  if (!pair) return {error:'Gunakan lintang, bujur. Contoh −5.3971, 105.2668 atau 5.3971 LS 105.2668 BT.'}
  function sign(value, direction) {
    const n = Number(value.replace(',','.'))
    if (!direction) return n
    const minus = ['LS','BB','S','W'].includes(direction)
    if ((n<0 && !minus) || (value.startsWith('+') && minus)) return NaN
    return minus ? -Math.abs(n) : n
  }
  const lat = sign(pair[1],pair[2]), lon = sign(pair[3],pair[4])
  if (!(Math.abs(lat)<=90 && Math.abs(lon)<=180))
    return {error:'Periksa arah dan urutan. Lintang −90 sampai 90, lalu bujur −180 sampai 180.'}
  const world = lon<W || lon>E || lat<S || lat>T
  const p=world ? worldPoint(lat,lon) : freePoint(lat,lon)
  return {...p, coordinate:true, path:lat+', '+lon, name:world?'Koordinat global':p.name}
}
let wilayahNames
async function setupSearch() {
  const input = $('search'),
    list = $('hits')
  const clean = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
  const bare = (s) => clean(s.replace(/^(?:kota|kabupaten) (?:administrasi )?/i, ''))
  let index,
    loading,
    revision = 0,
    cursor = -1
  function buildIndex(names, cities) {
    const lookup = new Map(cities.map((p) => [clean(p.n), p]))
    // Beberapa label di berkas koordinat lama masih memakai nama terdahulu.
    const legacy = {
      12.03: 'South Tapanuli',
      12.12: 'Toba Samosir',
      18.13: 'West Pesisir',
      64.11: 'Mahakam Hulu',
      65.71: 'Tarakan',
      71.09: 'Siau Tagulandang Biaro',
      73.01: 'Selayar Islands',
      76.01: 'Mamuju Utara',
      81.03: 'Maluku Tenggara Barat',
      82.06: 'East Halmahera',
    }
    const byId = {},
      records = []
    for (const [code, n] of Object.entries(names).sort(([a], [b]) => a.length - b.length)) {
      const level = code.split('.').length
      const parent = level > 1 ? byId[code.slice(0, code.lastIndexOf('.'))] : null
      const label = level === 3 ? 'Kec. ' + n : n
      const path = parent
        ? parent.name + (parent.level > 1 && parent.path ? ', ' + parent.path : '')
        : 'Provinsi'
      const key = level === 2 ? bare(n) : clean(n)
      const record = {
        code,
        name: label,
        path,
        level,
        key,
        full: clean(n),
        context: clean(path),
        point:
          level === 2 ? lookup.get(clean(n)) || lookup.get(clean('Kabupaten ' + legacy[code])) : null,
      }
      byId[code] = record
      records.push(record)
    }
    return records
  }

  let cityData, cityIndex
  async function load(full = false) {
    if (index) return index
    if (!cityIndex && !loading) {
      cityData ??= getJSON('data/id_places.json').catch(err => {cityData=null; throw err})
      wilayahNames ??= getJSON('data/wilayah-2025.json').catch(err => {wilayahNames=null; throw err})
      loading = Promise.all([wilayahNames, cityData]).then(([names, coords]) => {
        // Label peta hanya perlu provinsi dan kabupaten. Tunda indeks desa hingga dicari.
        const top = {}
        for (const code in names) if (code.length <= 5) top[code] = names[code]
        const places = buildIndex(top, coords)
        cities = places
          .filter((p) => p.point)
          .map((p) => ({
            ...p,
            ...p.point,
            name: p.name.replace(/^(Kota|Kabupaten) (Administrasi )?/, ''),
            offset: offsetFor(p.code),
          }))
          .sort((a, b) => Number(b.point.n.startsWith('Kota ')) - Number(a.point.n.startsWith('Kota ')))
        if (selected.custom && selected.uncertain && !selected.manual && !worldMode()) {
          const near = freePoint(selected.lat,selected.lon)
          if (near.city && near.offset !== selected.offset) {
            const at = following ? Date.now() : times[step]
            Object.assign(selected,{offset:near.offset,city:near.city})
            period()
            step=nearest(at)
            refreshRows()
          }
        }
        paint()
        window.explore?.cityShortcuts()
        cityIndex = places
      }).finally(() => {loading = null})
    }
    if (!cityIndex) await loading
    if (!full) return cityIndex
    const [names,coords] = await Promise.all([wilayahNames,cityData])
    return index ??= buildIndex(names,coords)
  }
  async function select(record) {
    finishLocation()
    close()
    if (Number.isFinite(record.lat) && Number.isFinite(record.lon)) {
      if (record.world && !worldMode()) changeModel('world')
      const p=record.coordinate ? parseCoordinates(record.lat+', '+record.lon) : {...record}
      if (record.manual) Object.assign(p,{offset:record.offset,manual:true,uncertain:false})
      choose(p)
      return
    }
    const rev = ++choiceRev
    input.value = record.name
    if (record.level === 1 || record.level === 3 || (record.level === 2 && !record.point)) {
      draw(index.filter((p) => p.level === record.level + 1 && p.code.startsWith(record.code + '.')))
      return
    }
    if (record.code === '13.04.03.2001')
      return choose({ ...record, lat: -0.578, lon: 100.562, offset: 7 })
    const province=record.path.split(', ').at(-1)
    if (record.point) return choose({ ...record, ...record.point, city:record.name, province, offset: offsetFor(record.code) })
    note('Memeriksa koordinat BMKG…')
    try {
      const entry = await village(record.code)
      if (rev !== choiceRev) return
      choose({
        ...record,
        province, city:record.path.split(', ').at(-2),
        lat: +entry.lokasi.lat,
        lon: +entry.lokasi.lon,
        offset: offsetFor(record.code),
        bmkg: entry,
        loaded: Date.now(),
      })
    } catch {
      if (rev === choiceRev)
        note('Koordinat desa belum bisa dimuat dari BMKG. Coba lagi atau cari kabupaten terdekat.')
    }
  }
  const el = (tag, text, cls) => {
    const e = document.createElement(tag)
    if (text !== undefined) e.textContent = text
    if (cls) e.className = cls
    return e
  }
  function close() {
    choiceRev++
    revision++
    cursor = -1
    list.replaceChildren()
    input.setAttribute('aria-expanded', 'false')
    input.removeAttribute('aria-activedescendant')
  }
  function note(s) {
    list.replaceChildren(el('div', s, 'search-empty'))
    input.setAttribute('aria-expanded', 'true')
  }
  function results(records, raw) {
    const parts = raw
      .toLowerCase()
      .replace(/\b(kec(amatan)?|desa|kel(urahan)?|provinsi|kab(upaten)?)\b\.?/g, ' ')
      .trim()
      .split(/[\s,]+/)
      .map(clean)
      .filter(Boolean)
    const hierarchical = records !== index
    if (hierarchical) return records
    const q = parts.join('')
    if (!q) return []
    const groups = [[], [], [], [], []]
    for (const p of records) {
      if (p.key === q || p.full === q || p.code === raw) groups[0].push(p)
      else if (p.key.startsWith(q) || p.full.startsWith(q)) groups[1].push(p)
      else if (
        parts.length > 1 &&
        p.key.startsWith(parts[0]) &&
        parts.every((t) => p.full.includes(t) || p.context.includes(t))
      )
        groups[2].push(p)
      else if (q.length > 2 && p.full.includes(q)) groups[3].push(p)
      else if (
        parts.length > 1 &&
        p.full.includes(parts[0]) &&
        parts.every((t) => p.full.includes(t) || p.context.includes(t))
      )
        groups[4].push(p)
    }
    return groups.flat()
  }
  function draw(rows, heading) {
    close()
    if (!rows.length) return note('Tidak ditemukan. Coba nama desa atau kode wilayah.')
    if (heading) list.append(el('div',heading,'search-label'))
    input.setAttribute('aria-expanded', 'true')
    let offset = 0
    function more() {
      list.querySelector('button')?.remove()
      for (const p of rows.slice(offset, offset + 25)) {
        const item = el('div', undefined, 'search-item')
        item.id = 'wilayah-' + offset++
        item.setAttribute('role', 'option')
        item.setAttribute('aria-selected', 'false')
        item.append(el('strong', p.name), el('small', (p.coordinate?'Koordinat · ':p.level === 4 ? 'Desa/kel. · ' : '') + p.path))
        item.addEventListener('click', () => select(p))
        list.append(item)
      }
      if (offset < rows.length) {
        const btn = el('button', 'Tampilkan lagi (' + (rows.length - offset) + ')')
        btn.onclick = more
        list.append(btn)
      }
    }
    more()
    list.scrollTop = 0
  }
  async function search() {
    finishLocation()
    choiceRev++
    close()
    const q = input.value.trim().replace(/way\s*huwi/i, 'Way Hui'),
      request = revision
    if (!q) return historyList()
    const coords = parseCoordinates(q)
    if (coords) return coords.error ? note(coords.error) : draw([coords],'Lintang, bujur')
    if (!index) note('Memuat daftar wilayah…')
    try {
      const all = await load(true)
      if (request === revision) draw(results(all, q))
    } catch {
      if (request === revision) note('Daftar wilayah gagal dimuat. Coba ketik lagi.')
    }
  }
  function historyList() {
    const recent=window.mapPrefs?.recent || []
    if (recent.length) draw(recent,'Terakhir dipilih')
    else note('Cari wilayah atau masukkan lintang, bujur. Contoh −5.3971, 105.2668')
  }
  input.addEventListener('focus', () => {
    load().catch(() => {})
    if (input.value) input.select()
    else historyList()
  })
  input.addEventListener('input', search)
  input.addEventListener('keydown', async (e) => {
    if (e.isComposing) return
    if (e.key === 'Escape' || e.key === 'Tab') return close()
    if (!['ArrowDown', 'ArrowUp', 'Enter'].includes(e.key)) return
    e.preventDefault()
    if (!list.querySelector('.search-item')) await search()
    const items = list.querySelectorAll('.search-item')
    if (!items.length) return
    if (e.key === 'Enter') return items[Math.max(0, cursor)].click()
    if (cursor >= 0) items[cursor].setAttribute('aria-selected', 'false')
    cursor =
      e.key === 'ArrowDown' ? (cursor + 1) % items.length : cursor <= 0 ? items.length - 1 : cursor - 1
    items[cursor].setAttribute('aria-selected', 'true')
    input.setAttribute('aria-activedescendant', items[cursor].id)
    items[cursor].scrollIntoView({ block: 'nearest' })
  })
  document.addEventListener('pointerdown', (e) => {
    if (e.target !== input && !list.contains(e.target)) close()
  })

  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && document.activeElement !== input && !$('modal').open) {
      e.preventDefault()
      input.focus()
    }
  })
  await load()
}
