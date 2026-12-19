"""Started by a bot's run (its MCP config) when its "ERP" switch is on: the bot's tools for the project's ERPNext,
drafts only. See app/erp_bot.py."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from app import erp_bot  # noqa: E402

if __name__ == "__main__":
    erp_bot.serve(sys.argv[1:])
