'use strict'
// Layer advisory terbaru; tidak diproyeksikan ke timeline historis/prakiraan.
window.cycloneLayer = (() => {
  const FEED = 'https://raw.githubusercontent.com/baliga-04/website/data-siklon/siklon.json'
  const HOSTS = new Set(['www.metoc.navy.mil', 'tgftp.nws.noaa.gov'])
  const box = $('cyclone-markers'), toggle = $('cyclone-layer'), count = $('cyclone-list')
  let data = null, pending = true, enabled = window.mapPrefs?.tropical === true, loading = false, key = '', buttons = []
  const now = () => Date.now()/1000
  const fresh = (b) => Number.isFinite(b?.issued) && Number.isFinite(b?.expires) &&
    b.issued <= now() && b.expires > now() && b.expires > b.issued && b.expires-b.issued<=30*3600
  const within = (s) => Number.isFinite(s?.lat) && Number.isFinite(s?.lon) && s.lat>=-30 && s.lat<=30 && s.lon>=65 && s.lon<=165
  const valid = (s,b) => within(s) && fresh(s) && s.expires<=b.expires && Number.isFinite(s.analysis) &&
    s.analysis<=s.issued+600 && s.analysis>=s.issued-30*3600 && typeof s.name==='string' &&
    typeof s.id==='string' && ['invest','cyclone'].includes(s.kind)
  function state() {
    if (pending) return { status:'loading', systems:[], basins:[] }
    if (!data || !Number.isFinite(data.checked) || now()-data.checked>3*3600 || data.checked>now()+600)
      return { status:'unavailable',systems:[],basins:[], stale:!!data }
    const basins = ['indian','pacific'].map(n => {
      const b = data.basins.find(x=>x?.basin===n)
      return b && ['ok','partial'].includes(b.status)&&fresh(b) ? b : {basin:n,status:'unavailable'}
    })
    const usable = basins.filter(b=>b.status!=='unavailable')
    let invalid = false
    const systems = data.systems.filter(s=>{
      const b=usable.find(b=>b.basin===s?.basin)
      if (!b) return false
      if (!valid(s,b)) { invalid=true; return false }
      return true
    })
    const status = !usable.length?'unavailable':invalid||basins.some(b=>b.status!=='ok')?'partial':'ok'
    return { status, systems, basins }
  }
  const title = s => 'Area pantauan · '+basinName(s.basin)
  const age = s => Math.max(0,Math.floor((now()-s.analysis)/3600))
  const time = n => Number.isFinite(n) ? new Intl.DateTimeFormat('id-ID',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Jakarta'}).format(n*1000)+' WIB' : '–'
  const utc = n => Number.isFinite(n) ? new Date(n*1000).toISOString().slice(0,16).replace('T',' ')+' UTC' : '–'
  const basinName = n => n==='indian'?'Samudra Hindia':'Pasifik barat & selatan'
  const location = s => Math.abs(s.lat).toFixed(1)+'° '+(s.lat<0?'LS':'LU')+' · '+Math.abs(s.lon).toFixed(1)+'° BT'
  const source = s => s?.transport === 'NOAA (mirror JTWC)' ? 'JTWC melalui NOAA' : s?.transport==='JTWC'?'JTWC':'–'
  function link(s) {
    try {
      const u=new URL(s?.url)
      if (u.protocol==='https:' && HOSTS.has(u.hostname)) return '<a target="_blank" rel="noopener noreferrer" href="'+esc(u.href)+'">Buletin sumber ↗</a>'
    } catch {}
    return ''
  }
  function summary(st) {
    if (st.status==='loading') return 'Memuat buletin JTWC…'
    if (st.status==='unavailable') return st.stale?'Snapshot terakhir kedaluwarsa atau pembaruan terhenti.':'Buletin aktif belum dapat diperiksa. Bukan berarti tidak ada siklon.'
    return (st.status==='partial'?'Cakupan belum lengkap. ':'')+
      (st.systems.length?st.systems.length+' area dalam buletin JTWC.':
        st.status==='ok'?'Tidak ada sistem yang tercantum dalam domain regional saat buletin berlaku.':'Belum ada sistem yang dapat ditampilkan; kondisi tidak dapat dipastikan.')
  }
  function draw() {
    const st=state()
    const systems=enabled?st.systems.filter(s=>s.analysis*1000===times[step]):[]
    const paused=enabled&&!systems.length
    toggle.setAttribute('aria-checked',String(enabled&&!paused))
    toggle.dataset.feed=st.status
    toggle.classList.toggle('paused',paused)
    toggle.title=paused?'Lihat waktu laporan JTWC':'Pantau tropis pada jam laporan JTWC'
    count.querySelector('b').textContent=st.status==='loading'?'…':st.status==='unavailable'?'?':st.systems.length+(st.status==='partial'?'+?':'')
    count.title=summary(st)
    const status=summary(st)+(paused?' Tidak ada posisi JTWC pada jam peta ini.':'')
    if ($('cyclone-status').textContent!==status) $('cyclone-status').textContent=status
    const next=JSON.stringify(systems.map(s=>[s,age(s)]))
    if (next!==key) {
      key=next
      box.replaceChildren()
      buttons=systems.map(s=>{
        const b=document.createElement('button')
        b.type='button'; b.className='cyclone-marker unknown'
        b.title=title(s)+' · acuan JTWC '+time(s.analysis)+' · belum diverifikasi dengan BMKG'
        b.setAttribute('aria-label',b.title)
        const i=document.createElement('i'); i.textContent='◎'; i.setAttribute('aria-hidden','true')
        const n=document.createElement('span'); n.textContent='JTWC · '+utc(s.analysis).slice(5)
        b.append(i,n); b.onclick=()=>openDialog(()=>detail(s.id))
        box.append(b); return [s,b]
      })
    }
    for (const [s,b] of buttons) {
      const x=xpos(s.lon),y=ypos(s.lat)
      b.hidden=!w||!h||x<20||x>w-20||y<20||y>h-20||
        (!worldMode() && !cycloneView && (s.lat<S||s.lat>T||s.lon<W||s.lon>E))
      b.style.left=x+'px'; b.style.top=y+'px'
    }
  }
  function regional(s) {
    const list=s?[s]:state().systems
    const stamps=[...new Set(list.map(r=>r.analysis*1000))]
    if(stamps.length!==1){
      if(!$('modal').open)openDialog(panel)
      return
    }
    const t=stamps[0]
    if(t%(interval()*H)!==0 || !times.includes(t)){
      if(!$('modal').open)openDialog(panel)
      const target=$('cyclone-panel')
      if(target && !$('tc-no-time'))target.insertAdjacentHTML('afterbegin','<p id="tc-no-time" class="cyclone-state partial">Model ini tidak memiliki jam yang persis sama. Posisi hanya tersedia di rincian laporan.</p>')
      return
    }
    $('modal').close()
    if(!worldMode())changeModel('world')
    if(!times.includes(t)){toast('Jam laporan di luar periode global.');return}
    enabled=true
    go(times.indexOf(t),false)
    toast('Peta mengikuti laporan JTWC '+utc(t/1000)+'. Klik Kini untuk kembali.')
    regionalZoomRequested=false
    z=s?6:clamp(Math.min(w/104,h/64)/mapBaseScale(),1,45)
    lat=s?s.lat:0;lon=s?s.lon:115
    window.bmkgNowcast?.clearFocus()
    paint()
  }
  const note='<p class="cyclone-note">Acuan JTWC dapat bergeser seiring waktu. Situs ini belum memverifikasi identitas atau status dengan BMKG. Simbol hanya menandai lokasi laporan, tanpa menunjukkan luas dampak.</p>'
  const official='<p class="cyclone-note"><a href="https://www.bmkg.go.id/cuaca/siklon-tropis" target="_blank" rel="noopener noreferrer">Informasi resmi BMKG ↗</a> · <a href="https://tropicalcyclone.bmkg.go.id/content/tropical-cyclone-outlook" target="_blank" rel="noopener noreferrer">Outlook TCWC Jakarta ↗</a></p>'
  function atmosphere(s){
    const env=s.environment||{}
    const range=(v,max)=>Array.isArray(v)&&v.length===2&&v.every(Number.isFinite)&&v[0]>=0&&v[1]>=v[0]&&v[1]<=max?v.join('–'):null
    const shear=range(env.shear,150),sst=range(env.sst,40)
    let text=''
    if(sst)text+='Suhu permukaan laut '+sst+' °C. '
    if(shear)text+='Geser angin vertikal '+shear+' kt. '
    if(sst&&env.sst[0]>=27)text+='Laut hangat dapat memasok energi untuk konveksi. '
    if(shear&&env.shear[0]>=25)text+='Geser angin yang kuat dapat menghambat pembentukan sirkulasi yang terorganisasi. '
    return text||'Kisaran suhu laut dan geser angin belum terbaca dari buletin. Data permukaan saja tidak cukup untuk menilai peluang pembentukan siklon.'
  }
  async function compare(s,el){
    // Compare identical location, valid time, and global grid. Never move a marker to a model minimum.
    const t=s.analysis*1000
    if(!multi||t%(6*H)!==0){
      el.textContent='Perbandingan memerlukan jam acuan yang tersedia pada ketiga model.'
      return
    }
    const {x,y}=tileCoords(s)
    const results=await Promise.all(REGIONAL_MODELS.map(async m=>{
      try{
        const base='global-data/'+m+'/',meta=await getJSON(base+'index.json')
        if(!checkMulti(m,meta,meta.built,true))throw Error('Katalog')
        const i=dayIndex({meta},t),day=meta.days[i],hash=day.hashes[y*24+x]
        const url=base+'tiles/'+i+'/'+String(y).padStart(2,'0')+'-'+String(x).padStart(2,'0')+'-'+hash.slice(0,16)+'.bin'
        const d=await fetchWeatherTile({url,meta,hash,x,y,first:day.first,day:i},new AbortController())
        const row=fromGrid(s,t,d)
        if(!row)throw Error('Frame')
        const fmt=(i,u)=>Number.isFinite(row[i])?row[i].toFixed(1).replace('.',',')+' '+u:'—'
        return {built:meta.built,html:'<div><dt>'+MODELS[m]+'</dt><dd>'+fmt(7,'hPa')+' · '+fmt(3,'km/jam')+'<br>RH '+fmt(2,'%')+' · Awan '+fmt(6,'%')+'</dd></div>'}
      }catch{return {html:'<div><dt>'+MODELS[m]+'</dt><dd>Data tidak tersedia</dd></div>'}}
    }))
    if(!el.isConnected)return
    if(new Set(results.map(r=>r.built).filter(Boolean)).size>1){
      el.textContent='Pembaruan model sedang berlangsung. Buka kembali sebentar lagi.'
      return
    }
    el.innerHTML='<dl class="cyclone-detail">'+results.map(r=>r.html).join('')+'</dl>'
  }
  function panel() {
    const st=state()
    $('dialog-body').innerHTML='<section id="cyclone-panel"><h2>Pantauan tropis</h2><p class="cyclone-sub">Posisi dari buletin JTWC · Berlaku untuk semua pilihan model</p>'+
      '<div class="cyclone-state '+st.status+'"><strong>'+esc(summary(st))+'</strong><small>Pengambilan data: '+time(data?.checked)+'</small></div>'+
      '<button class="cyclone-region" type="button">Peta pada jam laporan</button>'+
      '<div class="cyclone-list">'+st.systems.map((s,i)=>'<button class="cyclone-row" data-i="'+i+'"><i class="unknown">◎</i><span><strong>'+esc(title(s))+'</strong><small>'+location(s)+' · '+time(s.analysis)+'</small></span><b>Detail ›</b></button>').join('')+'</div>'+
      '<div class="cyclone-sources">'+['indian','pacific'].map(n=>{
        const b=st.basins.find(b=>b.basin===n)
        return '<div><strong>'+basinName(n)+'</strong><small>'+ (b&&b.status!=='unavailable'?source(b)+' · berlaku hingga '+time(b.expires)+(b.status==='partial'?' · tidak lengkap':''):'Tidak tersedia')+'</small>'+link(b)+'</div>'
      }).join('')+'</div>'+note+official+'<button class="cyclone-refresh" type="button">Periksa pembaruan</button></section>'
    const all=$('dialog-body').querySelector('.cyclone-region')
    all.hidden=new Set(st.systems.map(s=>s.analysis)).size!==1
    all.onclick=()=>regional()
    $('dialog-body').querySelectorAll('.cyclone-row').forEach(b=>b.onclick=()=>detail(st.systems[+b.dataset.i].id))
    $('dialog-body').querySelector('.cyclone-refresh').onclick=()=>load(true)
  }
  function detail(id) {
    const s=state().systems.find(s=>s.id===id)
    if (!s) return panel()
    const ws=Number.isFinite(s.wind_min)&&Number.isFinite(s.wind_max)&&s.wind_min>=0&&s.wind_max>=s.wind_min&&s.wind_max<=250
    const range=(a,b)=>a===b?num(a):num(a)+'–'+num(b)
    const wind=ws?range(s.wind_min,s.wind_max)+' kt ('+range(Math.round(s.wind_min*1.852),Math.round(s.wind_max*1.852))+' km/jam)':'Tidak tersedia'
    const rows=[['Acuan JTWC',location(s)],['Waktu acuan',time(s.analysis)+' / '+utc(s.analysis)],
      ['Angin maksimum JTWC',wind],['Tekanan minimum JTWC',Number.isFinite(s.pressure)&&s.pressure>=800&&s.pressure<=1100?s.pressure+' hPa':'Tidak tersedia'],
      ['Buletin berlaku hingga',time(s.expires)],['Sumber',source(s)]]
    $('dialog-body').innerHTML='<section id="cyclone-panel" data-detail="'+esc(id)+'"><button class="cyclone-back">‹ Daftar sistem</button><h2>'+esc(title(s))+'</h2><p class="cyclone-sub">Identitas dan status belum diverifikasi dengan BMKG.</p>'+
      '<dl class="cyclone-detail">'+rows.map(([k,v])=>'<div><dt>'+esc(k)+'</dt><dd>'+esc(v)+'</dd></div>').join('')+'</dl>'+
      '<h3>Lingkungan atmosfer dan laut</h3><p class="cyclone-note">'+esc(atmosphere(s))+'</p>'+
      '<h3>Model pada waktu acuan JTWC</h3><p class="cyclone-note">'+utc(s.analysis)+' · Grid global 0,25° pada koordinat laporan. Tekanan muka laut, angin 10 m, kelembapan 2 m dan tutupan awan. Nilai titik dapat berbeda dari ekstrem wilayah.</p><div id="tc-models">Memuat data model…</div>'+
      '<button class="cyclone-region">Lihat peta pada jam laporan</button> <p>'+link(s)+'</p>'+note+official+'</section>'
    compare(s,$('tc-models'))
    $('dialog-body').querySelector('.cyclone-back').onclick=panel
    $('dialog-body').querySelector('.cyclone-region').onclick=()=>regional(s)
  }
  function updateDialog() {
    if ($('modal').open && $('cyclone-panel')) {
      const id=$('cyclone-panel').dataset.detail
      if(id) detail(id); else panel()
    }
  }
  async function read(url) {
    const c=new AbortController(), timer=setTimeout(()=>c.abort(),local ? 65000 : 22000)
    try {
      const r=await fetch(url,{cache:'no-store',signal:c.signal})
      if(!r.ok) throw Error('HTTP '+r.status)
      const d=await r.json()
      if(d.version!==1||!Array.isArray(d.basins)||!Array.isArray(d.systems)||!Number.isFinite(d.checked)) throw Error('Format snapshot')
      return d
    } finally { clearTimeout(timer) }
  }
  async function load(refresh=false) {
    if(loading) return
    loading=true
    if(refresh){ pending=true; draw(); updateDialog() }
    try {
      if(local) {
        try {
          data=await read('/siklon-now.json')
          if(data.status==='unavailable') {
            try { const remote=await read(FEED); if(remote.checked>=now()-3*3600&&remote.status!=='unavailable') data=remote } catch {}
          }
        } catch { data=await read(FEED) }
      } else data=await read(FEED)
    } catch { /* Pertahankan snapshot hanya sampai batas berlaku dan umur maksimum. */ }
    finally { pending=false; loading=false; draw(); updateDialog() }
  }
  toggle.onclick=()=>{
    if(toggle.getAttribute('aria-checked')==='true')enabled=false
    else {regional();return}
    draw(); paint()
  }
  count.onclick=()=>openDialog(panel)
  let lastState = ''
  setInterval(()=>{ if(!document.hidden){draw(); const st=state(), sig=JSON.stringify(st); if(sig!==lastState){lastState=sig;updateDialog()} } },30000)
  setInterval(()=>{if(!document.hidden) load()},300000)
  document.addEventListener('visibilitychange',()=>{if(!document.hidden){draw();load()}})
  load()
  return {draw, get enabled(){ return enabled }}
})()
