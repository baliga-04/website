#!/usr/bin/env python3
"""Server lokal anti-cache untuk template praktikum.

Jalankan dari akar repo:
    python3 dev_server.py          # port bawaan 8090
    python3 dev_server.py 8080     # port lain
    python3 dev_server.py 8090 --pages  # data multimodel dari publikasi Pages

Lalu buka http://127.0.0.1:8090
"""
import http.server, os, re, sys
from pathlib import Path
from backend.nowcast import fetch
from backend.siklon import local_snapshot

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "frontend")
PAGES = "https://baliga-04.github.io/website"


class H(http.server.SimpleHTTPRequestHandler):
    pages = False

    def __init__(self, *a, **k):
        super().__init__(*a, directory=ROOT, **k)

    def do_GET(self):
        if self.pages:
            if self.path == '/website':
                self.send_response(302)
                self.send_header('Location', '/website/')
                self.end_headers()
                return
            if self.path.startswith('/website/'):
                self.path = self.path[len('/website'):]
            path = self.path.partition('?')[0]
            if path in ('/', '/index.html'):
                # Samakan pilihan decoder dengan backend.multimodel tanpa mengubah berkas sumber.
                html = Path(ROOT, 'index.html').read_text(encoding='utf-8')
                marker = '<meta charset="utf-8" />'
                data = html.replace(marker, marker+'<script>globalThis.multiWeather=true</script>', 1).encode()
                self.send_response(200)
                self.send_header('Content-Type', 'text/html; charset=utf-8')
                self.send_header('Content-Length', str(len(data)))
                self.end_headers()
                self.wfile.write(data)
                return
            if re.fullmatch(r'/(rolling-data|global-data)/(?:[a-z0-9_-]+/)*(?:index\.json|[a-z0-9_-]+\.bin)',path):
                self.send_response(302)
                self.send_header('Location', PAGES + path)
                self.end_headers()
                return
        if self.path.split('?')[0] == '/siklon-now.json':
            data = local_snapshot()
            self.send_response(200)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.send_header('X-Content-Type-Options', 'nosniff')
            self.send_header('Content-Length', str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return
        prefix = '/bmkg-nowcast/'
        if not self.path.startswith(prefix):
            return super().do_GET()
        code, data = fetch(self.path[len(prefix):])
        self.send_response(code)
        self.send_header('Content-Type', 'application/xml; charset=utf-8')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Content-Security-Policy', "default-src 'none'")
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, fmt, *a):
        pass


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument("port", type=int, nargs="?", default=8090)
    parser.add_argument("--pages",action="store_true",help="Gunakan snapshot multimodel publik")
    args = parser.parse_args()
    H.pages = args.pages
    PORT = args.port
    http.server.ThreadingHTTPServer.request_queue_size = 128
    # Browser bisa membuka koneksi cadangan sebelum mengirim permintaan.
    # Layani koneksi lain tanpa menunggu koneksi yang masih kosong.
    with http.server.ThreadingHTTPServer(("127.0.0.1", PORT), H) as s:
        print(f"Buka http://127.0.0.1:{PORT}", flush=True)
        try:
            s.serve_forever()
        except KeyboardInterrupt:
            pass
