function table() {
  const perDay = 24 / interval()
  $('table').style.setProperty('--periods', perDay)
  $('table').setAttribute('aria-label', 'Cuaca setiap ' + interval() + ' jam, geser untuk jam berikutnya')
  let out = ''
  for (let i = 0; i < times.length; i++) {
    const at = times[i],
      v = rows[i]
    if (!(i % perDay))
      out += '<div class="day"><div class="date"><span>' + day(at) + '</span></div><div class="slots">'
    const [t, r, q, s, d, c] = v || []
    const state = describe(v)
    out +=
      '<button class="slot" data-t="' +
      i +
      '" aria-label="' +
      stamp(at) +
      ', ' +
      state +
      (worldMode() && v ? ', grid '+resolutionText(v.resolution) : '') +
      ', suhu ' +
      num(t) +
      ', hujan ' +
      num(r) +
      ' mm"><div class="clock">' +
      clock(at) +
      '</div><div class="symbol" title="' +
      state +
      '">' +
      glyph(c, shift(at).getUTCHours(), state) +
      '</div><div class="degree">' +
      (Number.isFinite(t) ? num(t) + '°' : '–') +
      '</div><div class="rain" style="--bar:' +
      Math.min(100, (r || 0) * 10) +
      '%">' +
      num(r) +
      '</div><div>' +
      num(s) +
      '</div><div>' +
      num(q) +
      '</div></button>'
    if (i % perDay === perDay - 1) out += '</div></div>'
  }
  $('table').innerHTML = out
  $('keys').innerHTML =
    '<div>Jam<span>' +
    zone() +
    '</span></div><div class="symbol">Cuaca</div><div>Suhu<span>°C</span></div><div>Hujan<span>mm/' +
    interval() +
    ' j</span></div><div>Angin<span>km/jam</span></div><div title="Kelembapan relatif">RH<span>%</span></div>'
  $('ticks').innerHTML =
    '<span>' + day(times[0]) + '</span><span>Hari ini</span><span>' + day(times.at(-1)) + '</span>'
  $('time').max = times.length - 1
}
function reveal() {
  const row = $('table'),
    a = row.querySelector('[aria-pressed=true]')
  if (!a || !row.clientWidth) return
  const box = row.getBoundingClientRect(),
    pos = a.getBoundingClientRect()
  if (pos.left < box.left || pos.right > box.right) {
    const group = a.closest('.day').getBoundingClientRect()
    if (group.width <= row.clientWidth) row.scrollLeft += group.left - box.left
    else row.scrollLeft += pos.left - box.left - row.clientWidth * 0.33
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
function show(s) {
  step = s
  const t = times[step],
    v = rows[step],
    c = v?.[5]
  const z = zone() + (!worldMode() && selected.uncertain ? ' ?' : !worldMode() && selected.manual ? ' •' : '')
  if(selected.empty){
    $('summary').innerHTML='<div><h2>Pilih lokasi</h2><p>Ketuk peta atau cari wilayah untuk melihat prakiraan.</p></div><button class="action" id="use-device">' + icon('center') + 'Lokasi saya</button>'
    $('use-device').onclick=()=>$('center').click()
  }else{
  $('summary').innerHTML =
    '<div><h2>' + esc(selected.name) + '</h2><p>' + esc(selected.path) + '</p>' +
    '<div class="source-tools"><button id="source" title="Pilih sumber angka" aria-label="Pilih sumber angka, ' +
    sourceName() + '">' + sourceName() + ' ▾</button>' +
    (selected.custom && !worldMode() ? '<button id="changeZone" aria-label="Atur zona waktu">' + z + ' ▾</button>' : '') +
    '</div></div><div class="temp">' +
    (c == null ? '' : glyph(c, shift(t).getUTCHours(), describe(v))) +
    (Number.isFinite(v?.[0]) ? num(v[0]) + '°C' : '–') +
    '</div><strong>' + describe(v) + '</strong><small>' +
    MODELS[model] + ' · ' + zone() + (!worldMode() && selected.uncertain ? ' sementara' : !worldMode() && selected.manual ? ' manual' : '') + '</small>'
  $('source').onclick = () => openDialog(sourcePanel)
  if ($('changeZone')) $('changeZone').onclick = () => openDialog(zonePanel)
  }
  const now = Date.now()
  const state =
    following ? 'Waktu terdekat' : t < now ? 'Riwayat model' : 'Prakiraan'
  $('map-time').textContent = 'Peta · ' + stamp(t) + (!worldMode() && selected.uncertain ? ' ?' : '')
  $('when').title = state + ' · ' + new Date(t).toISOString().slice(0,16).replace('T',' ') + ' UTC'
  $('now').setAttribute('aria-pressed',String(following))
  $('time').value = step
  $('time').setAttribute('aria-valuetext', stamp(t))
  const pc = (100 * step) / (times.length - 1)
  $('time').style.background = 'linear-gradient(90deg,#ffbf45 ' + pc + '%,#6e859a 0)'
  document.querySelectorAll('.slot').forEach((el, i) => el.setAttribute('aria-pressed', step === i))
  reveal()
  if(worldMode())requestWorldDay(t)
  field()
  paint()
  // Model GFS tunggal; cakupan dan ketelitian dijelaskan di status peta,
  // bukan sebagai pilihan model terpisah.
  $('model').title=worldMode()?MODELS.world+' · grid otomatis: '+weatherResolutionLabel():
    model==='gfs'?'GFS · '+(lastMap?'grid '+resolutionText(dataShape(grid).res):'grid regional dimuat'):'Model peta '+MODELS[model]
  const meta = grid?.meta
  const extended = meta && t >= meta.cycleEnd * 1000
  const stale = meta && now - meta.run * 1000 > 24 * H
  $('status').textContent =
    state +
    ' · ' +
    (lastMap
      ? (stale ? 'Siklus lama · ' : extended ? 'Lintas siklus · ' : '') + MODELS[model] + ' · ' + (worldMode()?weatherResolutionLabel()+' · ':(multi||model==='gfs')?resolutionText(dataShape(grid).res)+' Indonesia · ':'') + interval() + ' jam'
      : worldMode() ? MODELS.world+' · global · grid belum tersedia' : 'Peta dasar saja')
  $('credits').textContent = worldMode() ? (lastMap ? MODELS.world+' via Open-Meteo · ' : '') + 'Natural Earth' : (lastMap ? MODELS[model] + ' via Open-Meteo · ' : '') + '© Mapzen'
  const frame=(t/1000-meta?.first)/(3600*meta?.step)
  const frameRun=Number.isInteger(frame)&&frame>=0&&frame<meta?.count
    ? (worldMode()&&!meta.codec?meta.days[Math.floor(frame/8)]?.cycles[frame%8]:meta.cycles?.[frame])
    : null
  const domain=meta?.domains?.[layers[layer][6]]||(layer===0?meta?.domains?.wind_u_component_10m:null)
  $('status').title = meta ? 'Siklus terbaru '+stamp(meta.run*1000)+(frameRun!=null?' · Siklus frame '+stamp(frameRun*1000):'')+(domain?' · '+domain:'') : 'Grid belum tersedia'
}
function play(run) {
  clearInterval(playing)
  if (run) { following = false; $('now').setAttribute('aria-pressed','false'); window.cycloneLayer?.draw() }
  playing = run ? setInterval(() => show((step + 1) % times.length), 1550) : null
  $('play').innerHTML =
    '<svg width="19" height="19" viewBox="0 0 20 20"><path fill="currentColor" d="' +
    (run ? 'M4 3h4v14H4zM12 3h4v14h-4z' : 'M5 2l13 8-13 8Z') +
    '"/></svg>'
  $('play').setAttribute('aria-label', run ? 'Jeda' : 'Putar waktu')
}
function go(i, follow = false) {
  following = follow
  play(false)
  show(i)
}
function sourcePanel() {
  const body = $('dialog-body')
  if(worldMode()){
    body.innerHTML='<h2>'+MODELS.world+' global</h2><p>Open-Meteo · '+interval()+' jam · '+zone()+'. Pratinjau 1°, tile 0,25° saat diperbesar. Grid Indonesia mengikuti model. Pilih ID untuk data desa.</p><button class="action" id="loadAllWorldDays">Muat overview semua hari</button>'
    $('loadAllWorldDays').onclick=()=>{ $('modal').close();for(const t of utcDaySamples())requestWorldDay(t) }
    return
  }
  body.innerHTML = '<h2>Sumber angka prakiraan</h2><p>Ringkasan, tabel, meteogram dan perbandingan selalu memakai pilihan yang sama. Data yang hilang ditandai –.</p>' +
    '<div class="zone-actions"><button class="action" id="useGrid" aria-pressed="' + !preferPoint +
    '">Grid peta</button><button class="action" id="useApi" aria-pressed="' + preferPoint +
    '">API titik</button></div><p>Grid GFS regional memakai interpolasi bilinear pada grid 0,13°, IFS '+(multi?'0,10°':'0,25°')+', AIFS 0,25°. MSLP, CAPE dan CIN GFS tetap bersumber 0,25°. Panel Bandingkan mengunduh grid model lain saat dibuka.</p>' +
    '<p>API titik dan ERA5 mengirim koordinat ke Open-Meteo. Untuk Lokasi saya, koordinat dibulatkan menjadi dua desimal. Nilainya bisa berbeda dari grid. Warna peta, kursor dan label kota selalu memakai grid. Pin menandai sumbernya. BMKG dan ERA5 ditampilkan terpisah.</p>'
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
    $('dialog-body').innerHTML='<h2>'+MODELS.world+' global</h2><p>Data model Open-Meteo · '+interval()+' jam · '+zone()+'. Riwayat berasal dari prakiraan terdahulu. Grid dunia 0,25° dengan pratinjau 1°. Kini memilih waktu model terdekat, yang bisa lebih awal atau lebih akhir dari jam perangkat. Data ini adalah estimasi model. Peta global mengikuti zona perangkat Indonesia atau UTC di luar Indonesia. BMKG hanya mencakup Indonesia.</p><p>Batas negara Natural Earth. '+(meta?'Siklus '+stamp(meta.run*1000):'Grid belum tersedia')+'</p><button class="action" id="reload">Muat ulang data</button>'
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
    : 'Grid belum tersedia. Saat uji lokal, grid akan terbaca setelah versi ini terbit di GitHub Pages. Jika sudah terbit, periksa koneksi dan coba lagi.'
  $('dialog-body').innerHTML =
    '<h2>Peta Cuaca Indonesia</h2><p>' +
    text +
    '</p><p>Tombol bidik meminta lokasi perangkat satu kali. Pin biru menunjukkan posisi perkiraan. Tombol ID menampilkan Indonesia. Prakiraan BMKG membutuhkan pilihan desa atau kelurahan.</p><p>Rentang tiga hari terakhir, hari ini dan tiga hari berikutnya memakai zona lokasi terpilih. Riwayat berasal dari arsip keluaran model. Estimasi kini memakai jam model terdekat, bukan observasi langsung.</p><p>Setiap kolom menunjukkan waktu akhir interval. GFS dan IFS memakai langkah 3 jam, AIFS 6 jam. Hujan adalah jumlah selama interval sebelum jam yang dipilih. Suhu dan RH di 2 m, angin di 10 m. Garis bergerak mengikuti arah angin. Tutupan awan AIFS ditaksir dari tiga lapisan.</p><p>Warna dan angka kota diambil dari grid GFS 0,13° (MSLP, CAPE, CIN berasal dari 0,25°), IFS '+(multi?'0,10°':'0,25°')+', AIFS 0,25°. GFS: radiasi rata-rata tiga jam. Kursor, pin dan angka kota memakai interpolasi bilinear. Tombol sumber di ringkasan mengatur semua panel model. Ikon grid meringkas akumulasi hujan dan tutupan awan pada akhir interval. Ikon API mengikuti kode cuaca sumber. Zona titik bebas mengikuti poligon provinsi. Tanda ? berarti zona sementara dan • berarti pilihan manual. Peta menampilkan besar hambatan |CIN|. Sel kosong pada CAPE atau radiasi dapat menandakan nilai negatif yang ditolak. Radiasi adalah fluks rata-rata dari sumber, bukan akumulasi energi. Memperbesar peta tidak menambah resolusi data.</p><p>NOAA GFS dan ECMWF IFS / AIFS melalui <a href="https://open-meteo.com/" rel="noopener" target="_blank">Open-Meteo</a> (CC BY 4.0, diolah), <a href="https://data.bmkg.go.id/prakiraan-cuaca/" target="_blank" rel="noopener">BMKG</a> untuk desa, Copernicus ERA5 untuk arsip. Relief <a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md" target="_blank" rel="noopener">Mapzen via AWS</a>. <a href="data/LISENSI-WILAYAH.txt">Lisensi wilayah</a>.</p><button class="action" id="reload">Muat ulang data</button>'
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
    ['Angin (km/jam)', 3, '#0c9d9c'],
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
            num(v) +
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
      const status = !(k in data) ? 'Memuat…' : failed.includes(k) ? 'Gagal dimuat' :
        (k === 'aifs' && !common) ? 'Di luar jadwal' : !row ? 'Belum tersedia' :
        preferPoint ? 'API titik' : t >= info.models[k].cycleEnd * 1000 ? 'Lintas siklus' : 'Grid peta'
      return [MODELS[k], ...[0,1,2,3].map(j => num(row?.[j])), status]
    })
    result.className = 'comparison'
    result.innerHTML =
      '<p><b>' + stamp(t) + ' · ' + sourceName() + '</b><br>Hujan 6 jam dari ' +
      stamp(t - 6 * H) + ' hingga ' + clock(t) + ' ' + zone() + '.</p>' +
      makeTable(['Model','°C','mm/6 jam','RH %','km/jam','Status'], records) +
      (!common ? '<p>AIFS tersedia setiap 6 jam. Pilih jam bersama untuk melihat ketiga model.</p>' +
        '<button class="action" id="commonTime"></button>' : '') +
      (failed.length ? '<p>Sebagian grid gagal dimuat. Buka lagi tab Bandingkan untuk mencoba ulang.</p>' : '') +
      '<p>GFS dan IFS menjumlahkan dua interval 3 jam, AIFS memakai satu interval 6 jam. Angka lain berlaku pada akhir interval. Tanda – berarti data tidak lengkap.</p>'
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
    else if (k === model && grid) data[k] = compareAt(k, t, time => gridRow(p, time, grid))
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
          [zone(), 'Cuaca', '°C', 'RH %', 'km/jam'],
          records.map((v) => [
            stamp(v.ms),
            v.weather_desc || '–',
            num(checked('temperature_2m', v.t)),
            num(checked('relative_humidity_2m', v.hu)),
            num(checked('wind_speed_10m', v.ws)),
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
            ...[
              h.temperature_2m?.[i],
              h.precipitation?.[i],
              h.relative_humidity_2m?.[i],
              h.wind_speed_10m?.[i],
            ].map(num),
          ])
      })
      result.innerHTML =
        '<p>Reanalisis ERA5 via Open-Meteo. Hanya jam yang sudah tersedia dalam tiga hari terakhir yang ditampilkan. Rilis biasanya tertunda beberapa hari.</p>' +
        (records.length
          ? makeTable([zone(), '°C', 'mm/jam', 'RH %', 'km/jam'], records)
          : 'Belum ada data ERA5 dalam rentang ini.')
    }
  } catch {
    if (id === detailRev)
      result.textContent = 'Sumber ini belum dapat diakses. Coba lagi dengan memilih tab yang sama.'
  }
}
function openDialog(fn) {
  finishLocation()
  play(false)
  fn()
  $('modal').showModal()
}
function update() {
  const at = following ? Date.now() : times[step]
  period()
  step = nearest(at)
  refreshRows()
  loadPoint(true)
  loadMap(true)
}
let regionalSelection=null, regionalPrefer=false, regionalPinned=false
function changeModel(next,transition=null) {
  if(!MODELS[next]||next===model)return
  const at=following?Date.now():times[step], wasWorld=worldMode()
  play(false); finishLocation(); detailRev++
  regionalZoomRequested=false
  if(next==='world'){
    worldModel=multi?model:'gfs'
    MODELS.world=MODELS[worldModel]
    regionalSelection=selected;regionalPrefer=preferPoint;regionalPinned=pinned
    preferPoint=false
    cycloneView=false;z=1;lon=0;lat=0
    pinned=false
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
  if(el.textContent !== label) el.textContent = label
  el.title = 'Jam perangkat · ' + deviceZone
}
function init() {
  updateClock()
  $('now').title = 'Ikuti waktu model terdekat dengan jam perangkat'
  period()
  step = nearest(Date.now())
  mapEvents()
  table()
  resize()
  play(false)
  refreshRows()
  $('notice').hidden = true
  outlines().catch(() => toast('Batas wilayah belum termuat.'))
  setupSearch().catch(() => toast('Daftar wilayah belum termuat.'))
  loadPoint()
  loadMap(true)
  $('table').onclick = (e) => {
    const c = e.target.closest('.slot')
    if (c) go(+c.dataset.t)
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
  $('collapse').onclick = () => {
    const b = $('dock').classList.toggle('mini'),
      title = b ? 'Tampilkan prakiraan' : 'Ciutkan prakiraan'
    $('collapse').setAttribute('aria-expanded', !b)
    $('collapse').setAttribute('aria-label', title)
    $('collapse').title = title
    if (!b) requestAnimationFrame(reveal)
  }
  $('extra').onclick = () => openDialog(details)
  $('help').onclick = $('status').onclick = () => openDialog(info)
  $('close').onclick = () => $('modal').close()
  $('modal').onclose = () => { if (!$('modal').open) detailRev++ }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) play(false)
    else { updateClock(); update() }
  })
  let lastUpdate = Date.now()
  setInterval(() => {
    if (document.hidden) return
    updateClock()
    if (mid(Date.now()) - 3 * D !== mid(times[0]) || Date.now() - lastUpdate >= 900000) {
      lastUpdate = Date.now()
      update()
    } else if (!$('modal').open && following && nearest(Date.now()) !== step) show(nearest(Date.now()))
  }, 1000)
  new ResizeObserver(() => {
    resize()
    reveal()
  }).observe(map)
  if (innerHeight < 510) $('collapse').click()
}
init()
