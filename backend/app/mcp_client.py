"""One open connection to a service's MCP server, for send_gate.py: it starts the server (or reaches it over
HTTP or SSE) the way a bot's run would, and passes requests on. Standard library only, so the bot's gate
starts fast.

`Trouble.sure` says whether the request certainly did NOT reach the service: a send that may have gone out is
never tried again on its own.
"""

import itertools
import json
import os
import queue
import re
import shutil
import subprocess
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

PROTOCOL = "2025-06-18"
START_TIMEOUT = 90  # a local server may download its package first
CALL_TIMEOUT = 300
CLIENT = {"name": "Stackee", "version": "1.0"}
VAR = re.compile(r"\$\{([A-Za-z_][A-Za-z0-9_]*)\}")


class Trouble(Exception):
    def __init__(self, text: str, sure: bool = True):
        super().__init__(text)
        self.sure = sure


def filled(value, env: dict[str, str]):
    """`value` with each ${NAME} replaced by its value."""
    if isinstance(value, dict):
        return {k: filled(v, env) for k, v in value.items()}
    if isinstance(value, list):
        return [filled(v, env) for v in value]
    return VAR.sub(lambda m: env.get(m.group(1), ""), value) if isinstance(value, str) else value


def _status_trouble(code: int, host: str) -> Trouble:
    if code in (401, 403):
        return Trouble(f"{host} turned Stackee away ({code}): sign in to it again under Connections.")
    if code == 404:
        return Trouble(f"{host} didn't know the request (404).")
    if code == 429:
        return Trouble(f"{host} asks to slow down (429): try again in a little while.")
    return Trouble(f"{host} answered with an error ({code}).", sure=400 <= code < 500)


# Sign-ins by their shape, wherever a service writes one.
TOKENS = re.compile(r"(?i:(?<=bearer ))[\w.~+/=\-]{16,}|\b(?:sk-|xox[a-z]-|gh[pousr]_|github_pat_|ya29\.)[\w.\-]{10,}|\b\d{6,}:[\w-]{30,}")


