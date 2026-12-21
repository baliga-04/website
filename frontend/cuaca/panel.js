// Angka hujan selalu untuk interval yang berakhir pada jam kolom.
// Arah meteorologis menyebut asal angin, panah mengikuti gerak udara.
const panelWind = v => Number.isFinite(v) ? window.mapPrefs?.wind(v) ?? num(v) : '–'
const panelWindUnit = () => window.mapPrefs?.windUnit() ?? 'km/jam'
function windFrom(row) {
  const d = row?.[4]
  return row?.[3] > 0 && Number.isFinite(d) ? dirText(d) : ''
}
function windArrow(row) {
  return windFrom(row)
    ? '<svg aria-hidden="true" viewBox="0 0 16 16" style="transform:rotate(' + row[4] +
      'deg)"><path d="M8 1v13m-5-5 5 5 5-5" stroke="currentColor" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>'
    : ''
}
function rainPeriod(t, hours = interval()) {
  const start = t - hours * H
  return (mid(start) === mid(t) ? clock(start) : day(start) + ' ' + clock(start)) +
    '–' + clock(t) + ' ' + zone()
}
function rateText(mm) {
  // Bandingkan total agar 0,3 mm / 3 jam tepat di ambang 0,1 mm/jam.
  if (mm > 0 && mm < interval() / 10) return '<0,1'
  return num(mm / interval())
}
function rainNote(row, t) {
  const mm = row?.[1]
  if (!Number.isFinite(mm)) return 'Akumulasi belum tersedia'
  const snow = [71,73,75,77,85,86].includes(row[5])
  const label = snow ? 'Presipitasi' : rainClass(mm)
  return label + ' · ' + amountText(mm) + ' mm selama ' + rainPeriod(t) +
    ' · Rerata ' + rateText(mm) + ' mm/jam'
}
function forecastGlyph(row, t) {
  return glyph(weatherCode(row), shift(t).getUTCHours(), esc(describe(row)))
}
function table() {
  const perDay = 24 / interval(), el = $('table'), keys = $('keys')
  el.style.setProperty('--periods', perDay)
  el.setAttribute('aria-label', 'Prakiraan tiap ' + interval() + ' jam. Geser untuk melihat waktu lain.')
  const maxRain = Math.max(1, ...rows.map(v => Number.isFinite(v?.[1]) ? v[1] : 0))
  const labels = [
    ['Jam', zone()], ['Cuaca', '', 'symbol'], ['Suhu', '°C'], ['Hujan', 'mm/' + interval() + ' jam'],
    ['Angin', panelWindUnit()], ['RH', '%'], ['Awan', '%'], ['Tekanan', 'hPa'], ['Radiasi', 'W/m²'],
    ['CAPE', 'J/kg'], ['|CIN|', 'J/kg']
  ]
  const fields = [6,7,8,9,10].filter(j => rows.some(v => Number.isFinite(v?.[j])))
  keys.innerHTML = labels.map(([name, unit, cls = ''], i) =>
    i >= 6 && !fields.includes(i) ? '' :
      '<div class="' + (i >= 6 ? 'supplementary' : cls) + '">' + name + '<span>' + unit + '</span></div>'
  ).join('')
  let out = '', ticks = ''
  for (let i = 0; i < times.length; i++) {
    const at = times[i], v = rows[i]
    if (!(i % perDay)) {
      const today = mid(at) === mid(Date.now())
      ticks += '<span' + (today ? ' aria-current="date"' : '') + ' title="' + day(at) + '">' +
        (today ? 'Hari ini' : day(at).split(',')[0] + ' ' + shift(at).getUTCDate()) + '</span>'
      out += '<div class="day"><div class="date"><span>' + day(at) +
        (today ? ' · Hari ini' : '') + '</span></div><div class="slots">'
    }
    const [temp, rain, humidity, speed, direction] = v || []
    const state = describe(v), note = rainNote(v, at), from = windFrom(v)
    const windText = panelWind(speed) + ' ' + panelWindUnit() + (from ? ' dari ' + from + ' (' + num(direction) + '°)' : '')
    const label = [stamp(at), state, 'Suhu ' + num(temp) + ' °C', note, 'Angin ' + windText,
      'RH ' + num(humidity) + '%', ...(worldMode() && v ? ['Grid ' + resolutionText(v.resolution)] : []),
      ...fields.map(j => labels[j][0] + ' ' + num(v?.[j]) + ' ' + labels[j][1])]
    const bar = Number.isFinite(rain) ? 100 * rain / maxRain : 0
    out += '<button class="slot" data-t="' + i + '" tabindex="-1" aria-pressed="false" aria-label="' + esc(label.join(', ')) + '">' +
      '<div class="clock">' + clock(at) + '</div><div class="symbol" title="' + esc(state) + '">' +
      forecastGlyph(v, at) + '</div><div class="degree">' + num(temp) + '</div>' +
      '<div class="rain" title="' + esc(note) + '" style="--bar:' + bar + '%">' + esc(amountText(rain)) + '</div>' +
      '<div class="forecast-wind" title="' + esc(windText) + '">' + windArrow(v) + panelWind(speed) + '</div>' +
      '<div>' + num(humidity) + '</div>' +
      fields.map(j => '<div class="supplementary">' + num(v?.[j]) + '</div>').join('') + '</button>'
    if (i % perDay === perDay - 1) out += '</div></div>'
  }
  const focused = document.activeElement?.closest('.slot')?.dataset.t
  el.innerHTML = out
  el.prepend(keys)
  if (focused != null) el.querySelector('[data-t="' + focused + '"]')?.focus({preventScroll:true})
  $('ticks').innerHTML = ticks
  $('time').max = times.length - 1
  markCurrentTime()
}
function reveal() {
  const el = $('table'), a = el.querySelector('.slot[aria-pressed=true]')
  if (!a || !el.clientWidth) return
  const left = $('keys').getBoundingClientRect().right
  const box = a.getBoundingClientRect(), width = el.clientWidth - $('keys').offsetWidth
  if (box.left >= left - 1 && box.right <= left + width + 1) return
  const group = a.closest('.day').getBoundingClientRect()
  const lead = Math.floor(width / box.width / 3) * box.width
  const delta = group.width <= width ? group.left - left : box.left - left - lead
  const smooth = !playing && !$('time').matches(':active') && !matchMedia('(prefers-reduced-motion: reduce)').matches
  el.scrollBy({left:delta, behavior:smooth ? 'smooth' : 'instant'})
}
function updateSummary(v, t) {
  const root = $('summary')
  if (selected.empty) {
    if (!$('use-device')) {
      root.innerHTML = '<div><h2>Pilih lokasi</h2><p>Ketuk peta atau cari wilayah untuk melihat prakiraan.</p></div>' +
        '<nav id="quick-cities" aria-label="Pilih kota"></nav>' +
        '<button class="action" id="use-device">' + icon('center') + 'Lokasi saya</button>'
      $('use-device').onclick = () => $('center').click()
    }
    window.explore?.cityShortcuts()
    return
  }
  const [temp, rain, humidity, speed] = v || []
  const place = selected.path || ''
  const region = [selected.city, selected.province].filter(x => x && !place.includes(x) && x !== selected.name)
  const path = [...new Set([...region, place].filter(Boolean))].join(' · ')
  const manual = !worldMode() && selected.manual, uncertain = !worldMode() && selected.uncertain
  const z = zone() + (uncertain ? ' ?' : manual ? ' •' : '')
  const updated = preferPoint ? point?.at : grid ? (worldMode() ? grid.meta.built : indexData?.built) * 1000 : null
  const text = Number.isFinite(updated) ? (preferPoint ? 'Diambil ' : 'Diperbarui ') +
    (mid(updated) === mid(Date.now()) ? '' : shift(updated).getUTCDate() + '/' + (shift(updated).getUTCMonth()+1) + ' ') +
    clock(updated) + ' ' + zone() : 'Pembaruan belum tersedia'
  const from = windFrom(v), state = describe(v)
  const focused = root.contains(document.activeElement) ? document.activeElement.id : null
  root.innerHTML =
    '<div class="forecast-location"><div><h2>' + esc(selected.name) +
      '<button id="copy-coords" aria-label="Salin koordinat" title="Salin lintang, bujur · ' +
      selected.lat.toFixed(5)+', '+selected.lon.toFixed(5)+'"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="8" y="8" width="12" height="13" rx="2"/><path d="M15 5V3H4v13h2"/></svg></button></h2><p>' + esc(path) + '</p></div>' +
      '<div class="source-tools"><button id="source" title="Pilih sumber angka" aria-label="Pilih sumber angka, ' +
      esc(sourceName()) + '">' + esc(sourceName()) + ' ▾</button>' +
      (selected.custom && !worldMode() ? '<button id="changeZone" aria-label="Atur zona waktu">' + z + ' ▾</button>' : '') +
      '</div></div>' +
    '<div class="forecast-state"><div class="temp">' + (weatherCode(v) == null ? '' : forecastGlyph(v, t)) +
      (Number.isFinite(temp) ? num(temp) + '°C' : '–') +
      '</div><strong>' + esc(state) + '</strong></div>' +
    '<div class="forecast-measures">' +
      '<span title="' + esc(rainNote(v,t)) + '">' + icon('rain') + esc(amountText(rain)) + ' mm/' + interval() + ' jam</span>' +
      '<span title="Kelembapan relatif">' + icon('rh') + num(humidity) + '%</span>' +
      '<span title="Arah asal angin">' + icon('wind') + panelWind(speed) + ' ' + panelWindUnit() +
      (from ? ' dari ' + from : '') + '</span></div>' +
    '<small>' + MODELS[model] + ' · ' + text + '</small>' +
    '<div class="supplementary forecast-note">' +
      (Number.isFinite(rain) ? 'Akumulasi ' + clock(t - interval() * H) + '–' + clock(t) + ' ' + zone() +
        ' · Rerata ' + esc(rateText(rain)) + ' mm/jam' : 'Akumulasi belum tersedia') +
    '</div>'
  $('source').onclick = () => openDialog(sourcePanel)
  if ($('changeZone')) $('changeZone').onclick = () => openDialog(zonePanel)
  if (focused) $(focused)?.focus({preventScroll:true})
}
function markCurrentTime() {
  if (!times.length) return
  const now = Date.now()
  const percent = 100 * (now - times[0]) / (times.at(-1) - times[0])
  $('time-now').hidden = percent < 0 || percent > 100
  $('time-now').style.left = percent + '%'
  $('time-now').title = 'Kini · ' + stamp(now)
}
function setForecastSpeed(value) {
  const speed = [0.5,1,2].includes(Number(value)) ? Number(value) : 1
  $('dock').dataset.speed = speed
  $('play-speed').textContent = num(speed) + '×'
  $('play-speed').title = 'Kecepatan animasi ' + num(speed) + '×. Ketuk untuk mengubah.'
  $('play-speed').setAttribute('aria-label', $('play-speed').title)
  if (playing) play(true)
  $('dock').dispatchEvent(new Event('forecastchange'))
}
let dockMotion
function endDockMotion() {
  if (!dockMotion) return
  dockMotion.cancel()
  dockMotion = null
  $('dock').classList.toggle('mini', $('dock').dataset.mode === 'mini')
  $('dock').classList.remove('resizing')
  $('detail').inert = false
}
function setForecastMode(value, previousHeight) {
  const mode = ['mini','compact','full'].includes(value) ? value : 'compact'
  const dock = $('dock'), closed = mode === 'mini', full = mode === 'full'
  endDockMotion()
  dock.dataset.mode = mode
  dock.classList.toggle('mini', closed)
  $('collapse').setAttribute('aria-expanded', !closed)
  $('collapse').title = closed ? 'Tampilkan prakiraan' : 'Tutup panel prakiraan'
  $('forecast-size').title = full ? 'Ringkas prakiraan' : 'Perbesar prakiraan'
  $('forecast-size').innerHTML = icon(full ? 'minus' : 'plus')
  $('forecast-grip').title = 'Geser untuk mengatur tinggi panel prakiraan'
  for (const id of ['collapse','forecast-size','forecast-grip']) {
    $(id).setAttribute('aria-label', $(id).title)
    $(id).setAttribute('aria-controls','detail')
  }
  if (previousHeight != null && !lessMotion.matches && !document.hidden && dock.animate) {
    const height = dock.getBoundingClientRect().height
    if (Math.abs(previousHeight - height) > 1) {
      // Isi panel lama tetap terlihat di balik tepi yang bergerak saat ditutup.
      if (closed) {
        dock.classList.remove('mini')
        $('detail').inert = true
      }
      dock.classList.add('resizing')
      dockMotion = dock.animate([{height:previousHeight+'px'}, {height:height+'px'}],
        {duration:230,easing:'cubic-bezier(.22,.75,.25,1)'})
      dockMotion.onfinish = endDockMotion
    }
  }
  if (!closed) requestAnimationFrame(reveal)
  dock.dispatchEvent(new Event('forecastchange'))
}
function setupForecast() {
  const dock = $('dock'), slider = $('time')
  $('play').insertAdjacentHTML('afterend', '<button id="play-speed"></button>')
  $('collapse').insertAdjacentHTML('beforebegin', '<button id="forecast-size"></button>')
  dock.insertAdjacentHTML('afterbegin', '<button id="forecast-grip"></button>')
  slider.insertAdjacentHTML('afterend',
    '<div class="time-rail" aria-hidden="true"><i id="time-now"></i></div><span id="time-tip" hidden></span>')
  setForecastSpeed(1)
  setForecastMode('compact')
  $('play-speed').onclick = () => setForecastSpeed(({1:2,2:0.5,0.5:1})[dock.dataset.speed])
  $('forecast-size').onclick = () => setForecastMode(dock.dataset.mode === 'full' ? 'compact' : 'full',dock.getBoundingClientRect().height)
  $('collapse').onclick = () => setForecastMode(dock.dataset.mode === 'mini' ? 'compact' : 'mini',dock.getBoundingClientRect().height)
  lessMotion.addEventListener('change', endDockMotion)
  document.addEventListener('visibilitychange', endDockMotion)
  window.addEventListener('resize', endDockMotion)
  slider.onpointerdown = () => { $('time-tip').hidden = false }
  slider.onpointerup = slider.onpointercancel = slider.onblur = () => { $('time-tip').hidden = true }
  // Selama drag hanya panel yang mengikuti jari. Peta menyesuaikan sekali saat dilepas.
  const grip = $('forecast-grip')
  let start, moved = false
  grip.onpointerdown = e => {
    if (!e.isPrimary || e.button !== 0) return
    endDockMotion()
    start = {y:e.clientY, height:$('detail').offsetHeight, total:dock.offsetHeight}
    moved = false
    grip.setPointerCapture(e.pointerId)
  }
  grip.onpointermove = e => {
    if (!start || !grip.hasPointerCapture(e.pointerId)) return
    const dy = start.y - e.clientY
    if (!moved && Math.abs(dy) < 5) return
    moved = true
    dock.style.height = start.total + 'px'
    dock.style.setProperty('--drag-height', clamp(start.height + dy, 0, innerHeight * 0.55) + 'px')
    dock.classList.add('dragging')
  }
  grip.onlostpointercapture = grip.onpointercancel = grip.onpointerup = e => {
    if (!start) return
    const dy = start.y - e.clientY
    const draggedHeight = dock.getBoundingClientRect().bottom - grip.getBoundingClientRect().top
    start = null
    dock.classList.remove('dragging')
    dock.style.removeProperty('--drag-height')
    dock.style.removeProperty('height')
    if (!moved || e.type !== 'pointerup' || Math.abs(dy) < 22) return
    const modes = selected.empty ? ['mini','compact'] : ['mini','compact','full']
    const next = modes.indexOf(dock.dataset.mode) + Math.sign(dy) * (Math.abs(dy) > 175 ? 2 : 1)
    setForecastMode(modes[clamp(next, 0, modes.length - 1)],draggedHeight)
  }
  grip.onclick = e => {
    if (e.detail && moved) return
    if (dock.classList.contains('mini') || selected.empty) $('collapse').click()
    else $('forecast-size').click()
  }
}
let preferPoint = false
function refreshRows() {
  rows = selected.empty ? times.map(()=>null) : times.map(selectedRow)
  $('dock').classList.toggle('no-location',!!selected.empty)
  $('extra').disabled=!!selected.empty
  table()
  show(step)
  const active = $('modal').open && $('tabs')?.querySelector('[aria-pressed=true]')?.dataset.tab
  if (active === 'graph' || active === 'compare') details(active)
}
function gridCycle(meta, t) {
  if (!meta || !Number.isFinite(t)) return null
  const frame = (t / 1000 - meta.first) / (3600 * meta.step)
  if (!Number.isInteger(frame) || frame < 0 || frame >= meta.count) return null
  return worldMode() && !meta.codec
    ? meta.days?.[Math.floor(frame / 8)]?.cycles?.[frame % 8]
    : meta.cycles?.[frame]
}
const cycleLabel = seconds => new Date(seconds * 1000).toISOString().slice(5, 13)
  .replace(/(\d+)-(\d+)T(\d+)/, '$2/$1 $3Z')
