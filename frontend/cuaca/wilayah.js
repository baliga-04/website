let choiceRev = 0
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
function choose(p, focus = true) {
  choiceRev++
  pinned = true
  selected = p
  $('search').value = ''
  $('hits').replaceChildren()
  $('search').blur()
  play(false)
  const at = following ? Date.now() : times[step]
  period()
  step = nearest(at)
  if (focus) focusMap()
  else paint()
  if ($('dock').classList.contains('mini')) $('collapse').click()
  loadPoint()
}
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

  const cityData = getJSON('data/id_places.json')
  const namesData = getJSON('data/wilayah-2025.json')
  async function load() {
    if (!index && !loading)
      loading = Promise.all([namesData, cityData]).then(([names, coords]) => {
        const places = buildIndex(names, coords)
        cities = places
          .filter((p) => p.point)
          .map((p) => ({
            ...p,
            ...p.point,
            name: p.name.replace(/^(Kota|Kabupaten) (Administrasi )?/, ''),
            offset: offsetFor(p.code),
          }))
          .sort((a, b) => Number(b.point.n.startsWith('Kota ')) - Number(a.point.n.startsWith('Kota ')))
        paint()
        return (index = places)
      })
    return index || loading
  }
  async function select(record) {
    close()
    const rev = ++choiceRev
    input.value = record.name
    if (record.level === 1 || record.level === 3 || (record.level === 2 && !record.point)) {
      draw(index.filter((p) => p.level === record.level + 1 && p.code.startsWith(record.code + '.')))
      return
    }
    if (record.code === '13.04.03.2001')
      return choose({ ...record, lat: -0.578, lon: 100.562, offset: 7 })
    if (record.point) return choose({ ...record, ...record.point, offset: offsetFor(record.code) })
    note('Memeriksa koordinat BMKG…')
    try {
      const entry = await village(record.code)
      if (rev !== choiceRev) return
      choose({
        ...record,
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
  function draw(rows) {
    close()
    if (!rows.length) return note('Tidak ditemukan. Coba nama desa atau kode wilayah.')
    input.setAttribute('aria-expanded', 'true')
    let offset = 0
    function more() {
      list.querySelector('button')?.remove()
      for (const p of rows.slice(offset, offset + 25)) {
        const item = el('div', undefined, 'search-item')
        item.id = 'wilayah-' + offset++
        item.setAttribute('role', 'option')
        item.setAttribute('aria-selected', 'false')
        item.append(el('strong', p.name), el('small', (p.level === 4 ? 'Desa/kel. · ' : '') + p.path))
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
    choiceRev++
    close()
    const q = input.value.trim().replace(/way\s*huwi/i, 'Way Hui'),
      request = revision
    if (!q) return
    if (!index) note('Memuat daftar wilayah…')
    try {
      const all = await load()
      if (request === revision) draw(results(all, q))
    } catch {
      if (request === revision) note('Daftar wilayah gagal dimuat. Coba ketik lagi.')
    }
  }
  input.addEventListener('focus', () => {
    load().catch(() => {})
    if (input.value) input.select()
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