class Upstream:
    """Open it, read `server` (its initialize answer), then `request` as often as needed; close it after."""

    def __init__(self, entry: dict, env: dict[str, str], base_env: dict[str, str] | None = None, cwd: str | None = None):
        self.entry = filled(entry, env)
        # What must never show in an error: the values it was given, with or without "Bearer " in front.
        held = {v for v in env.values()} | set((self.entry.get("env") or {}).values()) | set((self.entry.get("headers") or {}).values())
        self._secrets = sorted({p for v in held for p in (v, v.removeprefix("Bearer ")) if len(p) >= 6}, key=len, reverse=True)
        self.heard = lambda _notice: None  # the service's own notices ("my tools changed", progress)
        self.base_env, self.cwd = dict(os.environ if base_env is None else base_env), cwd
        self.kind = self.entry.get("type") or ("http" if self.entry.get("url") else "stdio")
        self.host = urllib.parse.urlsplit(self.entry.get("url") or "").netloc or "The service"
        self.headers = {"User-Agent": "Stackee", **(self.entry.get("headers") or {})}
        self.server: dict = {}
        self._ids = itertools.count(1)
        self._waiting: dict[int, queue.Queue] = {}
        self._lock = threading.Lock()
        self._closed = ""  # why the connection ended, once it has
        self._process: subprocess.Popen | None = None
        self._readers: list[threading.Thread] = []
        self._stream = None
        self._endpoint: queue.Queue = queue.Queue()
        self._post_to = self.entry.get("url") or ""
        self._said: list[str] = []

    # ---------- open and close ----------

    def open(self) -> "Upstream":
        if self.kind == "stdio":
            self._start()
        elif self.kind == "sse":
            self._listen()
        self.server = self._result(self._ask("initialize", {"protocolVersion": PROTOCOL, "capabilities": {},
                                                            "clientInfo": CLIENT}, START_TIMEOUT))
        if self.kind == "http" and self.server.get("protocolVersion"):
            self.headers["MCP-Protocol-Version"] = str(self.server["protocolVersion"])
        try:
            self._send({"jsonrpc": "2.0", "method": "notifications/initialized"})
        except Trouble:
            pass  # some servers don't take notifications over HTTP
        return self

    def __enter__(self) -> "Upstream":
        return self.open()

    def __exit__(self, *_exc) -> None:
        self.close()

    def close(self) -> None:
        self._closed = self._closed or "The connection was closed."
        if self._stream is not None:
            try:
                self._stream.close()
            except Exception:  # noqa: BLE001
                pass
        process = self._process
        if process is None:
            return
        try:
            if process.poll() is not None:
                return
            if os.name == "nt":  # npx starts node under it: killing npx alone would leave node
                subprocess.run(["taskkill", "/T", "/F", "/PID", str(process.pid)], capture_output=True, timeout=10,
                               creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
            process.kill()
        except (OSError, subprocess.SubprocessError):
            pass
        finally:
            for reader in self._readers:  # they end with the process; then nothing holds its pipes
                reader.join(timeout=2)
            for pipe in (process.stdin, process.stdout, process.stderr):
                try:
                    pipe.close()  # type: ignore[union-attr]
                except (OSError, ValueError):
                    pass

    # ---------- requests ----------

    def request(self, method: str, params: dict | None = None, timeout: float = CALL_TIMEOUT) -> dict:
        """The whole JSON-RPC answer ({"result": ...} or {"error": ...})."""
        return self._ask(method, params, timeout)

    def tools(self) -> list[dict]:
        found, cursor = [], None
        for _ in range(20):
            page = self._result(self._ask("tools/list", {"cursor": cursor} if cursor else {}, START_TIMEOUT))
            found += [t for t in page.get("tools") or [] if isinstance(t, dict) and t.get("name")]
            cursor = page.get("nextCursor")
            if not cursor:
                break
        return found

    def _result(self, answer: dict) -> dict:
        if "error" in answer:
            error = answer["error"] if isinstance(answer["error"], dict) else {}
            raise Trouble(f"The service said: {self.clean(str(error.get('message') or answer['error']))[:300]}")
        return answer.get("result") if isinstance(answer.get("result"), dict) else {}

    def _ask(self, method: str, params: dict | None, timeout: float) -> dict:
        with self._lock:
            id_ = next(self._ids)
        body = {"jsonrpc": "2.0", "id": id_, "method": method, **({"params": params} if params is not None else {})}
        if self.kind == "http":
            return self._http(body, id_, timeout)
        if self._closed:
            raise Trouble(self._closed)
        box: queue.Queue = queue.Queue()
        self._waiting[id_] = box
        try:
            if self._closed:  # it ended while we got ready: nobody would answer
                raise Trouble(self._closed)
            self._send(body)
            found = box.get(timeout=timeout)
        except queue.Empty:
            raise Trouble("The service didn't answer in time." + self._last(), sure=False) from None
        finally:
            self._waiting.pop(id_, None)
        if found is None:
            raise Trouble((self._closed or "The service stopped.") + self._last(), sure=False)
        return found

    def _send(self, body: dict) -> None:
        if self.kind == "stdio":
            try:
                with self._lock:
                    self._process.stdin.write(json.dumps(body) + "\n")  # type: ignore[union-attr]
                    self._process.stdin.flush()  # type: ignore[union-attr]
            except (OSError, ValueError):
                raise Trouble("The service stopped." + self._last(), sure=False) from None
        else:
            self._post(self._post_to, body, 60).close()

    def _arrived(self, found) -> None:
        for one in found if isinstance(found, list) else [found]:
            if not isinstance(one, dict):
                continue
            if "method" in one:
                if one.get("id") is not None:  # the server asks us something: only a ping gets a yes
                    reply = {"jsonrpc": "2.0", "id": one["id"]}
                    reply.update({"result": {}} if one["method"] == "ping" else
                                 {"error": {"code": -32601, "message": "Not supported"}})
                    try:
                        self._send(reply)
                    except Trouble:
                        pass
                else:
                    self.heard(one)
                continue
            box = self._waiting.get(one.get("id"))  # type: ignore[arg-type]
            if box is not None:
                box.put(one)

    def _ended(self, why: str) -> None:
        self._closed = self._closed or why
        for box in list(self._waiting.values()):
            box.put(None)

    def hide(self, found):
        """An answer or a notice with the sign-ins this service was given taken out, and nothing else changed."""
        if isinstance(found, str):
            for secret in self._secrets:
                found = found.replace(secret, "(hidden)")
            return TOKENS.sub("(hidden)", found)
        if isinstance(found, dict):
            return {k: self.hide(v) for k, v in found.items()}
        return [self.hide(v) for v in found] if isinstance(found, list) else found

    def clean(self, text: str) -> str:
        """A service's own words, without any sign-in in them."""
        text = self.hide(text)
        text = re.sub(r"(https?://)[^\s/@]+@", r"\1", text)
        text = re.sub(r"(https?://[^\s?]+)\?\S+", r"\1", text)
        text = re.sub(r"(?i)\b(bearer|basic)\s+\S+", r"\1 (hidden)", text)
        text = re.sub(r"(?i)((?:token|secret|password|passwd|api[_-]?key|authorization)[\"']?\s*[:=]\s*)\S+", r"\1(hidden)", text)
        return re.sub(r"\b(?:sk-|xox[a-z]-|gh[pousr]_|ya29\.|eyJ)[\w.\-]{10,}|\b\d{6,}:[\w-]{30,}", "(hidden)", text)

    def _last(self) -> str:
        text = self.clean(" ".join("".join(self._said[-6:]).split()))
        return f" It said: {text[-240:]}" if text else ""

    # ---------- a program on this computer ----------

    def _start(self) -> None:
        command = str(self.entry.get("command") or "")
        found = shutil.which(command)  # npx is npx.cmd on Windows
        if not found:
            raise Trouble(f"{command or 'Its program'} isn't installed on this computer (or isn't on its PATH).")
        try:
            self._process = subprocess.Popen(
                [found, *[str(a) for a in self.entry.get("args") or []]], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                stderr=subprocess.PIPE, env={**self.base_env, **(self.entry.get("env") or {})}, cwd=self.cwd, text=True,
                encoding="utf-8", errors="replace", creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        except OSError as e:
            raise Trouble(f"It couldn't start: {e}") from None
        process = self._process

        def out() -> None:
            for line in process.stdout:  # type: ignore[union-attr]
                try:
                    self._arrived(json.loads(line))
                except ValueError:
                    continue  # its own log line
            self._ended("The service stopped.")

        def err() -> None:
            for line in process.stderr:  # type: ignore[union-attr]
                self._said = [*self._said[-20:], line]

        self._readers = [threading.Thread(target=out, daemon=True), threading.Thread(target=err, daemon=True)]
        for reader in self._readers:
            reader.start()

    # ---------- over the web ----------

    def _post(self, url: str, body: dict, timeout: float):
        request = urllib.request.Request(url, data=json.dumps(body).encode(), method="POST", headers={
            "Content-Type": "application/json", "Accept": "application/json, text/event-stream", **self.headers})
        try:
            return urllib.request.urlopen(request, timeout=timeout)
        except urllib.error.HTTPError as e:
            raise _status_trouble(e.code, self.host) from None
        except urllib.error.URLError as e:
            # A refused or unknown address never got it; a connection that timed out or broke may have.
            never = isinstance(e.reason, (ConnectionRefusedError,)) or "getaddrinfo" in str(e.reason)
            raise Trouble(f"Stackee couldn't reach {self.host}: {e.reason}", sure=never) from None
        except (TimeoutError, OSError) as e:
            raise Trouble(f"The connection to {self.host} broke: {e}", sure=False) from None

    def _http(self, body: dict, id_: int, timeout: float) -> dict:
        response = self._post(self._post_to, body, timeout)
        with response:
            if response.headers.get("Mcp-Session-Id"):
                self.headers["Mcp-Session-Id"] = response.headers["Mcp-Session-Id"]
            try:
                if "text/event-stream" in (response.headers.get("Content-Type") or ""):
                    for _kind, data in _events(response, time.time() + timeout):
                        try:
                            found = json.loads(data)
                        except ValueError:
                            continue
                        for one in found if isinstance(found, list) else [found]:
                            if isinstance(one, dict) and one.get("id") == id_ and "method" not in one:
                                return one
                            if isinstance(one, dict) and "method" in one and one.get("id") is None:
                                self.heard(one)
                else:
                    found = json.loads(response.read().decode("utf-8", "replace"))
                    for one in found if isinstance(found, list) else [found]:
                        if isinstance(one, dict) and one.get("id") == id_:
                            return one
            except ValueError:
                raise Trouble(f"{self.host} didn't answer like an MCP server.", sure=False) from None
            except (TimeoutError, OSError) as e:
                raise Trouble(f"The connection to {self.host} broke: {e}", sure=False) from None
        raise Trouble(f"{self.host} didn't answer the request.", sure=False)

    def _listen(self) -> None:
        """The older SSE kind: one open stream brings every answer, and says where to post."""
        request = urllib.request.Request(self._post_to, headers={"Accept": "text/event-stream", **self.headers})
        try:
            self._stream = urllib.request.urlopen(request, timeout=CALL_TIMEOUT)
        except urllib.error.HTTPError as e:
            raise _status_trouble(e.code, self.host) from None
        except (urllib.error.URLError, TimeoutError, OSError) as e:
            raise Trouble(f"Stackee couldn't reach {self.host}: {getattr(e, 'reason', e)}") from None

        def read() -> None:
            try:
                for kind, data in _events(self._stream, None):
                    if kind == "endpoint":
                        self._endpoint.put(data)
                        continue
                    try:
                        self._arrived(json.loads(data))
                    except ValueError:
                        continue
            except Exception:  # noqa: BLE001 - the stream closed
                pass
            self._ended(f"The connection to {self.host} ended.")

        threading.Thread(target=read, daemon=True).start()
        try:
            self._post_to = urllib.parse.urljoin(self._post_to, self._endpoint.get(timeout=30))
        except queue.Empty:
            raise Trouble(f"{self.host} didn't answer in time.") from None


def _events(response, deadline: float | None):
    """(event, data) for each event of a stream."""
    kind, data = "message", []
    while deadline is None or time.time() < deadline:
        raw = response.readline()
        if not raw:
            return
        line = raw.decode("utf-8", "replace").rstrip("\r\n")
        if line.startswith("event:"):
            kind = line[6:].strip()
        elif line.startswith("data:"):
            data.append(line[5:].lstrip())
        elif not line:
            if data:
                yield kind, "\n".join(data)
            kind, data = "message", []
