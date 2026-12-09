"""The bots' computers' only way to the internet: a small HTTP proxy (CONNECT for https, plain GET for
http) that lets through public sites on ports 80 and 443 and nothing else.

The computers sit on a Docker network with no way out (--internal); this proxy is on that network and
on Docker's normal one. It resolves each address itself and refuses anything that isn't a public
internet address: the owner's computer (Docker's host address, 127.0.0.1), the local network, cloud
metadata addresses. So a bot can install packages and fetch from the web, but can't reach Stackee's
own server or anything else on the owner's machine or network.

Standard library only. Run: python3 proxy.py [port]
"""
from __future__ import annotations

import asyncio
import ipaddress
import socket
import sys

PORTS = {80, 443}
LIMIT = 64 * 1024  # longest request head read


def public(address: str) -> bool:
    """True for an address on the public internet (not loopback, private, link-local, reserved...)."""
    try:
        ip = ipaddress.ip_address(address)
    except ValueError:
        return False
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped:
        ip = ip.ipv4_mapped
    return ip.is_global and not ip.is_multicast


def split_target(target: str, default_port: int) -> tuple[str, int] | None:
    """'host:port' or '[v6]:port' -> (host, port)."""
    target = target.strip()
    if target.startswith("["):
        host, _, rest = target[1:].partition("]")
        port = rest[1:] if rest.startswith(":") else ""
    else:
        host, _, port = target.rpartition(":") if target.count(":") == 1 else (target, "", "")
        if not host:
            host, port = target, ""
    try:
        number = int(port) if port else default_port
    except ValueError:
        return None
    return (host.lower(), number) if host else None


async def resolve(host: str, port: int) -> str | None:
    """A public address for host, or None when it has none (or any of its addresses isn't public)."""
    try:
        infos = await asyncio.get_running_loop().getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except OSError:
        return None
    addresses = [info[4][0] for info in infos]
    # Every address must be public: a name that also points inside is refused as a whole.
    if not addresses or not all(public(a) for a in addresses):
        return None
    return addresses[0]


async def pipe(reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
    try:
        while data := await reader.read(65536):
            writer.write(data)
            await writer.drain()
    except (ConnectionError, OSError):
        pass
    finally:
        try:
            writer.close()
        except Exception:  # noqa: BLE001
            pass


async def refuse(writer: asyncio.StreamWriter, why: str) -> None:
    body = f"Stackee's sandbox proxy refused this: {why}\n".encode()
    writer.write(b"HTTP/1.1 403 Forbidden\r\nContent-Type: text/plain\r\nConnection: close\r\n"
                 + f"Content-Length: {len(body)}\r\n\r\n".encode() + body)
    try:
        await writer.drain()
    finally:
        writer.close()


async def handle(reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
    try:
        head = await asyncio.wait_for(reader.readuntil(b"\r\n\r\n"), timeout=30)
    except (asyncio.IncompleteReadError, asyncio.LimitOverrunError, asyncio.TimeoutError, ConnectionError):
        writer.close()
        return
    lines = head.decode("latin-1").split("\r\n")
    parts = lines[0].split(" ")
    if len(parts) != 3:
        await refuse(writer, "not an HTTP request")
        return
    method, target, version = parts
    if method == "CONNECT":
        where = split_target(target, 443)
    else:
        if not target.startswith("http://"):
            await refuse(writer, "only http:// addresses or CONNECT")
            return
        rest = target[len("http://"):]
        hostport, _, path = rest.partition("/")
        where = split_target(hostport, 80)
        target = "/" + path
    if not where:
        await refuse(writer, "no host")
        return
    host, port = where
    if port not in PORTS:
        await refuse(writer, f"port {port} (only 80 and 443)")
        return
    address = await resolve(host, port)
    if not address:
        await refuse(writer, f"{host} isn't a public internet address")
        return
    try:
        up_reader, up_writer = await asyncio.wait_for(asyncio.open_connection(address, port), timeout=20)
    except (OSError, asyncio.TimeoutError):
        await refuse(writer, f"couldn't reach {host}")
        return
    if method == "CONNECT":
        writer.write(b"HTTP/1.1 200 Connection established\r\n\r\n")
        await writer.drain()
    else:
        kept = [f"{method} {target} {version}"] + [
            line for line in lines[1:] if line and not line.lower().startswith(("proxy-", "connection:"))
        ]
        up_writer.write(("\r\n".join(kept) + "\r\nConnection: close\r\n\r\n").encode("latin-1"))
        await up_writer.drain()
    await asyncio.gather(pipe(reader, up_writer), pipe(up_reader, writer))


async def main(port: int) -> None:
    server = await asyncio.start_server(handle, "0.0.0.0", port, limit=LIMIT)
    async with server:
        await server.serve_forever()


if __name__ == "__main__":
    asyncio.run(main(int(sys.argv[1]) if len(sys.argv) > 1 else 3128))
