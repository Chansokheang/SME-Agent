"""A connector's tools: connects to its MCP server the way a bot's run would, and asks what it offers.

For the Connections page: whether the service answers (and who it says it is), and the tools a bot can
call there, each with what it does and what it takes. Three kinds of server:

- Remote over HTTP (streamable): initialize, then tools/list, as JSON-RPC POSTs. Answers come back as
  JSON or as a short event stream.
- Remote over SSE (the older kind): a GET stream says where to POST; the answers come on the stream.
- Local (a command on this computer): started for the check, spoken to over stdin and stdout, then
  stopped. Only when the owner asks (it may download its package first).

Tokens travel as a run sends them (bot_mcp.apply): the first key as `Authorization: Bearer`, any others
as headers of their own name, a sign-in's token as the Bearer. They're never shown or logged here.
"""

import datetime
import json
import os
import queue
import shutil
import subprocess
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

from fastapi import APIRouter, HTTPException
from sqlmodel import Session

from . import connectors, errors, service_signin
from .db import Connector, engine

router = APIRouter()

PROTOCOL = "2025-03-26"
REMOTE_TIMEOUT = 20  # seconds per request
LOCAL_TIMEOUT = 90  # a local server may download its package first
MAX_PAGES = 10
CACHE_SECONDS = 600
_cache: dict[str, tuple[float, dict]] = {}


class Trouble(Exception):
    """Why the service couldn't be reached or listed, in plain words."""


def _message(method: str, id_: int | None = None, params: dict | None = None) -> dict:
    out = {"jsonrpc": "2.0", "method": method}
    if id_ is not None:
        out["id"] = id_
    if params is not None:
        out["params"] = params
    return out


INIT = {"protocolVersion": PROTOCOL, "capabilities": {}, "clientInfo": {"name": "Stackee", "version": "1.0"}}


def _answer_or_fail(found: dict) -> dict:
    if "error" in found:
        error = found["error"] if isinstance(found["error"], dict) else {}
        raise Trouble(f"The service said: {str(error.get('message') or error)[:200]}")
    result = found.get("result")
    return result if isinstance(result, dict) else {}


# ---------- remote: streamable HTTP ----------

def _read_events(response, want_id: int, deadline: float) -> dict | None:
    """The JSON-RPC answer with this id from an event stream (None if the stream ends without it)."""
    data: list[str] = []
    while time.time() < deadline:
        line = response.readline()
        if not line:
            break
        line = line.decode("utf-8", "replace").rstrip("\r\n")
        if line.startswith("data:"):
            data.append(line[5:].lstrip())
        elif not line and data:
            try:
                found = json.loads("\n".join(data))
            except ValueError:
                found = None
            data = []
            if isinstance(found, dict) and found.get("id") == want_id:
                return found
    return None


def _http_status_trouble(code: int, host: str) -> Trouble:
    if code in (401, 403):
        return Trouble(f"{host} turned Stackee away ({code}): check its token, or sign in again.")
    if code == 404:
        return Trouble(f"{host} has no MCP server at this address (404): check the address.")
    return Trouble(f"{host} answered with an error ({code}).")


def _post(url: str, headers: dict, body: dict, want_id: int | None) -> tuple[dict | None, dict]:
    sent = {"Content-Type": "application/json", "Accept": "application/json, text/event-stream",
            "User-Agent": "Stackee", **headers}
    request = urllib.request.Request(url, data=json.dumps(body).encode(), headers=sent, method="POST")
    host = urllib.parse.urlsplit(url).netloc
    try:
        response = urllib.request.urlopen(request, timeout=REMOTE_TIMEOUT)
    except urllib.error.HTTPError as e:
        raise _http_status_trouble(e.code, host) from None
    except (urllib.error.URLError, TimeoutError, OSError) as e:
        raise Trouble(f"Stackee couldn't reach {host}: {getattr(e, 'reason', e)}") from None
    with response:
        got = {k.lower(): v for k, v in response.headers.items()}
        if want_id is None:
            return None, got
        if "text/event-stream" in got.get("content-type", ""):
            found = _read_events(response, want_id, time.time() + REMOTE_TIMEOUT)
        else:
            raw = response.read().decode("utf-8", "replace")
            try:
                found = json.loads(raw) if raw.strip() else None
            except ValueError:
                raise Trouble(f"{host} didn't answer like an MCP server: check the address.") from None
            if isinstance(found, list):  # a batch: ours is in it
                found = next((m for m in found if isinstance(m, dict) and m.get("id") == want_id), None)
        if not isinstance(found, dict):
            raise Trouble(f"{host} didn't answer the request.")
        return found, got


