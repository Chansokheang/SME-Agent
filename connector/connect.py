"""Start the connector: `uv run --project connector connector/connect.py` (see `--help`)."""

import sys

from stackee_connector.cli import main

if __name__ == "__main__":
    sys.exit(main())
