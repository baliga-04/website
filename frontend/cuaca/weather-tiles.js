// Tile meteorologi numerik lintang/bujur, bukan tile gambar XYZ.
// Hari berisi 4 frame, susunan [field][time][lat][lon], little endian int16.
const WEATHER_ZOOM=4, WEATHER_CACHE=128, WEATHER_WORKERS=6
const weatherCache=new Map(), weatherActive=new Map(), weatherFailed=new Map()
let weatherWanted=new Map(), weatherCatalogKey='', weatherTimer, weatherRefreshTimer, weatherWasFine=false, weatherLastLabel=''
function fineWeather() { return worldMode() && z>=WEATHER_ZOOM && grid?.key==='world' && grid.meta.version===2 }
function tileCoords(p) {
  if(!Number.isFinite(p.lon)||!Number.isFinite(p.lat)||Math.abs(p.lon)>180||Math.abs(p.lat)>90)return null
  return {x:Math.min(23,Math.floor((p.lon+180)/15)),y:Math.min(11,Math.floor((p.lat+90)/15))}
}
function weatherSpec(p,t) {
  if(!grid||grid.key!=='world'||grid.meta.version!==2)return null
  const xy=tileCoords(p)
  const frame=(t-grid.meta.first*1000)/(6*H)
  if(!xy||!Number.isInteger(frame)||frame<0||frame>=28)return null
  const day=Math.floor(frame/4), {x,y}=xy
  const hash=grid.meta.days[day].hashes[y*24+x]
  const path='tiles/'+day+'/'+String(y).padStart(2,'0')+'-'+String(x).padStart(2,'0')+'-'+hash.slice(0,16)+'.bin'
  const url=grid.base+path
  return {id:weatherCatalogKey+'|'+url, url, hash, day,x,y, first:grid.meta.days[day].first, catalog:weatherCatalogKey}
}
function cachedWeather(spec) {
  return spec ? weatherCache.get(spec.id) : null
}
function weatherTileAt(p,t) {
  if(!fineWeather())return null
  return cachedWeather(weatherSpec(p,t)) || null
}
function visibleWeather(t=times[step]) {
  if(!fineWeather()||!k||!w||!h)return []
  const a=tileCoords({lon:clamp(toLon(0),-180,180),lat:clamp(toLat(h),-90,90)})
  const b=tileCoords({lon:clamp(toLon(w),-180,180),lat:clamp(toLat(0),-90,90)})
  if(!a||!b)return []
  const items=[]
  for(let y=a.y;y<=b.y;y++)for(let x=a.x;x<=b.x;x++){
    const spec=weatherSpec({lon:-172.5+x*15,lat:-82.5+y*15},t)
    if(spec)items.push(spec)
  }
  return items
}
function weatherResolutionLabel() {
  if(!fineWeather())return '1°'
  const specs=visibleWeather()
  const n=specs.filter(s=>weatherCache.has(s.id)).length
  return n===0?'1° (tile belum siap)':n===specs.length?'0,25°':'0,25° / 1°'
}
function refreshWeatherSoon(){
  if(weatherRefreshTimer)return
  weatherRefreshTimer=setTimeout(()=>{weatherRefreshTimer=null;if(worldMode())refreshRows()},100)
}
function scheduleWeatherTiles() {
  const on=!!fineWeather()
  const key=grid?.key==='world'?grid.base+'|'+grid.meta.built+'|'+grid.meta.sha256:''
  if(key!==weatherCatalogKey){
    weatherCatalogKey=key
    weatherCache.clear();weatherFailed.clear()
    for(const active of weatherActive.values())active.abort()
    weatherWanted.clear()
  }
  if(on!==weatherWasFine){weatherWasFine=on;refreshWeatherSoon()}
  if(!on){
    clearTimeout(weatherTimer)
    weatherWanted.clear()
    for(const active of weatherActive.values())active.abort()
    return
  }
  const label=weatherResolutionLabel()
  if(label!==weatherLastLabel){weatherLastLabel=label;refreshWeatherSoon()}
  // Hitung kebutuhan pada setiap paint; batasi request sesudah drag/slider berhenti.
  clearTimeout(weatherTimer)
  weatherTimer=setTimeout(()=>{
    if(!fineWeather())return
    const wanted=new Map()
    // Tile saat ini ditaruh dulu: pane ringkasan mengikuti tile yang benar.
    const current=weatherSpec(selected,times[step])
    if(current)wanted.set(current.id,current)
    for(const s of visibleWeather())wanted.set(s.id,s)
    // Deret satu titik (7 hari) untuk tabel dan meteogram, bukan seluruh viewport untuk semua waktu.
    for(const t of times.filter((_,i)=>i%4===0)){
      const s=weatherSpec(selected,t); if(s)wanted.set(s.id,s)
    }
    weatherWanted=wanted
    for(const [id,a] of weatherActive)if(!wanted.has(id))a.abort()
    for(const id of wanted.keys())if(weatherCache.has(id)){
      const v=weatherCache.get(id);weatherCache.delete(id);weatherCache.set(id,v)
    }
    trimWeatherCache()
    weatherPump()
  },130)
}
function trimWeatherCache(){
  while(weatherCache.size>WEATHER_CACHE){
    const id=Array.from(weatherCache.keys()).find(k=>!weatherWanted.has(k))
    if(!id)break
    weatherCache.delete(id)
  }
  for(const [id,since] of weatherFailed)if(Date.now()-since>30000)weatherFailed.delete(id)
}
function weatherPump(){
  if(!fineWeather()||document.hidden)return
  for(const [id,s] of weatherWanted){
    if(weatherActive.size>=WEATHER_WORKERS)break
    if(weatherCache.has(id)||weatherActive.has(id)||weatherFailed.has(id))continue
    const ctl=new AbortController();weatherActive.set(id,ctl)
    fetchWeatherTile(s,ctl).then(data=>{
      if(ctl.signal.aborted||s.catalog!==weatherCatalogKey||!fineWeather())return
      weatherCache.set(id,data);trimWeatherCache();refreshWeatherSoon()
    }).catch(e=>{
      if((!ctl.signal.aborted||ctl.timedOut)&&s.catalog===weatherCatalogKey){weatherFailed.set(id,Date.now());console.warn('Tile GFS',s.x,s.y,e.message)}
    }).finally(()=>{weatherActive.delete(id);weatherPump()})
  }
}
async function fetchWeatherTile(s,ctl){
  const timer=setTimeout(()=>{ctl.timedOut=true;ctl.abort()},30000)
  try{
    const r=await fetch(s.url,{signal:ctl.signal,cache:'force-cache'})
    if(!r.ok)throw Error('HTTP '+r.status)
    const blob=await r.arrayBuffer()
    const size=8*4*61*61*2
    if(blob.byteLength>size+1024)throw Error('Tile terlalu besar')
    if(crypto.subtle){
      const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',blob)),v=>v.toString(16).padStart(2,'0')).join('')
      if(hash!==s.hash)throw Error('Hash tile tidak cocok')
    }
    const raw=await new Response(new Blob([blob]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
    if(raw.byteLength!==size)throw Error('Panjang tile tidak cocok')
    return {key:'worldTile',meta:{fields:WORLD_FIELDS,count:4,step:6,first:s.first},
      shape:{west:-180+s.x*15,south:-90+s.y*15,res:.25,nx:61,ny:61},values:new Int16Array(raw)}
  }finally{clearTimeout(timer)}
}
// Pakai interpolasi vektor yang sama untuk partikel, probe, panel dan warna.
function worldFineVector(p,t){
  const d=weatherTileAt(p,t);if(!d)return null
  const {west,south,res,nx}=d.shape
  const gx=(p.lon-west)/res,gy=(p.lat-south)/res
  const x=Math.min(59,Math.max(0,Math.floor(gx))),y=Math.min(59,Math.max(0,Math.floor(gy))),a=gx-x,b=gy-y
  const o=offset(t,d)+y*nx+x, stride=4*61*61
  const f=i=>{const at=o+i*stride,v=d.values;return (v[at]*(1-a)+v[at+1]*a)*(1-b)+(v[at+nx]*(1-a)+v[at+nx+1]*a)*b}
  return [f(3),f(4)]
}
