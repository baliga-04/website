// Daftar wilayah dari cahyadsn/wilayah, db/wilayah.sql. Lisensi MIT di data/LISENSI-WILAYAH.txt.
// Hanya kode desa yang dipilih yang dikirim ke BMKG. Nama tidak menentukan koordinat.
function setupPlaceSearch() {
  const input = $("search-input"), list = $("search-results"), card = $("cuaca-titik");
  const model = $("sumber-titik"), date = $("tanggal-arsip"), body = $("isi-titik");
  const clean = s => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const bare = s => clean(s.replace(/^(?:kota|kabupaten) (?:administrasi )?/i, ""));
  let index, loading, revision = 0, cursor = -1, active, pin, job = 0;
  const memo = new Map();
  async function json(url, ttl = 900000) {
    const hit = memo.get(url);
    if (hit && hit.until > Date.now()) return hit.value;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    try {
      const res = await fetch(url, {signal: controller.signal});
      if (!res.ok) throw Error("HTTP " + res.status);
      const value = await res.json();
      if (memo.size >= 40) memo.delete(memo.keys().next().value);
      memo.set(url, {value, until: Date.now() + ttl});
      return value;
    } finally { clearTimeout(timer); }
  }
  function buildIndex(names, cities) {
    const lookup = new Map(cities.map(p => [clean(p.n),p]));
    // Beberapa label di berkas koordinat lama masih memakai nama terdahulu.
    const legacy = {"12.03":"South Tapanuli","12.12":"Toba Samosir","18.13":"West Pesisir",
      "64.11":"Mahakam Hulu","65.71":"Tarakan","71.09":"Siau Tagulandang Biaro",
      "73.01":"Selayar Islands","76.01":"Mamuju Utara","81.03":"Maluku Tenggara Barat","82.06":"East Halmahera"};
    const byId = {}, records = [];
    for (const [code,n] of Object.entries(names).sort(([a],[b]) => a.length-b.length)) {
      const level = code.split(".").length;
      const parent = level > 1 ? byId[code.slice(0, code.lastIndexOf("."))] : null;
      const label = level === 3 ? "Kec. " + n : n;
      const path = parent ? parent.name + (parent.level>1 && parent.path ? ", " + parent.path : "") : "Provinsi";
      const key = level === 2 ? bare(n) : clean(n);
      const record = {code, name:label, path, level, key, full:clean(n), context:clean(path),
        point:level === 2 ? (lookup.get(clean(n)) || lookup.get(clean("Kabupaten "+legacy[code]))) : null};
      byId[code] = record;
      records.push(record);
    }
    return records;
  }
  async function load() {
    if (!index && !loading) loading = Promise.all([
      json(ADMIN_BASE+"wilayah-2025.json"), json(ADMIN_BASE+"id_places.json").catch(()=>[])
    ]).then(([names,cities]) => index = buildIndex(names,cities)).finally(()=>loading=null);
    return index || loading;
  }
  const el = (tag, text, cls) => {
    const e = document.createElement(tag);
    if (text !== undefined) e.textContent = text;
    if (cls) e.className = cls;
    return e;
  };
  function close() {
    revision++;
    cursor = -1;
    list.replaceChildren();
    input.setAttribute("aria-expanded","false");
    input.removeAttribute("aria-activedescendant");
  }
  function note(s) {
    list.replaceChildren(el("div",s,"search-empty"));
    input.setAttribute("aria-expanded","true");
  }
  function results(records, raw) {
    const parts = raw.toLowerCase().replace(/\b(kec(amatan)?|desa|kel(urahan)?|provinsi|kab(upaten)?)\b\.?/g," ").trim().split(/[\s,]+/).map(clean).filter(Boolean);
    const hierarchical = records !== index;
    if (hierarchical) return records;
    const q = parts.join("");
    if (!q) return [];
    const groups = [[],[],[],[],[]];
    for (const p of records) {
      if (p.key===q || p.full===q || p.code===raw) groups[0].push(p);
      else if (p.key.startsWith(q) || p.full.startsWith(q)) groups[1].push(p);
      else if (parts.length>1 && p.key.startsWith(parts[0]) &&
               parts.every(t=>p.full.includes(t)||p.context.includes(t))) groups[2].push(p);
      else if (q.length>2 && p.full.includes(q)) groups[3].push(p);
      else if (parts.length>1 && p.full.includes(parts[0]) &&
               parts.every(t=>p.full.includes(t)||p.context.includes(t))) groups[4].push(p);
    }
    return groups.flat();
  }
  function draw(rows) {
    close();
    if (!rows.length) return note("Tidak ditemukan. Coba nama desa atau kode wilayah.");
    input.setAttribute("aria-expanded","true");
    let offset=0;
    function more() {
      list.querySelector("button")?.remove();
      for (const p of rows.slice(offset,offset+25)) {
        const item=el("div",undefined,"search-item");
        item.id="wilayah-"+offset++;
        item.setAttribute("role","option");
        item.setAttribute("aria-selected","false");
        item.append(el("strong",p.name),el("small",(p.level===4?"Desa/kel. · ":"")+p.path));
        item.addEventListener("click",()=>select(p));
        list.append(item);
      }
      if(offset<rows.length) {
        const btn=el("button","Tampilkan lagi ("+(rows.length-offset)+")");
        btn.onclick=more; list.append(btn);
      }
    }
    more();
    list.scrollTop=0;
  }
  async function search() {
    close();
    const q=input.value.trim().replace(/way\s*huwi/i,"Way Hui"), request=revision;
    if (!q) return;
    if (!index) note("Memuat daftar wilayah…");
    try {
      const all=await load();
      if (request===revision) draw(results(all,q));
    } catch { if(request===revision) note("Daftar wilayah gagal dimuat. Coba ketik lagi."); }
  }
  function hide() {
    ++job; active=null; card.hidden=true;
    pin?.remove(); pin=null;
  }
  function locate(p) {
    const point=[p.lat,p.lon];
    if (typeof dataBounds !== "undefined" && dataBounds && !dataBounds.contains(point)) {
      $("lokasi-status").textContent="Di luar cakupan peta ini. Pilih GFS untuk melihat lokasinya.";
      return;
    }
    map.setView(point,p.level===4?9:8,{animate:false});
    pin?.remove();
    pin=L.marker(point,{icon:L.divIcon({className:"lokasi-pilihan",iconSize:[16,16]}),
      interactive:false,keyboard:false,zIndexOffset:1000}).addTo(map)
      .bindTooltip(el("strong",p.name),{permanent:true,direction:"top",offset:[0,-10],pane:"poshujan-tip"});
    $("lokasi-status").textContent=p.lat.toFixed(3)+"°, "+p.lon.toFixed(3)+"° · "+p.zone;
  }
  function setZone(p, zone) {
    const id=+p.code.slice(0,2);
    const def=id>=81 ? 9 : [51,52,53,63,64,65,71,72,73,74,75,76].includes(id)?8:7;
    p.offset=({"Asia/Jayapura":9,"Asia/Makassar":8,"Asia/Jakarta":7,"Asia/Pontianak":7,
      "+0900":9,"+0800":8,"+0700":7})[zone] || def;
    p.zone=({7:"WIB",8:"WITA",9:"WIT"})[p.offset];
    p.tz=({7:"Asia/Jakarta",8:"Asia/Makassar",9:"Asia/Jayapura"})[p.offset];
  }
  function select(record) {
    close(); hide();
    input.value=record.name;
    if (record.level===1 || record.level===3 || (record.level===2 && !record.point)) {
      draw(index.filter(p=>p.level===record.level+1&&p.code.startsWith(record.code+".")));
      return;
    }
    input.blur();
    active={...record,...(record.point||{})};setZone(active);
    $("nama-titik").textContent=record.name;
    $("alamat-titik").textContent=record.path;
    $("lokasi-status").textContent="";
    card.hidden=false;
    model.querySelector('[value="bmkg"]').disabled=record.level!==4;
    model.value=record.level===4?"bmkg":"gfs_global";
    date.max=new Date(Date.now()-8*86400000).toISOString().slice(0,10);
    date.value=date.max;
    if (record.point) locate(active);
    refresh();
  }
  function showTable(rows, source, p) {
    if (!rows.length) throw Error("Data kosong");
    const table=el("table"), tr=el("tr");
    const isBMKG=source==="bmkg";
    for(const h of [p.zone,"°C","RH %",isBMKG?"Cuaca":"Hujan mm","km/jam"])tr.append(el("th",h));
    table.append(tr);
    const localNow=Date.now()+p.offset*3600000;
    const nearest=rows.reduce((a,b)=>Math.abs(b.at-localNow)<Math.abs(a.at-localNow)?b:a);
    const fmt=v=>Number.isFinite(v)?v.toLocaleString("id-ID",{maximumFractionDigits:1}):"–";
    for (const r of rows) {
      const row=el("tr");
      if (r===nearest && source!=="era5" && Math.abs(r.at-localNow)<=5400000) row.className="dekat";
      for(const text of [r.hour,fmt(r.t),fmt(r.rh),isBMKG?r.desc:fmt(r.rain),fmt(r.wind)]) row.append(el("td",text));
      table.append(row);
    }
    const scroll=el("div",undefined,"lok-scroll");scroll.append(table);
    const caption=el("p",isBMKG?"Prakiraan BMKG per 3 jam.":"Hujan selama satu jam sebelum waktu tertera. RH berarti kelembapan relatif.");
    const credit=el("a",isBMKG?"BMKG · Prakiraan desa/kelurahan":(source==="era5"?"Copernicus ERA5":source==="gfs_global"?"NOAA GFS":"ECMWF IFS")+" via Open-Meteo · CC BY 4.0");
    credit.href=isBMKG?"https://www.bmkg.go.id/data/prakiraan-cuaca":"https://open-meteo.com/";
    credit.target="_blank";credit.rel="noopener";
    const nav=el("div",undefined,"pilih-waktu");
    if(!isBMKG && source!=="era5"){
      caption.textContent="Riwayat dan prakiraan model per jam. Hujan dihitung selama satu jam sebelumnya.";
      const idx=rows.indexOf(nearest);
      for(const [name,off] of [["−3 hari",-72],["Kemarin",-24],["Sekarang",0],["Besok",24],["+3 hari",72]]){
        const button=el("button",name);
        button.type="button";
        button.onclick=()=>{
          const row=table.rows[1+Math.max(0,Math.min(rows.length-1,idx+off))];
          scroll.scrollTop=Math.max(0,row.offsetTop-tr.offsetHeight);
          for(const b of nav.children)b.setAttribute("aria-pressed",String(b===button));
        };
        nav.append(button);
      }
    }
    body.replaceChildren(nav,scroll,caption,credit);
    const near=table.querySelector(".dekat");
    if(near)scroll.scrollTop=Math.max(0,near.offsetTop-tr.offsetHeight);
    if(source!=="era5" && rows.at(-1).at<localNow-5400000) caption.textContent="Data kedaluwarsa. Periksa tanggal sebelum menggunakan prakiraan.";
  }
  function stamp(local) {
    const s=local.replace(" ","T").slice(0,16);
    return {hour:s.slice(8,10)+"/"+s.slice(5,7)+" "+s.slice(11),at:Date.parse(s+"Z")};
  }
  async function refresh(background=false) {
    if (!active) return;
    const p=active,id=++job,source=model.value;
    date.hidden=source!=="era5";
    const keep=background===true && body.querySelector("table");
    const previous=keep && body.querySelector(".lok-scroll");
    const pinned=previous && previous.querySelector(".dekat");
    const retain=previous && (!pinned || Math.abs(previous.scrollTop - pinned.offsetTop)>65);
    const oldRow=retain && [...previous.querySelectorAll("tr")].find(r=>r.cells[0]?.tagName==="TD" && r.offsetTop>=previous.scrollTop);
    const restoreReading=()=>{
      if(!oldRow)return;
      const row=[...body.querySelectorAll("tr")].find(r=>r.cells[0]?.textContent===oldRow.cells[0].textContent);
      if(row)body.querySelector(".lok-scroll").scrollTop=row.offsetTop;
    };
    if (!keep) body.textContent="Memuat data…";
    try {
      if (p.level===4 && (!p.bmkg || (source==="bmkg" && Date.now()-p.loaded>900000))) {
        const r=await json("https://www.bmkg.go.id/publik/cuaca/"+p.code);
        if(id!==job)return;
        const entry=r.data?.find(v=>v.lokasi?.adm4===p.code);
        const loc=entry?.lokasi;
        if(!loc || !Number.isFinite(loc.lat)||!Number.isFinite(loc.lon)||
          loc.lat < -12 || loc.lat > 7 || loc.lon < 94 || loc.lon > 142) throw Error("Wilayah belum cocok");
        const firstLoad=!p.bmkg;
        p.bmkg=entry;p.loaded=Date.now();p.lat=loc.lat;p.lon=loc.lon;setZone(p,loc.timezone);
        if(firstLoad) locate(p);
      }
      if(source==="bmkg"){
        const rows=p.bmkg.cuaca.flat().filter(x=>x.local_datetime).map(x=>({
          ...stamp(x.local_datetime),t:x.t,rh:x.hu,desc:x.weather_desc,wind:x.ws
        })).sort((a,b)=>a.at-b.at);
        showTable(rows,source,p);
        restoreReading();
      }else{
        const archive=source==="era5";
        if(archive && (!date.value||!date.validity.valid)) {body.textContent="Pilih tanggal arsip yang tersedia.";return;}
        const host=archive?"archive-api.open-meteo.com/v1/archive":"api.open-meteo.com/v1/forecast";
        const opts=new URLSearchParams({latitude:p.lat,longitude:p.lon,timezone:p.tz,models:source,
          hourly:"temperature_2m,relative_humidity_2m,wind_speed_10m,precipitation",
          ...(archive?{start_date:date.value,end_date:date.value}:{past_days:3,forecast_days:4})});
        const data=await json("https://"+host+"?"+opts);
        if(id!==job)return;
        const h=data.hourly;
        const rows=h.time.map((t,i)=>({...stamp(t),t:h.temperature_2m[i],rh:h.relative_humidity_2m[i],
          rain:h.precipitation[i],wind:h.wind_speed_10m[i]}));
        showTable(rows,source,p);
        restoreReading();
      }
    }catch{
      if (id!==job)return;
      if(keep){
        const caption=body.querySelector("p");
        if(caption)caption.textContent="Pembaruan tertunda. Data terakhir tetap ditampilkan.";
        return;
      }
      body.textContent=p.level===4&&!p.bmkg?"Kode atau koordinat desa belum tersedia dari BMKG. Coba lagi atau pilih kabupaten.":"Prakiraan atau arsip tidak tersedia. ";
      const retry=el("button","Coba lagi");retry.onclick=refresh;body.append(retry);
    }
  }
  document.addEventListener("visibilitychange",()=>{
    if(!document.hidden && active && model.value!=="era5")refresh(true);
  });
  setInterval(()=>{if(!document.hidden && active && model.value!=="era5")refresh(true);},900000);
  $("tutup-titik").onclick=hide;
  model.onchange=refresh;date.onchange=refresh;
  input.addEventListener("focus",()=>{load().catch(()=>{});if(input.value)input.select();});
  input.addEventListener("input",search);
  input.addEventListener("keydown",async e=>{
    if(e.isComposing)return;
    if(e.key==="Escape"||e.key==="Tab")return close();
    if(!["ArrowDown","ArrowUp","Enter"].includes(e.key))return;
    e.preventDefault();
    if(!list.querySelector(".search-item"))await search();
    const items=list.querySelectorAll(".search-item");
    if(!items.length)return;
    if(e.key==="Enter")return items[Math.max(0,cursor)].click();
    if(cursor>=0)items[cursor].setAttribute("aria-selected","false");
    cursor=e.key==="ArrowDown"?(cursor+1)%items.length:cursor<=0?items.length-1:cursor-1;
    items[cursor].setAttribute("aria-selected","true");
    input.setAttribute("aria-activedescendant",items[cursor].id);
    items[cursor].scrollIntoView({block:"nearest"});
  });
  document.addEventListener("pointerdown", e=>{
    if(e.target!==input&&!list.contains(e.target))close();
  });
}
