'use strict'
// Layer advisory terbaru; tidak diproyeksikan ke timeline historis/prakiraan.
window.cycloneLayer = (() => {
  const FEED = 'https://raw.githubusercontent.com/baliga-04/website/data-siklon/siklon.json'
  const HOSTS = new Set(['www.metoc.navy.mil', 'tgftp.nws.noaa.gov'])
  const box = $('cyclone-markers'), toggle = $('cyclone-layer'), count = $('cyclone-list')
  let data = null, pending = true, enabled = false, loading = false, key = '', buttons = []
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
  const title = s => s.kind==='cyclone' ? (s.name===s.id?s.id:s.name+' · '+s.id) : s.name
  const level = s => s.kind==='cyclone' ? 'active' : ['LOW','MEDIUM','HIGH'].includes(s.potential)?s.potential.toLowerCase():'unknown'
  const riskLabel = s => ({LOW:'Rendah',MEDIUM:'Sedang',HIGH:'Tinggi'}[s.potential] || 'Tidak tersedia')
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
  const symbol = s => s.kind==='cyclone'?'🌀':'•'
  const label = s => s.kind==='cyclone' ? 'Siklon aktif' : 'Gangguan tropis / invest'
  function summary(st) {
    if (st.status==='loading') return 'Memuat buletin JTWC…'
    if (st.status==='unavailable') return st.stale?'Snapshot terakhir kedaluwarsa atau pembaruan terhenti.':'Buletin aktif belum dapat diperiksa. Bukan berarti tidak ada siklon.'
    return (st.status==='partial'?'Cakupan belum lengkap. ':'')+
      (st.systems.length?st.systems.length+' sistem terpantau dalam domain regional.':
        st.status==='ok'?'Tidak ada sistem yang tercantum dalam domain regional saat buletin berlaku.':'Belum ada sistem yang dapat ditampilkan; kondisi tidak dapat dipastikan.')
  }
  function draw() {
    const st=state(), visible=enabled&&following
    toggle.setAttribute('aria-checked',String(visible))
    toggle.classList.toggle('paused',enabled&&!following)
    toggle.title=enabled&&!following?'Layer dijeda di luar waktu kini; klik untuk kembali ke kini':'Aktifkan/nonaktifkan posisi terbaru JTWC'
    count.querySelector('b').textContent=st.status==='loading'?'…':st.status==='unavailable'?'?':st.systems.length+(st.status==='partial'?'+?':'')
    count.title=summary(st)
    const status=summary(st)+(enabled&&!following?' Layer dijeda karena timeline bukan Kini.':'')
    if ($('cyclone-status').textContent!==status) $('cyclone-status').textContent=status
    $('cyclone-domain').hidden=!cycloneView||worldMode()
    const systems=visible?st.systems:[]
    const next=JSON.stringify(systems)
    if (next!==key) {
      key=next
      box.replaceChildren()
      buttons=systems.map(s=>{
        const b=document.createElement('button')
        b.type='button'; b.className='cyclone-marker '+level(s)
        b.title=title(s)+' · '+label(s)+(s.kind==='invest'?' · '+riskLabel(s):'')
        b.setAttribute('aria-label',b.title)
        const i=document.createElement('i'); i.textContent=symbol(s); i.setAttribute('aria-hidden','true')
        const n=document.createElement('span'); n.textContent=s.id.startsWith('UNNAMED')?'Invest':s.id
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
    $('modal').close()
    enabled=true
    if (!following) go(nearest(Date.now()),true)
    if(worldMode()){z=s?5:1;lat=s?s.lat:0;lon=s?s.lon:0}else{cycloneView=true; z=s?3:1; lat=s?s.lat:0; lon=s?s.lon:115}
    window.bmkgNowcast?.clearFocus()
    paint()
  }
  const legend='<div class="cyclone-legend"><span class="low">• Rendah</span><span class="medium">• Sedang</span><span class="high">• Tinggi</span><span class="unknown">• Tidak dinilai</span><span class="active">🌀 Siklon</span></div>'
  const note='<p class="cyclone-note">Potensi JTWC menunjukkan peluang kualitatif perkembangan sistem dalam 24 jam, bukan tingkat bahaya bagi Indonesia. Invest JTWC tidak otomatis sama dengan bibit siklon yang ditetapkan BMKG. Angin maksimum JTWC menggunakan rerata 1 menit. Posisi pusat bukan wilayah dampak. Untuk peringatan resmi Indonesia, rujuk BMKG/TCWC Jakarta.</p>'
  const official='<p class="cyclone-note"><a href="https://www.metoc.navy.mil/jtwc/jtwc.html" target="_blank" rel="noopener noreferrer">JTWC ↗</a> · <a href="https://www.bmkg.go.id/" target="_blank" rel="noopener noreferrer">BMKG ↗</a></p>'
  function panel() {
    const st=state()
    $('dialog-body').innerHTML='<section id="cyclone-panel"><h2>Siklon & gangguan tropis</h2><p class="cyclone-sub">Advisory JTWC · NOAA sebagai jalur cadangan</p>'+
      '<div class="cyclone-state '+st.status+'"><strong>'+esc(summary(st))+'</strong><small>Pengambilan data: '+time(data?.checked)+'</small></div>'+
      legend+'<button class="cyclone-region" type="button">Lihat peta regional (65–165° BT, 30° LS–30° LU)</button>'+
      '<div class="cyclone-list">'+st.systems.map((s,i)=>'<button class="cyclone-row" data-i="'+i+'"><i class="'+level(s)+'">'+symbol(s)+'</i><span><strong>'+esc(title(s))+'</strong><small>'+esc(label(s))+' · '+location(s)+'</small></span><b>'+esc(s.kind==='invest'?riskLabel(s):'Aktif')+' ›</b></button>').join('')+'</div>'+
      '<div class="cyclone-sources">'+['indian','pacific'].map(n=>{
        const b=st.basins.find(b=>b.basin===n)
        return '<div><strong>'+basinName(n)+'</strong><small>'+ (b&&b.status!=='unavailable'?source(b)+' · berlaku hingga '+time(b.expires)+(b.status==='partial'?' · tidak lengkap':''):'Tidak tersedia')+'</small>'+link(b)+'</div>'
      }).join('')+'</div>'+note+official+'<button class="cyclone-refresh" type="button">Periksa pembaruan</button></section>'
    $('dialog-body').querySelector('.cyclone-region').onclick=()=>regional()
    $('dialog-body').querySelectorAll('.cyclone-row').forEach(b=>b.onclick=()=>detail(st.systems[+b.dataset.i].id))
    $('dialog-body').querySelector('.cyclone-refresh').onclick=()=>load(true)
  }
  function detail(id) {
    const s=state().systems.find(s=>s.id===id)
    if (!s) return panel()
    const ws=Number.isFinite(s.wind_min)&&Number.isFinite(s.wind_max)&&s.wind_min>=0&&s.wind_max>=s.wind_min&&s.wind_max<=250
    const range=(a,b)=>a===b?num(a):num(a)+'–'+num(b)
    const wind=ws?range(s.wind_min,s.wind_max)+' kt ('+range(Math.round(s.wind_min*1.852),Math.round(s.wind_max*1.852))+' km/jam)':'Tidak tersedia'
    const rows=[['Posisi pusat',location(s)],['Kategori JTWC',s.category || 'Gangguan tropis'],
      ['Angin maksimum',wind],['Tekanan minimum',Number.isFinite(s.pressure)&&s.pressure>=800&&s.pressure<=1100?s.pressure+' hPa':'Tidak tersedia'],
      ['Potensi 24 jam',s.kind==='invest'?riskLabel(s):'Tidak berlaku untuk siklon aktif'],
      ['Pergerakan',typeof s.motion==='string'&&Number.isFinite(s.motion_kt)?s.motion+' · '+s.motion_kt+' kt':'Tidak tersedia'],
      [s.kind==='cyclone'?'Waktu analisis posisi':'Waktu advisory',time(s.analysis)+' / '+utc(s.analysis)],
      ['Berlaku hingga',time(s.expires)],['Sumber',source(s)]]
    $('dialog-body').innerHTML='<section id="cyclone-panel" data-detail="'+esc(id)+'"><button class="cyclone-back">‹ Daftar sistem</button><h2>'+esc(title(s))+'</h2><p class="cyclone-sub">'+label(s)+'</p>'+
      '<dl class="cyclone-detail">'+rows.map(([k,v])=>'<div><dt>'+esc(k)+'</dt><dd>'+esc(v)+'</dd></div>').join('')+'</dl>'+
      '<button class="cyclone-region">Lihat posisi di peta</button> <p>'+link(s)+'</p>'+note+official+'</section>'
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
    if(enabled&&!following){ go(nearest(Date.now()),true) }
    else { enabled=!enabled; if(enabled&&!following) go(nearest(Date.now()),true) }
    if(enabled && !worldMode() && state().systems.some(s=>s.lon<W||s.lon>E||s.lat<S||s.lat>T) && !cycloneView) {
      cycloneView=true; z=1; lon=115; lat=0
    }
    draw(); paint()
  }
  count.onclick=()=>openDialog(panel)
  let lastState = ''
  setInterval(()=>{ if(!document.hidden){draw(); const st=state(), sig=JSON.stringify(st); if(sig!==lastState){lastState=sig;updateDialog()} } },30000)
  setInterval(()=>{if(!document.hidden) load()},300000)
  document.addEventListener('visibilitychange',()=>{if(!document.hidden){draw();load()}})
  load()
  return {draw}
})()
