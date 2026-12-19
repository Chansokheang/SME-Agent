"""Runs Stackee's backend and starts it again if it stops unexpectedly.

    uv run --project backend python backend/app/serve.py --port 8001      (from the repository root)

A clean stop (Ctrl+C, or uvicorn exiting normally) ends it. After 5 unexpected stops within a
minute it gives up instead of restarting forever, so a real fault is noticed.
"""

import argparse
import subprocess
import sys
import time
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1]
GIVE_UP_AFTER = 5  # unexpected stops within a minute


def main() -> int:
    parser = argparse.ArgumentParser(description="Run Stackee's backend and restart it if it crashes.")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", default="8001")
    args = parser.parse_args()
    command = [sys.executable, "-m", "uvicorn", "app.main:app", "--no-proxy-headers", "--app-dir", str(BACKEND),
               "--host", args.host, "--port", str(args.port)]
    stops: list[float] = []
    while True:
        try:
            code = subprocess.call(command)
        except KeyboardInterrupt:
            return 0
        if code == 0:
            return 0
        if code == 75:  # app/single.py: another backend already runs on this data folder
            print("Another Stackee backend is already running. Not starting a second one.", file=sys.stderr, flush=True)
            return 0
        now = time.monotonic()
        stops = [t for t in stops if now - t < 60] + [now]
        if len(stops) >= GIVE_UP_AFTER:
            print(f"Stackee's backend stopped {GIVE_UP_AFTER} times within a minute (exit {code}). "
                  "Not starting it again: check data/logs/gagesite.log.", file=sys.stderr, flush=True)
            return code
        print(f"Stackee's backend stopped unexpectedly (exit {code}). Starting it again in 2 seconds.",
              file=sys.stderr, flush=True)
        try:
            time.sleep(2)
        except KeyboardInterrupt:
            return 0


if __name__ == "__main__":
    sys.exit(main())
