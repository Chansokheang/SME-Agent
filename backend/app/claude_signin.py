"""Sign in to a Claude subscription from inside Stackee, with no terminal: Stackee runs Claude Code's own
`claude setup-token`, shows the claude.ai sign-in link it prints, and types back the code claude.ai shows
after signing in. The token it then prints is saved as a Claude account (encrypted, like a pasted one).

The CLI only runs in a terminal, so it gets a pseudo-terminal; that exists on Linux and macOS (a friend's
online Stackee, Docker), not on Windows, where setup keeps its "run this in PowerShell" steps.
The token is never logged, returned or kept anywhere but the encrypted account.
"""

import os
import re
import select
import signal
import threading
import time
import uuid
from dataclasses import dataclass, field

try:  # not on Windows
    import fcntl
    import pty
    import struct
    import termios
except ImportError:  # pragma: no cover - Windows
    pty = None

from . import claude_accounts

_ESCAPES = re.compile(r"\x1b\[[0-9;?<>=]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[@-Z\\-_]")
_URL = re.compile(r"https://claude\.(?:ai|com)/oauth/authorize\?[^\s\"'<>│]+")
_TOKEN = re.compile(r"sk-ant-oat[A-Za-z0-9_\-]{20,}")
_LIFETIME = 15 * 60  # claude.ai's code is short-lived; an unfinished sign-in is dropped after this


@dataclass
class SignIn:
    id: str
    pid: int
    fd: int
    url: str | None = None
    started: float = field(default_factory=time.time)
    output: str = ""
    lock: threading.Lock = field(default_factory=threading.Lock)


_signins: dict[str, SignIn] = {}
_starting = threading.Lock()  # one sign-in starts at a time


def available() -> bool:
    if pty is None:
        return False
    try:
        claude_accounts._claude()
    except RuntimeError:
        return False
    return True


def _plain(raw: bytes) -> str:
    return _ESCAPES.sub("", raw.decode("utf-8", "replace"))


def _read(signin: SignIn, until, seconds: float) -> bool:
    """Read the CLI's output for up to `seconds`, until `until(text)` is true. False when it ended first."""
    end = time.time() + seconds
    raw = b""
    while time.time() < end:
        ready, _, _ = select.select([signin.fd], [], [], 0.3)
        if ready:
            try:
                chunk = os.read(signin.fd, 65536)
            except OSError:
                chunk = b""
            if not chunk:
                signin.output += _plain(raw)
                return bool(until(signin.output))
            raw += chunk
            text = signin.output + _plain(raw)
            if until(text):
                signin.output = text
                return True
    signin.output += _plain(raw)
    return bool(until(signin.output))


def _end(signin: SignIn) -> None:
    _signins.pop(signin.id, None)
    try:
        os.kill(signin.pid, signal.SIGKILL)
    except OSError:
        pass
    try:
        os.waitpid(signin.pid, 0)
    except OSError:
        pass
    try:
        os.close(signin.fd)
    except OSError:
        pass
    signin.output = ""


def _sweep() -> None:
    for old in [s for s in _signins.values() if time.time() - s.started > _LIFETIME]:
        _end(old)


def start() -> dict:
    """Start a sign-in. Returns {id, url}: the friend opens the url, signs in, and pastes back the code."""
    if not available():
        raise RuntimeError("Signing in from here isn't available on this computer. Use the steps with the terminal instead.")
    with _starting:
        _sweep()
        for other in list(_signins.values()):  # one at a time: a new one replaces an unfinished one
            _end(other)
        return _start()


def _start() -> dict:
    env = claude_accounts._base_env()
    env.update(TERM="xterm-256color", COLUMNS="1000", LINES="50", NO_COLOR="1")
    binary = claude_accounts._claude()
    pid, fd = pty.fork()
    if pid == 0:  # the child: become `claude setup-token`
        try:
            os.execvpe(binary, [binary, "setup-token"], env)
        finally:
            os._exit(127)
    # A wide terminal, so the long sign-in link prints on one line.
    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", 50, 1000, 0, 0))
    signin = SignIn(id=uuid.uuid4().hex, pid=pid, fd=fd)
    _signins[signin.id] = signin
    if not _read(signin, lambda text: _URL.search(text) and "aste" in text[_URL.search(text).end():], 30):
        _end(signin)
        raise RuntimeError("Claude didn't show a sign-in link. Try again in a moment.")
    signin.url = _URL.search(signin.output).group(0)
    return {"id": signin.id, "url": signin.url}


def finish(signin_id: str, code: str) -> str:
    """Type the code claude.ai showed into the CLI and return the token it prints (kept only in memory)."""
    signin = _signins.get(signin_id)
    if not signin:
        raise LookupError("This sign-in ended. Start it again.")
    code = "".join(code.split())
    if not code:
        raise ValueError("Paste the code claude.ai showed you.")
    with signin.lock:
        before = len(signin.output)
        os.write(signin.fd, code.encode())
        time.sleep(0.3)
        os.write(signin.fd, b"\r")
        _read(signin, lambda text: _TOKEN.search(text[before:]) or re.search(r"(?i)error|invalid|failed", text[before:]), 60)
        found = _TOKEN.search(signin.output[before:])
        after = claude_accounts.scrub(signin.output[before:])
        _end(signin)
    if found:
        return found.group(0)
    if re.search(r"(?i)invalid|expired|error|failed", after):
        raise ValueError("Claude didn't accept that code. Start again, sign in, and paste the whole code.")
    raise ValueError("Claude didn't finish the sign-in. Start again.")


def cancel(signin_id: str) -> None:
    signin = _signins.get(signin_id)
    if signin:
        _end(signin)
