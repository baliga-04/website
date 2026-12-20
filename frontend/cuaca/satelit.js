'use strict'

// Himawari full disk, ubin XYZ yang memakai proyeksi Mercator seperti peta Indonesia.
// Waktu citra berdiri sendiri agar tidak mengubah angka dan siklus prakiraan.
;(() => {
  const root = 'https://www.jma.go.jp/bosai/himawari/data/satimg/'
  const channels = {
    infra: ['B13/TBB','Inframerah · B13','Hangat','Dingin',
      'Bagian yang lebih terang menunjukkan suhu kecerahan yang lebih rendah, misalnya puncak awan tinggi. Kanal ini dapat dipakai siang dan malam.'],
    color: ['SND/ETC','Komposit · Sandwich','Citra tampak','Puncak dingin',
      'Kombinasi citra tampak dan inframerah dengan penekanan warna pada puncak awan dingin. Warna tidak menunjukkan intensitas hujan.'],
    visible: ['B03/ALBD','Cahaya tampak · B03','Gelap','Terang',
      'Kanal ini menangkap pantulan sinar matahari. Pada malam hari wilayah yang gelap lebih mudah diamati dengan kanal inframerah.'],
    vapor: ['B08/TBB','Uap air · B08','Gelap','Terang',
      'Pola uap air di troposfer atas membantu memperlihatkan pergerakan massa udara. Kecerahan tidak sama dengan persentase kelembapan di permukaan.'],
  }
  const holder = $('sat-images'), dock = $('sat-dock'), range = $('sat-range'), channel = $('sat-channel')
  const time = $('sat-time'), start = $('sat-play'), toggle = $('sat-toggle')
  const label = $('sat-clock').querySelector('time'), status = $('sat-clock').querySelector('small')
  const rail = $('sat-rail'), ticks = dock.querySelectorAll('.sat-track span'), legend = $('sat-legend')
  const memo = new Map()
  let active = false, running = false, follow = true, speed = 1, times = [], history = []
  let current, pending, lookup, blend, area, resizeTimer, refreshTimer, scrubTimer
  let pixels = 0, selectedTime, lastCheck = 0, displayedZone
  const observe = t => new Date(t).toISOString().slice(0,19).replace(/[-T:]/g,'')
  const latest = () => times.at(-1)
  const stepDuration = () => 630/speed

  function available(items) {
    const values = new Set()
    for (const entry of items) {
      const s = entry.validtime
      if (entry.basetime !== s || !/^\d{14}$/.test(s)) continue
      const ms = Date.UTC(+s.slice(0,4),+s.slice(4,6)-1,+s.slice(6,8),+s.slice(8,10),+s.slice(10,12))
      if (Number.isFinite(ms) && observe(ms) === s && ms <= Date.now()+60000) values.add(ms)
    }
    return Array.from(values).sort((a,b) => a-b)
  }

  // Enam jam tetap memakai waktu observasi asli, termasuk bila ada jeda di JMA.
  function timeline() {
    displayedZone = zone()
    times = history.filter(t => t >= history.at(-1) - Number(range.value)*H)
    time.max = Math.max(0,times.length-1)
    start.disabled = time.disabled = times.length < 2
    const i = times.indexOf(selectedTime)
    if (i < 0 || follow) selectedTime = latest()
    for (const [j,index] of [0,Math.floor((times.length-1)/2),times.length-1].entries())
      ticks[j].textContent = times.length ? clock(times[index]) : ''
    sync()
  }

  function sync() {
    const t = current?.t
    if (t != null) {
      label.textContent = stamp(t)
      label.dateTime = new Date(t).toISOString()
    } else {
      label.textContent = 'Himawari'
      label.removeAttribute('datetime')
    }
    const i = times.indexOf(selectedTime)
    if (i >= 0) {
      time.value = i
      time.setAttribute('aria-valuetext',stamp(selectedTime))
      const pc = 100*i/Math.max(1,times.length-1)+'%'
      time.style.setProperty('--pct',pc)
      rail.style.setProperty('--pct',pc)
    }
    $('sat-latest').setAttribute('aria-pressed',String(follow && !running && !!current && t === latest()))
    start.title = running ? 'Jeda citra satelit' : 'Putar citra satelit'
    start.setAttribute('aria-label',start.title)
    start.innerHTML = '<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path fill="currentColor" d="' +
      (running ? 'M4 3h4v14H4zM12 3h4v14h-4z' : 'M5 2l13 8-13 8Z') + '"/></svg>'
    if (!pending && !lookup && current) explain()
  }

  function explain() {
    const lag = Math.floor((Date.now()-current.t)/60000)
    status.textContent = running ? 'Memutar · '+(times.indexOf(current.t)+1)+' / '+times.length :
      current.t !== latest() ? 'Riwayat citra' : (lag > 45 ? 'Citra lama · ' : 'Terbaru · ')+Math.max(0,lag)+' menit lalu'
  }

  function showChannel(product = channel.value) {
    const [,name,low,high] = channels[product]
    legend.dataset.channel = product
    legend.querySelector('strong').textContent = name
    const ends = legend.querySelector('span')
    ends.firstElementChild.textContent = low
    ends.lastElementChild.textContent = high
    $('sat-info').title = name+' · Sumber dan cara membaca citra'
  }

  // Batasi jumlah ubin pada ponsel dan saat melihat seluruh kepulauan.
  function viewport() {
    let level = k > 15 ? 5 : k > 7 ? 4 : 3
    for (;;) {
      const side = 360/2**level
      const left = Math.floor((180+Math.max(78,toLon(0)))/side)
      const right = Math.floor((180+Math.min(166,toLon(w)))/side)
      const top = Math.floor((180-regionalMerc(Math.min(48,toLat(0))))/side)
      const bottom = Math.floor((180-regionalMerc(Math.max(-48,toLat(h))))/side)
      const cols = right-left+1, rows = bottom-top+1
      if (level === 3 || cols*rows <= 12)
        return {level,side,left,top,cols,rows,id:[level,left,top,cols,rows].join('/')}
      level--
    }
  }

  function position(frame) {
    const {image,view} = frame
    const x = xpos(view.left*view.side-180)
    const y = h/2+(regionalMerc(lat)-180+view.top*view.side)*k
    image.style.transform = 'translate3d('+x+'px,'+y+'px,0) scale('+view.side*k/256+')'
  }

  function draw(c) {
    if (zone() !== displayedZone) timeline()
    c.clearRect(0,0,w,h)
    c.save()
    c.translate(xpos(0),ypos(0))
    c.scale(k,-k)
    c.lineWidth = 2/k
    c.strokeStyle = '#031a2ba8'
    drawPaths(c,islands,false)
    c.lineWidth = .9/k
    c.strokeStyle = '#e3f6ffdd'
    drawPaths(c,islands,false)
    c.setLineDash([3/k,3/k])
    c.strokeStyle = '#d4eeff82'
    drawPaths(c,boundaries,false)
    c.restore()
    if (current) position(current)
    if (blend) position(blend.frame)
    if (cameraMove) return
    const next = viewport()
    if (area?.id !== next.id) {
      area = next
      clearTimeout(resizeTimer)
      resizeTimer = setTimeout(() => {
        if (active && selectedTime != null) render(selectedTime, running)
      },170)
    }
  }

  async function tile(url, ctx, x, y, signal) {
    const res = await fetch(url,{signal, referrerPolicy:'no-referrer', credentials:'omit'})
    if (!res.ok || !res.headers.get('content-type')?.startsWith('image/')) throw Error('Ubin tidak tersedia')
    const bitmap = await createImageBitmap(await res.blob())
    try {
      signal.throwIfAborted()
      if (bitmap.width !== 256 || bitmap.height !== 256) throw Error('Ukuran citra')
      ctx.drawImage(bitmap,x*256,y*256)
    } finally { bitmap.close() }
  }

  async function prepare(t,view,product,signal) {
    const key = [product,t,view.id].join(':')
    const hit = memo.get(key)
    if (hit) {
      memo.delete(key)
      memo.set(key,hit)
      return hit
    }
    const stamp = observe(t)
    const path = root+stamp+'/fd/'+stamp+'/'+channels[product][0]+'/'+view.level+'/'
    const image = document.createElement('canvas')
    image.width = view.cols*256
    image.height = view.rows*256
    const ctx = image.getContext('2d',{alpha:false})
    const limit = requestSignal(16000,signal)
    let cursor = 0
    async function worker() {
      while (cursor < view.cols*view.rows) {
        limit.throwIfAborted()
        const n = cursor++, x = n%view.cols, y = Math.floor(n/view.cols)
        await tile(path+(view.left+x)+'/'+(view.top+y)+'.jpg',ctx,x,y,limit)
      }
    }
    await Promise.all(Array.from({length:Math.min(5,view.cols*view.rows)},worker))
    signal.throwIfAborted()
    const frame = {image,view,t,product}
    memo.set(key,frame)
    pixels += image.width*image.height
    // Enam belas juta piksel, sekitar 64 MiB untuk kumpulan bingkai aktif.
    while (pixels > 16*1024*1024) {
      const oldest = memo.keys().next().value
      const old = memo.get(oldest).image
      pixels -= old.width*old.height
      memo.delete(oldest)
    }
    return frame
  }

  function commit(frame) {
    if (frame.product !== current?.product) showChannel(frame.product)
    holder.replaceChildren(frame.image)
    frame.image.style.opacity = '1'
    position(frame)
    current = frame
    selectedTime = frame.t
    rail.style.removeProperty('--duration')
    sync()
    explain()
  }

  function pause() {
    if (!active && !pending && !blend) return
    clearTimeout(scrubTimer)
    pending?.abort()
    pending = null
    if (blend) {
      const {animation,frame} = blend
      blend = null
      animation.cancel()
      frame.image.remove()
    }
    rail.style.removeProperty('--duration')
    running = false
    selectedTime = current?.t ?? selectedTime
    if (current && channel.value !== current.product) {
      channel.value = current.product
      showChannel()
    }
    sync()
  }

  function fade(frame,ms) {
    position(frame)
    holder.append(frame.image)
    rail.style.setProperty('--duration',ms+'ms')
    rail.style.setProperty('--pct',100*times.indexOf(frame.t)/(times.length-1)+'%')
    const animation = frame.image.animate([{opacity:0},{opacity:1}],{duration:ms,fill:'both'})
    blend = {animation,frame}
    return animation.finished.then(() => {
      if (blend?.animation !== animation) return
      blend = null
      commit(frame)
      animation.cancel()
    })
  }

  async function render(t,run = false) {
    if (!active || !area || !times.includes(t)) return
    const view = area, product = channel.value
    pause()
    channel.value = product
    const job = pending = new AbortController()
    running = run
    selectedTime = t
    sync()
    status.textContent = run ? 'Menyiapkan animasi…' : 'Memuat '+clock(t)+'…'
    try {
      const first = await prepare(t,view,product,job.signal)
      job.signal.throwIfAborted()
      commit(first)
      if (!run) return
      // Siapkan gambar berikutnya selama transisi. Jangan tampilkan mosaik setengah jadi.
      let index = times.indexOf(t)
      const next = () => {
        index = (index+1)%times.length
        return prepare(times[index],view,product,job.signal).catch(error => ({error}))
      }
      let ahead = next()
      while (!job.signal.aborted) {
        const frame = await ahead
        job.signal.throwIfAborted()
        if (frame.error) throw frame.error
        ahead = next()
        const ms = stepDuration()
        if (lessMotion.matches || frame.t <= current.t || frame.t-current.t > 12*60000) {
          // Tidak ada transisi palsu saat kembali ke awal atau sumber melewatkan satu pemindaian.
          await new Promise(resolve => setTimeout(resolve,ms))
          job.signal.throwIfAborted()
          commit(frame)
        } else {
          await fade(frame,ms)
        }
      }
    } catch (error) {
      if (job.signal.aborted) return
      job.abort()
      running = false
      if (current) {
        channel.value = current.product
        showChannel()
        selectedTime = current.t
      }
      sync()
      status.textContent = 'Citra gagal dimuat · Coba Terbaru'
    } finally {
      if (pending === job) pending = null
    }
  }

  async function refresh() {
    if (!active || lookup) return
    const request = lookup = new AbortController()
    status.textContent = 'Memeriksa citra JMA…'
    try {
      const list = await getJSON(root+'targetTimes_fd.json',12000,request.signal)
      if (request.signal.aborted || !active || !follow) return
      const frames = available(list)
      if (!frames.length) throw Error('Daftar citra kosong')
      history = frames
      lastCheck = Date.now()
      timeline()
      await render(latest())
    } catch {
      if (!request.signal.aborted) status.textContent = 'JMA belum tersedia · Coba Terbaru'
    } finally {
      if (lookup === request) lookup = null
    }
  }

  function open() {
    if (worldMode()) changeModel(worldModel)
    if (cycloneView) focusMap(true)
    stopCamera()
    play(false)
    window.bmkgNowcast?.clearFocus()
    active = true
    follow = true
    probe.hidden = true
    document.body.classList.add('sat-view')
    for (const el of [holder,dock,channel,legend,$('sat-info')]) el.hidden = false
    toggle.setAttribute('aria-pressed','true')
    $('layers').querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed','false')
    showChannel()
    resize()
    clearTimeout(resizeTimer)
    timeline()
    refresh()
    refreshTimer = setInterval(() => {
      if (!document.hidden && follow && !running && Date.now()-lastCheck > 240000) refresh()
    },60000)
  }

  function close() {
    if (!active) return
    pause()
    active = false
    lookup?.abort()
    lookup = null
    clearInterval(refreshTimer)
    clearTimeout(resizeTimer)
    holder.replaceChildren()
    current = area = null
    history = times = []
    selectedTime = undefined
    memo.clear()
    pixels = 0
    document.body.classList.remove('sat-view')
    for (const el of [holder,dock,channel,legend,$('sat-info')]) el.hidden = true
    toggle.setAttribute('aria-pressed','false')
    $('layers').querySelector('[data-index="'+layer+'"]')?.setAttribute('aria-pressed','true')
    resize()
  }

  function info() {
    openDialog(() => {
      $('dialog-body').innerHTML = '<h2>Himawari · Indonesia</h2><p>Citra pengamatan dari <a href="https://www.jma.go.jp/bosai/map.html#contents=himawari" target="_blank" rel="noopener noreferrer">Japan Meteorological Agency (JMA)</a>. Pilih kanal di bilah atas.</p>' +
        Object.values(channels).map(([,name,,,text])=>'<h3>'+name+'</h3><p>'+text+'</p>').join('') +
        '<p>Pemindaian biasanya berselang 10 menit. Waktu yang ditampilkan mengikuti zona peta. Animasi memadukan dua citra berurutan secara visual. Jeda untuk memeriksa satu pengamatan asli.</p>' +
        '<p>Ubin JMA disusun dan diperbesar sesuai tampilan. Gunakan Prakiraan untuk melihat nilai model, peringatan BMKG dan pantauan tropis.</p>'
    })
  }

  toggle.onclick = () => active ? close() : open()
  $('sat-return').onclick = () => { close(); toggle.focus() }
  $('sat-info').onclick = info
  $('sat-latest').onclick = () => {
    pause()
    follow = true
    lookup?.abort()
    lookup = null
    refresh()
  }
  channel.onchange = () => {
    if (selectedTime) render(selectedTime,running)
    else refresh()
  }
  range.onchange = () => {
    const run = running
    pause()
    timeline()
    if (selectedTime) render(selectedTime,run)
  }
  time.oninput = () => {
    const target = times[+time.value]
    follow = false
    pause()
    selectedTime = target
    sync()
    status.textContent = 'Memilih '+clock(target)
    scrubTimer = setTimeout(() => render(target),85)
  }
  start.onclick = () => {
    if (running) return pause()
    follow = false
    render(selectedTime === latest() ? times[0] : selectedTime,true)
  }
  $('sat-speed').onclick = () => {
    speed = speed === 1 ? 2 : speed === 2 ? .5 : 1
    $('sat-speed').textContent = num(speed)+'×'
    $('sat-speed').setAttribute('aria-label','Kecepatan animasi satelit '+num(speed)+'×')
    if (blend) blend.animation.updatePlaybackRate(blend.animation.effect.getTiming().duration / stepDuration())
  }
  document.addEventListener('keydown',e => {
    if (active && e.key === 'Escape' && !$('modal').open && !$('hits').children.length) {
      close()
      toggle.focus()
    }
  })
  document.addEventListener('visibilitychange',()=>{
    if (!active) return
    if (document.hidden) pause()
    else if (follow) refresh()
  })
  lessMotion.addEventListener('change',() => { if (active && lessMotion.matches && running) pause() })
  window.satellite = {get active(){return active},draw,close,pause,info}
  // Tautan pratinjau hanya memilih tampilan, tanpa mengubah pengaturan model tersimpan.
  function checkLink() {
    if (!active && location.hash === '#satelit') open()
  }
  window.addEventListener('DOMContentLoaded',checkLink,{once:true})
  window.addEventListener('hashchange',checkLink)
})()
