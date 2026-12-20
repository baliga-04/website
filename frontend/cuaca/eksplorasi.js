'use strict'
// Semua pembacaan mengikuti baris dan waktu aktif, tanpa memanggil API tambahan.
window.explore = (() => {
  let chart = false, signature = '', previousRows, chosenCities, cityList
  function cityShortcuts() {
    const list = $('quick-cities')
    if (!list || !cities.length) return
    if (cityList !== cities) {
      cityList = cities
      chosenCities = ['Bandar Lampung','Jakarta Pusat','Bandung','Surabaya','Makassar','Jayapura']
        .map(name => cities.find(c => c.name === name)).filter(Boolean)
    }
    const html = chosenCities.map(({name},i) => '<button data-place="'+i+'">'+esc(name)+'</button>').join('')
    if (signature !== html || !list.childElementCount) {
      signature = html
      list.innerHTML = html
    }
  }
  function copyPoint() {
    const pair = [selected.lat,selected.lon].map(n=>Number(n.toFixed(6))).join(', ')
    const fallback = () => openDialog(()=>{
      $('dialog-body').innerHTML = '<h2>Koordinat titik</h2><p>Lintang, bujur dalam derajat desimal.</p>' +
        '<input aria-label="Koordinat titik" id="copy-fallback" readonly />'
      $('copy-fallback').value = pair
      requestAnimationFrame(()=>$('copy-fallback')?.select())
    })
    if (!navigator.clipboard?.writeText) return fallback()
    navigator.clipboard.writeText(pair).then(()=>toast('Koordinat disalin · '+pair),fallback)
  }
  function drawTrend() {
    if (!chart || selected.empty || !times.length) return
    const container = $('trend'), pitch = 24 / interval()
    const first = Math.floor(step / pitch) * pitch
    const id = [first,layer,model,times[first],zone(),displayUnit(),preferPoint].join('|')
    if (container.dataset.chart !== id || rows !== previousRows) {
      const [title,,column] = layers[layer]
      const data = rows.slice(first,first+pitch).map(r=>r?.[column])
      const valid = data.filter(Number.isFinite)
      const low = layer===2 || layer===5 ? Math.min(...valid) : 0
      const high = Math.max(...valid)
      const floor = high===low && low!==0 ? low-1 : low
      const label = (layer===8 ? '|CIN|' : title) + ' · ' + displayUnit().trim()
      const name = document.activeElement?.dataset?.day
      const period = day(times[first])+' · '+zone()
      const values = data.map((v,i)=>{
        const ix=first+i, t=times[ix], valid=Number.isFinite(v)
        const height=valid && high>floor ? (v-floor)/(high-floor)*100 : 0
        const full = valid ? mapNumber(v)+displayUnit() : 'Data belum tersedia'
        return '<button data-step="'+ix+'" title="'+esc(stamp(t))+' · '+full+'" aria-label="'+
          esc(stamp(t))+' · '+full+'"><b>'+(valid?mapNumber(v):'–')+'</b>'+
          '<span class="plot">'+(valid?'<i style="height:'+height+'%"></i>':'')+
          '</span><time>'+clock(t).slice(0,2)+'</time></button>'
      }).join('')
      container.innerHTML='<div class="trend-head"><strong>'+esc(label)+'</strong><div>'+
        '<button data-day="-1" aria-label="Sehari sebelumnya" '+(first===0?'disabled':'')+'>‹</button>'+
        '<span>'+period+'</span><button data-day="1" aria-label="Sehari berikutnya" '+
        (first+pitch>=times.length?'disabled':'')+'>›</button></div></div>'+
        '<div class="trend-values">'+values+'</div>' +
        '<p class="trend-caption">'+(!valid.length?'Data belum tersedia untuk hari ini.':
          layer===1?'Akumulasi '+interval()+' jam hingga jam yang ditunjukkan.':
          'Skala '+mapNumber(floor)+' – '+mapNumber(high)+displayUnit()+' · '+MODELS[model])+'</p>'
      previousRows = rows
      container.dataset.chart = id
      if (name) container.querySelector('[data-day="'+name+'"]')?.focus({preventScroll:true})
    }
    container.querySelectorAll('[data-step]').forEach(b=>{
      const current = Number(b.dataset.step)===step
      b.setAttribute('aria-pressed',String(current))
      b.tabIndex = current ? 0 : -1
    })
    const current=container.querySelector('[aria-pressed=true]')
    if (current && !container.hidden && !container.parentElement.hidden) {
      const track=current.parentElement, r=current.getBoundingClientRect(), bounds=track.getBoundingClientRect()
      if (r.left<bounds.left || r.right>bounds.right) track.scrollLeft+=r.left-bounds.left-(bounds.width-r.width)/2
    }
  }
  function setView(value) {
    chart = !!value
    $('table').hidden = chart
    $('trend').hidden = !chart
    $('dock').classList.toggle('chart',chart)
    const btn=$('view-trend')
    btn.setAttribute('aria-pressed',String(chart))
    btn.querySelector('span').textContent = chart ? 'Tabel' : 'Tren'
    btn.querySelector('path').setAttribute('d',chart?'M3 5h18v14H3zM3 12h18M9 5v14M15 5v14':'M3 18h18M3 13l6-6 5 5 7-8')
    btn.title = btn.ariaLabel = chart ? 'Lihat tabel prakiraan' : 'Lihat tren harian'
    if (chart) drawTrend()
    else requestAnimationFrame(reveal)
    $('dock').dispatchEvent(new Event('forecastchange'))
  }
  function start() {
    $('summary').addEventListener('click',e=>{
      if(e.target.closest('#copy-coords')) copyPoint()
      const b=e.target.closest('[data-place]')
      if (b) {
        const city=chosenCities[Number(b.dataset.place)]
        choose({...city,name:city.point.n,city:city.point.n,province:city.path})
      }
    })
    $('view-trend').onclick = () => setView(!chart)
    $('trend').onclick = e => {
      const b=e.target.closest('button')
      if (!b || b.disabled) return
      if (b.dataset.day) go(clamp(step+Number(b.dataset.day)*24/interval(),0,times.length-1))
      else if (b.dataset.step) go(Number(b.dataset.step))
    }
    $('trend').onkeydown = e=>{
      if (!e.target.matches('[data-step]') || !['ArrowLeft','ArrowRight'].includes(e.key)) return
      e.preventDefault()
      go(clamp(step+(e.key==='ArrowRight'?1:-1),0,times.length-1))
      $('trend').querySelector('[aria-pressed=true]')?.focus({preventScroll:true})
    }
    $('map').addEventListener('pointerleave',()=>{$('scale').removeAttribute('data-probe')})
    $('map').addEventListener('pointerdown',()=>{$('scale').removeAttribute('data-probe')})
    setView(chart)
  }
  function highlight(value) {
    const scale=$('scale'), b=tilePalette?.breaks
    if(!b || !Number.isFinite(value)) return scale.removeAttribute('data-probe')
    let pos=clamp(value,b[0],b.at(-1)), i=0
    while(i<b.length-2 && pos>b[i+1]) i++
    const place=(i+(pos-b[i])/(b[i+1]-b[i]))/(b.length-1)
    scale.dataset.probe=''
    scale.style.setProperty('--probe-at',100*place+'%')
  }
  return {start,cityShortcuts,drawTrend,setView,highlight,get chart(){return chart}}
})()
