"""Serve the precomputed SHIFT application locally (standard library only)."""

import argparse
import contextlib
import hashlib
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
WORKSPACE_ID = hashlib.sha256(str(ROOT).encode()).hexdigest().encode()


class ShiftHandler(SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path != "/__shift_health":
            return super().do_GET()
        self.send_response(200)
        self.send_header("Content-Type", "text/plain")
        self.send_header("Content-Length", str(len(WORKSPACE_ID)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(WORKSPACE_ID)

    def end_headers(self):
        # Make the browser re-check each file on every load, so edits show on a normal
        # refresh. Unchanged files still come back as a cheap 304 Not Modified.
        if self.path != "/__shift_health":
            self.send_header("Cache-Control", "no-cache")
        super().end_headers()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8000)
    args = parser.parse_args()
    handler = partial(ShiftHandler, directory=str(ROOT / "app"))
    with ThreadingHTTPServer(("127.0.0.1", args.port), handler) as server:
        print(f"SHIFT: http://127.0.0.1:{args.port}", flush=True)
        with contextlib.suppress(KeyboardInterrupt):
            server.serve_forever()
