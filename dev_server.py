#!/usr/bin/env python3
"""Server lokal anti-cache untuk template praktikum.

Jalankan dari akar repo:
    python3 dev_server.py          # port bawaan 8090
    python3 dev_server.py 8080     # port lain

Lalu buka http://127.0.0.1:8090
"""
import http.server, os, sys

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8090
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "frontend")


class H(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=ROOT, **k)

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
