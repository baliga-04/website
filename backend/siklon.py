"""Snapshot advisory JTWC; NOAA hanya mirror. Tidak menebak posisi/probabilitas."""
from datetime import datetime, timedelta, timezone
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.request import Request, urlopen
import argparse
import json
import re
import time
from threading import Lock

UTC = timezone.utc
MAIN = 'https://www.metoc.navy.mil/jtwc/products/'
MIRROR = 'https://tgftp.nws.noaa.gov/data/raw/'
SOURCES = {
    'indian': ('ABIO10', MAIN+'abioweb.txt', MIRROR+'ab/abio10.pgtw..txt'),
    'pacific': ('ABPW10', MAIN+'abpwweb.txt', MIRROR+'ab/abpw10.pgtw..txt'),
}
BOUNDS = [65, -30, 165, 30]
MONTHS = 'JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC'.split()
COORD = r'(\d{1,2}(?:\.\d+)?)\s*([NS])\s*[,/]?\s*(\d{1,3}(?:\.\d+)?)\s*([EW])\b'
TC_ID = r'\b(TROPICAL (?:CYCLONE|STORM|DEPRESSION)|(?:SUPER )?TYPHOON)\s+(\d{2}[A-Z])(?:\s*\(([^)]+)\))?'
MAX_AGE = 30*3600
# Missing fields stay null. JTWC uses qualitative 24h potential, not BMKG percentages.

def stamp(d):
    return int(d.timestamp())

def full_time(dm, mon, yr):
    year = int(yr)
    if year < 100:
        year += 2000
    return datetime(year, MONTHS.index(mon)+1, int(dm[:2]), int(dm[2:4]), int(dm[4:6]), tzinfo=UTC)

def close_time(dm, ref):
    # DDHHMM without month; choose closest legitimate date around reference.
    options = []
    for delta in (-32, 0, 32):
        month = ref.replace(day=15)+timedelta(days=delta)
        try:
            options.append(month.replace(day=int(dm[:2]), hour=int(dm[2:4]), minute=int(dm[4:6]), second=0,microsecond=0))
        except ValueError:
            pass
    return min(options,key=lambda t: abs(t-ref))

def position(match):
    y, ns, x, ew = match.groups()
    y, x = float(y), float(x)
    if y > 90 or x > 180:
        raise ValueError('Koordinat JTWC di luar bumi')
    return y*(-1 if ns=='S' else 1), x*(-1 if ew=='W' else 1)

def download(url):
    req = Request(url, headers={'User-Agent':'PetaCuacaITERA/1.0 (+https://baliga-04.github.io/website/)', 'Accept':'text/plain, */*'})
    with urlopen(req, timeout=15) as response:
        data = response.read(300001)
    if not data or len(data)>300000 or b'<html' in data[:500].lower():
        raise ValueError('Respons bukan buletin teks')
    return data.decode('utf-8-sig',errors='strict').upper()

def environment(text):
    """Only explicit present-environment ranges from this advisory entry."""
    result={}
    patterns={
        'shear':(r'(?:HIGH |STRONG |LOW |WEAK |MODERATE )?VERTICAL WIND SHEAR\s*\((\d{1,3})\s*(?:-|TO)\s*(\d{1,3})\s*(?:KTS?|KNOTS?)\)',0,150),
        'sst':(r'SEA SURFACE TEMPERATURES?\s*\((\d{1,2}(?:\.\d+)?)\s*(?:-|TO)\s*(\d{1,2}(?:\.\d+)?)\s*°?C\)',0,40)}
    for key,(pattern,lo,hi) in patterns.items():
        hits=re.findall(pattern,text)
        if len(hits)==1:
            a,b=map(float,hits[0])
            if lo<=a<=b<=hi:result[key]=[a,b]
    return result

