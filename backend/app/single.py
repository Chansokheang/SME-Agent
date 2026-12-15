"""One backend per data folder. A second copy started on the same data (another terminal, a restarter
that missed the first) would answer the Chief's messages a second time and mark every running job as
cut off by a restart. So the backend takes a lock on data/backend.lock before it does anything, and a
second copy stops at once, exit code ALREADY_RUNNING (serve.py doesn't start it again).
"""

import os
import sys
from pathlib import Path

ALREADY_RUNNING = 75
_held = None  # the open lock file, kept for the life of the process (the OS lets go when it ends)


def take(data_dir: Path) -> bool:
    """True when this process now holds the lock; False when another backend has it."""
    global _held
    data_dir.mkdir(parents=True, exist_ok=True)
    handle = open(data_dir / "backend.lock", "a+")
    try:
        if os.name == "nt":
            import msvcrt

            handle.seek(0)
            msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl

            fcntl.flock(handle.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        handle.close()
        return False
    _held = handle
    return True


def take_or_exit(data_dir: Path) -> None:
    if take(data_dir):
        return
    print("Another Stackee backend is already running on this data folder. Not starting a second one.",
          file=sys.stderr, flush=True)
    os._exit(ALREADY_RUNNING)
