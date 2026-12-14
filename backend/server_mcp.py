"""Started by a bot's run (its MCP config) when its "Use my server" switch is on: the bot's `server_run` tool,
which asks the owner before each command on their server. See app/server_bot.py."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from app import server_bot  # noqa: E402

if __name__ == "__main__":
    server_bot.serve(sys.argv[1:])
