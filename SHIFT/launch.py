"""Start or reuse this checkout's local SHIFT server."""

import argparse
import socket
import subprocess
import sys
import time
import webbrowser
from urllib.error import URLError
from urllib.request import urlopen

from run import ROOT, WORKSPACE_ID


def is_ready(url):
    try:
        with urlopen(f"{url}/__shift_health", timeout=0.5) as response:
            return response.read(128) == WORKSPACE_ID
    except (URLError, OSError):
        return False


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--port", type=int, help="Require a specific port (default tries 8000–8004)"
    )
    parser.add_argument("--open", action="store_true", help="Open SHIFT in the default browser")
    args = parser.parse_args()
    if args.port is not None and not 1 <= args.port <= 65535:
        parser.error("--port must be in 1–65535")

    ports = [args.port] if args.port is not None else range(8000, 8005)
    candidates = [(port, f"http://127.0.0.1:{port}") for port in ports]
    existing = next((url for _, url in candidates if is_ready(url)), None)
    if existing:
        url = existing
        print(f"SHIFT is already running at {url}")
    else:
        for port, url in candidates:  # noqa: B007 (port and url are used after the loop)
            with socket.socket() as probe:
                if probe.connect_ex(("127.0.0.1", port)) != 0:
                    break
        else:
            parser.exit(
                1, "The requested local ports are in use. Try --port with an available port.\n"
            )
        log_path = ROOT / ".shift-local.log"
        with log_path.open("a", encoding="utf-8") as log:
            server = subprocess.Popen(
                [sys.executable, str(ROOT / "run.py"), "--port", str(port)],
                cwd=ROOT,
                stdin=subprocess.DEVNULL,
                stdout=log,
                stderr=subprocess.STDOUT,
                start_new_session=True,
            )
        deadline = time.monotonic() + 5
        while not is_ready(url):
            if server.poll() is not None or time.monotonic() >= deadline:
                if server.poll() is None:
                    server.terminate()
                parser.exit(1, f"SHIFT could not start at {url}. See {log_path}.\n")
            time.sleep(0.1)
        print(f"SHIFT is running at {url}")

    if args.open:
        webbrowser.open(url)


if __name__ == "__main__":
    main()
