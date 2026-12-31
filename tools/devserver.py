#!/usr/bin/env python3
"""Local development server for web/: loopback only, no caching (so edited modules always reload),
correct MIME type for .wasm. Usage: python3 tools/devserver.py [port]"""
import functools
import http.server
import sys
from pathlib import Path


class NoCache(http.server.SimpleHTTPRequestHandler):
    # HTTP/1.1 keep-alive: the browser reuses a few connections instead of opening one per file,
    # which avoids stalls in the WSL2 localhost relay when many small files load at once.
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        pass

    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, ".wasm": "application/wasm", ".js": "text/javascript", ".json": "application/json"}

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8137
    root = Path(__file__).resolve().parent.parent / "web"
    handler = functools.partial(NoCache, directory=str(root))
    with http.server.ThreadingHTTPServer(("127.0.0.1", port), handler) as httpd:
        print(f"BLOODSPORT dev server: http://localhost:{port}/  (serving {root}, loopback only)", flush=True)
        httpd.serve_forever()


if __name__ == "__main__":
    main()
