"""The connector's commands.

    connect.py pair <hub address> <code>   connect this PC to your account (the code is on the hub's Devices
                                           page), then stay connected
    connect.py                             stay connected (after pairing once)
    connect.py folders                     the folders the web may browse
    connect.py allow <folder>              let the web browse this folder too
    connect.py forget <folder>             stop that
"""

import argparse
import asyncio
import socket
import sys
from pathlib import Path
from urllib.parse import urlsplit

import httpx

from . import link, settings as store


def _pair(hub: str, code: str, name: str) -> int:
    hub = hub.strip().rstrip("/")
    parts = urlsplit(hub)
    if parts.scheme not in ("http", "https") or not parts.netloc:
        print("Give the hub's full address, like https://stackee.example.com")
        return 2
    if parts.scheme == "http" and parts.hostname not in ("localhost", "127.0.0.1", "::1") \
            and not (parts.hostname or "").endswith(".localhost"):
        print("Use the hub's https:// address: over plain http this PC's token could be read on the way.")
        return 2
    if (parts.hostname or "").endswith(".localhost"):  # a hub on this PC: browsers know the name, Windows doesn't
        hub = parts._replace(netloc=f"127.0.0.1:{parts.port}" if parts.port else "127.0.0.1").geturl()
    try:
        answer = httpx.post(f"{hub}/hub/devices/pair", json={"code": code, "name": name}, timeout=20)
    except httpx.HTTPError:
        print(f"Couldn't reach {hub}. Check the address and your internet connection.")
        return 1
    if answer.status_code != 200:
        try:
            print(answer.json().get("detail") or f"The hub said no ({answer.status_code}).")
        except ValueError:
            print(f"The hub said no ({answer.status_code}).")
        return 1
    current = store.load()
    current.hub, current.token = hub, answer.json()["token"]
    current.instance_key = answer.json().get("instance_key", "")
    store.save(current)
    print(f"This PC is connected to your account as \"{name}\".")
    return _run()


def _run() -> int:
    current = store.load()
    if not current.hub or not current.token:
        print("Pair this PC first: open your hub's Devices page, make a code, then run\n"
              "  connect.py pair <hub address> <code>")
        return 2
    try:
        asyncio.run(link.run(current))
    except link.Removed:
        print("This PC was removed from your account. Make a new code on the Devices page and pair again.")
        current.token = ""
        store.save(current)
        store.write_state(False, "This PC was removed from your account. Connect it again with a new code.")
        return 1
    except link.Replaced:
        print("Another copy of the connector on this PC took over, so this one stopped.")
        return 0
    except KeyboardInterrupt:
        print("Stopped. Your Stackee can't be used from the hub until you start this again.")
    return 0


def _folders(action: str, folder: str | None) -> int:
    current = store.load()
    if action in ("allow", "forget"):
        target = str(Path(folder or "").expanduser().resolve())
        if action == "allow":
            if not Path(target).is_dir():
                print(f"{target} isn't a folder on this PC.")
                return 2
            if target not in current.folders:
                current.folders.append(target)
        else:
            current.folders = [f for f in current.folders if f != target]
        store.save(current)
    roots = current.roots()
    print("The web can browse these folders on this PC:" if roots else "No folders can be browsed from the web.")
    for root in roots:
        print(f"  {root}")
    if not current.folders:
        print("(Your home folder, until you allow others with: connect.py allow <folder>)")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="connect.py", description="Use the Stackee on this PC from anywhere.")
    commands = parser.add_subparsers(dest="command")
    pair = commands.add_parser("pair", help="connect this PC to your account")
    pair.add_argument("hub", help="the hub's address, like https://stackee.example.com")
    pair.add_argument("code", help="the code from the hub's Devices page")
    pair.add_argument("--name", default=socket.gethostname(), help="what to call this PC")
    commands.add_parser("run", help="stay connected (the default)")
    commands.add_parser("folders", help="the folders the web may browse")
    for verb in ("allow", "forget"):
        commands.add_parser(verb, help=f"{verb} a folder for the web's folder browser").add_argument("folder")
    args = parser.parse_args(argv)
    if args.command == "pair":
        return _pair(args.hub, args.code, args.name)
    if args.command in ("folders", "allow", "forget"):
        return _folders(args.command, getattr(args, "folder", None))
    return _run()


if __name__ == "__main__":
    sys.exit(main())