def fields(text):
    wind = re.search(r'MAXIMUM SUSTAINED (?:SURFACE )?WINDS\s+(?:ARE |WERE )?(?:ESTIMATED (?:AT |TO BE )?)?(\d{1,3})(?:\s*(?:TO|-)\s*(\d{1,3}))?\s*(?:KNOTS?|KTS?\b)',text)
    pressure = re.search(r'MINIMUM (?:SEA LEVEL|CENTRAL) PRESSURE\s+(?:IS |WAS )?(?:ESTIMATED )?(?:TO BE )?(?:NEAR |AT )?(\d{3,4})\s*(?:MB|HPA)\b',text)
    risk = re.search(r'(?:POTENTIAL FOR (?:THE )?DEVELOPMENT|POTENTIAL FOR (?:A )?SIGNIFICANT)[^.]{0,220}?\b(?:NEXT\s+)?24 HOURS\b[^.]{0,70}?\b(LOW|MEDIUM|HIGH)\b',text)
    move = re.search(r'(?:HAS |HAD )?TRACKED ([A-Z-]+WARD) AT (\d{1,3})\s*(?:KNOTS?|KTS?\b)',text)
    a = int(wind[1]) if wind else None
    b = int(wind[2] or wind[1]) if wind else None
    p = int(pressure[1]) if pressure else None
    if a is not None and not 0<=a<=b<=250: a=b=None
    if p is not None and not 800<=p<=1100: p=None
    return dict(wind_min=a,wind_max=b,pressure=p,potential=risk[1] if risk else None,
                motion=move[1] if move else None,motion_kt=int(move[2]) if move else None)

def parse_advisory(raw, code, now):
    raw=raw.upper().replace('\r','')
    if not re.search(r'(?m)^'+code+r'\s+PGTW\s+\d{6}\b',raw) or 'TROPICAL WEATHER ADVISORY' not in raw or 'NNNN' not in raw:
        raise ValueError('Header/akhir advisory tidak lengkap')
    date=re.search(r'(\d{6})Z\s*-\s*(\d{6})Z\s*([A-Z]{3})(\d{2,4})\s*//',raw)
    if not date:
        raise ValueError('Masa berlaku advisory tidak dikenali')
    until=full_time(date[2],date[3],date[4])
    issued=close_time(date[1],until)
    if issued >= until:
        issued=close_time(date[1],until-timedelta(days=2))
    # Header and validity are checked separately from fetch time.
    if not timedelta(0)<until-issued<=timedelta(hours=30) or issued>now+timedelta(minutes=10) or not issued<=now<until or (now-issued).total_seconds()>MAX_AGE:
        raise ValueError('Advisory belum berlaku atau kedaluwarsa')
    sections=list(re.finditer(r'(?m)^\s*([AB])\.\s*TROPICAL (CYCLONE|DISTURBANCE) SUMMARY\s*:',raw))
    # Each official product covers two sub-basins; no implicit empty section.
    if len(sections)!=4 or [s[2] for s in sections]!=['CYCLONE','DISTURBANCE']*2:
        raise ValueError('Bagian advisory tidak lengkap')
    records=[]; unknown=0; ended=[]
    for s in sections:
        rest=raw[s.end():]
        end=re.search(r'(?m)^\s*(?:[A-Z]\.\s+|\d+\.\s+[A-Z]|NNNN\s*$)',rest)
        rest=rest[:end.start()] if end else rest
        rest=rest.strip().strip('/').strip()
        if not rest:
            unknown+=1; continue
        if re.fullmatch(r'NONE[. ]*',rest):
            continue
        entries=re.split(r'(?m)^\s*\(\d+\)\s*',rest)
        if len(entries)==1:
            entries=[rest]
        elif entries[0].strip():
            unknown+=1
        for entry in entries:
            t=' '.join(entry.split()).strip('/')
            if not t or re.fullmatch(r'(?:NO OTHER (?:SUSPECT AREAS|TROPICAL CYCLONES|TROPICAL DISTURBANCES)|NONE)[. ]*',t):
                continue
            active=s[2]=='CYCLONE'
            ident=re.search(TC_ID,t) if active else re.search(r'\bINVEST\s+(\d{2}[A-Z])\b',t)
            sid=(ident[2] if active else ident[1]) if ident else None
            if active and re.search(r'\bFINAL WARNING\b',t):
                if sid: ended.append(sid)
                continue
            # Explicit CURRENT position, not PREVIOUSLY LOCATED or a forecast.
            current=re.search(r'\b(?:IS NOW LOCATED|IS LOCATED|HAS PERSISTED|HAS DEVELOPED|WAS LOCATED|NOW LOCATED|HAS BEEN LOCATED|IS NOW CENTERED|IS CENTERED|HAS FORMED)\s+NEAR\s+'+COORD,t)
            if current is None:
                unknown+=1
                continue
            try:
                y,x=position(current)
            except ValueError:
                unknown+=1; continue
            if not sid and active:
                unknown+=1; continue
            if not sid:
                # A named invest number is not mandatory in the outlook.
                sid=f'UNNAMED-{code}-{y:.1f}-{x:.1f}'
            data=fields(t)
            if not active:data["environment"]=environment(t)
            if active: data['potential']=None
            # Explicit position analysis timestamp for cyclone summaries.
            analysis=issued
            obs=re.search(r'\bAT\s+(?:(\d{2})([A-Z]{3})(\d{2,4})\s+(\d{4})Z|(\d{6})Z)\b',t)
            if active and obs:
                try:
                    analysis=full_time(obs[1]+obs[4],obs[2],obs[3]) if obs[1] else close_time(obs[5],issued)
                except ValueError:
                    unknown+=1; continue
                if analysis>issued+timedelta(minutes=10) or issued-analysis>timedelta(hours=30):
                    unknown+=1; continue
            ref=re.search(r'\b(WT(?:XS|PS|PN|IO)3[1-9])\s+PGTW\b',t) if active else None
            records.append(dict(id=sid,name=(ident[3] or sid).strip() if active else ('Invest '+sid if ident else 'Gangguan tropis tanpa kode'),
                                kind='cyclone' if active else 'invest',category=ident[1] if active else None,
                                lat=y,lon=x,analysis=stamp(analysis),issued=stamp(issued),expires=stamp(until),
                                reference=ref[1] if ref else None,**data))
    return dict(code=code,issued=stamp(issued),expires=stamp(until),unknown=unknown,records=records,ended=ended)