function readingGuide() {
  const t = times[step]
  const run = gridCycle(grid?.meta, t)
  const selectedGrid = Number.isFinite(run)
    ? '<p><b>Grid ' + MODELS[model] + ' · Siklus ' + cycleLabel(run) + ' (UTC)</b><br>' +
      'Berlaku ' + stamp(t) + '. Hujan dihitung sejak ' + stamp(t - interval() * H) + '.</p>'
    : ''
  return selectedGrid + '<p>Untuk membandingkan dengan Windy, samakan koordinat, model, waktu rujukan (Z), jam prakiraan, satuan dan durasi hujan. ' +
    'Resolusi grid dan cara menghitung nilai di antara titik grid dapat berbeda. Tabel Bandingkan memakai total 6 jam.</p>' +
    (preferPoint ? '<p>API titik tidak mencantumkan siklus. Waktu pengambilan API menunjukkan kapan data diunduh.</p>' : '')
}
function show(s) {
  step = s
  const t = times[step]
  updateSummary(rows[step], t)
  const now = Date.now()
  const state =
    following ? 'Waktu terdekat' : t < now ? 'Riwayat model' : 'Prakiraan'
  $('map-time').textContent = stamp(t) + (!worldMode() && selected.uncertain ? ' ?' : '')
  $('when').title = state + ' · ' + new Date(t).toISOString().slice(0,16).replace('T',' ') + ' UTC'
  $('now').setAttribute('aria-pressed',String(following))
  $('time').value = step
  $('time').setAttribute('aria-valuetext', stamp(t))
  const pc = (100 * step) / (times.length - 1)
  $('time-tip').textContent = stamp(t)
  $('time-tip').style.setProperty('--pos', pc + '%')
  $('time').style.setProperty('--pos', pc + '%')
  $('time').nextElementSibling.style.setProperty('--step-at',pc+'%')
  const previous = $('table').querySelector('.slot[aria-pressed=true]')
  const current = $('table').querySelector('[data-t="' + step + '"]')
  if (previous && current !== previous) {
    previous.setAttribute('aria-pressed','false')
    previous.tabIndex = -1
  }
  if (current) {
    current.setAttribute('aria-pressed','true')
    current.tabIndex = 0
  }
  reveal()
  if(worldMode())requestWorldDay(t)
  field()
  window.explore?.drawTrend()
  paint()
  const resolution=worldMode()?weatherResolutionLabel():regionalResolutionLabel()
  $('model').title=worldMode()?MODELS.world+' · grid otomatis: '+resolution:
    MODELS[model]+' · '+(lastMap?'grid '+resolution:'grid regional dimuat')
  const meta = grid?.meta
  const extended = meta && t >= meta.cycleEnd * 1000
  const stale = meta && now - meta.run * 1000 > 24 * H
  $('status').textContent =
    state +
    ' · ' +
    (lastMap
      ? (stale ? 'Siklus lama · ' : extended ? 'Lintas siklus · ' : '') + MODELS[model] + ' · ' + (worldMode()||multi||model==='gfs'?resolution+' · ':'') + interval() + ' jam'
      : worldMode() ? MODELS.world+' · global · grid belum tersedia' : 'Peta dasar saja')
  $('credits').textContent = worldMode() ? (lastMap ? MODELS.world+' via Open-Meteo · ' : '') + 'Natural Earth' : (lastMap ? MODELS[model] + ' via Open-Meteo · ' : '') + '© Mapzen'
  const frameRun = gridCycle(meta, t)
  const domain=meta?.domains?.[layers[layer][6]]||(layer===0?meta?.domains?.wind_u_component_10m:null)
  $('status').title = meta ? 'Siklus terbaru '+stamp(meta.run*1000)+(frameRun!=null?' · Siklus waktu terpilih '+stamp(frameRun*1000):'')+(domain?' · '+domain:'') : 'Grid belum tersedia'
}
function play(run) {
  if (playing) cancelAnimationFrame(playing)
  playing = null
  stopBlend()
  $('dock').style.removeProperty('--frame-duration')
  if (run) { following = false; $('now').setAttribute('aria-pressed','false'); window.cycloneLayer?.draw() }
  if (run) {
    const duration = 1550 / Number($('dock').dataset.speed)
    let due = performance.now() + duration
    const prime = () => {
      if (worldMode()) requestWorldDay(times[(step + 1) % times.length])
    }
    function tick(now) {
      if (now >= due && !cameraMove) {
        const next = (step + 1) % times.length
        if (worldMode() && grid?.key === 'world' && !worldOverviewAt(times[next])) {
          prime()
          if (now - due > 12000 || grid.overviewFailed.has(dayIndex(grid,times[next]))) {
            play(false)
            toast('Prakiraan berikutnya belum tersedia. Putar lagi untuk mencoba kembali.')
            return
          }
        } else {
          if (next === 0) $('dock').style.setProperty('--frame-duration','0ms')
          advanceForecast(next, duration * .82)
          due = now + duration
          prime()
        }
      }
      playing = requestAnimationFrame(tick)
    }
    prime()
    playing = requestAnimationFrame(tick)
  }
  $('play').innerHTML =
    '<svg width="19" height="19" viewBox="0 0 20 20"><path fill="currentColor" d="' +
    (run ? 'M4 3h4v14H4zM12 3h4v14h-4z' : 'M5 2l13 8-13 8Z') +
    '"/></svg>'
  $('play').title = run ? 'Jeda' : 'Putar waktu'
  $('play').setAttribute('aria-label', $('play').title)
}
function go(i, follow = false) {
  window.satellite?.close()
  following = follow
  play(false)
  show(i)
}
const rainHelp = () =>
  '<h3>Membaca curah hujan</h3>' +
  '<p>Setiap angka hujan adalah total presipitasi selama ' + interval() + ' jam hingga waktu kolom. ' +
  'Angka ini tidak menyatakan peluang hujan atau kondisi saat ini. Batang membandingkan total antarkolom. ' +
  'Panah angin menunjukkan arah gerak udara. Huruf di ringkasan menyebut asalnya.</p>' +
  '<p>Kategori memakai rerata per jam. Hujan singkat bisa lebih deras. ' +
  'Nol berarti tidak hujan, jejak berarti di atas nol dan di bawah 0,1 mm/jam. ' +
  'Hujan ringan mulai 0,1, sedang mulai 5, lebat mulai 10 dan sangat lebat di atas 20 mm/jam. ' +
  'Ambang mengacu pada <a href="https://stamet-kotim.bmkg.go.id/wp-content/uploads/2025/01/Buletin-Januari-2025.pdf#page=5" ' +
  'target="_blank" rel="noopener">Buletin BMKG Kotim</a>. Petir hanya tampil jika ada kode cuaca pendukung dari API.</p>'
