"""Akses baca XML BMKG untuk server lokal. Tidak menerima URL dari pengguna."""
from collections import deque
from threading import Lock
from time import monotonic
from urllib.error import HTTPError
from urllib.request import Request, urlopen
import re

BASE = 'https://www.bmkg.go.id/alerts/nowcast/id'
_cache = {}
_requests = deque()
_lock = Lock()


def fetch(name):
    if not re.fullmatch(r'rss\.xml|[A-Za-z0-9_-]{1,60}_alert\.xml', name):
        return 404, b''
    now = monotonic()
    with _lock:
        for key, (until, _) in list(_cache.items()):
            if until <= now:
                del _cache[key]
        if name in _cache:
            return 200, _cache[name][1]
        while _requests and now - _requests[0] >= 60:
            _requests.popleft()
        if len(_requests) >= 55:
            return 429, b''
        _requests.append(now)
    url = BASE if name == 'rss.xml' else BASE + '/' + name
    req = Request(url, headers={
        'User-Agent': 'PetaCuacaITERA/1.0 (+https://baliga-04.github.io/website/)',
        'Accept': 'application/rss+xml, application/xml, text/xml',
    })
    try:
        with urlopen(req, timeout=14) as response:
            data = response.read(2_000_001)
            if response.status != 200 or len(data) > 2_000_000 or not data.lstrip().startswith(b'<'):
                return 502, b''
            if b'<html' in data[:1024].lower() or b'<!doctype' in data.lower():
                return 502, b''
    except HTTPError as error:
        return (429 if error.code == 429 else 502), b''
    except (OSError, ValueError):
        return 502, b''
    with _lock:
        _cache[name] = (now + 60, data)
    return 200, data
