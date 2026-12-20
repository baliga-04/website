'use strict'

// Peringatan resmi berjalan menurut jam nyata, terpisah dari waktu model.
window.bmkgNowcast = (() => {
  const base = 'https://www.bmkg.go.id/alerts/nowcast/id'
  const official = 'https://www.bmkg.go.id/peringatan-dini/curah-hujan/nowcasting'
  const button = $('warnings'), tag = $('alert-layer')
  const toggle = $('bmkg-layer'), hint = $('bmkg-layer-info')
  const pref = 'itera.bmkg.nasional'
  const shapes = new WeakMap(), globalShapes = new WeakMap(), dissolved = new WeakMap()
  let enabled = true
  try { enabled = localStorage.getItem(pref) !== 'off' } catch { /* mode privat */ }
  const minute = 60000
  let checkedAt = 0, started = 0, generated = 0, busy = false, failed = false
  let records = [], missing = [], overlay = null, timer, retryAfter = 0
  let requests = []
  const children = (el, key) => [...el.children].filter(n => n.localName === key)
  const value = (el, key) => children(el, key)[0]?.textContent.trim() || ''
  const anchor = (url, label) => '<a href="' + esc(url) +
    '" target="_blank" rel="noopener noreferrer">' + esc(label) + ' ↗</a>'
  const fileName = /^[a-zA-Z0-9_-]{1,60}_alert\.xml$/

  async function xml(name) {
    const now = Date.now()
    requests = requests.filter(t => now - t < minute)
    if (now < retryAfter || requests.length >= 50) throw Error('Batas akses')
    requests.push(now)
    const url = local ? 'bmkg-nowcast/' + name : name === 'rss.xml' ? base : base + '/' + name
    const response = await fetch(url, {cache:'no-store', credentials:'omit',
      referrerPolicy:'no-referrer', signal:AbortSignal.timeout(18000),
      headers:{Accept:'application/rss+xml, application/xml, text/xml'}})
    if (response.status === 429) retryAfter = Date.now() + 65000
    if (!response.ok) throw Error('BMKG ' + response.status)
    const body = await response.text()
    if (body.length > 2000000 || /<!doctype/i.test(body)) throw Error('Format tidak didukung')
    const doc = new DOMParser().parseFromString(body, 'application/xml')
    if (doc.querySelector('parsererror')) throw Error('XML tidak valid')
    return doc.documentElement
  }

  function polygon(text) {
    // CAP adalah lintang,bujur. ringHit dan peta menggunakan bujur,lintang.
    const ring = []
    for (const pair of text.trim().split(/\s+/)) {
      if (!/^-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?$/.test(pair)) return null
      const [y,x] = pair.split(',').map(Number)
      if (Math.abs(y) >= 90 || Math.abs(x) > 180) return null
      ring.push([x,y])
    }
    if (ring.length < 4 || ring[0][0] !== ring.at(-1)[0] || ring[0][1] !== ring.at(-1)[1]) return null
    return ring
  }
  function time(s) {
    if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/.test(s))
      throw Error('Zona waktu CAP tidak lengkap')
    const t = Date.parse(s)
    if (!Number.isFinite(t)) throw Error('Waktu CAP tidak valid')
    return t
  }
  function cap(root, item) {
    if (root.localName !== 'alert' || !value(root,'identifier')) throw Error('CAP tidak valid')
    if (value(root,'status') !== 'Actual' || value(root,'scope') !== 'Public') {
      if (['Test','Exercise','Draft','System'].includes(value(root,'status'))) return null
      throw Error('Status CAP tidak didukung')
    }
    const type = value(root,'msgType'), id = value(root,'identifier')
    const replaces = value(root,'references').split(/\s+/).map(s => s.split(',')[1]).filter(Boolean)
    if (type === 'Cancel') return {id, replaces, cancelled:true}
    if (!['Alert','Update'].includes(type)) throw Error('Tipe CAP tidak didukung')
    const info = children(root,'info').find(n => /^id(?:-|$)/i.test(value(n,'language')) || !value(n,'language'))
    if (!info) throw Error('Rincian CAP tidak tersedia')
    const start = value(info,'effective') || value(root,'sent')
    const from = time(start), until = time(value(info,'expires'))
    if (until <= from) throw Error('Rentang CAP tidak valid')
    const tz = Number(start.match(/\+(0[789]):00$/)?.[1]) || 7
    const areas = children(info,'area'), rings = []
    let incomplete = !areas.length
    for (const area of areas) {
      const polygons = children(area,'polygon')
      if (!polygons.length || children(area,'circle').length) incomplete = true
      for (const node of polygons) {
        const ring = polygon(node.textContent)
        if (ring) rings.push(ring)
        else incomplete = true
      }
    }
    return {id, replaces, from, until, tz, rings, incomplete, url:item.url,
      area: [...new Set(areas.map(a => value(a,'areaDesc')).filter(Boolean))].join(', ') || item.title,
      event:value(info,'event') || value(info,'headline') || item.title,
      text:value(info,'description') || item.description, instruction:value(info,'instruction')}
  }

  function feed(root) {
    const channel = children(root, 'channel')[0]
    if (root.localName !== 'rss' || !channel || !/BMKG/i.test(value(channel,'title')))
      throw Error('Daftar BMKG tidak valid')
    const issued = Date.parse(value(channel,'lastBuildDate') || value(channel,'pubDate'))
    if (!Number.isFinite(issued) || issued > Date.now() + 5 * minute) throw Error('Waktu RSS tidak valid')
    const unique = new Map()
    for (const item of children(channel,'item')) {
      const url = value(item,'link')
      const name = url.startsWith(base + '/') ? url.slice(base.length+1) : ''
      const title = value(item,'title') || 'Peringatan BMKG'
      unique.set(url || title, {url, name, title, description:value(item,'description')})
    }
    return {issued, items:[...unique.values()]}
  }
  function inArea(a, p = selected) {
    if(p.empty)return false
    return a.rings.some(ring => ringHit(p.lon, p.lat, ring) !== 0)
  }
  function activeData() {
    const now = Date.now()
    const stale = failed || !checkedAt || now - checkedAt > 10 * minute || generated > now + 5 * minute
    const current = stale ? [] : records.filter(a => a.from <= now && now < a.until)
    const upcoming = stale ? [] : records.filter(a => now < a.from && now < a.until)
    const oldFeed = now - generated > 30 * minute
    const incomplete = missing.length > 0 || current.some(a => a.incomplete) || oldFeed
    return {stale,current,upcoming,incomplete,oldFeed}
  }
  function snapshot() {
    const data = activeData()
    return {...data, hits:data.current.filter(a => inArea(a))}
  }

  async function refresh() {
    const now = Date.now()
    if (busy || now < Math.max(retryAfter,started + 65000)) return
    started = now
    busy = true
    if (!checkedAt) layerStatus(0, true, true)
    render()
    try {
      const {issued,items} = feed(await xml('rss.xml'))
      const messages = new Map(), errors = []
      async function worker() {
        while (items.length) {
          const item = items.shift()
          try {
            if (!fileName.test(item.name)) throw Error('Tautan CAP tidak valid')
            const a = cap(await xml(item.name),item)
            if (a) messages.set(a.id,a)
          } catch {
            errors.push(item.title)
          }
        }
      }
      await Promise.all(Array.from({length:5}, worker))
      const superseded = new Set([...messages.values()].flatMap(a => a.replaces))
      records = [...messages.values()].filter(a => !a.cancelled && !superseded.has(a.id))
        .sort((a,b) => a.until - b.until || a.area.localeCompare(b.area,'id'))
      dissolve(records)
      generated = issued
      checkedAt = Date.now()
      missing = errors
      failed = false
    } catch {
      failed = true
      records = []
      missing = []
    } finally {
      busy = false
      sync()
    }
  }

  const fmt = (t,offset) => new Date(t + offset * H).toLocaleString('id-ID', {
    timeZone:'UTC',day:'numeric', month:'short', hour:'2-digit', minute:'2-digit',hourCycle:'h23'
  }).replace(' pukul ', ' · ') + ' ' + ZONES[offset]

  // Kabupaten tidak dicantumkan dalam daftar nama di CAP. Cocokkan hanya nama
  // yang unik di satu provinsi, tanpa menebak dari posisi atau urutan poligon.
  const norm = s => s.toLowerCase().replace(/[^a-z0-9]/g,'')
  const regions = new Map()
  if (typeof wilayahNames !== 'undefined') wilayahNames.then(names => {
    for (const [code,name] of Object.entries(names)) {
      if (!/^\d\d\.\d\d\.\d\d$/.test(code)) continue
      const province = norm(names[code.slice(0,2)])
      if (!regions.has(province)) regions.set(province,new Map())
      const districts = regions.get(province), key = norm(name)
      districts.set(key, districts.has(key) ? null : {name, parent:names[code.slice(0,5)]})
    }
    if ($('warn-panel')) render()
  }).catch(() => { /* Daftar dari CAP tetap tersedia tanpa indeks lokal. */ })

  function coverage(a) {
    const match = a.text.match(/khususnya di\s+([^\r\n]+?)\.\s*(?:\r?\n|$)/i)
    if (!match) return ''
    const names = match[1].split(',').map(s => s.trim()).filter(Boolean)
    const index = regions.get(norm(a.area.replace(/^Kep\.\s+/i,'Kepulauan ')))
    const groups = new Map(), other = []
    for (const name of names) {
      const district = index?.get(norm(name))
      if (!district) other.push(name)
      else {
        const {parent} = district
        if (!groups.has(parent)) groups.set(parent,[])
        groups.get(parent).push(district.name)
      }
    }
    const sorted = [...groups].sort(([a],[b]) => a.localeCompare(b,'id'))
    if (other.length) sorted.push([groups.size ? 'Kabupaten/kota belum teridentifikasi' : 'Wilayah dalam rilis BMKG',other])
    return '<div class="warn-coverage"><h4>Wilayah yang disebut BMKG</h4>' +
      (groups.size ? '<small>Pengelompokan berdasarkan nama kecamatan di data wilayah 2025.</small>' : '') +
      '<dl>' + sorted.map(([parent,items]) => '<dt>' + esc(parent) + '</dt><dd>' +
        items.map(name => '<span>' + esc(name) + '</span>').join('') + '</dd>').join('') +
      '</dl></div>'
  }

  function remaining(t) {
    const delta = t - Date.now()
    if (delta <= 0) return 'Berakhir'
    if (delta < minute) return 'Kurang dari 1 menit'
    const n = Math.floor(delta / minute)
    return 'Sisa ' + (n >= 60 ? Math.floor(n/60) + ' jam ' : '') + (n%60 ? n%60 + ' menit' : '')
  }
  const countdown = a => '<span class="warn-left" data-until="' + a.until + '">' + remaining(a.until) + '</span>'
  function entry(a, active, hit) {
    const mapLink = active && a.rings.length ?
      '<button class="warn-map" data-area="' + esc(a.id) + '">Lihat di peta</button>' : ''
    const places = coverage(a)
    const officialText = '<p class="warn-original">' + esc(a.text || 'Lihat keterangan resmi BMKG.') + '</p>' +
      anchor(a.url, 'Sumber CAP BMKG')
    return '<article class="warn-row' + (hit ? ' warn-match' : '') + '">' +
      '<div><strong>' + esc(a.area) + '</strong>' +
      (hit ? '<em>Titik pilihan</em>' : '') + '</div><div class="warn-event">' + esc(a.event) + '</div>' +
      '<div class="warn-hours"><span>Mulai <b>' + fmt(a.from,a.tz) + '</b></span><span>Berakhir <b>' +
      fmt(a.until,a.tz) + '</b></span>' + (active ? countdown(a) : '') + '</div>' +
      (a.incomplete ? '<div class="warn-missing">Batas wilayah tidak lengkap.</div>' : '') +
      '<div class="warn-actions">' + mapLink + '<details data-key="' + esc(a.id) + '"><summary>Rincian BMKG</summary>' +
      (a.instruction ? '<p>' + esc(a.instruction) + '</p>' : '') +
      (places ? '<details class="warn-source" data-key="src:' + esc(a.id) +
        '"><summary>Teks resmi selengkapnya</summary>' + officialText + '</details>' + places : officialText) +
      '</details></div></article>'
  }

  function render() {
    const {stale,current,upcoming,hits,incomplete,oldFeed} = snapshot()
    const loading = !checkedAt && busy
    const count = loading ? '…' : stale || (incomplete && !current.length) ? '?' :
      current.length + (missing.length ? '+' : '')
    const status = selected.empty ? 'Pilih lokasi untuk memeriksa peringatan setempat' : loading ? 'Memuat data BMKG' : stale ? 'Status belum tersedia' :
      hits.length ? hits.length + ' peringatan aktif mencakup titik ini' :
      incomplete ? 'Cakupan titik belum dapat dipastikan' :
      worldMode() && !zoneAt(selected.lat,selected.lon) ? 'BMKG hanya mencakup Indonesia, bukan peringatan setempat di luar negeri' :
      'Titik ini tidak tercakup dalam poligon aktif yang dimuat'
    button.dataset.state = hits.length ? 'hit' : stale || incomplete ? 'unknown' : current.length ? 'active' : 'empty'
    button.querySelector('b').textContent = hits.length || count
    button.querySelector('span').textContent = hits.length ? 'Peringatan di sini' : 'Peringatan'
    button.title = 'Peringatan dini BMKG · ' + status + (stale ? '' : ' · Nasional ' + count)
    button.setAttribute('aria-label',button.title)
    const panel = $('warn-panel')
    if (!panel) return
    const scroll = panel.scrollTop
    const opened = new Set([...panel.querySelectorAll('details[open]')].map(d => d.dataset.key))
    const localZone = timeOffset()
    const loc = '<div class="warn-place' + (hits.length ? ' warn-hit' : '') + '">' +
      '<strong>' + esc(selected.name) + '</strong><div>' + esc(status) + '</div></div>'
    const issue = stale ? (loading ? '' : '<p class="warn-missing">Peringatan terkini belum dapat diperiksa. Buka laman resmi BMKG atau coba lagi.</p>') :
      (oldFeed ? '<p class="warn-missing">Daftar BMKG terakhir diperbarui lebih dari 30 menit lalu. Periksa rilis terbaru di BMKG.</p>' : '') +
      (missing.length || current.some(a => a.incomplete) ?
        '<p class="warn-missing">Sebagian rincian wilayah belum lengkap. Periksa juga laman resmi BMKG.</p>' : '')
    const blocks = [...hits,...current.filter(a => !hits.includes(a))]
    const search = panel.querySelector('#warn-search')?.value || ''
    const focused = document.activeElement?.id === 'warn-search'
    const list = stale ? '' :
      (blocks.length || upcoming.length ? '<input id="warn-search" type="search" placeholder="Cari provinsi, kabupaten, kota, atau kecamatan" aria-label="Cari peringatan berdasarkan wilayah">' : '') +
      '<h3>Aktif di Indonesia <span>' + count + '</span></h3>' +
      (blocks.length ? blocks.map(a => entry(a,true,hits.includes(a))).join('') :
        '<p>' + (incomplete ? 'Belum ada rincian yang dapat dipastikan aktif.' :
          'Tidak ada peringatan aktif dalam data yang dimuat.') + '</p>') +
      (upcoming.length ? '<h3>Akan berlaku</h3>' + upcoming.map(a => entry(a,false,false)).join('') : '') +
      (missing.length ? '<h3>Rincian belum terverifikasi</h3><ul>' +
        missing.map(t => '<li>' + esc(t) + '</li>').join('') + '</ul>' : '')
    const canRefresh = Date.now() >= Math.max(retryAfter,started + 65000)
    panel.innerHTML = '<div class="warn-meta"><div>' + anchor(official,'BMKG Nowcasting') +
      (checkedAt ? '<br>' + (stale ? 'Terakhir berhasil ' : 'Diperiksa ') + fmt(checkedAt,localZone) : '') +
      (generated && !stale ? '<br>Pembaruan BMKG ' + fmt(generated,localZone) : '') +
      '</div><button class="action" id="warn-refresh" title="Pembaruan manual tersedia setiap 65 detik" ' + (busy || !canRefresh ? 'disabled' : '') + '>' +
      (busy ? 'Memuat…' : 'Perbarui') + '</button></div>' +
      '<p class="warn-note">Mengikuti waktu sekarang. Penggeser prakiraan tidak mengubah daftar ini.</p>' +
      loc + issue + list
    for (const d of panel.querySelectorAll('details')) d.open = opened.has(d.dataset.key)
    const input = $('warn-search')
    if (input) {
      const result = document.createElement('div')
      result.className = 'warn-filter'
      result.setAttribute('role','status')
      input.after(result)
      input.value = search
      input.oninput = () => {
        const q = input.value.trim().toLocaleLowerCase('id-ID')
        let count = 0
        for (const card of panel.querySelectorAll('article')) {
          const text = card.querySelector('strong').textContent + ' ' + card.querySelector('details').textContent
          card.hidden = !text.toLocaleLowerCase('id-ID').includes(q)
          if (!card.hidden) count++
        }
        result.textContent = !q ? '' : count ? count + ' peringatan cocok. Buka rincian untuk memeriksa wilayah.' :
          'Nama tersebut tidak ditemukan dalam rincian yang dimuat.'
      }
      input.oninput()
      if (focused) input.focus({preventScroll:true})
    }
    panel.scrollTop = scroll
  }
  function sync() {
    clearTimeout(timer)
    const now = Date.now()
    const {current} = activeData()
    if (overlay) {
      overlay = current.find(a => a.id === overlay.id) || null
      tag.hidden = !overlay
    }
    if (!tip.hidden) showPoint()
    terrain()
    render()
    const changes = [started+65000, retryAfter, checkedAt+10*minute+1, generated+30*minute+1,
      ...records.flatMap(a => [a.from,a.until])].filter(t => t>now)
    if (changes.length) timer = setTimeout(sync,Math.min(...changes)-now+50)
  }
  function hideArea() {
    dismiss()
    overlay = null
    tag.hidden = true
  }
  function focusArea(a) {
    $('modal').close()
    go(nearest(Date.now()),true)
    const {west,east,north,south} = shape(a)
    lon=(west+east)/2
    lat=inv((north+south)/2)
    z=clamp(Math.min(w*0.73/(east-west),h*0.55/(north-south))/(k/z),1,45)
    $('message').hidden = true
    overlay = a
    tag.textContent = 'BMKG kini · ' + a.area + ' ×'
    tag.hidden = false
    paint()
    tag.focus({preventScroll:true})
  }
  const tip = $('warn-tip')
  let tipRecords = []
  function dismiss() {
    tip.hidden = true
    tipRecords = []
  }
  function atPoint(p) {
    return following && (enabled || overlay) && activeData().current.find(a =>
      (enabled || a === overlay) && inArea(a,p))
  }
  function showPoint(record) {
    if (!following) return dismiss()
    // Pilihan titik biasanya menghapus sorotan satu rilis dari "Lihat di peta".
    if (!enabled && record && !overlay) {
      overlay = record
      tag.textContent = 'BMKG kini · ' + record.area + ' ×'
      tag.hidden = false
      terrain()
    }
    tipRecords = snapshot().hits.filter(a => enabled || a === overlay)
    if (!tipRecords.length) return dismiss()
    const a = tipRecords[0]
    if (tip.hidden) tip.scrollTop = 0
    const label = tipRecords.length === 1 ? 'Peringatan BMKG' : tipRecords.length + ' peringatan BMKG'
    $('warn-tip-body').innerHTML = '<span>' + label + ' · Titik ini</span>' +
      '<strong>' + esc(a.area) + '</strong><div>' + esc(a.event) + '</div>' +
      '<small>' + fmt(a.from,a.tz) + ' – ' + fmt(a.until,a.tz) + '</small>' +
      countdown(a) + (tipRecords.length > 1 ? ' · +' + (tipRecords.length-1) + ' lainnya' : '')
    tip.hidden = false
    placeTip()
  }
  function placeTip() {
    if (tip.hidden) return
    const x = xpos(selected.lon), y = ypos(selected.lat)
    if (!following || x < 0 || x > w || y < 0 || y > h) return dismiss()
    const width = tip.offsetWidth, height = tip.offsetHeight
    // Simpan kartu di sisi titik yang paling lapang. Di ponsel gunakan atas/bawah.
    const right = x + 18 + width < w - 52
    const side = right || x > width + 28
    const left = side ? (right ? x+18 : x-width-18) : x-width/2
    const canFitBelow = y+height+24 <= h
    const preferBelow = y-height-16 < (w <= 650 ? 108 : 12)
    const top = side ? y-height/2 : preferBelow && (canFitBelow || y < 106+height/2) ? y+16 : y-height-16
    tip.style.left = clamp(left,8,w-width-(w <= 650 ? 54 : 8)) + 'px'
    tip.style.top = clamp(top,w <= 650 ? Math.min(106,h-height-8) : 8,h-height-8) + 'px'
  }
  $('warn-dismiss').onclick = dismiss
  $('warn-more').onclick = () => {
    const id = tipRecords[0]?.id
    dismiss()
    openWarnings(id)
  }
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !$('modal').open && !tip.hidden) dismiss()
  })
  setInterval(() => {
    if (document.hidden) return
    for (const el of document.querySelectorAll('.warn-left')) {
      const text = remaining(Number(el.dataset.until))
      if (text !== el.textContent) el.textContent = text
    }
  }, 10000)

  let worker
  function dissolve(batch) {
    worker?.terminate()
    if (!window.Worker || !batch.some(a => a.rings.length > 1)) return
    try {
      const job = worker = new Worker('cuaca/gabung-bmkg.js?v=1')
      const stop = () => job.terminate()
      job.onerror = stop
      job.onmessage = ({data}) => {
        stop()
        if (batch !== records) return
        data.forEach((rings,i) => {
          if (rings?.length) {dissolved.set(batch[i],rings);shapes.delete(batch[i]);globalShapes.delete(batch[i])}
        })
        terrain()
      }
      job.postMessage(batch.map(a => a.rings))
    } catch {
      worker?.terminate() // Jika Worker diblokir, gunakan batas asli.
    }
  }
  function pathFor(rings) {
    const path = new Path2D()
    for (const ring of rings) {
      ring.forEach(([x,y],i) => i ? path.lineTo(x,merc(y)) : path.moveTo(x,merc(y)))
      path.closePath()
    }
    return path
  }

  // Hitung proyeksi satu kali per rilis. Zoom dan pan memakai transformasi yang sama dengan peta.
  function shape(a) {
    const store=worldMode()?globalShapes:shapes
    if (store.has(a)) return store.get(a)
    let west=180, east=-180, south=Infinity, north=-Infinity
    for (const ring of a.rings) {
      for (const [x,lat] of ring) {
        const y = merc(lat)
        west = Math.min(west,x); east = Math.max(east,x)
        south = Math.min(south,y); north = Math.max(north,y)
      }
    }
    const path = pathFor(a.rings)
    const result = {path,outline:dissolved.has(a)?pathFor(dissolved.get(a)):path,west,east,south,north}
    store.set(a,result)
    return result
  }

  function layerStatus(count, incomplete, stale) {
    toggle.dataset.feed = !checkedAt && busy ? 'loading' : stale ? 'unavailable' : incomplete ? 'partial' : 'ok'
    const visible = enabled && following
    const paused = enabled && !following
    const state = !checkedAt && busy ? 'Memuat data BMKG' : stale ? 'Data BMKG belum tersedia' :
      incomplete ? 'Data BMKG belum lengkap' : count ? count + ' peringatan aktif dipetakan' :
        'Tidak ada peringatan aktif dalam data BMKG yang dimuat'
    const status = !enabled ? 'Layer nasional mati' : paused ?
      'Layer dijeda. Tekan untuk kembali ke Kini' : state
    const badge = !visible ? '' : !checkedAt && busy ? '…' :
      stale || (incomplete && !count) ? '?' : count + (incomplete ? '+' : '')
    if (hint.textContent === status && toggle.querySelector('b').textContent === badge) return
    toggle.setAttribute('aria-checked', String(visible))
    toggle.querySelector('span').textContent = paused ? 'BMKG dijeda' : 'BMKG kini'
    toggle.querySelector('b').textContent = badge
    hint.textContent = status
    toggle.title = status + (paused ? '' : visible ? '. Matikan layer nasional' : '. Tampilkan semua area BMKG saat ini')
  }

  function draw(c) {
    const {current,stale,incomplete} = activeData()
    const areas = current.filter(a => a.rings.length)
    layerStatus(areas.length, incomplete, stale)
    if (overlay && (!following || !areas.includes(overlay))) hideArea()
    placeTip()
    if (!following || (!enabled && !overlay) || !areas.length) return
    c.save()
    c.translate(xpos(0),ypos(0))
    c.scale(k,-k)
    c.lineJoin='round'
    const left=toLon(-4), right=toLon(w+4), top=merc(lat)+(h/2+4)/k, bottom=merc(lat)-(h/2+4)/k
    const visible = (enabled ? areas : [overlay]).filter(a => {
      const s = shape(a)
      return s.east >= left && s.west <= right && s.north >= bottom && s.south <= top
    })
    // Garis terang dan gelap membedakan batas peringatan dari warna parameter.
    for (const a of visible) {
      const {path,outline} = shape(a)
      c.fillStyle = a === overlay ? 'rgba(244,52,26,.47)' : 'rgba(240,36,30,.32)'
      c.fill(outline)
      // Batas antarpoligon hanya sebagai konteks saat melihat detail lokal.
      if (k >= 125 && path !== outline) {
        c.lineWidth = 0.85/k
        c.strokeStyle = 'rgba(255,246,231,.65)'
        c.stroke(path)
      }
    }
    for (const outer of [true,false]) {
      for (const a of visible) {
        const focus = a === overlay
        c.lineWidth = (outer ? focus ? 3.8 : 2.7 : focus ? 2.3 : 1.45) / k
        c.strokeStyle = outer ? '#fff7eb' : focus ? '#9e1708' : '#d62616'
        c.stroke(shape(a).outline)
      }
    }
    c.restore()
  }
  toggle.onclick = () => {
    enabled = !enabled || !following
    try { localStorage.setItem(pref, enabled ? 'on' : 'off') } catch { /* mode privat */ }
    hideArea()
    if (enabled && !following) go(nearest(Date.now()),true)
    else terrain()
  }
  tag.onclick = () => { hideArea(); terrain() }
  $('modal').addEventListener('close', () => {
    if (!$('modal').open) $('warn-panel')?.remove()
  })
  button.onclick = () => openWarnings()
  function openWarnings(id) {
    dismiss()
    openDialog(() => {
      $('dialog-body').innerHTML = '<h2>Peringatan dini cuaca</h2><section id="warn-panel"></section>'
      $('warn-panel').onclick = e => {
        if (e.target.id === 'warn-refresh') refresh()
        if (e.target.dataset.area) {
          const a = snapshot().current.find(a => a.id === e.target.dataset.area)
          if (a) focusArea(a)
          else sync()
        }
      }
      sync()
    })
    const panel = $('warn-panel')
    panel.scrollTop = 0
    if (!id) return
    const detail = [...panel.querySelectorAll('.warn-actions > details')].find(el => el.dataset.key === id)
    if (detail) {
      detail.open = true
      detail.querySelector('summary').focus({preventScroll:true})
      detail.closest('article').scrollIntoView({block:'start'})
    }
  }
  function poll() {
    if (!document.hidden && Date.now() - started >= 5 * minute) refresh()
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { sync(); poll() } })
  setInterval(poll,15000)
  poll()
  return {draw, atPoint, showPoint, clearFocus:hideArea, locationChanged() { hideArea(); render() }}
})()
