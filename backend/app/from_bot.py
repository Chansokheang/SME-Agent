"""A bot can't press the owner's buttons. Stackee answers on this computer's own address, and a bot that may run
commands, or the bot's own browser, could call it there: approve its own message, or write to the Chief as
the owner. So a request that changes something is turned away when the program it comes from was started by
Stackee (a run, its tools, the websites it builds), is a bot's browser, or is a Docker container on this PC.

The owner's browser isn't any of those. A request whose program can't be told is let in, as before: this
guards against a bot, not against other software the owner runs.
"""

import asyncio
import os
import sys
from pathlib import Path

from fastapi import Request
from fastapi.responses import JSONResponse

READS = {"GET", "HEAD", "OPTIONS"}
OWN_TOOLS = ("/api/owner-chrome/step",)  # Stackee's own tool server calls this one, with its own key
DOCKER = ("com.docker", "vpnkit", "wslrelay", "docker-proxy")


# ---------- who is at the other end of a connection on this computer ----------

def _windows_peer(port: int, here: int) -> int | None:
    """The process that holds this computer's side `port` of a connection to our port `here`."""
    import ctypes
    from ctypes import wintypes

    table = ctypes.windll.iphlpapi.GetExtendedTcpTable
    size = wintypes.DWORD(0)
    table(None, ctypes.byref(size), False, 2, 5, 0)  # AF_INET, TCP_TABLE_OWNER_PID_ALL
    for _ in range(3):
        size.value += 4096  # connections come and go between the two calls
        buffer = ctypes.create_string_buffer(size.value)
        if table(buffer, ctypes.byref(size), False, 2, 5, 0) == 0:
            break
    else:
        return None
    count = int.from_bytes(buffer.raw[:4], "little")
    raw = buffer.raw
    for i in range(count):
        row = raw[4 + i * 24:28 + i * 24]  # state, local address, local port, remote address, remote port, pid
        local, remote = int.from_bytes(row[8:10], "big"), int.from_bytes(row[16:18], "big")
        if local == port and remote == here:
            return int.from_bytes(row[20:24], "little") or None
    return None


def _windows_processes() -> dict[int, tuple[int, str]]:
    """Every process: its parent and its program's name."""
    import ctypes
    from ctypes import wintypes

    class Entry(ctypes.Structure):
        _fields_ = [("dwSize", wintypes.DWORD), ("cntUsage", wintypes.DWORD), ("th32ProcessID", wintypes.DWORD),
                    ("th32DefaultHeapID", ctypes.c_size_t), ("th32ModuleID", wintypes.DWORD),
                    ("cntThreads", wintypes.DWORD), ("th32ParentProcessID", wintypes.DWORD),
                    ("pcPriClassBase", wintypes.LONG), ("dwFlags", wintypes.DWORD), ("szExeFile", wintypes.WCHAR * 260)]

    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.CreateToolhelp32Snapshot.restype = wintypes.HANDLE
    kernel.CreateToolhelp32Snapshot.argtypes = [wintypes.DWORD, wintypes.DWORD]
    for call in (kernel.Process32FirstW, kernel.Process32NextW):
        call.argtypes = [wintypes.HANDLE, ctypes.POINTER(Entry)]
    kernel.CloseHandle.argtypes = [wintypes.HANDLE]
    snapshot = kernel.CreateToolhelp32Snapshot(2, 0)
    found: dict[int, tuple[int, str]] = {}
    entry = Entry()
    entry.dwSize = ctypes.sizeof(Entry)
    more = kernel.Process32FirstW(snapshot, ctypes.byref(entry))
    while more:
        found[entry.th32ProcessID] = (entry.th32ParentProcessID, entry.szExeFile)
        more = kernel.Process32NextW(snapshot, ctypes.byref(entry))
    kernel.CloseHandle(snapshot)
    return found


