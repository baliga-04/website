const map = $('map'),
  surface = $('base').getContext('2d'),
  air = $('flow').getContext('2d')
const sheet = document.createElement('canvas')
sheet.width = nx
sheet.height = ny
const probe = document.createElement('div')
probe.id = 'probe'
probe.hidden = true
map.appendChild(probe)
const MERC_LIMIT=85.05112878
const lessMotion = matchMedia('(prefers-reduced-motion: reduce)')
const regionalMerc = (y) => Math.asinh(Math.tan(clamp(y,-MERC_LIMIT,MERC_LIMIT) * rad)) / rad
// Global equirectangular, termasuk kutub; Indonesia tetap Mercator.
const merc = (y) => worldMode()?y:regionalMerc(y),
  inv = (y) => worldMode()?y:Math.atan(Math.sinh(y * rad)) / rad
let lon = 118,
  lat = -2,
  z = 1,
  w,
  h,
  k,
  wind = null,
  cycloneView = false,
  anim = !lessMotion.matches
function mapBounds() {
  if(worldMode())return [-180,-90,180,90]
  if(regionalCoverage()&&grid.meta.fine)return grid.meta.fine.bounds
  return cycloneView ? [65,-30,165,30] : [W,S,E,T]
}
const xpos = (x) => (x - lon) * k + w / 2,
  ypos = (y) => (merc(lat) - merc(y)) * k + h / 2
const toLon = (x) => lon + (x - w / 2) / k,
  toLat = (y) => inv(merc(lat) - (y - h / 2) / k)
let cities = [],
  boundaries = [],
  islands = [],
  worldIslands = [],
  lastMap = false
const layerUnits = [' km/jam', ' mm', '°C', '%', '%', ' hPa', ' W/m²', ' J/kg', ' J/kg']
const displayUnit = () => layer === 1 ? ' mm/' + interval() + ' jam' :
  layer === 0 ? ' ' + (window.mapPrefs?.windUnit() || 'km/jam') : layerUnits[layer]
const mapNumber = v => layer === 1 ? esc(amountText(v)) :
  layer === 0 ? (window.mapPrefs?.wind(v) ?? num(v)) : num(v)
