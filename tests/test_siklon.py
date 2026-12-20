"""Buletin sintetis, tidak ada akses jaringan untuk unit test."""
import unittest
from datetime import datetime, timezone
from backend.siklon import (parse_advisory, parse_warning, collect, SOURCES,
                            warning_urls, stamp, close_time)

NOW=datetime(2026,12,20,2,tzinfo=timezone.utc)
INVEST="""(1) INVEST 90S PREVIOUSLY LOCATED NEAR 16.0S 110.0E IS NOW LOCATED
 NEAR 18.0S 115.0E. MAXIMUM SUSTAINED SURFACE WINDS ARE ESTIMATED AT 20
 TO 25 KNOTS. MINIMUM SEA LEVEL PRESSURE IS ESTIMATED TO BE NEAR 1005 MB.
 THE POTENTIAL FOR THE DEVELOPMENT OF A SIGNIFICANT TROPICAL CYCLONE WITHIN
 THE NEXT 24 HOURS IS MEDIUM.
 (2) NO OTHER SUSPECT AREAS."""
ACTIVE="""(1) AT 200000Z, TROPICAL STORM 04S (TEST) WAS LOCATED NEAR 15.0S
  110.0E. SEE WTXS31 PGTW FOR DETAILS."""
def advisory(code='ABIO10', cyclone='NONE.', invest='NONE.', second='NONE.',
             start='191800', end='201800', date='DEC2026'):
    return f"""{code} PGTW {start}
SUBJ/SIGNIFICANT TROPICAL WEATHER ADVISORY/{start}Z-{end}Z{date}//
RMKS/
1. BASIN ONE:
 A. TROPICAL CYCLONE SUMMARY: {cyclone}
 B. TROPICAL DISTURBANCE SUMMARY: {invest}
 C. SUBTROPICAL SYSTEM SUMMARY: NONE.
2. BASIN TWO:
 A. TROPICAL CYCLONE SUMMARY: NONE.
 B. TROPICAL DISTURBANCE SUMMARY: {second}
 C. SUBTROPICAL SYSTEM SUMMARY: NONE.//
NNNN"""
# Synthetic warning with current position and forecast location that must not be used.
WARNING="""WTXS31 PGTW 200100
SUBJ/TROPICAL STORM 04S (TEST) WARNING NR 001//
RMKS/
1. TROPICAL STORM 04S (TEST) WARNING NR 001
 20DEC26.
 WARNING POSITION:
 200000Z --- NEAR 15.5S 111.0E
 MOVEMENT PAST SIX HOURS - 240 DEGREES AT 08 KTS
 PRESENT WIND DISTRIBUTION:
 MAX SUSTAINED WINDS - 040 KTS
 MINIMUM CENTRAL PRESSURE AT 200000Z IS 992 MB
 FORECAST POSITION:
 201200Z --- 18.0S 112.0E
NNNN"""
class Parser(unittest.TestCase):
    def test_empty(self):
        p=parse_advisory(advisory(), 'ABIO10', NOW)
        self.assertEqual((p['unknown'],p['records']),(0,[]))

    def test_invest(self):
        p=parse_advisory(advisory(invest=INVEST),'ABIO10',NOW)
        r=p['records'][0]
        self.assertEqual((r['id'],r['lat'],r['lon']),('90S',-18,115))
        self.assertEqual((r['potential'],r['wind_min'],r['wind_max'],r['pressure']),('MEDIUM',20,25,1005))
        self.assertEqual(p['unknown'],0)

    def test_expired(self):
        for t in (advisory(end='200100'),advisory(start='200300'),advisory().replace('NNNN','')):
            with self.assertRaises(ValueError): parse_advisory(t,'ABIO10',NOW)

    def test_month_rollover(self):
        t=datetime(2027,1,1,2,tzinfo=timezone.utc)
        p=parse_advisory(advisory(start='311800',end='011800',date='JAN2027'),'ABIO10',t)
        self.assertEqual(p['issued'],stamp(datetime(2026,12,31,18,tzinfo=timezone.utc)))

    def test_unparsed_is_not_empty(self):
        for s in ('', 'A mysterious system with no position.', 'INVEST 90S IS LOCATED NEAR 99S 104E.'):
            p=parse_advisory(advisory(invest=s),'ABIO10',NOW)
            self.assertEqual(p['unknown'],1)

    def test_active(self):
        p=parse_advisory(advisory(cyclone=ACTIVE,start='200000'),'ABIO10',NOW)
        r=p['records'][0]
        self.assertEqual((r['id'],r['kind'],r['reference']),('04S','cyclone','WTXS31'))
        self.assertIn('sh0427web.txt',warning_urls(r,NOW)[0][1])
        w=parse_warning(WARNING,r,NOW)
        self.assertEqual((w['lat'],w['lon'],w['wind_min'],w['pressure']),(-15.5,111,40,992))
        self.assertEqual((w['motion'],w['motion_kt']),('240°',8))
        self.assertIsNone(parse_warning(WARNING.replace('NNNN','THIS IS THE FINAL WARNING\nNNNN'),r,NOW))
        with self.assertRaises(ValueError): parse_warning(WARNING.replace('04S','05S'),r,NOW)

    def test_fallback(self):
        def fetch(url):
            if url==SOURCES['indian'][1]: return advisory(end='200100')
            if url==SOURCES['indian'][2]: return advisory(invest=INVEST)
            if url==SOURCES['pacific'][1]: return advisory('ABPW10')
            raise OSError('not expected')
        s=collect(NOW,fetch)
        self.assertEqual(s['status'],'ok')
        self.assertEqual(s['systems'][0]['transport'],'NOAA (mirror JTWC)')

    def test_partial_total_failure(self):
        def fetch(url):
            if url==SOURCES['indian'][1]: return advisory(invest=INVEST)
            raise OSError('offline')
        self.assertEqual(collect(NOW,fetch)['status'],'partial')
        def fail(url): raise OSError('offline')
        s=collect(NOW,fail)
        self.assertEqual((s['status'],s['systems']),('unavailable',[]))

    def test_domain_and_duplicate(self):
        def fetch(url):
            if url==SOURCES['indian'][1]:
                return advisory(invest=INVEST,second=INVEST.replace('115.0E','50.0E').replace('90S','91S'))
            return advisory('ABPW10',invest=INVEST)
        s=collect(NOW,fetch)
        self.assertEqual([x['id'] for x in s['systems']],['90S'])

    def test_partial_parser_fallback(self):
        def fetch(url):
            if url==SOURCES['indian'][1]: return advisory(invest='UNPARSED')
            if url==SOURCES['indian'][2]: return advisory(invest=INVEST)
            return advisory('ABPW10')
        self.assertEqual(collect(NOW,fetch)['status'],'ok')

class Environment(unittest.TestCase):
    def test_explicit_ranges(self):
        from backend.siklon import environment
        text='HIGH VERTICAL WIND SHEAR (25-30 KTS) AND WARM SEA SURFACE TEMPERATURES (28-29C)'
        self.assertEqual(environment(text),{'shear':[25,30],'sst':[28,29]})
        self.assertEqual(environment(text+' '+text),{})
        self.assertEqual(environment('WINDS 25-30 KT AND SEA SURFACE TEMPERATURES (39-42C)'),{})