function sourcePanel() {
  const body = $('dialog-body')
  if(worldMode()){
    body.innerHTML='<h2>'+MODELS.world+' global</h2><p>Open-Meteo · '+interval()+' jam · '+zone()+'. Pratinjau 1°, tile 0,25° saat diperbesar. '+(grid?.meta.fine?'GFS 0,13° tersedia di 60°–158° BT dan 45° LS–30° LU. Tekanan muka laut, CAPE dan CIN berasal dari grid 0,25°.':'Grid Indonesia mengikuti model.')+' Pilih ID untuk data desa.</p><button class="action" id="loadAllWorldDays">Muat semua hari</button>' + rainHelp()
    $('loadAllWorldDays').onclick=()=>{ $('modal').close();for(const t of utcDaySamples())requestWorldDay(t) }
    return
  }
  body.innerHTML = '<h2>Sumber angka prakiraan</h2><p>Ringkasan, tabel, meteogram dan perbandingan selalu memakai pilihan yang sama. Data yang hilang ditandai –.</p>' +
    '<div class="zone-actions"><button class="action" id="useGrid" aria-pressed="' + !preferPoint +
    '">Grid peta</button><button class="action" id="useApi" aria-pressed="' + preferPoint +
    '">API titik</button></div><p>Grid GFS regional memakai interpolasi bilinear pada grid 0,13°, IFS '+(multi?'0,10°':'0,25°')+', AIFS 0,25°. MSLP, CAPE dan CIN GFS tetap bersumber 0,25°. Panel Bandingkan mengunduh grid model lain saat dibuka.</p>' +
    '<p>API titik dan ERA5 mengirim koordinat ke Open-Meteo. Untuk Lokasi saya, koordinat dibulatkan menjadi dua desimal. API memilih sel untuk lokasi tersebut. IFS pada API memakai grid 0,25°. Warna peta, kursor dan label kota selalu memakai grid peta. Pin menandai sumbernya. BMKG dan ERA5 ditampilkan terpisah.</p>' + readingGuide() + rainHelp()
  function select(useApi) {
    preferPoint = useApi
    $('modal').close()
    loadPoint()
  }
  $('useGrid').onclick = () => select(false)
  $('useApi').onclick = () => select(true)
}
function info() {
  const meta = grid?.meta
  if(worldMode()){
    $('dialog-body').innerHTML='<h2>'+MODELS.world+' global</h2><p>Data model Open-Meteo · '+interval()+' jam · '+zone()+'. Riwayat berasal dari prakiraan terdahulu. Grid dunia 0,25° dengan pratinjau 1°. Kini memilih waktu model terdekat, yang bisa lebih awal atau lebih akhir dari jam perangkat. Data ini adalah estimasi model. Peta global mengikuti zona perangkat Indonesia atau UTC di luar Indonesia. BMKG hanya mencakup Indonesia.</p><p>Batas negara Natural Earth. '+(meta?'Siklus '+stamp(meta.run*1000):'Grid belum tersedia')+'</p>' + rainHelp() + '<button class="action" id="reload">Muat ulang data</button>'
    $('reload').onclick=()=>{$('modal').close();update()}
    return
  }
  const text = meta
    ? 'Siklus terbaru ' +
      stamp(meta.run * 1000) +
      '. Paket peta dibuat ' +
      stamp(indexData.built * 1000) +
      '.' +
      (meta.cycleEnd && meta.cycleEnd * 1000 <= times.at(-1)
        ? ' Mulai ' + stamp(meta.cycleEnd * 1000) +
          ', peta dapat memakai prakiraan dari siklus sebelumnya untuk model yang sama. Label Lintas siklus menandai rentang ini.'
        : '')
    : 'Grid belum tersedia. Periksa koneksi lalu coba muat ulang data.'
  $('dialog-body').innerHTML =
    '<h2>Peta Cuaca Indonesia</h2>' + readingGuide() + '<p>' +
    text +
    '</p>' + rainHelp() + '<p>Tombol bidik meminta lokasi perangkat satu kali. Pin biru menunjukkan posisi perkiraan. Tombol ID menampilkan Indonesia. Prakiraan BMKG membutuhkan pilihan desa atau kelurahan.</p><p>Rentang tiga hari terakhir, hari ini dan tiga hari berikutnya memakai zona lokasi terpilih. Riwayat berasal dari arsip keluaran model. Estimasi kini memakai jam model terdekat, bukan observasi langsung.</p><p>Setiap kolom menunjukkan waktu akhir interval. GFS dan IFS memakai langkah 3 jam, AIFS 6 jam. Hujan adalah jumlah selama interval sebelum jam yang dipilih. Suhu dan RH di 2 m, angin di 10 m. Garis bergerak mengikuti arah angin. Tutupan awan AIFS ditaksir dari tiga lapisan.</p><p>Warna dan angka kota diambil dari grid GFS 0,13° (MSLP, CAPE, CIN berasal dari 0,25°), IFS '+(multi?'0,10°':'0,25°')+', AIFS 0,25°. Radiasi GFS dirata-ratakan selama tiga jam. Kursor, pin dan angka kota memakai interpolasi bilinear. Tombol sumber di ringkasan mengatur semua panel model. Ikon mengikuti rerata hujan interval dan kondisi langit pada akhir interval. Ikon matahari dan bulan memakai perkiraan siang 06.00–18.00 menurut jam panel. Zona titik bebas mengikuti poligon provinsi. Tanda ? berarti zona sementara dan • berarti pilihan manual. Peta menampilkan besar hambatan |CIN|. Sel kosong pada CAPE atau radiasi dapat menandakan nilai negatif yang ditolak. Radiasi adalah fluks rata-rata dari sumber, bukan akumulasi energi. Memperbesar peta tidak menambah resolusi data.</p><p>NOAA GFS dan ECMWF IFS / AIFS melalui <a href="https://open-meteo.com/" rel="noopener" target="_blank">Open-Meteo</a> (CC BY 4.0, diolah), <a href="https://data.bmkg.go.id/prakiraan-cuaca/" target="_blank" rel="noopener">BMKG</a> untuk desa, Copernicus ERA5 untuk arsip. Relief <a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md" target="_blank" rel="noopener">Mapzen via AWS</a>. <a href="data/LISENSI-WILAYAH.txt">Lisensi wilayah</a>.</p><button class="action" id="reload">Muat ulang data</button>'
  const toggle = document.createElement('button')
  toggle.className = 'action'
  toggle.textContent = 'Sumber angka · ' + sourceName()
  toggle.onclick = sourcePanel
  $('reload').before(toggle)
  $('reload').onclick = () => {
    samples.clear()
    seriesCache.clear()
    $('modal').close()
    update()
  }
}
let detailRev = 0
const cell = (a) => '<tr>' + a.map((x) => '<td>' + esc(x) + '</td>').join('') + '</tr>'
function makeTable(headers, records) {
  return (
    '<div class="wrap"><table><thead><tr>' +
    headers.map((a) => '<th>' + esc(a) + '</th>').join('') +
    '</tr></thead><tbody>' +
    records.map(cell).join('') +
    '</tbody></table></div>'
  )
}
function chart() {
  const first = clamp(step - 4, 0, times.length - 12)
  let html =
    '<p><b>' + MODELS[model] + ' · ' + sourceName() + ' · ' + zone() + '</b><br>Pilih satu jam untuk berpindah ke peta. Grafik mencakup 12 langkah di sekitar waktu pilihan.' + (worldMode()?' Resolusi per waktu: grid Indonesia sesuai model jika tersedia, 0,25° jika tile siap, selain itu 1°.':'') + '</p><div class="graphs">'
  for (const [label, j, color] of [
    ['Suhu (°C)', 0, '#e69629'],
    ['Hujan (mm/' + interval() + ' jam)', 1, '#0879c9'],
    ['Angin (' + panelWindUnit() + ')', 3, '#0c9d9c'],
  ]) {
    const vals = rows.slice(first, first + 12).map((v) => v?.[j])
    const valid = vals.filter(Number.isFinite)
    if (!valid.length) {
      html += '<b>' + label + '</b><p>Data belum tersedia.</p>'
      continue
    }
    const low = j === 0 ? Math.floor(Math.min(...valid)) - 1 : 0,
      high = Math.max(low + 1, ...valid)
    html +=
      '<b>' +
      label +
      '</b><div class="bars">' +
      vals
        .map((v, i) => {
          const t = times[first + i]
          const height = Number.isFinite(v) ? Math.max(0, Math.round(((v - low) / (high - low)) * 53)) : 0
          return (
            '<button title="' +
            stamp(t) +
            '" data-jump="' +
            (first + i) +
            '" class="' +
            (first + i === step ? 'picked' : '') +
            '">' +
            (j === 1 ? esc(amountText(v)) : j === 3 ? panelWind(v) : num(v)) +
            '<i style="height:' +
            height +
            'px;background:' +
            color +
            '"></i><small>' +
            shift(t).getUTCDate() +
            '/' +
            (shift(t).getUTCMonth() + 1) +
            '<br>' +
            clock(t) +
            '</small></button>'
          )
        })
        .join('') +
      '</div>'
  }
  return html + '</div>'
}
async function compareModels(result, id, p, t) {
  const info = indexData, base = sourceBase
  const common = t % (6 * H) === 0
  const keys = REGIONAL_MODELS
  const data = {}, failed = []
  const render = () => {
    const records = keys.map(k => {
      const row = data[k]
      const meta = preferPoint ? null : info?.models[k]
      const frame = meta && (t / 1000 - meta.first) / (meta.step * 3600)
      const run = meta?.cycles?.[frame]
      const prev = interval(k) === 3 ? meta?.cycles?.[frame-1] : null
      const runs = [...new Set([prev,run].filter(Number.isFinite))]
      const cycle = row && runs.length ? runs.map(cycleLabel).join(' + ') : '–'
      const status = !(k in data) ? 'Memuat…' : failed.includes(k) ? 'Gagal dimuat' :
        (k === 'aifs' && !common) ? 'Di luar jadwal' : !row ? 'Belum tersedia' :
        preferPoint ? 'API titik' : row.mixedCycles || t >= meta.cycleEnd * 1000 ? 'Lintas siklus' :
        meta.resolution ? resolutionText(row.resolution??meta.resolution) : 'Grid peta'
      return [MODELS[k], num(row?.[0]), amountText(row?.[1]), row ? describe(row,6) : '–',
        num(row?.[2]), panelWind(row?.[3]), status, ...(preferPoint ? [] : [cycle])]
    })
    result.className = 'comparison'
    result.innerHTML =
      '<p><b>' + stamp(t) + ' · ' + (preferPoint ? 'API titik' : 'Grid peta') + '</b><br>' +
      'Akumulasi 6 jam dari ' + stamp(t - 6 * H) + ' hingga ' + stamp(t) + '.</p>' +
      makeTable(['Model','°C','mm/6 jam','Cuaca','RH %',panelWindUnit(),'Sumber',
        ...(preferPoint ? [] : ['Siklus UTC'])], records) +
      (!common ? '<p>AIFS tersedia setiap 6 jam. Pilih jam bersama untuk melihat ketiga model.</p>' +
        '<button class="action" id="commonTime"></button>' : '') +
      (failed.length ? '<p>Sebagian grid gagal dimuat. Buka lagi tab Bandingkan untuk mencoba ulang.</p>' : '') +
      '<p>Kategori hujan mengikuti rata-rata mm/jam selama enam jam. Hujan sesaat dapat lebih deras atau lebih ringan. ' +
      'GFS dan IFS menjumlahkan dua interval 3 jam, AIFS memakai satu interval 6 jam. ' +
      'Dua interval grid dari siklus berbeda tidak dijumlahkan. Angka lain berlaku pada akhir interval. Tanda – berarti data tidak lengkap.</p>'
    if (!common) {
      const i = nearest(t - 3 * H)
      const j = times[i] % (6 * H) === 0 ? i : nearest(t + 3 * H)
      const btn = $('commonTime')
      btn.textContent = 'Pilih ' + stamp(times[j])
      btn.onclick = () => { go(j); details('compare') }
    }
  }
  if (!preferPoint && (!info || !grid)) {
    result.textContent = 'Menunggu grid peta. Jika gagal, pilih API titik melalui tombol sumber.'
    return
  }
  for (const k of keys) {
    if (k === 'aifs' && !common) data[k] = null
    else if (preferPoint) data[k] = compareAt(k, t, time => sample(k, time))
    else if (k === model && grid && !grid.meta.fine) data[k] = compareAt(k, t, time => gridRow(p, time, grid))
  }
  render()
  // Urutkan unduhan untuk membatasi memori pada ponsel.
  for (const k of keys) {
    if (id !== detailRev) return
    if (k in data) continue
    try {
      const values = await seriesFor(k, p, info, base)
      data[k] = compareAt(k, t, time => values.get(time))
    } catch {
      data[k] = null
      failed.push(k)
    }
    if (id !== detailRev || p !== selected || info !== indexData) return
    render()
  }
}
async function details(tab = 'compare') {
  if(worldMode()) {tab='graph';for(const t of utcDaySamples())requestWorldDay(t)}
  const id = ++detailRev,
    p = selected,
    t = times[step]
  const tabs = worldMode()?{graph:'Meteogram'}:{ compare: 'Bandingkan', graph: 'Meteogram', bmkg: 'BMKG', era: 'ERA5' }
  $('dialog-body').innerHTML =
    '<h2>' +
    esc(p.name) +
    '</h2><div id="tabs">' +
    Object.entries(tabs)
      .map(
        ([k, v]) => '<button data-tab="' + k + '" aria-pressed="' + (k === tab) + '">' + v + '</button>',
      )
      .join('') +
    '</div><div id="result">Memuat…</div>'
  $('tabs').onclick = (e) => {
    if (e.target.dataset.tab) details(e.target.dataset.tab)
  }
  const result = $('result')
  try {
    if (tab === 'compare') {
      await compareModels(result, id, p, t)
    } else if (tab === 'graph') {
      result.innerHTML = chart()
      result.onclick = (e) => {
        const b = e.target.closest('[data-jump]')
        if (b) {
          go(+b.dataset.jump)
          $('modal').close()
        }
      }
    } else if (tab === 'bmkg') {
      if (!p.code || p.code.split('.').length !== 4) {
        result.textContent = 'Cari dan pilih desa atau kelurahan untuk melihat prakiraan BMKG.'
        return
      }
      const entry = p.bmkg && Date.now() - p.loaded < 900000 ? p.bmkg : await village(p.code)
      if (id !== detailRev) return
      p.loaded = Date.now()
      p.bmkg = entry
      const records = entry.cuaca
        .flat()
        .map(v => ({...v, ms: bmkgTime(v, p.offset)}))
        .filter(v => Number.isFinite(v.ms))
        .sort((a, b) => a.ms - b.ms)
      if (!records.length) throw Error('Prakiraan belum ada')
      result.innerHTML =
        '<p><a href="https://www.bmkg.go.id/" target="_blank" rel="noopener">BMKG</a> · Prakiraan desa sesuai periode yang diterbitkan.</p>' +
        makeTable(
          [zone(), 'Cuaca', '°C', 'RH %', panelWindUnit()],
          records.map((v) => [
            stamp(v.ms),
            v.weather_desc || '–',
            num(checked('temperature_2m', v.t)),
            num(checked('relative_humidity_2m', v.hu)),
            panelWind(checked('wind_speed_10m', v.ws)),
          ]),
        )
    } else {
      const start = mid(Date.now()) - 3 * D
      const opts = new URLSearchParams({
        ...apiCoords(p),
        timezone: 'GMT',
        models: 'era5',
        start_date: new Date(start).toISOString().slice(0, 10),
        end_date: new Date(Date.now() - D).toISOString().slice(0, 10),
        hourly: 'temperature_2m,precipitation,relative_humidity_2m,wind_speed_10m',
      })
      const { h } = checkedHourly(await getJSON('https://archive-api.open-meteo.com/v1/archive?' + opts), [''])
      if (id !== detailRev) return
      const records = []
      h.time.forEach((s, i) => {
        const ms = Date.parse(s + 'Z')
        if (ms >= start && ms < start + 3 * D && Number.isFinite(h.temperature_2m?.[i]))
          records.push([
            stamp(ms),
            num(h.temperature_2m?.[i]), amountText(h.precipitation?.[i]),
            num(h.relative_humidity_2m?.[i]), panelWind(h.wind_speed_10m?.[i]),
          ])
      })
      result.innerHTML =
        '<p>Reanalisis ERA5 via Open-Meteo. Hanya jam yang sudah tersedia dalam tiga hari terakhir yang ditampilkan. Rilis biasanya tertunda beberapa hari.</p>' +
        (records.length
          ? makeTable([zone(), '°C', 'mm/jam', 'RH %', panelWindUnit()], records)
          : 'Belum ada data ERA5 dalam rentang ini.')
    }
  } catch {
    if (id === detailRev)
      result.textContent = 'Sumber ini belum dapat diakses. Coba lagi dengan memilih tab yang sama.'
  }
}
function openDialog(fn) {
  window.satellite?.pause()
  finishLocation()
  play(false)
  fn()
  $('modal').showModal()
}
function update(built) {
  const at = following ? Date.now() : times[step]
  period()
  step = nearest(at)
  refreshRows()
  loadPoint(true)
  loadMap(true,built)
}
// Periksa penanda kecil saja. Katalog dan grid yang sedang dipakai tetap
// terlihat sampai seluruh berkas dari terbitan baru selesai diverifikasi.
let checkingRelease=false
async function checkRelease(){
  if(!multi||document.hidden||checkingRelease||!grid)return
  const owner=grid
  checkingRelease=true
  try{
    const v=await getJSON('rolling-data/version.json?minute='+Math.floor(Date.now()/60000),8000)
    if(grid===owner&&Number.isSafeInteger(v.built)&&v.built>owner.meta.built){
      await loadMap(true,v.built)
    }
  }catch{
    // Koneksi terputus tidak membatalkan data yang masih berlaku.
  }finally{checkingRelease=false}
}
let regionalSelection=null, regionalPrefer=false, regionalPinned=false
function changeModel(next,transition=null) {
  if(!MODELS[next]||next===model)return
  window.satellite?.close()
  stopCamera()
  const at=following?Date.now():times[step], wasWorld=worldMode()
  play(false); finishLocation(); detailRev++
  regionalZoomRequested=false
  if(next==='world'){
    worldModel=multi?model:'gfs'
    MODELS.world=MODELS[worldModel]
    regionalSelection=selected;regionalPrefer=preferPoint;regionalPinned=pinned
    preferPoint=false
    cycloneView=false;z=1;lon=0;lat=0
    pinned=!!transition?.keepPoint && pinned
    loadWorldOutlines()
  }else if(wasWorld){
    if(transition?.data){
      pinned=pinned&&selected.lat===transition.selection.lat&&selected.lon===transition.selection.lon
      selected=transition.selection;preferPoint=false
    }else if(pinned&&selected.lon>=W&&selected.lon<=E&&selected.lat>=S&&selected.lat<=T){
      if(selected.world)selected=freePoint(selected.lat,selected.lon)
      preferPoint=false
    }else{
      selected=regionalSelection||selected;preferPoint=regionalPrefer;pinned=regionalPinned
    }
    cycloneView=false;z=1;lon=118;lat=-2
  }
  model=next
  if(transition?.view){
    lon=transition.view.lon;lat=transition.view.lat
    z=clamp(transition.view.scale/mapBaseScale(),1,45)
  }
  $('message').hidden=true
  window.bmkgNowcast?.locationChanged()
  $('model').value=worldMode()?worldModel:next
  $('world-view').setAttribute('aria-pressed',String(worldMode()))
  $('extra').title=worldMode()?'Meteogram global':'Bandingkan model, BMKG, ERA5 dan grafik'
  grid=transition?.data||null;wind=null;point=null;pointRev++;gridRev++
  if(transition?.data){
    indexData=transition.catalog.info;sourceBase=transition.catalog.base
  }
  period();step=nearest(at);refreshRows()
  if(!transition?.data)loadMap()
  if(!worldMode())loadPoint(true)
  if(!following&&transition&&times[step]!==at)toast('Waktu di luar jendela mode baru; frame terdekat ditampilkan.')
}
function updateClock() {
  const d = new Date(Date.now())
  const digits = n => String(n).padStart(2,'0')
  const label = 'Kini ' + digits(d.getHours()) + '.' + digits(d.getMinutes()) + ' ' +
    (deviceOffset ? ZONES[deviceOffset] : (deviceZone === 'UTC' ? 'UTC' : 'lokal'))
  const el = $('live-time')
  if (el.textContent !== label) {
    el.textContent = label
    markCurrentTime()
  }
  el.title = 'Jam perangkat · ' + deviceZone
}
function openObservation() {
  const params = new URLSearchParams(location.hash.slice(1))
  if (!params.has('lat') && !params.has('lon')) return
  const x = params.get('lon'), y = params.get('lat')
  const at = params.get('at'), key = params.get('layer') || 'cloud'
  const numeric = /^-?\d{1,3}(?:\.\d{1,12})?$/
  const point = numeric.test(y) && numeric.test(x) && parseCoordinates(y + ', ' + x)
  const timestamp = at ? Date.parse(at) : Date.now()
  if (!point || point.error || !['cloud','rain','wind'].includes(key) ||
      (at && (!Number.isFinite(timestamp) || new Date(timestamp).toISOString() !== at))) {
    toast('Tautan pengamatan tidak valid. Periksa koordinat, waktu dan lapisan.')
    return
  }
  // Jangan tinggalkan koordinat jurnal di bilah alamat setelah tautan dipakai.
  window.satellite?.close()
  history.replaceState(history.state, '', location.pathname + location.search)
  preferPoint = false
  if (point.world && !worldMode()) changeModel('world')
  layer = layers.findIndex(item => item[3] === key)
  choose(point)
  go(nearest(timestamp), !at)
  const outside = timestamp < times[0] || timestamp > times.at(-1)
  const state = outside ? 'Waktu foto di luar rentang prakiraan.' :
    at && timestamp !== times[step] ? 'Jam model terdekat dengan foto.' : 'Lokasi dari IdentCloud.'
  toast(state + ' Peta ' + stamp(times[step]) + '.')
}
function init() {
  setupForecast()
  const resumeOpening = window.mapPrefs?.restore()
  if (multi && !location.hash && (!window.mapPrefs?.restored || resumeOpening)) {
    if (!worldMode()) {
      worldModel = model
      MODELS.world = MODELS[worldModel]
      regionalSelection = selected
      model = 'world'
    }
    openingView = {lon,lat,z}
  }
  updateClock()
  $('now').title = 'Ikuti waktu model terdekat dengan jam perangkat'
  period()
  step = nearest(Date.now())
  mapEvents()
  resize()
  play(false)
  refreshRows()
  loadMap(true)
  const firstChoice = choiceRev
  const startHash = location.hash
  Promise.all([
    outlines().catch(() => toast('Batas wilayah belum termuat.')),
    setupSearch().catch(() => toast('Daftar wilayah belum termuat.')),
  ]).then(() => {
    if (startHash && location.hash === startHash && firstChoice === choiceRev) openObservation()
  })
  window.addEventListener('hashchange',openObservation)
  $('table').onclick = (e) => {
    const c = e.target.closest('.slot')
    if (c) go(+c.dataset.t)
  }
  $('table').onkeydown = e => {
    if (!e.target.closest('.slot') || e.altKey || e.metaKey || e.ctrlKey) return
    const target = {ArrowLeft:step-1, ArrowRight:step+1, Home:0, End:times.length-1}[e.key]
    if (!Number.isInteger(target)) return
    e.preventDefault()
    go(clamp(target,0,times.length-1))
    $('table').querySelector('.slot[aria-pressed=true]')?.focus({preventScroll:true})
  }
  $('time').oninput = (e) => go(+e.target.value)
  $('now').onclick = () => go(nearest(Date.now()), true)
  $('model').onchange = (e) => {
    if(!multi||!worldMode())return changeModel(e.target.value)
    const at=following?Date.now():times[step]
    play(false);detailRev++;gridRev++;grid=null;wind=null
    worldModel=e.target.value
    MODELS.world=MODELS[worldModel]
    period();step=nearest(at);refreshRows();loadMap()
    if(!following&&times[step]!==at)toast('Jam model berbeda. Waktu terdekat dipilih.')
  }
  $('play').onclick = () => play(!playing)
  $('extra').onclick = () => openDialog(details)
  $('help').onclick = $('status').onclick = () => window.satellite?.active ? window.satellite.info() : openDialog(info)
  $('close').onclick = () => $('modal').close()
  $('modal').onclose = () => { if (!$('modal').open) detailRev++ }
  let lastUpdate=Date.now(),lastCheck=lastUpdate
  function checkTime(){
    const now=Date.now()
    updateClock()
    if((!grid&&now-lastUpdate>=60000)||mid(now)-3*D!==mid(times[0])||now-lastUpdate>=900000){
      lastUpdate=lastCheck=now
      update()
    }else{
      if(now-lastCheck>=60000){lastCheck=now;checkRelease()}
      if(!$('modal').open&&following&&nearest(now)!==step)show(nearest(now))
    }
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) play(false)
    else checkTime()
  })
  window.addEventListener('online',()=>{if(!document.hidden)grid?checkRelease():update()})
  setInterval(()=>{if(!document.hidden)checkTime()},1000)
  new ResizeObserver(() => {
    resize()
    reveal()
  }).observe(map)
  if (innerHeight < 510 && !window.mapPrefs?.restored) setForecastMode('mini')
  window.mapPrefs?.start()
  window.explore?.start()
}
init()