const cityUnits = ['', '', '°', '%', '%', '', '', '', '']
const compass = ['U', 'TL', 'T', 'TG', 'S', 'BD', 'B', 'BL']
const dirText = (deg) => compass[Math.round(((deg % 360) + 360) % 360 / 45) % 8]
const valueText = (v) => {
  const val = v?.[layers[layer][2]]
  return Number.isFinite(val) ? mapNumber(val) + displayUnit() : '–'
}
function hasLayer(i) {
  const name = layers[i][6]
  if (worldMode()) return name==='wind'||(grid?.meta.fields||fieldsFor(worldModel)).includes(name)
  if (!grid || grid.key !== model) return true
  if (name === 'wind') return fieldIndex('wind_u_component_10m') >= 0 && fieldIndex('wind_v_component_10m') >= 0
  return fieldIndex(name) >= 0
}
function interpAt(qLat, qLon) {
  const row = fromGrid({ lat: qLat, lon: qLon }, times[step])
  if (!row) return null
  return { val: row[layers[layer][2]], dir: layer === 0 ? row[4] : null, resolution:row.resolution }
}
function showProbe(cx, cy) {
  window.explore?.highlight(null)
  if (window.satellite?.active || !lastMap || !w || !h) return (probe.hidden = true)
  const pLat = toLat(cy),
    pLon = toLon(cx)
  if (!worldMode() && !regionalCoverage() && !regionalPoint(pLat, pLon)) return (probe.hidden = true)
  const res = interpAt(pLat, pLon)
  if (!res || !Number.isFinite(res.val)) return (probe.hidden = true)
  const extra = res.dir != null ? ' · dari ' + dirText(res.dir) + ' (' + Math.round(res.dir)%360 + '°) → ' + dirText(res.dir+180) : ''
  probe.innerHTML =
    '<strong>' +
    mapNumber(res.val) +
    displayUnit() +
    extra +
    '</strong><small>' +
    pLat.toFixed(2).replace('.', ',') +
    '°, ' +
    pLon.toFixed(2).replace('.', ',') +
    '°'+(res.resolution?' · grid '+resolutionText(res.resolution):'')+'</small>'
  probe.hidden = false
  window.explore?.highlight(res.val)
  const left = cx + 14 + probe.offsetWidth > w ? cx - probe.offsetWidth - 12 : cx + 14
  const top = cy - probe.offsetHeight - 10 < 8 ? cy + 16 : cy - probe.offsetHeight - 10
  probe.style.left = clamp(left, 8, Math.max(8, w - probe.offsetWidth - 8)) + 'px'
  probe.style.top = clamp(top, 8, Math.max(8, h - probe.offsetHeight - 8)) + 'px'
}
const regionalPoint = (y, x) => y >= S && y <= T && x >= W && x <= E
function pickPoint(cx, cy) {
  const pLat = toLat(cy),
    pLon = toLon(cx)
  if(regionalCoverage()&&!regionalPoint(pLat,pLon)) {
    if(Math.abs(pLon)>180)return
    if((grid.edge||grid.backdrop)&&!edgeLayerAvailable())return toast(layers[layer][0]+' hanya tersedia pada grid Indonesia.')
    // Titik di luar zona Indonesia menggunakan kalender global.
    const scale=Math.max(k,REGIONAL_ZOOM*Math.min(w/360,h/180))
    changeModel('world',{view:{lon:pLon,lat:pLat,scale}})
  }
  if(worldMode()){
    if(Math.abs(pLat)>90 || Math.abs(pLon)>180)return
    const p=worldPoint(pLat,pLon), warn=window.bmkgNowcast?.atPoint(p)
    choose(p,false,!!warn)
    if(warn)window.bmkgNowcast.showPoint(warn)
    return
  }
  if (!regionalPoint(pLat, pLon)) {
    toast('Di luar cakupan prakiraan Indonesia. Pilih peta dunia untuk melihat data di sini.')
    return
  }
  const p = freePoint(pLat, pLon)
  const warn = !window.satellite?.active && window.bmkgNowcast?.atPoint(p)
  choose(p, false, !!warn)
  if (warn) window.bmkgNowcast.showPoint(warn)
  if (p.uncertain) toast('Zona belum pasti. ' + ZONES[p.offset] + ' dipakai sementara. Pilih zona lewat ringkasan titik.')
}
let tilePalette=null
function field() {
  probe.hidden = true
  window.explore?.highlight(null)
  if (!hasLayer(layer)) {
    const prevTitle = layers[layer][0]
    layer = 0
    toast(prevTitle + ' tidak tersedia di ' + MODELS[model] + ', dialihkan ke Angin.')
  }
  const [title, unit, idx, key, regularBreaks, colors, fieldName] = layers[layer]
  const worldBreaks={0:[0,10,20,35,55,80,120],1:[0,.5,2,5,10,25,60],2:[-50,-30,-10,0,15,30,45],5:[950,975,990,1010,1020,1040,1060]}
  const breaks=(worldMode()||model==='gfs')?(worldBreaks[layer]||regularBreaks):regularBreaks
  const rgb = colors.map((s) =>
    s
      .slice(1)
      .match(/../g)
      .map((n) => parseInt(n, 16)),
  )
  tilePalette={fieldName,breaks,rgb}
  const drawing=worldMode()?worldOverviewAt(times[step]):grid
  const o = offset(times[step],drawing)
  document.querySelectorAll('#layers button').forEach((el, i) => {
    const ok = hasLayer(i)
    el.disabled = !ok
    el.setAttribute('aria-pressed', !window.satellite?.active && i === layer)
  })
  $('scale').hidden = o < 0
  lastMap = o >= 0
  wind = null
  if (!lastMap) return
  const scaleKey = [model,layer,displayUnit(),...breaks].join('|')
  if ($('scale').dataset.key !== scaleKey) {
  $('scale').dataset.key = scaleKey
  delete $('scale').dataset.reading
  $('scale').innerHTML =
    (idx === 2 ? 'Kelembapan' : fieldName === 'convective_inhibition' ? '|CIN|' : title) +
    ' <span>· ' +
    displayUnit().trim() +
    '</span><div class="strip" style="background:linear-gradient(90deg,' +
    colors.join(',') +
    ')"></div><div class="numbers">' +
    breaks.map((v,i) => '<div style="left:' + i*100/(breaks.length-1) + '%">' + mapNumber(v) +
      (i===breaks.length-1&&[0,1].includes(layer)?'+':'') + '</div>').join('') +
    '</div>'
  }
  const {nx,ny}=dataShape(drawing), N=nx*ny
  if(sheet.width!==nx||sheet.height!==ny){sheet.width=nx;sheet.height=ny}
  const ctx = sheet.getContext('2d'),
    im = ctx.createImageData(nx, ny)
  const stride = drawing.meta.count * N,
    arr = drawing.values
  const uIdx = fieldIndex('wind_u_component_10m'),
    vIdx = fieldIndex('wind_v_component_10m')
  wind = [arr.subarray(o + stride * uIdx, o + stride * uIdx + N), arr.subarray(o + stride * vIdx, o + stride * vIdx + N)]
  const fIdx = fieldName === 'wind' ? -1 : fieldIndex(fieldName)
  for (let i = 0; i < N; i++) {
    const v = fieldName === 'wind' ? Math.hypot(gridValue('wind_u_component_10m', wind[0][i]),
      gridValue('wind_v_component_10m', wind[1][i])) * 3.6 : gridValue(fieldName, arr[o + fIdx * stride + i])
    if (!Number.isFinite(v)) continue
    let j = 0
    while (j < breaks.length - 2 && v > breaks[j + 1]) j++
    const f = clamp((v - breaks[j]) / (breaks[j + 1] - breaks[j]), 0, 1)
    const pos = ((ny - 1 - Math.floor(i / nx)) * nx + (i % nx)) * 4
    for (let c = 0; c < 3; c++) im.data[pos + c] = rgb[j][c] + f * (rgb[j + 1][c] - rgb[j][c])
    im.data[pos + 3] = 255
  }
  ctx.putImageData(im, 0, 0)
}
function weatherTileSheet(d,t) {
  if(!tilePalette)return null
  const key=layer+'|'+t+'|'+tilePalette.breaks.join(',')
  if(d.paintKey===key)return d.paintSheet
  const {fieldName,breaks,rgb}=tilePalette
  const {nx,ny}=dataShape(d), o=offset(t,d), N=nx*ny, stride=N*d.meta.count
  if(o<0)return null
  const fIdx=d.meta.fields.indexOf(fieldName)
  if(fieldName!=='wind'&&fIdx<0)return null
  const canvas=d.paintSheet||document.createElement('canvas')
  canvas.width=nx;canvas.height=ny
  const ctx=canvas.getContext('2d'), im=ctx.createImageData(nx,ny)
  for(let i=0;i<N;i++){
    const v=fieldName==='wind'?Math.hypot(gridValue('wind_u_component_10m',d.values[o+3*stride+i]),
      gridValue('wind_v_component_10m',d.values[o+4*stride+i]))*3.6:
      gridValue(fieldName,d.values[o+fIdx*stride+i])
    if(!Number.isFinite(v))continue
    let j=0;while(j<breaks.length-2&&v>breaks[j+1])j++
    const f=clamp((v-breaks[j])/(breaks[j+1]-breaks[j]),0,1)
    const pos=((ny-1-Math.floor(i/nx))*nx+i%nx)*4
    for(let c=0;c<3;c++)im.data[pos+c]=rgb[j][c]+f*(rgb[j+1][c]-rgb[j][c])
    im.data[pos+3]=255
  }
  ctx.putImageData(im,0,0)
  d.paintKey=key;d.paintSheet=canvas
  return canvas
}
const tiles = new Map()
let tileTimer
function reliefTile(l, x, y) {
  const id = [l, x, y].join('/')
  if (tiles.has(id)) return tiles.get(id)
  if (cameraMove) return null
  tiles.set(id, null)
  const img = new Image()
  img.crossOrigin = 'anonymous'
  img.onload = () => {
    if (!tiles.has(id)) return
    try {
      const c = document.createElement('canvas')
      c.width = c.height = 256
      const ctx = c.getContext('2d')
      ctx.drawImage(img, 0, 0)
      const a = ctx.getImageData(0, 0, 256, 256),
        out = ctx.createImageData(256, 256)
      const alt = (i) => a.data[4 * i] * 256 + a.data[4 * i + 1] - 32768
      for (let i = 0; i < 65536; i++) {
        const v = alt(i),
          diff = alt(i % 256 === 255 ? i : i + 1) - v + alt(i >= 65280 ? i : i + 256) - v
        const shade = diff * Math.min(0.76, 0.26 * Math.pow(2, (l - 7) * 0.65)) * (v < 0 ? 0.17 : 1)
        out.data[i * 4] = out.data[i * 4 + 1] = out.data[i * 4 + 2] = shade > 0 ? 255 : 0
        out.data[i * 4 + 3] = Math.min(100, Math.abs(shade))
      }
      ctx.putImageData(out, 0, 0)
      tiles.set(id, c)
      clearTimeout(tileTimer)
      tileTimer = setTimeout(() => { if (!cameraMove) terrain() }, 80)
    } catch {
      /* Jika CORS ditolak, gunakan batas lokal. */
    }
  }
  img.src = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/' + id + '.png'
  return null
}
// Garis pantai memakai proyeksi Mercator yang sama di kedua sisi batas
// cakupan. Hanya raster cuaca yang dipotong sesuai domain model.
const contextNames = [
  [133, -24, 'AUSTRALIA'], [105, 17, 'LAOS'], [105, 34, 'TIONGKOK'],
  [79, 22, 'INDIA'], [95, 21, 'MYANMAR'],
  [121.5, 17, 'FILIPINA'], [172, -42, 'SELANDIA BARU'],
  [77, -5, 'Samudra Hindia'], [163, 1, 'Samudra Pasifik'],
  [134, 24, 'Laut Filipina'], [97, -29, 'Samudra Hindia'],
]
const overlaps = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]
let mapControls = []
function drawContext(c) {
  const [west,south,east,north]=regionalCoverage()&&grid.meta.fine?grid.meta.fine.bounds:[W,S,E,T]
  const l = xpos(west), r = xpos(east), t = ypos(north), b = ypos(south)
  if (l <= 0 && r >= w && t <= 0 && b >= h) return
  const occupied = [...mapControls, [l, t, r, b]]
  c.save()
  c.beginPath()
  c.rect(0, 0, w, h)
  c.rect(l, t, r - l, b - t)
  c.clip('evenodd')
  c.save()
  c.translate(xpos(0), ypos(0))
  c.scale(k, -k)
  c.fillStyle = '#365766'
  c.strokeStyle = '#72919c'
  c.lineWidth = .85 / k
  drawPaths(c, islands, true)
  c.restore()
  c.strokeStyle = '#a9d1dd21'
  c.beginPath()
  const interval = k < 12 ? 15 : k < 22 ? 10 : 5
  for (let x = -180; x <= 180; x += interval) {
    const px = xpos(x)
    c.moveTo(px, 0); c.lineTo(px, h)
  }
  for (let y = -75; y <= 75; y += interval) {
    const py = ypos(y)
    c.moveTo(0, py); c.lineTo(w, py)
  }
  c.stroke()
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  const label = (x,y,name,color) => {
    const half = c.measureText(name).width / 2 + 6
    const box = [x-half,y-12,x+half,y+12]
    if (box[0]<5 || box[2]>w-5 || box[1]<4 || box[3]>h-4 ||
        occupied.some(rect => overlaps(box, rect))) return false
    c.fillStyle = color
    c.fillText(name, x, y)
    occupied.push(box)
    return true
  }
  c.font = '600 11px "IBM Plex Sans", sans-serif'
  const margins = [[0,0,l,h],[r,0,w,h],[0,0,w,t],[0,b,w,h]]
  margins.sort((a,b) => (b[2]-b[0])*(b[3]-b[1]) - (a[2]-a[0])*(a[3]-a[1]))
  const reason=regionalCoverage() ? ((grid.edge||grid.backdrop)&&!edgeLayerAvailable()?'Lapisan hanya tersedia di Indonesia':
    grid.backdropFailed?'Data tepi belum tersedia':'Memuat data…') : 'Di luar cakupan model'
  for (const text of [reason, 'Tanpa data']) {
    if (margins.some(([x,y,right,bottom]) => right-x>70 && bottom-y>30 &&
        [.5,.7,.3,.84,.16].some(f => label((x+right)/2, y+(bottom-y)*f, text, '#def0f5')))) break
  }
  if (islands.length) for (const [lon,lat,name] of contextNames) {
    const ocean = name !== name.toUpperCase()
    c.font = ocean ? 'italic 12px "IBM Plex Sans", sans-serif' : '600 10px "IBM Plex Sans", sans-serif'
    label(xpos(lon), ypos(lat), name, ocean ? '#a0becc' : '#bfd2d8')
  }
  c.restore()
}
function drawMercatorGrid(c,image,g) {
  for (let j=0;j<g.ny-1;j+=4) {
    const cells=Math.min(4,g.ny-1-j),top=ypos(g.north-j*g.res),bottom=ypos(g.north-(j+cells)*g.res)
    c.drawImage(image,.5,j+.5,g.nx-1,cells,xpos(g.west),top,k*(g.east-g.west),bottom-top+.4)
  }
}
function drawFineTiles(c) {
  const specs=visibleFine()
  if(!specs.length)return
  const [west,south,east,north]=specs[0].meta.fine.bounds
  c.save()
  c.beginPath()
  c.rect(xpos(west),ypos(north),k*(east-west),ypos(south)-ypos(north))
  c.clip()
  for(const spec of specs){
    const tile=cachedWeather(spec)
    if(!tile)continue
    const image=weatherTileSheet(tile,times[step])
    if(!image)continue
    const g=tile.shape
    if(worldMode())c.drawImage(image,.5,.5,g.nx-1,g.ny-1,xpos(g.west),ypos(g.north),k*(g.east-g.west),k*(g.north-g.south))
    else drawMercatorGrid(c,image,g)
  }
  c.restore()
}
function terrain() {
  if (!k) return
  if (window.satellite?.active) return window.satellite.draw(surface)
  const c = surface
  // Sebelum grid siap, gambar satu peta dasar tanpa batas cakupan semu.
  // Tunda tile relief agar tidak berebut jaringan dengan prakiraan awal.
  const baseOnly=multi&&!worldMode()&&!lastMap
  const margins=lastMap&&regionalCoverage()&&!insideIndonesiaGrid()&&edgeLayerAvailable()
  const backdrop=margins&&regionalBackdrop(times[step])
  const [west,south,east,north] = baseOnly||margins?[-180,-MERC_LIMIT,180,MERC_LIMIT]:mapBounds()
  c.fillStyle = '#193748'
  c.fillRect(0, 0, w, h)
  if (!worldMode()&&!baseOnly&&!backdrop) drawContext(c)
  c.save()
  c.beginPath()
  if(worldMode()||regionalCoverage()) c.rect(xpos(west),ypos(north),k*(east-west),ypos(south)-ypos(north))
  else c.rect(xpos(W), ypos(T), k * (E - W), ypos(S) - ypos(T))
  c.clip()
  if (lastMap && worldMode()) {
    // Grid lintang-bujur pada proyeksi equirectangular; tanpa distorsi Mercator kutub.
    c.drawImage(sheet,.5,.5,360,180,xpos(-180),ypos(90),k*360,k*180)
    for(const spec of visibleWeather()){
      const d=cachedWeather(spec), fine=d&&weatherTileSheet(d,times[step])
      if(fine)c.drawImage(fine,.5,.5,60,60,xpos(d.shape.west),ypos(d.shape.south+15),k*15,k*15)
    }
    const regional=!grid.meta.fine&&worldRegionalAt({lon,lat},times[step]), fine=regional&&weatherTileSheet(regional,times[step])
    if(fine){
      const g=dataShape(regional)
      c.drawImage(fine,.5,.5,g.nx-1,g.ny-1,xpos(g.west),ypos(g.north),k*(g.east-g.west),ypos(g.south)-ypos(g.north))
    }
  } else if (lastMap) {
    const overview=backdrop&&weatherTileSheet(backdrop,times[step])
    if(overview)drawMercatorGrid(c,overview,dataShape(backdrop))
    if(margins)for(const spec of visibleWeather()){
      const tile=cachedWeather(spec), image=tile&&weatherTileSheet(tile,times[step])
      if(image)drawMercatorGrid(c,image,tile.shape)
    }
    c.save()
    c.beginPath()
    c.rect(xpos(W),ypos(T),k*(E-W),ypos(S)-ypos(T))
    c.clip()
    drawMercatorGrid(c,sheet,dataShape(grid))
    c.restore()
  }
  if(lastMap && fineEnabled())drawFineTiles(c)
  c.restore()
  c.save()
  c.beginPath()
  c.rect(xpos(west),ypos(north),k*(east-west),ypos(south)-ypos(north))
  c.clip()
  const l = clamp(Math.round(Math.log2((k * 360) / 256)), 5, 10),
    side = 360 / 2 ** l,
    px = k * side
  const x0 = Math.floor((180 + lon - w / 2 / k) / side),
    y0 = Math.floor((180 - merc(lat) - h / 2 / k) / side)
  if(!worldMode()&&!baseOnly) for (let x = x0; x <= x0 + Math.ceil(w / px); x++)
    for (let y = y0; y <= y0 + Math.ceil(h / px); y++) {
      const a = xpos(x * side - 180),
        b = h / 2 + (merc(lat) - 180 + y * side) * k
      if (a > w || b > h || a + px < xpos(west) || a > xpos(east) || b > ypos(south) || b + px < ypos(north)) continue
      const tile = reliefTile(l, x, y)
      if (tile) c.drawImage(tile, a, b, px + 0.5, px + 0.5)
    }
  while (tiles.size > 100) tiles.delete(tiles.keys().next().value)
  c.translate(xpos(0), ypos(0))
  c.scale(k, -k)
  c.strokeStyle = '#052f53a6'
  c.lineWidth = 1.1 / k
  c.fillStyle = lastMap ? '#e3f9ff12' : '#62acac'
  drawPaths(c, worldMode() ? worldIslands : islands, true)
  c.setLineDash([3 / k, 3 / k])
  c.lineWidth = 0.85 / k
  c.strokeStyle = '#04284199'
  if(!worldMode()) drawPaths(c, boundaries, false)
  c.restore()
  window.bmkgNowcast?.draw(c)
}
// Pengukuran relatif terhadap kanvas, termasuk saat panel berubah ukuran.
function readMapControls() {
  const frame = map.getBoundingClientRect()
  const rect = el => {
    const r = el?.getBoundingClientRect()
    return r?.width && r.height ? [r.left-frame.left,r.top-frame.top,r.right-frame.left,r.bottom-frame.top] : null
  }
  const rail = $('layer-panel')
  const panel = rail && getComputedStyle(rail).position !== 'static' ? rect(rail) : rect($('layers'))
  const tools = rect($('tools'))
  const keys = ['status','bmkg-layer','cyclone-layer','cyclone-list','sat-info'].map(id => rect($(id))).filter(Boolean)
  const scale = rect($('sat-legend')) || rect($('scale')) || rect($('notice')), credits = rect($('credits'))
  mapControls = [panel,tools,scale,credits,rect($('alert-layer')),rect($('warn-tip')),...keys].filter(Boolean)
  const bar = panel && panel[2] - panel[0] > w/2
  const left = !bar && panel && w > 650 ? Math.min(panel[2]+10, w*.28) : 10
  const right = tools ? Math.max(tools[0]-8, w*.55) : w-10
  // Tombol kanan atas berada di laut utara Papua, jauh dari wilayah Aceh.
  const top = Math.min(h*.48, Math.max(8,bar ? panel[3]+6 : 0,
    ...keys.map(r => r[3]+6 - (r[0]>w*.77 ? h*.25 : r[0]>w*.32 ? h*.025 : 0))))
  const bottom = Math.max(h*.66, Math.min(
    scale && scale[2] > w*.42 ? scale[1]-4 : h-5,
    credits && credits[0]<w*.77 ? credits[1]-5 : h-5,
  ))
  return {left,right,top,bottom}
}
// Ekstrem idn_provinces.geojson dengan ruang untuk pulau terluar.
const indonesia = {west:94.7,east:141.4,north:regionalMerc(6.25),south:regionalMerc(-11.35)}
// Batas kamera pembuka dalam derajat. Grid rinci tetap mengikuti wilayah Indonesia.
const openingBounds = {west:60,east:158,south:-45,north:30}
let openingView = null
function fitOpeningView(view) {
  const {west,east,south,north} = openingBounds
  const scale = Math.min((view.right-view.left)/(east-west),(h-16)/(north-south))
  z = clamp(scale/mapBaseScale(view),1,45)
  lon = (west+east)/2 + (w-view.left-view.right)/(2*scale)
  lat = (south+north)/2
}
function mapBaseScale(view = readMapControls()) {
  if (worldMode()) return Math.min(w/360,h/180)
  const {left,right,top,bottom} = view
  if (cycloneView) return Math.min((right-left)/100,h/(merc(30)-merc(-30)))
  return Math.max(.1, Math.min((right-left)/(indonesia.east-indonesia.west),
    (bottom-top)/(indonesia.north-indonesia.south)))
}
function markerTag(sx,sy,value,avoid) {
  const compact = w <= 650 && h < 350, height = compact ? 28 : 40
  const width = Math.min(w-16, (compact ? 30 : 44) + Math.min(compact ? 160 : 220,
    selected.name.length*(compact ? 7 : 8.5)) + value.length*(compact ? 8 : 10))
  // Cari ruang kosong di sekitar pin tanpa menggeser koordinatnya.
  const half = width/2
  const centers = [sx,...mapControls.flatMap(r => [r[0]-half-7,r[2]+half+7])]
    .map(x=>clamp(x,half+8,w-half-8)).sort((a,b)=>Math.abs(a-sx)-Math.abs(b-sx))
  for (const below of [false,true]) {
    const y = below ? sy+19+height : sy-19
    if (y-height < 3 || y > h-3) continue
    for (const x of centers) {
      if (Math.abs(x-sx) > half+8) continue
      const box = [x-half-3,y-height-3,x+half+3,y+3]
      if (avoid.some(r=>overlaps(r,box))) continue
      avoid.push(box)
      const tip = clamp(sx-x+half,12,width-12)
      return '<div class="tag '+(below?'below':'')+'" style="left:'+x+'px;top:'+y+'px;width:max-content;max-width:'+width+
        'px;--tag-tip:clamp(12px,calc(50% + '+(tip-half)+'px),calc(100% - 12px))"><span style="max-width:none">'+
        esc(selected.name)+'</span><b>'+value+'</b></div>'
    }
  }
  // Jika tak cukup ruang, pertahankan pin dan ringkasan di panel bawah.
  return ''
}
function paint(protectPin = false) {
  if (!w || !h) return
  const view = readMapControls()
  const [west,south,east,north] = mapBounds()
  // Sesuaikan saat layar berputar, sampai pengguna memindahkan kamera.
  if (openingView) {
    if (worldMode() && lon===openingView.lon && lat===openingView.lat && z===openingView.z) fitOpeningView(view)
    else openingView = null
  }
  k = mapBaseScale(view) * z
  if (z === 1 && !worldMode() && !cycloneView) {
    lon = (indonesia.west + indonesia.east)/2 + (w - view.left - view.right)/(2*k)
    lat = inv((indonesia.south + indonesia.north)/2 + (view.top + view.bottom - h)/(2*k))
  } else {
    const halfWidth = Math.min((east-west)/2, w/(2*k))
    const half = Math.min((merc(north)-merc(south))/2, h/(2*k))
    lon = clamp(lon, west + halfWidth, east - halfWidth)
    lat = inv(clamp(merc(lat), merc(south) + half, merc(north) - half))
    if (openingView) openingView = {lon,lat,z}
    // Jika panel mengubah tinggi peta hingga menutup pin, geser tampilan
    // sesedikit mungkin. Panning pengguna tidak pernah mengikuti pin.
    if (protectPin === true && pinned && z>1 && !worldMode() && !cycloneView) {
      const x = xpos(selected.lon), y = ypos(selected.lat)
      const safe = v => v>=13 && v<=h-13 && !mapControls.some(r=>overlaps([x-13,v-13,x+13,v+13],r))
      if (x>0 && x<w && y>0 && y<h && !safe(y)) {
        const options = mapControls.flatMap(r=>[r[1]-14,r[3]+14]).filter(safe)
        const target = options.sort((a,b)=>Math.abs(a-y)-Math.abs(b-y))[0]
        if (target != null) lat = inv(clamp(merc(lat)+(target-y)/k, merc(south)+half, merc(north)-half))
      }
    }
  }
  if (!forecastBlend || !sameView(forecastBlend.view)) {
    stopBlend()
    air.clearRect(0, 0, w, h)
  }
  if (!cameraMove) drawMap()
  scheduleFlow()
  $('plus').disabled = z >= 45
  $('minus').disabled = (window.satellite?.active || (multi?worldMode():model!=='gfs')) && z <= 1
  scheduleWeatherTiles()
  window.mapPrefs?.schedule()
}
function drawMap() {
  terrain()
  const satelliteMode = window.satellite?.active
  const sx = xpos(selected.lon),
    sy = ypos(selected.lat)
  const avoid = [...mapControls]
  let html = ''
  if (pinned && sx > 0 && sx < w && sy > 0 && sy < h) {
    avoid.unshift([sx-14,sy-14,sx+14,sy+14])
    const value = satelliteMode ? '' : preferPoint && rows[step]?.[layers[layer][2]] != null
      ? valueText(rows[step]) + ' · API'
      : valueText(fromGrid(selected, times[step])) + (preferPoint ? ' · Grid' : '')
    html =
      '<div class="pin' + (selected.device ? ' device' : '') + '" style="left:' +
      sx +
      'px;top:' +
      sy +
      'px"></div>' + markerTag(sx,sy,value,avoid)
  }
  for (const [i, p] of (worldMode() && z<2 ? [] : cities.entries())) {
    const u = xpos(p.lon),
      v = ypos(p.lat) + 19,
      d = Math.max(31, p.name.length * 4.4) + 6
    if (
      (pinned && p.name === selected.name) ||
      u < d ||
      u > w - d ||
      v < 23 ||
      v > h - 24 ||
      avoid.some(([x1, y1, x2, y2]) => u + d > x1 && u - d < x2 && v + 24 > y1 && v - 24 < y2)
    )
      continue
    avoid.push([u - d, v - 24, u + d, v + 24])
    const val = satelliteMode ? null : fromGrid(p, times[step])
    const cellVal = val?.[layers[layer][2]]
    html +=
      '<button class="city" data-p="' +
      i +
      '" style="left:' +
      u +
      'px;top:' +
      v +
      'px">' +
      esc(p.name) +
      (satelliteMode ? '' : '<span>' + (Number.isFinite(cellVal) ? mapNumber(cellVal) + cityUnits[layer] : '–') + '</span>') +
      '</button>'
  }
  if (html !== lastLabels) {
    $('labels').innerHTML = html
    lastLabels = html
  }
  window.cycloneLayer?.draw()
}
let lastLabels = ''
// Hanya raster peta yang berbaur. Waktu dan nilai tetap berasal dari langkah model.
let forecastBlend = null
function sameView(v) {
  return v.lon === lon && v.lat === lat && v.k === k && v.w === w && v.h === h &&
    v.layer === layer && v.grid === grid && !cameraMove && !window.satellite?.active
}
function stopBlend() {
  if (!forecastBlend) return
  const {canvas,animation} = forecastBlend
  forecastBlend = null
  animation?.cancel()
  canvas.hidden = true
}
function advanceForecast(next, duration) {
  stopBlend()
  const canvas = $('blend')
  if (canvas && next === step+1 && lastMap && !cameraMove && !lessMotion.matches && !document.hidden) {
    const source = surface.canvas
    if (canvas.width !== source.width) canvas.width = source.width
    if (canvas.height !== source.height) canvas.height = source.height
    canvas.getContext('2d').drawImage(source,0,0)
    forecastBlend = {canvas, view:{lon,lat,k,w,h,layer,grid}, wind}
  }
  show(next)
  if (!forecastBlend || !lastMap) return stopBlend()
  const blend = forecastBlend
  canvas.hidden = false
  $('dock').style.setProperty('--frame-duration',duration+'ms')
  blend.animation = canvas.animate([{opacity:1},{opacity:0}],{duration, easing:'ease-in-out'})
  blend.animation.onfinish = () => { if (forecastBlend === blend) stopBlend() }
}
let cameraMove = null
function stopCamera(keepPosition = false) {
  if (!cameraMove) return
  cancelAnimationFrame(cameraMove.frame)
  const position = cameraMove.position
  cameraMove = null
  if (keepPosition) {
    lon = position.lon
    lat = position.lat
    z = position.z
  }
  paint(true)
}
function moveCamera(change, duration) {
  const start = cameraMove?.position ?? {lon, lat, z}
  const wasRegional = !worldMode() && !cycloneView
  stopCamera()
  change()
  if (lessMotion.matches || document.hidden || !wasRegional || worldMode() || cycloneView || !lastMap) return
  const dx = lon - start.lon, dy = merc(lat) - merc(start.lat)
  const distance = Math.hypot(dx,dy) * k / z * Math.min(start.z, z)
  if (distance < 1 && Math.abs(start.z - z) < .001) return
  // Perlebar cakupan di tengah perjalanan antarkota yang berjauhan.
  const span = Math.max(1, distance / Math.max(w,h))
  if (span > 1) duration += Math.min(230, Math.log2(span) * 110)
  let lastFrame, elapsed = 0
  cameraMove = {position:start}
  probe.hidden = true
  window.explore?.highlight(null)
  scheduleFlow()
  function tick(now) {
    // Muat tabel atau ubin yang lama tidak boleh menghabiskan seluruh transisi.
    if (lastFrame != null) elapsed += Math.min(42, now - lastFrame)
    lastFrame = now
    const t = Math.min(elapsed / duration, 1)
    if (t === 1) return stopCamera()
    const progress = t*t*(3-2*t)
    // Interpolasi skala logaritmik dengan pusat tertimbang agar titik tujuan
    // tetap terlihat. Hanya bingkai gambar yang memakai posisi perantara.
    const target = {lon, lat, z, k}
    const q = start.z * (1-progress) / (start.z * (1-progress) + z * progress)
    const sweep = 1 + (span - 1) * 4 * progress * (1 - progress)
    const zoomNow = Math.max(1, start.z * (z / start.z)**progress / sweep)
    try {
      lon += (start.lon - lon) * q
      lat = inv(merc(lat) + (merc(start.lat) - merc(lat)) * q)
      k *= zoomNow / z
      z = zoomNow
      cameraMove.position = {lon,lat,z}
      drawMap()
    } finally {
      lon = target.lon
      lat = target.lat
      z = target.z
      k = target.k
    }
    cameraMove.frame = requestAnimationFrame(tick)
  }
  tick()
}
function zoomButton(factor) {
  moveCamera(() => {
    if (openingView && factor>1 && !pinned) {
      // Pada layar lebar tepi 180° menggeser pusat awal ke barat.
      // Tombol + tetap menuju Indonesia. Roda mouse mengikuti kursor.
      lon = (W+E)/2
      lat = (S+T)/2
      factor = Math.max(factor,w/(2*(WORLD.east-lon)*k))
    }
    zoom(factor)
  }, 210)
}
function zoom(f, x = w / 2, y = h / 2) {
  if(f<1&&z<=1&&!worldMode()){
    if (window.satellite?.active) return
    // IFS/AIFS hanya regional. Jangan ganti model diam-diam saat zoom.
    // GFS melanjutkan ke dunia tanpa melompat ke skala seluruh bumi.
    if(multi||model==='gfs')changeModel('world',!cycloneView?{view:{lon,lat,scale:k*f}}:null)
    return
  }
  if(worldMode()) regionalZoomRequested=f>1
  const next = clamp(z * f, 1, 45),
    r = (1 - z / next) / k
  lon += (x - w / 2) * r
  lat = inv(merc(lat) - (y - h / 2) * r)
  z = next
  paint()
}
function focusMap(all = false) {
  moveCamera(() => centerMap(all), 420)
}
function centerMap(all) {
  if(worldMode()){
    regionalZoomRequested=!all
    lat=all?0:selected.lat;lon=all?0:selected.lon
    z=all?1:Math.min(45,Math.max(4,Math.min(w/8,h/5)/(k/z)))
    paint();return
  }
  if (cycloneView) { cycloneView=false; z=1; paint() }
  lat = all ? -2 : selected.lat
  lon = all ? 118 : selected.lon
  z = all ? 1 : Math.min(34, Math.max(7, Math.min(w / 4, h / 1.65) / (k / z)))
  paint(true)
}
let dots = [],
  prev = 0
