"""Started by a bot's run (its MCP config) when its "Use a browser" switch is on: the bot's browser
tools. See app/bot_browser.py."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from app import bot_browser  # noqa: E402

if __name__ == "__main__":
    bot_browser.serve(sys.argv[1:])