def parse_warning(raw, record, now):
    raw=raw.upper().replace('\r','')
    header=re.search(r'(?m)^WT(?:XS|PS|PN|IO)3[1-9]\s+PGTW\s+(\d{6})\b',raw)
    ident=re.search(r'SUBJ/'+TC_ID,raw)
    date=re.search(r'\b(\d{2})([A-Z]{3})(\d{2,4})\.',raw)
    if not header or not ident or ident[2]!=record['id'] or not date or 'NNNN' not in raw:
        raise ValueError('Warning tidak cocok')
    issued=full_time(date[1]+header[1][2:],date[2],date[3])
    if issued.day!=int(header[1][:2]) or issued>now+timedelta(minutes=10) or not 0<=(now-issued).total_seconds()<=12*3600:
        raise ValueError('Warning lama atau waktu salah')
    if stamp(issued)<record['analysis']:
        raise ValueError('Warning mendahului analisis advisory')
    if re.search(r'\b(?:THIS IS THE FINAL WARNING|FINAL WARNING ON THIS SYSTEM|FINAL WARNING ON THIS TROPICAL CYCLONE)\b',raw):
        return None
    pos=re.search(r'WARNING POSITION:\s*(\d{6})Z\s*---\s*(?:NEAR\s+)?'+COORD,raw)
    wind=re.search(r'PRESENT WIND DISTRIBUTION:\s*MAX SUSTAINED WINDS\s*-\s*(\d{1,3})\s*KTS?',raw)
    if not pos or not wind or not 0<=int(wind[1])<=250:
        raise ValueError('Posisi/angin warning tidak lengkap')
    analysis=close_time(pos[1],issued)
    if stamp(analysis)<record['analysis'] or not timedelta(0)<=issued-analysis<=timedelta(hours=12):
        raise ValueError('Waktu posisi warning tidak konsisten')
    y,x=position(re.search(COORD,pos[0]))
    pressure=re.search(r'MINIMUM CENTRAL PRESSURE\s+AT\s+(\d{6})Z\s+IS\s+(\d{3,4})\s*(?:MB|HPA)',raw)
    p=int(pressure[2]) if pressure and pressure[1]==pos[1] and 800<=int(pressure[2])<=1100 else None
    move=re.search(r'MOVEMENT PAST SIX HOURS\s*-\s*(\d{1,3})\s*DEGREES AT\s*(\d{1,3})\s*KTS?',raw)
    return dict(record,lat=y,lon=x,analysis=stamp(analysis),issued=stamp(issued),
                wind_min=int(wind[1]),wind_max=int(wind[1]),pressure=p,
                motion=(move[1]+'°') if move else None,motion_kt=int(move[2]) if move else None)

