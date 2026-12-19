"""Started by a bot's run (its MCP config) in place of each service connected to it: everything passes through
except sending, which waits for the owner's OK. See app/send_gate.py."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from app import send_gate  # noqa: E402

if __name__ == "__main__":
    send_gate.serve(sys.argv[1:])