def _http(url: str, headers: dict) -> tuple[dict, list[dict]]:
    found, got = _post(url, headers, _message("initialize", 1, INIT), 1)
    server = _answer_or_fail(found)
    session = got.get("mcp-session-id")
    if session:
        headers = {**headers, "Mcp-Session-Id": session}
    protocol = server.get("protocolVersion")
    if protocol:
        headers = {**headers, "MCP-Protocol-Version": str(protocol)}
    try:
        _post(url, headers, _message("notifications/initialized"), None)
    except Trouble:
        pass  # some servers don't take notifications on POST; tools/list still works
    tools, cursor, next_id = [], None, 2
    for _ in range(MAX_PAGES):
        found, _got = _post(url, headers, _message("tools/list", next_id, {"cursor": cursor} if cursor else {}), next_id)
        page = _answer_or_fail(found)
        tools += [t for t in page.get("tools") or [] if isinstance(t, dict)]
        cursor, next_id = page.get("nextCursor"), next_id + 1
        if not cursor:
            break
    return server, tools


# ---------- remote: the older SSE kind ----------

def _sse(url: str, headers: dict) -> tuple[dict, list[dict]]:
    host = urllib.parse.urlsplit(url).netloc
    request = urllib.request.Request(url, headers={"Accept": "text/event-stream", "User-Agent": "Stackee", **headers})
    try:
        stream = urllib.request.urlopen(request, timeout=REMOTE_TIMEOUT)
    except urllib.error.HTTPError as e:
        raise _http_status_trouble(e.code, host) from None
    except (urllib.error.URLError, TimeoutError, OSError) as e:
        raise Trouble(f"Stackee couldn't reach {host}: {getattr(e, 'reason', e)}") from None
    events: queue.Queue = queue.Queue()

    def read() -> None:
        kind, data = "message", []
        try:
            for raw in stream:
                line = raw.decode("utf-8", "replace").rstrip("\r\n")
                if line.startswith("event:"):
                    kind = line[6:].strip()
                elif line.startswith("data:"):
                    data.append(line[5:].lstrip())
                elif not line and data:
                    events.put((kind, "\n".join(data)))
                    kind, data = "message", []
        except Exception:  # noqa: BLE001 - the stream closed: the waits below time out
            pass

    threading.Thread(target=read, daemon=True).start()

    def wait(kind: str, want_id: int | None = None) -> str | dict:
        deadline = time.time() + REMOTE_TIMEOUT
        while time.time() < deadline:
            try:
                got_kind, data = events.get(timeout=max(0.1, deadline - time.time()))
            except queue.Empty:
                break
            if kind == "endpoint" and got_kind == "endpoint":
                return data
            if kind == "message":
                try:
                    found = json.loads(data)
                except ValueError:
                    continue
                if isinstance(found, dict) and found.get("id") == want_id:
                    return found
        raise Trouble(f"{host} didn't answer in time.")

    try:
        endpoint = urllib.parse.urljoin(url, str(wait("endpoint")))

        def send(body: dict) -> None:
            post = urllib.request.Request(endpoint, data=json.dumps(body).encode(), method="POST",
                                          headers={"Content-Type": "application/json", "User-Agent": "Stackee", **headers})
            try:
                urllib.request.urlopen(post, timeout=REMOTE_TIMEOUT).close()
            except urllib.error.HTTPError as e:
                raise _http_status_trouble(e.code, host) from None
            except (urllib.error.URLError, TimeoutError, OSError) as e:
                raise Trouble(f"Stackee couldn't reach {host}: {getattr(e, 'reason', e)}") from None

        send(_message("initialize", 1, INIT))
        server = _answer_or_fail(wait("message", 1))  # type: ignore[arg-type]
        send(_message("notifications/initialized"))
        tools, cursor, next_id = [], None, 2
        for _ in range(MAX_PAGES):
            send(_message("tools/list", next_id, {"cursor": cursor} if cursor else {}))
            page = _answer_or_fail(wait("message", next_id))  # type: ignore[arg-type]
            tools += [t for t in page.get("tools") or [] if isinstance(t, dict)]
            cursor, next_id = page.get("nextCursor"), next_id + 1
            if not cursor:
                break
        return server, tools
    finally:
        try:
            stream.close()
        except Exception:  # noqa: BLE001
            pass


# ---------- local: a command on this computer ----------

# Stackee's own services list their tools without touching the account, so the check also calls one
# tool that only reads (it signs in to the mailbox, asks Telegram who the bot is): a wrong password or
# token shows here, not first in a bot's run.
PROBES = {"stackee-email": "list_folders", "stackee-telegram": "bot_info"}


