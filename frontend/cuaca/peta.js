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
  anim = !matchMedia('(prefers-reduced-motion: reduce)').matches
const mapBounds = () => worldMode()?[-180,-90,180,90]:cycloneView ? [65, -30, 165, 30] : [W,S,E,T]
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
const displayUnit = () => layer === 1 ? ' mm/' + interval() + ' jam' : layerUnits[layer]
const cityUnits = ['', '', '°', '%', '%', '', '', '', '']
const compass = ['U', 'TL', 'T', 'TG', 'S', 'BD', 'B', 'BL']
const dirText = (deg) => compass[Math.round(((deg % 360) + 360) % 360 / 45) % 8]
const valueText = (v) => {
  const val = v?.[layers[layer][2]]
  return Number.isFinite(val) ? num(val) + displayUnit() : '–'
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
  if (!lastMap || !w || !h) return (probe.hidden = true)
  const pLat = toLat(cy),
    pLon = toLon(cx)
  const res = interpAt(pLat, pLon)
  if (!res || !Number.isFinite(res.val)) return (probe.hidden = true)
  const extra = res.dir != null ? ' · dari ' + dirText(res.dir) + ' (' + Math.round(res.dir)%360 + '°) → ' + dirText(res.dir+180) : ''
  probe.innerHTML =
    '<strong>' +
    num(res.val) +
    displayUnit() +
    extra +
    '</strong><small>' +
    pLat.toFixed(2).replace('.', ',') +
    '°, ' +
    pLon.toFixed(2).replace('.', ',') +
    '°'+(res.resolution?' · grid '+resolutionText(res.resolution):'')+'</small>'
  probe.hidden = false
  const left = cx + 14 + probe.offsetWidth > w ? cx - probe.offsetWidth - 12 : cx + 14
  const top = cy - probe.offsetHeight - 10 < 8 ? cy + 16 : cy - probe.offsetHeight - 10
  probe.style.left = clamp(left, 8, Math.max(8, w - probe.offsetWidth - 8)) + 'px'
  probe.style.top = clamp(top, 8, Math.max(8, h - probe.offsetHeight - 8)) + 'px'
}
function pickPoint(cx, cy) {
  const pLat = toLat(cy),
    pLon = toLon(cx)
  if(worldMode()){
    if(Math.abs(pLat)>90 || Math.abs(pLon)>180)return
    const p=worldPoint(pLat,pLon), warn=window.bmkgNowcast?.atPoint(p)
    choose(p,false,!!warn)
    if(warn)window.bmkgNowcast.showPoint(warn)
    return
  }
  if (pLat < S || pLat > T || pLon < W || pLon > E) return
  const p = freePoint(pLat, pLon)
  const warn = window.bmkgNowcast?.atPoint(p)
  choose(p, false, !!warn)
  if (warn) window.bmkgNowcast.showPoint(warn)
  if (p.uncertain) toast('Zona belum pasti. WIB dipakai sementara. Pilih zona lewat ringkasan titik.')
}
let tilePalette=null
function field() {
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
    el.setAttribute('aria-pressed', i === layer)
  })
  $('scale').hidden = o < 0
  lastMap = o >= 0
  wind = null
  if (!lastMap) return
  $('scale').innerHTML =
    (idx === 2 ? 'Kelembapan' : fieldName === 'convective_inhibition' ? '|CIN|' : title) +
    ' <span>· ' +
    (layer === 1 ? 'mm / ' + interval() + ' jam' : unit) +
    '</span><div class="strip" style="background:linear-gradient(90deg,' +
    colors.join(',') +
    ')"></div><div class="numbers">' +
    breaks.map((v,i) => '<div>' + ((worldMode()||model==='gfs') ? num(v)+(i===breaks.length-1&&[0,1].includes(layer)?'+':'') : fmt(v, layer)) + '</div>').join('') +
    '</div>'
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
  const key=layer+'|'+t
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
    const v=fieldName==='wind'?Math.hypot(d.values[o+3*stride+i],d.values[o+4*stride+i])*.36:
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
      tileTimer = setTimeout(terrain, 80)
    } catch {
      /* Jika CORS ditolak, gunakan batas lokal. */
    }
  }
  img.src = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/' + id + '.png'
  return null
}
// Bingkai koordinat di luar cakupan model. Jangan warnai area tanpa data
// dengan warna dari skala prakiraan.
function drawMargins(c) {
  const left = xpos(W), right = xpos(E), top = ypos(T), bottom = ypos(S)
  if (left <= 0 && right >= w && top <= 0 && bottom >= h) return
  c.save()
  c.beginPath()
  c.rect(0, 0, w, h)
  c.rect(left, top, right - left, bottom - top)
  c.clip('evenodd')
  c.strokeStyle = '#96bfd424'
  c.fillStyle = '#b8cedb'
  c.font = '10px system-ui'
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.beginPath()
  for (let x = -180; x <= 180; x += 10) {
    const px = Math.round(xpos(x)) + 0.5
    if (px < 0 || px > w) continue
    c.moveTo(px, 0)
    c.lineTo(px, h)
    if (px > left + 16 && px < right - 16 && bottom < h - 110)
      c.fillText(Math.abs(x) + (x < 0 ? '°BB' : '°BT'), px, bottom + 15)
  }
  for (let y = -80; y <= 80; y += 10) {
    const py = Math.round(ypos(y)) + 0.5
    if (py < 0 || py > h) continue
    c.moveTo(0, py)
    c.lineTo(w, py)
    if (left > 58 && py > top + 12 && py < Math.min(bottom - 12, h - 95))
      c.fillText(Math.abs(y) + (y < 0 ? '°LS' : y > 0 ? '°LU' : '°'), left - 30, py)
  }
  c.stroke()
  c.restore()
}
function terrain() {
  if (!k) return
  const c = surface
  const [west,south,east,north] = mapBounds()
  c.fillStyle = '#193748'
  c.fillRect(0, 0, w, h)
  if (!worldMode() && !cycloneView) drawMargins(c)
  c.save()
  c.beginPath()
  if(worldMode()) c.rect(xpos(-180),ypos(90),k*360,ypos(-90)-ypos(90))
  else c.rect(xpos(W), ypos(T), k * (E - W), ypos(S) - ypos(T))
  c.clip()
  if (lastMap && worldMode()) {
    // Grid lintang-bujur pada proyeksi equirectangular; tanpa distorsi Mercator kutub.
    c.drawImage(sheet,.5,.5,360,180,xpos(-180),ypos(90),k*360,k*180)
    for(const spec of visibleWeather()){
      const d=cachedWeather(spec), fine=d&&weatherTileSheet(d,times[step])
      if(fine)c.drawImage(fine,.5,.5,60,60,xpos(d.shape.west),ypos(d.shape.south+15),k*15,k*15)
    }
    const regional=worldRegionalAt({lon,lat},times[step]), fine=regional&&weatherTileSheet(regional,times[step])
    if(fine){
      const g=dataShape(regional)
      c.drawImage(fine,.5,.5,g.nx-1,g.ny-1,xpos(g.west),ypos(g.north),k*(g.east-g.west),ypos(g.south)-ypos(g.north))
    }
  } else if (lastMap) {
    // Resampling Mercator per pita; potong pita terakhir agar grid .13 tetap tepat.
    const g=dataShape(grid)
    for (let j = 0; j < g.ny - 1; j += 4) {
      const cells=Math.min(4,g.ny-1-j),top=ypos(g.north-j*g.res),bottom=ypos(g.north-(j+cells)*g.res)
      c.drawImage(sheet,.5,j+.5,g.nx-1,cells,xpos(g.west),top,k*(g.east-g.west),bottom-top+.4)
    }
  }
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
  if(!worldMode()) for (let x = x0; x <= x0 + Math.ceil(w / px); x++)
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
  for (const p of (worldMode()?worldIslands:islands)) {
    c.fill(p, 'evenodd')
    c.stroke(p)
  }
  c.setLineDash([3 / k, 3 / k])
  c.lineWidth = 0.85 / k
  c.strokeStyle = '#04284199'
  if(!worldMode()) for (const p of boundaries) c.stroke(p)
  c.restore()
  window.bmkgNowcast?.draw(c)
}
function mapBaseScale() {
  const phone = w <= 650
  const usable = phone ? w - 70 : w < 900 ? w - 176 : w - 2 * ($('layers').offsetWidth + 22)
  const [west,south,east,north] = mapBounds()
  return worldMode()?Math.min(w/360,h/180):cycloneView ? Math.min(Math.max(1,usable)/(east-west),h/(merc(north)-merc(south))) :
    Math.min(w / 51, Math.max(1, usable) / 47, h / 18.8)
}
function paint() {
  if (!w || !h) return
  // Sisakan ruang untuk tombol di tepi peta, terutama di layar pendek.
  const phone = w <= 650
  const [west,south,east,north] = mapBounds()
  k = mapBaseScale() * z
  const halfWidth = w / (2 * k)
  if (z === 1 || halfWidth >= (east - west) / 2) {
    // Pada skala nasional pusatkan grid di ruang yang bebas dari kontrol.
    const spare = Math.max(0, w - (east - west) * k)
    lon = (west + east) / 2 + (worldMode()?0:phone ? Math.min(20, (w - 47 * k) / 2) :
      w < 900 ? -Math.min(14, spare / 2) : 0) / k
  } else lon = clamp(lon, west + halfWidth, east - halfWidth)
  const half = Math.min((merc(north) - merc(south)) / 2, h / (2 * k))
  lat = inv(clamp(merc(lat), merc(south) + half, merc(north) - half))
  terrain()
  air.clearRect(0, 0, w, h)
  const sx = xpos(selected.lon),
    sy = ypos(selected.lat)
  const frame = map.getBoundingClientRect()
  const avoid = [
    [0, h - 95, 290, h],
    [w - 250, h - 25, w, h],
    [w - 74, 0, w, 245],
    ...['layers', 'status', 'bmkg-layer', 'cyclone-layer', 'cyclone-list'].map(id => {
      const b = $(id).getBoundingClientRect()
      return [b.left - frame.left, b.top - frame.top, b.right - frame.left, b.bottom - frame.top]
    }),
  ]
  let html = ''
  if (pinned && sx > 0 && sx < w && sy > 0 && sy < h) {
    const compact = w <= 650 && h < 350
    // Leave room for the scale when the forecast is open on a small phone.
    const y = compact ? clamp(sy < 165 ? sy + 48 : sy - 15, 143, h - (w <= 370 ? 54 : 59))
      : sy < (w < 650 ? 167 : 110) ? sy + 70 : sy - 19
    const tagHalf = Math.max(115, selected.name.length * 4.6 + 68)
    const tx = clamp(sx, w > 650 && sy < 460 ? 225 : tagHalf, w - tagHalf)
    avoid.unshift([tx - tagHalf - 10, y - 48, tx + tagHalf + 10, y + 26])
    html =
      '<div class="pin' + (selected.device ? ' device' : '') + '" style="left:' +
      sx +
      'px;top:' +
      sy +
      'px"></div><div class="tag ' +
      (y > sy ? 'below' : '') +
      '" style="left:' +
      tx +
      'px;top:' +
      y +
      'px"><span>' +
      esc(selected.name) +
      '</span><b>' +
      (preferPoint && rows[step]?.[layers[layer][2]] != null
        ? valueText(rows[step]) + ' · API'
        : valueText(fromGrid(selected, times[step])) + (preferPoint ? ' · Grid' : '')) +
      '</b></div>'
  }
  for (const [i, p] of (worldMode()&&z<4?[]:cities.entries())) {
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
    const val = fromGrid(p, times[step])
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
      '<span>' +
      (Number.isFinite(cellVal) ? num(cellVal) + cityUnits[layer] : '–') +
      '</span></button>'
  }
  $('labels').innerHTML = html
  window.cycloneLayer?.draw()
  $('plus').disabled = z >= 45
  $('minus').disabled = (multi?worldMode():model!=='gfs') && z <= 1
  scheduleWeatherTiles()
}
function zoom(f, x = w / 2, y = h / 2) {
  if(f<1&&z<=1&&!worldMode()){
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
  paint()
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
  const ratio = Math.min(2, window.devicePixelRatio)
  for (const ctx of [surface, air]) {
    ctx.canvas.width = w * ratio
    ctx.canvas.height = h * ratio
    ctx.scale(ratio, ratio)
  }
  dots = Array.from({ length: Math.round((w * h) / 570) }, () => resetDot({}))
  paint()
}
function flow(now) {
  requestAnimationFrame(flow)
  if (!anim || !wind || now - prev < 32 || document.hidden) return
  prev = now
  air.globalCompositeOperation = 'destination-in'
  air.fillStyle = 'rgba(0,0,0,.83)'
  air.fillRect(0, 0, w, h)
  air.globalCompositeOperation = 'source-over'
  air.strokeStyle = layer === 0 ? '#ffffffa8' : '#ffffff59'
  air.lineWidth = 1.2
  air.beginPath()
  for (const p of dots) {
    if (--p.age < 0 || p.x < 0 || p.x >= w || p.y < 0 || p.y >= h) resetDot(p)
    const g=worldMode()?WORLD:dataShape(grid),nx=g.nx,ny=g.ny
    const x = (lon + (p.x - w / 2) / k - g.west) / g.res,
      y = (inv(merc(lat) - (p.y - h / 2) / k) - g.south) / g.res
    if (x < 0 || y < 0 || x >= nx - 1 || y >= ny - 1) continue
    const a = x % 1,
      b = y % 1,
      n = Math.floor(y) * nx + Math.floor(x)
    const at = (A) =>
      (A[n] * (1 - a) + A[n + 1] * a) * (1 - b) + (A[n + nx] * (1 - a) + A[n + nx + 1] * a) * b
    const fine=worldMode()?worldFineVector({lon:toLon(p.x),lat:toLat(p.y)},times[step]):null
    air.moveTo(p.x, p.y)
    // Longitude degrees are narrower at high latitude on the world map.
    const east=worldMode()?Math.max(.01,Math.cos(toLat(p.y)*rad)):1
    p.x += (fine?fine[0]:at(wind[0])) * 0.038 / east
    p.y -= (fine?fine[1]:at(wind[1])) * 0.038
    air.lineTo(p.x, p.y)
  }
  air.stroke()
}
function geoPaths(obj,global=false) {
  return obj.features.flatMap((f) => {
      const g = f.geometry
      return (g.type === 'Polygon' ? [g.coordinates] : g.coordinates)
        .filter((poly) => global || poly[0].some(([x, y]) => x >= 60 && x <= 170 && y >= -35 && y <= 35))
        .map((poly) => {
          const p = new Path2D()
          for (const ring of poly) {
            ring.forEach(([x, y], i) => (i ? p.lineTo(x, global?y:regionalMerc(y)) : p.moveTo(x, global?y:regionalMerc(y))))
            p.closePath()
          }
          return p
        })
    })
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
        if (!worldMode() && selected.custom && !selected.manual) {
          const updated = selected.device
            ? devicePoint(selected.lat, selected.lon, selected.accuracy)
            : freePoint(selected.lat, selected.lon)
          if (updated.province) choose(updated, false)
        }
      }
      const p = geoPaths(geo)
      if (i) boundaries = p
      else islands = p
      paint()
    }),
  )
}
function mapEvents() {
  $('layers').innerHTML = layers
    .map(
      (a, i) =>
        '<button data-index="' +
        i +
        '" title="' +
        (i === 3 ? 'Kelembapan' : a[0]) +
        '">' +
        icon(a[3]) +
        a[0] +
        '</button>',
    )
    .join('')
  $('layers').onclick = (e) => {
    const el = e.target.closest('button')
    if (el && !el.disabled) {
      layer = +el.dataset.index
      field()
      paint()
    }
  }
  $('plus').onclick = () => zoom(1.4)
  $('minus').onclick = () => zoom(1 / 1.4)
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
  }
  map.onwheel = (e) => {
    e.preventDefault()
    zoom(
      Math.exp(-clamp(e.deltaY, -150, 150) * 0.0018),
      e.clientX,
      e.clientY - map.getBoundingClientRect().top,
    )
  }
  map.onkeydown = (e) => {
    if (e.target.closest('button')) return
    if (e.key === '+' || e.key === '=') zoom(1.25)
    if (e.key === '-') zoom(0.8)
    if (e.key.startsWith('Arrow')) {
      e.preventDefault()
      lon += (((e.key === 'ArrowRight') - (e.key === 'ArrowLeft')) * 85) / k
      lat += (((e.key === 'ArrowUp') - (e.key === 'ArrowDown')) * 85) / k
      paint()
    }
  }
  const pointers = new Map()
  const dist = () => {
    let [a, b] = pointers.values()
    return Math.hypot(a.x - b.x, a.y - b.y)
  }
  map.onpointerdown = (e) => {
    if (e.target.closest('button')) return
    probe.hidden = true
    map.setPointerCapture(e.pointerId)
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, moved: false })
    if (pointers.size > 1) for (const p of pointers.values()) p.moved = true
  }
  map.onpointermove = (e) => {
    const p = pointers.get(e.pointerId)
    if (!p) {
      if (pointers.size === 0 && e.pointerType === 'mouse' && !e.target.closest('button')) {
        const box = map.getBoundingClientRect()
        showProbe(e.clientX - box.left, e.clientY - box.top)
      } else probe.hidden = true
      return
    }
    probe.hidden = true
    if (Math.hypot(e.clientX - p.sx, e.clientY - p.sy) > 5) p.moved = true
    const d = pointers.size === 2 ? dist() : 0
    if (!d) {
      lon -= (e.clientX - p.x) / k
      lat = inv(merc(lat) + (e.clientY - p.y) / k)
    }
    p.x = e.clientX
    p.y = e.clientY
    if (d) zoom(dist() / d)
    else paint()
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
      if (e.detail) {
        const box = map.getBoundingClientRect(), x = e.clientX - box.left, y = e.clientY - box.top
        if (window.bmkgNowcast?.atPoint({lon:toLon(x),lat:toLat(y)})) return pickPoint(x,y)
      }
      const city = cities[+el.dataset.p], warn = window.bmkgNowcast?.atPoint(city)
      choose(city, true, !!warn)
      if (warn) window.bmkgNowcast.showPoint(warn)
    }
  }
  requestAnimationFrame(flow)
}