function resetDot(p) {
  p.x = Math.random() * w
  p.y = Math.random() * h
  p.age = 15 + Math.random() * 55
  return p
}
function resize() {
  w = map.clientWidth
  h = map.clientHeight
  if (!w || !h) return
  const ratio = Math.min(2, window.devicePixelRatio || 1)
  const bw = Math.round(w*ratio), bh = Math.round(h*ratio)
  for (const ctx of [surface, air]) {
    if (ctx.canvas.width !== bw) ctx.canvas.width = bw
    if (ctx.canvas.height !== bh) ctx.canvas.height = bh
    ctx.setTransform(bw/w, 0, 0, bh/h, 0, 0)
  }
  const count = Math.min(4000,Math.round(w*h/570))
  if (dots.length > count) dots.length = count
  while (dots.length < count) dots.push(resetDot({}))
  paint(true)
}
let flowFrame = 0
function scheduleFlow() {
  if (anim && wind && w && h && !document.hidden && !cameraMove && !window.satellite?.active) {
    if (!flowFrame) flowFrame = requestAnimationFrame(flow)
  } else if (flowFrame) {
    cancelAnimationFrame(flowFrame)
    flowFrame = 0
  }
}
function flow(now) {
  flowFrame = 0
  scheduleFlow()
  if (!flowFrame || now - prev < 32) return
  prev = now
  air.globalCompositeOperation = 'destination-in'
  air.fillStyle = 'rgba(0,0,0,.83)'
  air.fillRect(0, 0, w, h)
  air.globalCompositeOperation = 'source-over'
  air.strokeStyle = layer === 0 ? '#ffffffa8' : '#ffffff59'
  air.lineWidth = 1.2
  const global = worldMode(), g = global ? WORLD : dataShape(grid)
  const {nx,ny} = g, centerY = merc(lat)
  const previous = forecastBlend?.wind
  const blend = previous && forecastBlend.animation?.effect.getComputedTiming().progress
  air.save()
  air.beginPath()
  const extended=regionalCoverage()&&edgeLayerAvailable()
  const useDetail=global||extended||fineEnabled()
  const [west,south,eastBound,north]=global||extended?[-180,-90,180,90]:[W,S,E,T]
  air.rect(xpos(west),ypos(north),k*(eastBound-west),ypos(south)-ypos(north))
  air.clip()
  air.beginPath()
  for (const p of dots) {
    if (--p.age < 0 || p.x < 0 || p.x >= w || p.y < 0 || p.y >= h) resetDot(p)
    const dx = toLon(p.x), dy = inv(centerY - (p.y - h/2)/k)
    const fine = useDetail ? worldFineVector({lon:dx,lat:dy},times[step]) : null
    const x = (dx-g.west)/g.res, y = (dy-g.south)/g.res
    if (!fine && (x < 0 || y < 0 || x >= nx - 1 || y >= ny - 1)) continue
    const a = x % 1,
      b = y % 1,
      n = Math.floor(y) * nx + Math.floor(x)
    const at = A => {
      if (A[n] === -32768 || A[n+1] === -32768 || A[n+nx] === -32768 || A[n+nx+1] === -32768) return NaN
      return (A[n] * (1 - a) + A[n + 1] * a) * (1 - b) + (A[n + nx] * (1 - a) + A[n + nx + 1] * a) * b
    }
    let u = fine ? fine[0] : at(wind[0]), v = fine ? fine[1] : at(wind[1])
    if (!fine && blend != null && previous[0].length === wind[0].length) {
      const a = at(previous[0]), b = at(previous[1])
      if (Number.isFinite(a) && Number.isFinite(b)) {
        u = a + (u-a)*blend
        v = b + (v-b)*blend
      }
    }
    if (!Number.isFinite(u) || !Number.isFinite(v)) continue
    air.moveTo(p.x, p.y)
    // Longitude degrees are narrower at high latitude on the world map.
    const east = global ? Math.max(.01,Math.cos(dy*rad)) : 1
    p.x += u * 0.038 / east
    p.y -= v * 0.038
    air.lineTo(p.x, p.y)
  }
  air.stroke()
  air.restore()
}
function geoPaths(obj, global = false) {
  // Simpan batas poligon agar zoom tidak menggambar pulau di luar layar.
  const paths = []
  for (const {geometry: g} of obj.features) {
    for (const poly of g.type === 'Polygon' ? [g.coordinates] : g.coordinates) {
      const path = new Path2D()
      let west = Infinity, east = -Infinity, north = -Infinity, south = Infinity
      for (const ring of poly) {
        for (let i=0; i<ring.length; i++) {
          const [x,lat] = ring[i], y = global ? lat : regionalMerc(lat)
          west = Math.min(west,x); east = Math.max(east,x)
          south = Math.min(south,y); north = Math.max(north,y)
          if (i) path.lineTo(x,y)
          else path.moveTo(x,y)
        }
        path.closePath()
      }
      paths.push({path,west,east,south,north})
    }
  }
  return paths
}
function drawPaths(c, paths, fill) {
  const west = toLon(-1), east = toLon(w+1),
    north = merc(lat)+(h/2+1)/k, south = merc(lat)-(h/2+1)/k
  for (const item of paths) {
    if (item.east < west || item.west > east || item.north < south || item.south > north) continue
    if (fill) c.fill(item.path,'evenodd')
    c.stroke(item.path)
  }
}
let worldOutlineTask
function loadWorldOutlines(){
  if(!worldOutlineTask) worldOutlineTask=getJSON('data/world-110m.geojson').then(geo=>{
    worldIslands=geoPaths(geo,true);paint()
  }).catch(()=>{worldOutlineTask=null;toast('Batas negara global belum termuat.')})
  return worldOutlineTask
}
async function outlines() {
  await Promise.all(
    ['world_countries', 'idn_provinces'].map(async (f, i) => {
      const geo = await getJSON('data/' + f + '.geojson')
      if (i) {
        indexProvinces(geo)
        if (!worldMode() && selected.custom && !selected.manual && (!selected.restored || selected.uncertain)) {
          const updated = selected.device
            ? devicePoint(selected.lat, selected.lon, selected.accuracy)
            : freePoint(selected.lat, selected.lon)
          if (updated.province && selected.restored) {
            // Perbarui zona yang belum pasti tanpa mengubah titik GPS, judul,
            // pembesaran, atau status panel yang baru dipulihkan.
            const at = following ? Date.now() : times[step]
            selected.offset = updated.offset
            selected.province = updated.province
            selected.uncertain = false
            period()
            step = nearest(at)
            refreshRows()
          } else if (updated.province) {
            if (selected.coordinate) Object.assign(updated,{coordinate:true,path:selected.path})
            choose(updated, false, true)
          }
        }
      }
      const p = geoPaths(geo)
      if (i) boundaries = p
      else islands = p
      paint()
    }),
  )
}
function panMap(dx,dy) {
  lon+=dx/k
  lat=inv(merc(lat)+dy/k)
  // Lanjutkan geser melewati batas proyeksi nasional tanpa mengunci tepi grid.
  if(regionalCoverage()&&!insideIndonesiaGrid()) {
    changeModel('world',{view:{lon,lat,scale:k},keepPoint:true})
    return
  }
  paint()
}
function mapEvents() {
  // Perubahan ukuran kontrol tidak selalu mengubah ukuran kanvas.
  const controls = new ResizeObserver(() => {
    if (w && h && map.clientWidth === w && map.clientHeight === h) paint()
  })
  for (const el of [$('layer-panel') || $('layers'),$('tools'),$('status'),$('scale'),$('notice'),$('credits'),$('sat-info'),$('sat-legend')]) {
    if (el) controls.observe(el)
  }
  // Pindah monitor dapat mengubah DPR walau dimensi CSS tetap sama.
  function followPixelRatio() {
    const media = matchMedia('(resolution: '+window.devicePixelRatio+'dppx)')
    media.addEventListener('change', () => { resize(); followPixelRatio() }, {once:true})
  }
  followPixelRatio()
  $('layers').innerHTML = layers
    .map(
      (a, i) =>
        '<button data-index="' +
        i +
        '" aria-label="' + esc(a[0]) + '" title="' +
          (['Angin permukaan','Akumulasi presipitasi','Suhu udara','Kelembapan relatif','Tutupan awan','Tekanan muka laut','Radiasi gelombang pendek','CAPE · energi potensial konvektif','CIN · hambatan konveksi'][i]) +
        '">' +
        icon(a[3]) +
          '<span>' + a[0] + '</span>' +
        '</button>',
    )
    .join('')
  $('layers').onclick = (e) => {
    const el = e.target.closest('button')
    if (el && !el.disabled) {
      window.satellite?.close()
      layer = +el.dataset.index
      field()
      window.explore?.drawTrend()
      paint()
    }
  }
  $('plus').onclick = () => zoomButton(1.4)
  $('minus').onclick = () => zoomButton(1 / 1.4)
  $('center').onclick = locateDevice
  $('center').insertAdjacentHTML(
    'afterend',
    '<button id="national" title="Seluruh Indonesia" aria-label="Seluruh Indonesia">ID</button><button id="world-view" aria-label="Seluruh dunia" title="Seluruh dunia" aria-pressed="false"><svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="12" r="10"/><ellipse cx="12" cy="12" rx="4.4" ry="10"/><path d="M2 12h20"/></svg></button>',
  )
  $('national').onclick = () => {
    finishLocation()
    window.bmkgNowcast?.clearFocus()
    if(worldMode())changeModel(worldModel)
    focusMap(true)
  }
  $('world-view').onclick=()=>{if(!worldMode())changeModel('world');else focusMap(true)}
  $('anim').setAttribute('aria-pressed', anim)
  $('anim').onclick = () => {
    anim = !anim
    $('anim').setAttribute('aria-pressed', anim)
    air.clearRect(0, 0, w, h)
    scheduleFlow()
  }
  map.onwheel = (e) => {
    e.preventDefault()
    stopCamera(true)
    zoom(
      Math.exp(-clamp(e.deltaY, -150, 150) * 0.0018),
      e.clientX - map.getBoundingClientRect().left,
      e.clientY - map.getBoundingClientRect().top,
    )
  }
  map.onkeydown = (e) => {
    if (e.target.closest('button')) return
    if (e.key === '+' || e.key === '=') zoomButton(1.25)
    if (e.key === '-') zoomButton(0.8)
    if (e.key.startsWith('Arrow')) {
      stopCamera(true)
      e.preventDefault()
      panMap(((e.key === 'ArrowRight') - (e.key === 'ArrowLeft')) * 85,
             ((e.key === 'ArrowUp') - (e.key === 'ArrowDown')) * 85)
    }
  }
  const pointers = new Map()
  const dist = () => {
    let [a, b] = pointers.values()
    return Math.hypot(a.x - b.x, a.y - b.y)
  }
  map.onpointerdown = (e) => {
    if (e.target.closest('button')) return
    stopCamera(true)
    probe.hidden = true
    map.setPointerCapture(e.pointerId)
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, moved: false })
    if (pointers.size > 1) for (const p of pointers.values()) p.moved = true
  }
  map.onpointermove = (e) => {
    const p = pointers.get(e.pointerId)
    if (!p) {
      if (!cameraMove && pointers.size === 0 && e.pointerType === 'mouse' && !e.target.closest('button')) {
        const box = map.getBoundingClientRect()
        showProbe(e.clientX - box.left, e.clientY - box.top)
      } else {
        probe.hidden = true
        window.explore?.highlight(null)
      }
      return
    }
    probe.hidden = true
    if (Math.hypot(e.clientX - p.sx, e.clientY - p.sy) > 5) p.moved = true
    const d = pointers.size === 2 ? dist() : 0
    if (!d && !p.moved) return
    const dx=p.x-e.clientX, dy=e.clientY-p.y
    p.x = e.clientX
    p.y = e.clientY
    if (d) zoom(dist() / d)
    else panMap(dx,dy)
  }
  map.onpointerup = (e) => {
    const p = pointers.get(e.pointerId)
    pointers.delete(e.pointerId)
    if (p && !p.moved && pointers.size === 0 && !e.target.closest('button')) {
      const box = map.getBoundingClientRect()
      pickPoint(e.clientX - box.left, e.clientY - box.top)
    }
  }
  map.onpointercancel = (e) => pointers.delete(e.pointerId)
  map.onpointerleave = () => (probe.hidden = true)
  $('labels').onclick = (e) => {
    const el = e.target.closest('button')
    if (el) {
      // Di skala kecil label kota bisa menutupi poligon lain. Utamakan
      // koordinat yang diketuk. Aktivasi via keyboard tetap memilih kota.
      if (e.detail && !window.satellite?.active) {
        const box = map.getBoundingClientRect(), x = e.clientX - box.left, y = e.clientY - box.top
        if (window.bmkgNowcast?.atPoint({lon:toLon(x),lat:toLat(y)})) return pickPoint(x,y)
      }
      const city = cities[+el.dataset.p], warn = !window.satellite?.active && window.bmkgNowcast?.atPoint(city)
      choose(city, true, !!warn)
      if (warn) window.bmkgNowcast.showPoint(warn)
    }
  }
  document.addEventListener('visibilitychange',scheduleFlow)
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)weatherPump()})
  window.addEventListener('online',()=>{weatherFailed.clear();weatherPump()})
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopCamera() })
  lessMotion.addEventListener('change', () => {
    if (lessMotion.matches) { stopCamera(); stopBlend() }
  })
}