def _local(command: str, env_values: dict, probe: str = "") -> tuple[dict, list[dict]]:
    from .bot_mcp import _split

    parts = _split(command)
    if not parts:
        raise Trouble("It has no command to start.")
    found = shutil.which(parts[0])  # npx is npx.cmd on Windows
    if not found:
        raise Trouble(f"{parts[0]} isn't installed on this computer (or isn't on its PATH).")
    env = {**os.environ, **env_values}
    try:
        process = subprocess.Popen([found, *parts[1:]], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                   stderr=subprocess.PIPE, env=env, text=True, encoding="utf-8", errors="replace",
                                   creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    except OSError as e:
        raise Trouble(f"It couldn't start: {e}") from None
    lines: queue.Queue = queue.Queue()
    said: list[str] = []
    threading.Thread(target=lambda: [lines.put(line) for line in process.stdout], daemon=True).start()  # type: ignore[union-attr]
    threading.Thread(target=lambda: [said.append(line) for line in process.stderr], daemon=True).start()  # type: ignore[union-attr]
    deadline = time.time() + LOCAL_TIMEOUT

    def send(body: dict) -> None:
        try:
            process.stdin.write(json.dumps(body) + "\n")  # type: ignore[union-attr]
            process.stdin.flush()  # type: ignore[union-attr]
        except OSError:
            raise Trouble("It stopped right after starting." + _last(said)) from None

    def wait(want_id: int) -> dict:
        while time.time() < deadline:
            try:
                line = lines.get(timeout=0.5)
            except queue.Empty:
                if process.poll() is not None:
                    raise Trouble("It stopped right after starting." + _last(said)) from None
                continue
            try:
                found = json.loads(line)
            except ValueError:
                continue  # a server's own log line on stdout
            if isinstance(found, dict) and found.get("id") == want_id:
                return found
        raise Trouble("It didn't answer within a minute and a half." + _last(said))

    try:
        send(_message("initialize", 1, INIT))
        server = _answer_or_fail(wait(1))
        send(_message("notifications/initialized"))
        tools, cursor, next_id = [], None, 2
        for _ in range(MAX_PAGES):
            send(_message("tools/list", next_id, {"cursor": cursor} if cursor else {}))
            page = _answer_or_fail(wait(next_id))
            tools += [t for t in page.get("tools") or [] if isinstance(t, dict)]
            cursor, next_id = page.get("nextCursor"), next_id + 1
            if not cursor:
                break
        if probe and any(t.get("name") == probe for t in tools):
            send(_message("tools/call", next_id, {"name": probe, "arguments": {}}))
            answer = _answer_or_fail(wait(next_id))
            if answer.get("isError"):
                said = " ".join(str(p.get("text") or "") for p in answer.get("content") or [] if isinstance(p, dict))
                raise Trouble(said.strip()[:400] or "It started, but couldn't reach the account.")
        return server, tools
    finally:
        _stop(process)


def _stop(process: subprocess.Popen) -> None:
    """Stop it and what it started (npx starts node under it: killing npx alone would leave node)."""
    if process.poll() is not None:
        return
    try:
        if os.name == "nt":
            subprocess.run(["taskkill", "/T", "/F", "/PID", str(process.pid)], capture_output=True, timeout=10,
                           creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        process.kill()
    except (OSError, subprocess.SubprocessError):
        pass


def _last(said: list[str]) -> str:
    text = " ".join("".join(said[-6:]).split())
    return f" It said: {text[-240:]}" if text else ""


# ---------- what the page sees ----------

def _tool(t: dict) -> dict:
    schema = t.get("inputSchema") if isinstance(t.get("inputSchema"), dict) else {}
    props = schema.get("properties") if isinstance(schema.get("properties"), dict) else {}
    required = set(schema.get("required") or [])
    notes = t.get("annotations") if isinstance(t.get("annotations"), dict) else {}
    return {
        "name": str(t.get("name") or "")[:120],
        "title": str(t.get("title") or notes.get("title") or "")[:120],
        "description": str(t.get("description") or "").strip()[:1200],
        "params": [{"name": str(k)[:80], "type": str((v or {}).get("type") or "") if isinstance(v, dict) else "",
                    "description": str((v or {}).get("description") or "")[:300] if isinstance(v, dict) else "",
                    "required": k in required} for k, v in list(props.items())[:40]],
        "read_only": notes.get("readOnlyHint") is True,
        "destructive": notes.get("destructiveHint") is True,
    }


# Built-in services' key names, as the owner knows them.
FRIENDLY = {"EMAIL_ADDRESS": "the email address", "EMAIL_PASSWORD": "the app password",
            "TELEGRAM_BOT_TOKEN": "the bot's token"}


def _kakao_still_allowed(token: str) -> None:
    """Asks Kakao who the sign-in is for (read only): a sign-in the owner took back in Kakao shows here."""
    from . import kakao_app

    try:
        kakao_app._get("/v2/user/me", token)
    except urllib.error.HTTPError as e:
        if e.code == 401:
            raise Trouble("Kakao turned the sign-in away: sign in to KakaoTalk again.") from None
        raise Trouble(f"Kakao answered with an error ({e.code}).") from None
    except (urllib.error.URLError, TimeoutError, OSError):
        raise Trouble("Stackee couldn't reach Kakao. Check this computer's internet connection.") from None
    except ValueError:  # an odd answer, but not a refusal
        pass


def last_check(c: Connector) -> dict | None:
    """The last check of this connector, unless it changed since (its tokens, address or sign-in)."""
    cached = _cache.get(c.id)
    if not cached:
        return None
    changed = c.updated_at
    if changed is not None:
        changed = changed if changed.tzinfo else changed.replace(tzinfo=datetime.timezone.utc)
        if cached[0] < changed.timestamp():
            return None
    return cached[1]


def look(connector_id: str, fresh: bool = False) -> dict:
    """Connect to the connector's server and list its tools (from the last 10 minutes unless fresh)."""
    with Session(engine) as session:
        c = session.get(Connector, connector_id)
        if not c:
            raise HTTPException(404, "That connector was removed")
        session.expunge(c)
    cached = _cache.get(connector_id)
    if cached and not fresh and time.time() - cached[0] < CACHE_SECONDS and last_check(c) is not None:
        return cached[1]  # not when its token, address or sign-in changed since
    started = time.time()
    names, held = connectors.keys_of(c), connectors.values_of(c)
    lacking = [k for k in names if not held.get(k)]
    out: dict = {"ok": False, "tools": [], "server": None, "error": None, "checked_at": started}
    try:
        if lacking:
            raise Trouble(f"Add {', '.join(FRIENDLY.get(k, k) for k in lacking)} above first. (A team's own keys only "
                          "count during that team's runs.)")
        if c.transport == "stdio":
            from .bot_mcp import _split_words

            first = (_split_words(c.command) or [""])[0]
            env = {k: held[k] for k in names}
            if service_signin.can_sign_in(c):  # KakaoTalk: its sign-in, as a run gets it
                signed = service_signin.token(c)
                if not signed:
                    raise Trouble("Sign in first: bots can't use it until you do.")
                env["KAKAO_ACCESS_TOKEN"] = signed
                _kakao_still_allowed(signed)
            server, tools = _local(c.command, env, PROBES.get(first, ""))
        else:
            headers: dict[str, str] = {}
            for i, k in enumerate(names):
                headers["Authorization" if i == 0 else k] = f"Bearer {held[k]}" if i == 0 else held[k]
            if service_signin.needs_token(c):
                raise Trouble("Add a token above first: bots can't use it until you do.")
            if service_signin.can_sign_in(c):
                signed = service_signin.token(c)
                if not signed:
                    raise Trouble("Sign in first: bots can't use it until you do.")
                headers["Authorization"] = f"Bearer {signed}"
            server, tools = (_sse if c.transport == "sse" else _http)(c.url, headers)
        info = server.get("serverInfo") if isinstance(server.get("serverInfo"), dict) else {}
        out.update(ok=True, server={"name": str(info.get("name") or "")[:120], "version": str(info.get("version") or "")[:40],
                                    "protocol": str(server.get("protocolVersion") or "")[:20],
                                    "instructions": str(server.get("instructions") or "").strip()[:1500]},
                   tools=sorted((_tool(t) for t in tools if t.get("name")), key=lambda t: t["name"]))
    except Trouble as e:
        out["error"] = str(e)
    except Exception as e:  # noqa: BLE001 - shown plainly; the details go to the log
        errors.log.exception("Listing the tools of connector %s failed", connector_id)
        out["error"] = f"Something went wrong talking to it: {type(e).__name__}."
    out["took_ms"] = int((time.time() - started) * 1000)
    _cache[connector_id] = (started, out)  # as of its start: a change made while it ran makes it stale
    if out["ok"]:  # kept for the Chief, which plans automations from what each service can do
        from . import chief_automations

        chief_automations.remember_tools(connector_id, [t["name"] for t in out["tools"]])
    return out


@router.get("/api/services/{connector_id}/tools")
def connector_tools(connector_id: str, fresh: bool = False):
    return look(connector_id, fresh)
