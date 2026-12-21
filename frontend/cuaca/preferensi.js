'use strict'
// Hanya data tampilan dan identitas lokasi. Respons cuaca tidak masuk localStorage.
window.mapPrefs = (() => {
  const key = 'itera.peta.v1', bmkgKey = 'itera.bmkg.nasional'
  const modes = ['compact', 'expanded', 'hidden']
  let ready = false, restored = false, timer, last = '', storageOK = true
  let recent = [], speedUnit = 'km/jam', layerMode = 'compact', tropical = false
  const finite = (v, min, max) => Number.isFinite(v) && v >= min && v <= max
  const label = (s, n=120) => typeof s === 'string' ? s.replace(/[<>\x00-\x1f]/g,'').trim().slice(0,n) : ''
  const windUnit = () => speedUnit
  const wind = v => num(speedUnit === 'm/s' && Number.isFinite(v) ? v / 3.6 : v)

  function locationCopy(p) {
    if (!p || p.empty || !finite(p.lat,-90,90) || !finite(p.lon,-180,180) || !label(p.name)) return null
    const world = p.world === true
    if (!world && !(p.lat >= S && p.lat <= T && p.lon >= W && p.lon <= E)) return null
    return {
      name: p.device ? 'Lokasi terakhir' : label(p.name), path: label(p.path,240),
      lat:p.lat, lon:p.lon, city:label(p.city), province:label(p.province),
      code:/^\d{2}(?:\.\d{2}){0,2}(?:\.\d{4})?$/.test(p.code) ? String(p.code) : '',
      offset:world ? 0 : [7,8,9].includes(p.offset) ? p.offset : 7,
      world, device:p.device === true, custom:p.custom === true, manual:p.manual === true,
      uncertain:p.uncertain === true, coordinate:p.coordinate === true
    }
  }
  function save() {
    clearTimeout(timer)
    if (!ready || !storageOK) return
    const dock = $('dock')
    const state = {
      version:1, location:locationCopy(selected), recent, pinned, model, worldModel,
      regional:worldMode() ? locationCopy(regionalSelection) : null,
      regionalPinned, layer:layers[layer][3], center:[lon,lat], zoom:z, opening:!!openingView, layerMode, anim,
      panel:dock.dataset.mode || (dock.classList.contains('mini')?'mini':'compact'),
      rate:dock.dataset.speed || '1', speedUnit, tropical:window.cycloneLayer?.enabled ?? tropical,
      timeMode:'now', chart:window.explore?.chart === true
    }
    try {
      state.bmkg = localStorage.getItem(bmkgKey) !== 'off'
      const text = JSON.stringify(state)
      if (last !== text) { localStorage.setItem(key,text); last = text }
    } catch { storageOK = false }
  }
  function schedule() {
    if (!ready || !storageOK) return
    clearTimeout(timer)
    timer = setTimeout(save,260)
  }
  function restore() {
    let data
    try { data = JSON.parse(localStorage.getItem(key) || 'null') }
    catch (err) { if (err.name !== 'SyntaxError') storageOK = false }
    if (data?.version !== 1) return
    recent = (Array.isArray(data.recent) ? data.recent : []).slice(0,5).map(locationCopy).filter(p=>p && !p.device)
    if (modes.includes(data.layerMode)) layerMode = data.layerMode
    if (data.speedUnit === 'm/s') speedUnit = 'm/s'
    if (typeof data.anim === 'boolean') anim = data.anim
    tropical = data.tropical === true
    if (typeof data.bmkg === 'boolean') {
      try { if (localStorage.getItem(bmkgKey) == null) localStorage.setItem(bmkgKey, data.bmkg?'on':'off') }
      catch { storageOK = false }
    }
    const next = [...REGIONAL_MODELS,'world'].includes(data.model) ? data.model : 'gfs'
    const p = locationCopy(data.location)
    model = next
    if (worldMode()) {
      worldModel = multi && REGIONAL_MODELS.includes(data.worldModel) ? data.worldModel : 'gfs'
      MODELS.world = MODELS[worldModel]
      regionalSelection = locationCopy(data.regional) || selected
      regionalPinned = !!data.regionalPinned && !regionalSelection.empty
      lat = lon = 0
    }
    if (p && (!p.world || worldMode())) {
      selected = {...p, restored:true}
      pinned = data.pinned !== false
    }
    if (Array.isArray(data.center) && data.center.length === 2 &&
        finite(data.center[0], worldMode()?-180:W, worldMode()?180:E) &&
        finite(data.center[1], worldMode()?-90:S, worldMode()?90:T) && finite(data.zoom,1,45)) {
      ;[lon,lat] = data.center
      z = data.zoom
    }
    layer = Math.max(0,layers.findIndex(a=>a[3] === data.layer))
    $('model').value = worldMode() ? worldModel : model
    following = true
    if (['mini','compact','full'].includes(data.panel) && typeof setForecastMode === 'function')
      setForecastMode(data.panel)
    if (['0.5','1','2'].includes(data.rate) && typeof setForecastSpeed === 'function')
      setForecastSpeed(data.rate)
    if (data.chart === true) window.explore?.setView(true)
    restored = true
    layoutLayers()
    // Gunakan tampilan baru juga pada sesi lama yang masih di posisi awal.
    return !p && (data.opening ?? (next !== 'world' && data.zoom === 1))
  }
  function remember(p) {
    const place = locationCopy(p)
    if (!place || p.device || p.restored) return
    recent = [place,...recent.filter(r=>r.lat!==p.lat || r.lon!==p.lon)].slice(0,5)
    schedule()
  }
  function layoutLayers() {
    const panel=$('layer-panel'), menu=$('layer-menu')
    if (!panel) return
    panel.dataset.mode = layerMode
    menu.title = menu.ariaLabel = layerMode==='hidden'?'Tampilkan lapisan':layerMode==='compact'?'Perluas lapisan':'Sembunyikan lapisan'
    menu.setAttribute('aria-expanded',String(layerMode!=='hidden'))
    $('layers').hidden = layerMode==='hidden'
    $('layers').querySelector('[aria-pressed="true"]')?.scrollIntoView({block:'nearest',inline:'nearest'})
  }
  function settings() {
    const box=$('dialog-body')
    box.innerHTML = '<h2>Preferensi peta</h2><div class="prefs">'+
      '<label>Kecepatan angin<select id="speed-unit"><option>km/jam</option><option>m/s</option></select></label>'+
      '<label>Panel lapisan<select id="layer-mode"><option value="compact">Ringkas</option><option value="expanded">Lengkap</option><option value="hidden">Tersembunyi</option></select></label>'+
      '<button id="gps-refresh" class="action">Perbarui lokasi saya</button>'+
      '<p>'+(storageOK?'Lokasi terakhir, lima pencarian, dan tampilan disimpan di peramban ini. Saat dibuka kembali, waktu peta mengikuti prakiraan terdekat. GPS hanya diperbarui saat Anda meminta.':'Penyimpanan browser tidak tersedia. Pilihan berlaku selama halaman ini terbuka.')+'</p>'+
      '<button id="forget-history">Hapus riwayat pencarian</button><button id="reset-map">Reset preferensi dan lokasi</button></div>'
    $('speed-unit').value = speedUnit
    $('speed-unit').onchange = e => { speedUnit=e.target.value; refreshRows(); save() }
    $('layer-mode').value = layerMode
    $('layer-mode').onchange = e => { layerMode=e.target.value; layoutLayers(); paint(); save() }
    $('gps-refresh').onclick = () => { $('modal').close(); locateDevice() }
    $('forget-history').disabled = !recent.length
    $('forget-history').onclick = e => { recent=[]; save(); e.currentTarget.disabled=true; e.currentTarget.textContent='Riwayat dihapus' }
    $('reset-map').onclick = () => {
      ready = false
      clearTimeout(timer)
      try { localStorage.removeItem(key); localStorage.removeItem(bmkgKey) } catch { /* mode privat */ }
      location.reload()
    }
  }
  function start() {
    ready = true
    layoutLayers()
    $('settings').onclick = () => openDialog(settings)
    $('layer-menu').onclick = () => {
      layerMode = modes[(modes.indexOf(layerMode)+1)%modes.length]
      layoutLayers()
      paint()
      save()
    }
    $('world-view').setAttribute('aria-pressed',String(worldMode()))
    if (worldMode()) { $('extra').title='Meteogram global'; loadWorldOutlines() }
    $('center').classList.toggle('located',!!selected.device)
    $('center').ariaLabel = $('center').title = 'Perbarui lokasi saya'
    $('dock').addEventListener('forecastchange',schedule)
    document.addEventListener('change',schedule)
    document.addEventListener('click',schedule)
    window.addEventListener('pagehide',save)
    document.addEventListener('visibilitychange',()=>{if(document.hidden)save()})
    $('notice').querySelector('button').onclick = () => loadMap(true)
    const scale=$('scale')
    scale.addEventListener('pointermove',e=>{
      const bar=scale.querySelector('.strip')
      if(!bar || !tilePalette)return
      const r=bar.getBoundingClientRect(), stops=tilePalette.breaks
      const fraction=clamp((e.clientX-r.left)/r.width,0,1)*(stops.length-1)
      const i=Math.min(stops.length-2,Math.floor(fraction))
      const value=stops[i]+(stops[i+1]-stops[i])*(fraction-i)
      scale.dataset.reading=(layer===0 ? wind(value) : num(value)) + displayUnit()
    })
    scale.addEventListener('pointerleave',()=>delete scale.dataset.reading)
  }
  return {start,restore,remember,schedule,wind,windUnit,
    get recent(){return recent},get restored(){return restored},get tropical(){return tropical}}
})()
