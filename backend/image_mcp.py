"""Starts Stackee's image tool for a bot's run (an MCP server over stdio). See app/image_tool.py."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from app import image_tool  # noqa: E402

if __name__ == "__main__":
    image_tool.serve(sys.argv[1:])
