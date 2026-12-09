"""Counting attempts per key (an address, an account) in fixed time windows. No HTTP here, so services
can use it too (e.g. wrong passwords per account). Kept in memory, per process: right for one server
process. With several workers or servers, keep the counters in a shared store (Redis, the database)."""

import threading
import time

from .errors import TooManyRequests

_windows: dict[str, tuple[int, float]] = {}
_lock = threading.Lock()
_last_sweep = 0.0


def hit(key: str, limit: int, window_seconds: int) -> None:
    """Counts one hit for `key`; raises TooManyRequests past `limit` within `window_seconds`."""
    global _last_sweep
    now = time.monotonic()
    with _lock:
        if now - _last_sweep > 60:  # forget finished windows so the dict can't grow without end
            for k in [k for k, (_, reset) in _windows.items() if reset <= now]:
                del _windows[k]
            _last_sweep = now
        count, reset = _windows.get(key, (0, now + window_seconds))
        if reset <= now:
            count, reset = 0, now + window_seconds
        count += 1
        _windows[key] = (count, reset)
    if count > limit:
        raise TooManyRequests("Too many requests. Please wait a moment and try again.", reset - now)