def warning_urls(record, now):
    sid=record['id']
    if not re.fullmatch(r'\d{2}[WSPAB]',sid): return []
    basin='wp' if sid[-1]=='W' else 'sh' if sid[-1] in 'SP' else 'io'
    year=now.year+(basin=='sh' and now.month>=7)
    result=[('JTWC',MAIN+f'{basin}{sid[:2]}{year%100:02}web.txt')]
    if record.get('reference'):
        result.append(('NOAA (mirror JTWC)',MIRROR+'wt/'+record['reference'].lower()+'.pgtw..txt'))
    return result

def basin_snapshot(name,now,fetch=download):
    code, primary, mirror = SOURCES[name]
    best=None
    errors=[]
    for url,label in ((primary,'JTWC'),(mirror,'NOAA (mirror JTWC)')):
        try:
            p=parse_advisory(fetch(url),code,now)
            p.update(transport=label,url=url)
            if best is None or (p['issued']>=best['issued'] and p['unknown']<best['unknown']):
                best=p
            if not p['unknown']:
                break
        except (OSError,ValueError,UnicodeError) as e:
            errors.append(f'{label}: {str(e)[:130]}')
    if best is None:
        return dict(basin=name,status='unavailable',error='; '.join(errors),records=[],ended=[])
    results=[]
    for record in best['records']:
        record.update(transport=best['transport'],url=best['url'],basin=name)
        if record['kind']=='cyclone':
            for label,url in warning_urls(record,now):
                try:
                    updated=parse_warning(fetch(url),record,now)
                    if updated is None:
                        best['ended'].append(record['id'])
                    record=dict(updated,transport=label,url=url) if updated else None
                    break
                except (OSError,ValueError,UnicodeError):
                    continue
        if record:
            results.append(record)
    return dict(basin=name,status='partial' if best['unknown'] else 'ok',unknown=best['unknown'],
                issued=best['issued'],expires=best['expires'],transport=best['transport'],url=best['url'],records=results,ended=best['ended'])

def collect(now=None, fetch=download):
    now=now or datetime.now(UTC)
    with ThreadPoolExecutor(max_workers=2) as pool:
        basins=list(pool.map(lambda n:basin_snapshot(n,now,fetch), SOURCES))
    records={}
    for b in basins:
        for item in b.pop('records'):
            if not BOUNDS[0]<=item['lon']<=BOUNDS[2] or not BOUNDS[1]<=item['lat']<=BOUNDS[3]:
                continue
            prev=records.get(item['id'])
            if not prev or (item['analysis'],item['kind']=='cyclone')>(prev['analysis'],prev['kind']=='cyclone'):
                records[item['id']]=item
    ended={sid for b in basins for sid in b.pop('ended')}
    for sid in ended:
        if sid in records and records[sid]['kind']=='cyclone':
            del records[sid]
    status='ok' if all(b['status']=='ok' for b in basins) else 'unavailable' if all(b['status']=='unavailable' for b in basins) else 'partial'
    return dict(version=1,checked=stamp(now),bounds=BOUNDS,status=status,basins=basins,systems=list(records.values()))

_lock=Lock()
_cache=None
def local_snapshot():
    global _cache
    with _lock:
        if _cache is None or time.monotonic()-_cache[0]>=300:
            _cache=(time.monotonic(),json.dumps(collect(),ensure_ascii=False).encode())
        return _cache[1]

if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('--output',type=Path,required=True)
    args=ap.parse_args()
    result=collect()
    args.output.parent.mkdir(parents=True,exist_ok=True)
    args.output.write_text(json.dumps(result,ensure_ascii=False,separators=(',',':'))+'\n',encoding='utf8')
    print('JTWC snapshot',result['status'],len(result['systems']),'sistem; ukuran',args.output.stat().st_size,'byte')
    for b in result['basins']:
        print(b['basin'],b['status'],b.get('transport',b.get('error','')))
