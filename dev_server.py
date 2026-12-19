#!/usr/bin/env python3
"""Server lokal anti-cache untuk template praktikum.

Jalankan dari akar repo:
    python3 dev_server.py          # port bawaan 8090
    python3 dev_server.py 8080     # port lain

Lalu buka http://127.0.0.1:8090
"""
import http.server, os, sys
from backend.nowcast import fetch
from backend.siklon import local_snapshot

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8090
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "frontend")


class H(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=ROOT, **k)

    def do_GET(self):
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
    # Browser bisa membuka koneksi cadangan sebelum mengirim permintaan.
    # Layani koneksi lain tanpa menunggu koneksi yang masih kosong.
    with http.server.ThreadingHTTPServer(("127.0.0.1", PORT), H) as s:
        print(f"Buka http://127.0.0.1:{PORT}", flush=True)
        try:
            s.serve_forever()
        except KeyboardInterrupt:
            pass