def _linux_peer(port: int, here: int) -> int | None:
    inode = None
    for name in ("/proc/net/tcp", "/proc/net/tcp6"):
        try:
            lines = Path(name).read_text().splitlines()[1:]
        except OSError:
            continue
        for line in lines:
            part = line.split()
            if int(part[1].rsplit(":", 1)[1], 16) == port and int(part[2].rsplit(":", 1)[1], 16) == here:
                inode = part[9]
    if not inode or inode == "0":
        return None
    for folder in Path("/proc").iterdir():
        if not folder.name.isdigit():
            continue
        try:
            if any(os.readlink(fd) == f"socket:[{inode}]" for fd in (folder / "fd").iterdir()):
                return int(folder.name)
        except OSError:
            continue  # another user's, or it just ended
    return None


def _linux_processes() -> dict[int, tuple[int, str]]:
    found = {}
    for folder in Path("/proc").iterdir():
        if folder.name.isdigit():
            try:
                name, rest = (folder / "stat").read_text().split("(", 1)[1].rsplit(")", 1)
                found[int(folder.name)] = (int(rest.split()[1]), name)
            except (OSError, ValueError, IndexError):
                continue
    return found


def _browsers() -> set[int]:
    """The bots' own browsers: they outlive the run that opened them, so its family tree doesn't show it."""
    from . import bot_browser

    found = (bot_browser._read(p) for p in bot_browser.ROOT.glob("*/*/state.json")) if bot_browser.ROOT.is_dir() else ()
    return {d["pid"] for d in found if isinstance(d, dict) and isinstance(d.get("pid"), int)}


def started_by_stackee(port: int, here: int) -> bool:
    """Whether the program at the other end (this computer's `port`, talking to our port `here`) is a bot's."""
    from . import hub_link

    if sys.platform == "win32":
        peer, processes = _windows_peer(port, here), _windows_processes()
    elif sys.platform.startswith("linux"):
        peer, processes = _linux_peer(port, here), _linux_processes()
    else:
        return False
    if not peer or peer == os.getpid():
        return False  # it can't be told, or Stackee itself
    if sys.platform == "win32" and processes.get(peer, (0, ""))[1].lower().startswith(DOCKER):
        return True  # a container reaching this PC (a bot's sandbox)
    hub = hub_link._proc.pid if hub_link._proc else None
    browsers, seen = _browsers(), set()
    while peer and peer not in seen:
        if peer == hub:
            return False  # the owner's other devices come in through this one
        if peer == os.getpid() or peer in browsers:
            return True
        seen.add(peer)
        peer = processes.get(peer, (0, ""))[0]
    return False


def _from_the_hub(request: Request) -> bool:
    """Signed by the hub for its user: the one who may say it passes a request on for someone else."""
    from . import hub_trust
    from .config import settings

    return bool(settings.hub_secret and request.headers.get(hub_trust.SIG)) and hub_trust.problem(settings.hub_secret, request) is None


REFUSED = "Only the owner can do this, in Stackee."


async def middleware(request: Request, call_next):
    client = request.client
    # Port 0: the server took the address from the request's own "X-Forwarded-For" (it's started with
    # --no-proxy-headers, so normally it doesn't). Anyone on this computer can write that: it counts for nothing.
    if request.method not in READS and client and not client.port and request.url.path not in OWN_TOOLS and not _from_the_hub(request):
        return JSONResponse({"detail": REFUSED}, status_code=403)
    if (request.method not in READS and client and client.host in ("127.0.0.1", "::1")
            and request.url.path not in OWN_TOOLS):
        try:
            here = int((request.scope.get("server") or ("", 0))[1] or 0)
            bot = await asyncio.to_thread(started_by_stackee, client.port, here)
        except Exception:  # noqa: BLE001 - the owner is never locked out by this check failing
            from . import errors

            errors.log.exception("Couldn't tell where a request came from")
            bot = False
        if bot:
            return JSONResponse({"detail": REFUSED}, status_code=403)
    return await call_next(request)
