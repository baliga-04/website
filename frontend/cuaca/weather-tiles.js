// Tile meteorologi numerik lintang/bujur, bukan tile gambar XYZ.
// Hari berisi 8 frame, susunan [field][time][lat][lon], little endian int16.
const WEATHER_ZOOM=4, WEATHER_CACHE=48, WEATHER_WORKERS=6
const weatherCache=new Map(), weatherActive=new Map(), weatherFailed=new Map()
let lastRegionalZoom=false
let weatherWanted=new Map(), weatherCatalogKey='', weatherTimer, weatherRefreshTimer, weatherWasFine=false, weatherLastLabel=''
function regionalCoverage(){
  return multi && !worldMode() && grid?.key===model && !window.satellite?.active
}
function edgeLayerAvailable(){
  const name=layers[layer][6]
  const fields=grid?.edge?.meta.fields||grid?.backdrop?.meta.fields
  return name==='wind'||!!fields?.includes(name)
}
// Di mode ID, tile global hanya mengisi area di luar grid nasional ECMWF.
// GFS punya tile 0,13° sendiri sampai batas Indo-Pasifik.
function weatherOwner(){
  if(worldMode())return z>=WEATHER_ZOOM && grid?.key==='world' && grid.meta.version===3 ? grid : null
  return regionalCoverage()&&model!=='gfs'&&edgeLayerAvailable()?grid.backdrop:null
}
function fineWeather(){
  return !!weatherOwner() && (worldMode()||!insideIndonesiaGrid())
}
// Bounds menentukan area publik. Simpul terluar diperlukan untuk interpolasi di tepi.
function validFineCatalog(meta,global) {
  const f=meta.fine
  if(!Array.isArray(f.days)||f.days.length<7||f.days.length>9)return false
  if(meta.model==='ifs'){
    if(global||String(f.bounds)!=='90,-16,146,12'||f.west!==90||f.south!==-16||
       f.res!==.1||f.nx!==561||f.ny!==281||f.cells!==112||f.days[0]?.first!==meta.first)return false
  }else if(meta.model!=='gfs'||String(f.bounds)!=='60,-45,158,30'||f.west!==59.97||f.south!==-45.12||
           f.res!==.13||f.nx!==756||f.ny!==579||f.cells!==64||String(meta.fields)!==String(WORLD_FIELDS))return false
  const n=Math.ceil((f.nx-1)/f.cells)*Math.ceil((f.ny-1)/f.cells)
  let t=f.days[0]?.first
  if(!Number.isSafeInteger(t)||t%10800!==0||t>meta.first||meta.first-t>=86400)return false
  if(global && (t!==meta.first||f.days.length!==meta.days?.length))return false
  for(const [i,d] of f.days.entries()) {
    if(!d||d.first!==t||!Number.isInteger(d.count)||d.count<1||d.count>8||
       Math.floor(t/86400)!==Math.floor(f.days[0].first/86400)+i||t%86400+d.count*10800>86400||
       !Array.isArray(d.hashes)||d.hashes.length!==n||!d.hashes.every(v=>/^[a-f0-9]{64}$/.test(v)))return false
    if(global && (meta.days[i]?.first!==t||meta.days[i].count!==d.count))return false
    t+=d.count*10800
  }
  return meta.model==='ifs'?t===meta.cycleEnd:t>=meta.cycleEnd && t-meta.cycleEnd<86400
}
// IFS membawa indeks tile 0,10° pada katalog regional. Saat transisi dari
// dunia, gunakan indeks itu hanya jika dimuat untuk grid yang masih aktif.
function fineSource(){
  if(worldMode()&&z<REGIONAL_ZOOM)return null
  const owner=worldMode()&&!grid?.meta.fine&&autoRegionalOwner===grid&&regionalZoom()?autoRegional:grid
  return owner?.meta.fine&&!window.satellite?.active?owner.meta:null
}
const fineEnabled=()=>!!fineSource()
function fineCoords(f,p) {
  const [west,south,east,north]=f.bounds
  if(!Number.isFinite(p.lon)||!Number.isFinite(p.lat)||p.lon<west||p.lon>east||p.lat<south||p.lat>north)return null
  const span=f.cells*f.res
  // Batas timur/utara tepat pada simpul terakhir, bukan awal tile baru.
  return {x:Math.min(Math.ceil((f.nx-1)/f.cells)-1,Math.floor((p.lon-f.west)/span)),
          y:Math.min(Math.ceil((f.ny-1)/f.cells)-1,Math.floor((p.lat-f.south)/span))}
}
function fineDay(f,t) {
  const index=Math.floor(t/D)-Math.floor(f.days[0].first/86400)
  const d=f.days[index]
  return d&&t>=d.first*1000&&t<(d.first+d.count*10800)*1000?index:-1
}
// Pergerakan partikel membaca ribuan titik pada frame yang sama.
const fineSpecs=new WeakMap()
const fineCatalogKey=meta=>meta.model+'|'+meta.built+'|'+meta.run
function fineSpec(meta,day,x,y){
  const f=meta.fine,d=f.days[day]
  const index=y*Math.ceil((f.nx-1)/f.cells)+x
  let specs=fineSpecs.get(d)
  if(!specs){specs=[];fineSpecs.set(d,specs)}
  if(specs[index])return specs[index]
  const hash=d.hashes[index]
  const url='global-data/'+meta.model+'/fine/'+day+'/'+String(y).padStart(2,'0')+'-'+String(x).padStart(2,'0')+'-'+hash.slice(0,16)+'.bin'
  const i=x*f.cells,j=y*f.cells
  const nx=Math.min(f.cells+1,f.nx-i),ny=Math.min(f.cells+1,f.ny-j)
  const shape={west:f.west+i*f.res,south:f.south+j*f.res,res:f.res,nx,ny,
    east:f.west+(i+nx-1)*f.res,north:f.south+(j+ny-1)*f.res}
  return specs[index]={id:'fine|'+meta.model+'|'+hash+'|'+x+'|'+y+'|'+d.first,url,hash,x,y,shape,day,meta,first:d.first,count:d.count,catalog:fineCatalogKey(meta)}
}
function finePointSpec(meta,p,t) {
  const f=meta.fine,xy=fineCoords(f,p)
  if(!xy)return null
  const day=fineDay(f,t)
  return day<0?null:fineSpec(meta,day,xy.x,xy.y)
}
function fineTileAt(p,t) {
  const meta=fineSource()
  return meta?cachedWeather(finePointSpec(meta,p,t)):null
}
function visibleFine(t=times[step]) {
  const meta=fineSource()
  if(!meta||!w||!h||!k)return []
  const f=meta.fine,day=fineDay(f,t)
  if(day<0)return []
  const [west,south,east,north]=f.bounds
  const l=Math.max(toLon(0),west),r=Math.min(toLon(w),east)
  const b=Math.max(toLat(h),south),u=Math.min(toLat(0),north)
  if(l>r||b>u)return []
  const start=fineCoords(f,{lon:l,lat:b}),end=fineCoords(f,{lon:r,lat:u})
  const specs=[]
  for(let y=start.y;y<=end.y;y++)for(let x=start.x;x<=end.x;x++)specs.push(fineSpec(meta,day,x,y))
  return specs
}
function fineLabel(base) {
  const specs=visibleFine()
  if(!specs.length)return base
  const loaded=specs.filter(s=>weatherCache.has(s.id)).length
  if(!loaded)return base
  const {bounds:[west,south,east,north],res}=specs[0].meta.fine
  const detail=resolutionText(res)
  if(specs[0].meta.model==='ifs')return loaded===specs.length?detail:detail+' / '+base
  const mixed=toLon(0)<west||toLon(w)>east||toLat(h)<south||toLat(0)>north
  if(mixed && regionalCoverage() && loaded===specs.length)base=backdropLabel()
  return loaded===specs.length&&!mixed?detail:detail+' / '+base
}
function tileCoords(p) {
  if(!Number.isFinite(p.lon)||!Number.isFinite(p.lat)||Math.abs(p.lon)>180||Math.abs(p.lat)>90)return null
  return {x:Math.min(23,Math.floor((p.lon+180)/15)),y:Math.min(11,Math.floor((p.lat+90)/15))}
}
// Pakai ulang URL dan kunci cache ketika banyak partikel berada di tile yang sama.
const weatherSpecs=new WeakMap()
function weatherSpec(p,t) {
  const owner=weatherOwner()
  if(!owner)return null
  const {meta,base}=owner
  const xy=tileCoords(p)
  const frame=(t-meta.first*1000)/(meta.step*H)
  if(!xy||!Number.isInteger(frame)||frame<0||frame>=meta.count)return null
  const day=dayIndex(owner,t), {x,y}=xy
  if(day<0)return null
  const daily=meta.days[day],index=y*24+x
  let specs=weatherSpecs.get(daily)
  if(!specs){specs=[];weatherSpecs.set(daily,specs)}
  if(specs[index]?.catalog===weatherCatalogKey)return specs[index]
  const hash=daily.hashes[index]
  const path='tiles/'+day+'/'+String(y).padStart(2,'0')+'-'+String(x).padStart(2,'0')+'-'+hash.slice(0,16)+'.bin'
  const url=base+path
  return specs[index]={id:weatherCatalogKey+'|'+url, url, hash, day,x,y, first:daily.first, catalog:weatherCatalogKey,meta}
}
function cachedWeather(spec) {
  return spec ? weatherCache.get(spec.id) : null
}
function weatherTileAt(p,t) {
  if(!worldMode()&&regionalPoint(p.lat,p.lon))return null
  return cachedWeather(weatherSpec(p,t)) || null
}
function visibleWeather(t=times[step]) {
  if(!fineWeather()||!k||!w||!h)return []
  const a=tileCoords({lon:clamp(toLon(0),-180,180),lat:clamp(toLat(h),-90,90)})
  const b=tileCoords({lon:clamp(toLon(w),-180,180),lat:clamp(toLat(0),-90,90)})
  if(!a||!b)return []
  const items=[]
  for(let y=a.y;y<=b.y;y++)for(let x=a.x;x<=b.x;x++){
    if(!worldMode()){
      const left=-180+x*15,bottom=-90+y*15
      if(Math.max(left,toLon(0))>=W&&Math.min(left+15,toLon(w))<=E&&
         Math.max(bottom,toLat(h))>=S&&Math.min(bottom+15,toLat(0))<=T)continue
    }
    const spec=weatherSpec({lon:-172.5+x*15,lat:-82.5+y*15},t)
    if(spec)items.push(spec)
  }
  return items
}
function regionalResolutionLabel(){
  const base=fineLabel(resolutionText(dataShape(grid).res))
  if(grid?.meta.fine&&model==='gfs')return base
  if(!regionalCoverage()||insideIndonesiaGrid())return base
  if(!grid.backdrop&&!grid.edge)return base+' · '+(grid.backdropFailed?'tepi belum termuat':'memuat tepi')
  if(!edgeLayerAvailable())return base+' · hanya regional'
  if(!grid.backdrop)return base+' / '+backdropLabel()
  const specs=visibleWeather()
  const loaded=specs.filter(s=>weatherCache.has(s.id)).length
  const labels=new Set([base])
  if(loaded)labels.add('0,25°')
  if(loaded<specs.length)labels.add(backdropLabel())
  return [...labels].join(' / ')
}
function weatherResolutionLabel() {
  if(!worldOverviewAt(times[step]))return 'overview dimuat'
  if(!fineWeather())return '1°'
  const specs=visibleWeather()
  const n=specs.filter(s=>weatherCache.has(s.id)).length
  const base=n===0?'1° (tile belum siap)':n===specs.length?'0,25°':'0,25° / 1°'
  if(grid.meta.fine)return fineLabel(base)
  if(!worldRegionalAt({lon,lat},times[step]))return base
  const regional=fineLabel(resolutionText(dataShape(autoRegional).res))
  return insideIndonesiaGrid()?regional:regional+' Indonesia · '+base
}
function refreshWeatherSoon(){
  if(weatherRefreshTimer)return
  weatherRefreshTimer=setTimeout(()=>{weatherRefreshTimer=null;if(worldMode()||regionalCoverage()||fineEnabled())refreshRows()},100)
}
function scheduleWeatherTiles() {
  const on=!!(fineWeather()||fineEnabled())
  if(regionalCoverage()&&!insideIndonesiaGrid())requestBackdrop(grid,times[step])
  scheduleRegionalGrid()
  const regional=!!regionalZoom()
  if(regional!==lastRegionalZoom){lastRegionalZoom=regional;refreshWeatherSoon()}
  const key=grid?.meta.model?fineCatalogKey(grid.meta):
    (grid?.key==='world'||regionalCoverage())?[grid.base,grid.meta.model,grid.meta.built,grid.meta.run].join('|'):''
  if(grid && key!==weatherCatalogKey){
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
  const label=worldMode()?weatherResolutionLabel():regionalResolutionLabel()
  if(label!==weatherLastLabel){weatherLastLabel=label;refreshWeatherSoon()}
  // Hitung kebutuhan pada setiap paint; batasi request sesudah drag/slider berhenti.
  clearTimeout(weatherTimer)
  weatherTimer=setTimeout(()=>{
    if(!fineWeather()&&!fineEnabled())return
    const wanted=new Map()
    const meta=fineSource()
    const point=t=>(meta&&finePointSpec(meta,selected,t))||(worldMode()&&weatherSpec(selected,t))
    if(pinned){
      const current=point(times[step])
      if(current)wanted.set(current.id,current)
    }
    const fine=visibleFine(),edges=[]
    const distance=s=>Math.abs(s.shape.west+s.shape.east-2*lon)+Math.abs(s.shape.south+s.shape.north-2*lat)
    fine.sort((a,b)=>distance(a)-distance(b))
    if(worldMode())for(const s of fine)wanted.set(s.id,s)
    for(const s of visibleWeather()){
      // Hanya lewati tile global jika frame regional tersedia pada waktu ini.
      if(fine.length){
        const [west,south,east,north]=meta.fine.bounds
        const left=-180+s.x*15,bottom=-90+s.y*15
        if(Math.max(left,toLon(0))>=west&&Math.min(left+15,toLon(w))<=east&&
           Math.max(bottom,toLat(h))>=south&&Math.min(bottom+15,toLat(0))<=north)continue
      }
      if(worldMode())wanted.set(s.id,s)
      else edges.push(s)
    }
    // Sisipkan tile tepi di sela tile nasional setelah titik terpilih.
    if(!worldMode())for(let i=0;i<Math.max(fine.length,edges.length);i++){
      if(fine[i])wanted.set(fine[i].id,fine[i])
      if(edges[i])wanted.set(edges[i].id,edges[i])
    }
    // Hari pertama/terakhir bisa terbagi antara dua sumber. Map menggabungkan
    // permintaan yang jatuh pada tile dan hari yang sama.
    if(pinned)for(const t of times){
      const s=point(t); if(s)wanted.set(s.id,s)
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
  if((!fineWeather()&&!fineEnabled())||document.hidden)return
  for(const [id,s] of weatherWanted){
    if(weatherActive.size>=WEATHER_WORKERS)break
    if(weatherCache.has(id)||weatherActive.has(id)||weatherFailed.has(id))continue
    const ctl=new AbortController();weatherActive.set(id,ctl)
    fetchWeatherTile(s,ctl).then(data=>{
      if(ctl.signal.aborted||s.catalog!==weatherCatalogKey||!(s.shape?fineEnabled():fineWeather()))return
      weatherCache.set(id,data);trimWeatherCache();refreshWeatherSoon()
    }).catch(e=>{
      if((!ctl.signal.aborted||ctl.timedOut)&&s.catalog===weatherCatalogKey){
        weatherFailed.set(id,Date.now())
        console.warn('Tile cuaca',s.x,s.y,e.message)
        setTimeout(()=>{
          if(weatherFailed.delete(id)&&weatherWanted.has(id))weatherPump()
        },30000)
      }
    }).finally(()=>{weatherActive.delete(id);weatherPump()})
  }
}
async function fetchWeatherTile(s,ctl){
  const timer=setTimeout(()=>{ctl.timedOut=true;ctl.abort()},30000)
  try{
    const r=await fetch(s.url,{signal:ctl.signal,cache:'force-cache'})
    if(!r.ok)throw Error('HTTP '+r.status)
    const blob=await r.arrayBuffer()
    const fields=s.meta.fields,count=s.count??(s.meta.days[s.day].count||8)
    const shape=s.shape||{west:-180+s.x*15,south:-90+s.y*15,east:-165+s.x*15,north:-75+s.y*15,res:.25,nx:61,ny:61}
    const size=fields.length*count*shape.ny*shape.nx*2
    if(blob.byteLength>size+1024)throw Error('Tile terlalu besar')
    if(crypto.subtle){
      const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',blob)),v=>v.toString(16).padStart(2,'0')).join('')
      if(hash!==s.hash)throw Error('Hash tile tidak cocok')
    }
    const raw=s.meta.codec?await unpackWeather(blob,[fields.length,count,shape.ny,shape.nx]):await new Response(new Blob([blob]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
    if(raw.byteLength!==size)throw Error('Panjang tile tidak cocok')
    return {key:'worldTile',meta:{fields,count,step:s.meta.step,first:s.first},
      shape,values:new Int16Array(raw)}
  }finally{clearTimeout(timer)}
}
// Urutan sumber untuk angka dan angin harus sama dengan urutan gambar di kanvas.
function detailAt(p,t){
  const tile=fineTileAt(p,t)
  if(tile)return tile
  if(worldMode())return (!grid?.meta.fine&&worldRegionalAt(p,t))||weatherTileAt(p,t)
  if(!regionalCoverage()||regionalPoint(p.lat,p.lon)||Math.abs(p.lon)>180||Math.abs(p.lat)>90)return null
  return weatherTileAt(p,t)||regionalBackdrop(t,p)
}
function worldFineVector(p,t){
  const d=detailAt(p,t)
  if(!d)return null
  const {west,south,res,nx,ny}=dataShape(d)
  const gx=(p.lon-west)/res,gy=(p.lat-south)/res
  const x=Math.min(nx-2,Math.max(0,Math.floor(gx))),y=Math.min(ny-2,Math.max(0,Math.floor(gy))),a=gx-x,b=gy-y
  const frame=offset(t,d)
  if(frame<0)return null
  const o=frame+y*nx+x, stride=d.meta.count*nx*ny
  const f=i=>{
    const at=o+i*stride,v=d.values
    if(v[at]===-32768||v[at+1]===-32768||v[at+nx]===-32768||v[at+nx+1]===-32768)return NaN
    return (v[at]*(1-a)+v[at+1]*a)*(1-b)+(v[at+nx]*(1-a)+v[at+nx+1]*a)*b
  }
  return [f(3),f(4)]
}
// Overview harian dimuat sesuai waktu, bukan satu paket 7 hari.
function dayIndex(owner,t){
  if(!owner||!Number.isFinite(t))return -1
  if(owner.meta.codec)return owner.meta.days.findIndex(d=>t>=d.first*1000&&t<d.first*1000+d.count*owner.meta.step*H)
  const i=Math.floor((t/1000-owner.meta.first)/86400)
  return i>=0&&i<7?i:-1
}
function worldOverviewAt(t,owner=grid){
  return owner?.key==='world'?owner.overviews?.get(dayIndex(owner,t))||null:null
}
function worldOwner(meta,base){
  return {key:'world',meta,base,overviews:new Map(),overviewPending:new Map(),overviewFailed:new Map()}
}
// Pratinjau global mengisi sisi layar di luar grid rinci dan saat tile dimuat.
// Pertahankan hanya hari aktif di mode ID, dengan siklus yang sama.
function regionalBackdrop(t,p){
  const global=worldOverviewAt(t,grid?.backdrop)
  if(global)return global
  const edge=grid?.edge
  if(!edge||offset(t,edge)<0)return null
  const g=edge.shape
  if(p&&(p.lon<g.west||p.lon>g.east||p.lat<g.south||p.lat>g.north))return null
  return edge
}
function backdropLabel(){
  const d=regionalBackdrop(times[step])
  return d?resolutionText(d.shape.res):'tepi belum termuat'
}
function needsOverview(owner){
  const g=owner.edge?.shape
  return !g||owner.key==='gfs'||toLon(0)<g.west||toLon(w)>g.east||toLat(h)<g.south||toLat(0)>g.north
}
async function requestBackdrop(owner,t){
  if(owner.backdropPending||worldOverviewAt(t,owner.backdrop)||
     (owner.backdrop&&!needsOverview(owner))||Date.now()-(owner.backdropFailed??-Infinity)<30000)return
  owner.backdropPending=true
  try{
    if(!owner.backdrop){
      const {info,base}=await worldCatalog(owner.key,owner.meta.built)
      if(grid!==owner)return
      if(info.model!==owner.key||info.built!==owner.meta.built||info.run!==owner.meta.run||
         info.step!==owner.meta.step)throw Error('Siklus model berbeda')
      owner.backdrop=worldOwner(info,base)
      owner.backdropFailed=null
      refreshWeatherSoon()
    }
    if(grid!==owner||!needsOverview(owner))return
    const d=await loadWorldDay(owner.backdrop,t)
    if(!d)throw Error('Hari di luar cakupan')
    owner.backdropFailed=null
    for(const [i,day] of owner.backdrop.overviews)if(day!==d)owner.backdrop.overviews.delete(i)
    if(grid===owner)refreshWeatherSoon()
  }catch(e){
    if(grid!==owner)return
    owner.backdropFailed=Date.now()
    console.warn('Pratinjau',owner.key,e.message)
    refreshWeatherSoon()
    setTimeout(()=>{if(grid===owner&&regionalCoverage()&&!insideIndonesiaGrid())requestBackdrop(owner,times[step])},30000)
  }finally{
    owner.backdropPending=false
  }
}
async function loadWorldDay(owner,t){
  const i=dayIndex(owner,t)
  if(i<0)return null
  if(owner.overviews.has(i))return owner.overviews.get(i)
  if(owner.overviewPending.has(i))return owner.overviewPending.get(i)
  const day=owner.meta.days[i], hash=day.overview
  const task=(async()=>{
    const url=owner.base+'overview/'+i+'-'+hash.slice(0,16)+'.bin'
    const d=await fetchGrid('world',{...owner.meta,first:day.first,count:day.count||8,file:url.slice(owner.base.length),sha256:hash},owner.base)
    d.key='worldOverview';owner.overviews.set(i,d);owner.overviewFailed.delete(i)
    return d
  })()
  owner.overviewPending.set(i,task)
  try{return await task}finally{owner.overviewPending.delete(i)}
}
function requestWorldDay(t){
  const owner=grid
  if(!worldMode()||owner?.key!=='world')return
  const i=dayIndex(owner,t)
  if(i<0||owner.overviews.has(i)||owner.overviewPending.has(i)||Date.now()-(owner.overviewFailed.get(i)??-Infinity)<30000)return
  loadWorldDay(owner,t).then(()=>{if(grid===owner)refreshWeatherSoon()}).catch(e=>{
    owner.overviewFailed.set(i,Date.now())
    if(grid===owner){console.warn('Overview',e.message);toast('Overview hari ini belum tersedia. Coba muat ulang.')}
  })
}
// Grid regional hanya dipakai jika paket dan waktu sama.
const REGIONAL_ZOOM=8
let autoRegional=null,autoRegionalTask=null,autoRegionalOwner=null,autoRegionalFailed=0,autoRegionalCatalog=null
let regionalZoomRequested=false,regionalSwitchQueued=false
function regionalZoom(){
  return worldMode()&&z>=REGIONAL_ZOOM&&lon>=W&&lon<=E&&lat>=S&&lat<=T
}
function insideIndonesiaGrid(){
  return toLon(0)>=W&&toLon(w)<=E&&toLat(h)>=S&&toLat(0)<=T
}
function worldRegionalAt(p,t){
  if(!regionalZoom()||autoRegionalOwner!==grid||!autoRegional||offset(t,autoRegional)<0)return null
  const g=dataShape(autoRegional)
  return p.lon>=g.west&&p.lon<=g.east&&p.lat>=g.south&&p.lat<=g.north?autoRegional:null
}
// Pada viewport campuran tetap gunakan dunia + overlay regional. Jangan
// menggeser kamera atau memotong cuaca di luar grid Indonesia.
function regionalTransition(){
  if(!regionalZoomRequested||!regionalZoom()||!autoRegionalCatalog||!k||!w||!h||$('modal').open)return null
  const t=times[step],d=worldRegionalAt({lon,lat},t)
  if(!d||!insideIndonesiaGrid())return null
  const inside=p=>p.lon>=W&&p.lon<=E&&p.lat>=S&&p.lat<=T
  const p=selected.empty?selected:inside(selected)?(selected.world?freePoint(selected.lat,selected.lon):selected):freePoint(lat,lon)
  const delta=regionalOffset(p)*H
  const start=Math.floor((Date.now()+delta)/D)*D-delta-3*D
  if(t<start||t>=start+7*D)return null // Pertahankan frame jika di luar periode lokal.
  return {view:{lon,lat,scale:k},data:d,catalog:autoRegionalCatalog,selection:p}
}
function queueRegionalSwitch(){
  if(regionalSwitchQueued||!regionalTransition())return
  regionalSwitchQueued=true
  queueMicrotask(()=>{
    regionalSwitchQueued=false
    const next=regionalTransition()
    if(next)changeModel(worldModel,next)
  })
}
function scheduleRegionalGrid(){
  const owner=grid
  if(!worldMode()){autoRegionalOwner=null;autoRegional=null;autoRegionalTask=null;autoRegionalCatalog=null;regionalZoomRequested=false;return}
  if(autoRegionalOwner!==owner){autoRegionalOwner=owner;autoRegional=null;autoRegionalTask=null;autoRegionalCatalog=null;autoRegionalFailed=0}
  if(!regionalZoom()||owner?.meta.version!==3||owner?.key!=='world')return
  if(owner.meta.fine&&(!regionalZoomRequested||!insideIndonesiaGrid()))return
  if(autoRegional){queueRegionalSwitch();return}
  if(autoRegionalTask||Date.now()-autoRegionalFailed<30000)return
  const job=(async()=>{
    const key=worldModel,{info,base}=await catalog(),m=info.models[key]
    if(info.built!==owner.meta.built||m.run!==owner.meta.run||
       (multi ? m.model!==owner.meta.model||m.step!==owner.meta.step : m.cycleEnd!==owner.meta.cycleEnd||!fineMeta(m)))throw Error('Snapshot regional berbeda')
    const d=await fetchGrid(key,m,base)
    if(multi&&grid===owner){
      const current=worldOverviewAt(times[step],owner)
      d.backdrop=worldOwner(owner.meta,owner.base)
      if(current)d.backdrop.overviews.set(dayIndex(owner,times[step]),current)
    }
    if(grid===owner&&autoRegionalOwner===owner){autoRegional=d;autoRegionalCatalog={info,base};refreshWeatherSoon();queueRegionalSwitch()}
  })()
  autoRegionalTask=job
  job.catch(e=>{if(autoRegionalOwner===owner){autoRegionalFailed=Date.now();console.warn('Regional otomatis',e.message)}})
    .finally(()=>{if(autoRegionalOwner===owner&&autoRegionalTask===job)autoRegionalTask=null})
}
