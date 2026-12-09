"""Started by a bot's run (its MCP config) when its "Use a computer" switch is on: the bot's `run` tool,
which runs its commands in the project's Linux box. See app/sandbox.py."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from app import sandbox  # noqa: E402

if __name__ == "__main__":
    sandbox.serve(sys.argv[1:])
