"""Talking to an ERPNext (Frappe) site over its REST API, with an API key and secret.

Standard library only, so the bots' MCP process (erp_bot.py) and Stackee itself share it. Errors come back as
ErpError with a plain message taken from ERPNext's own answer (its _server_messages or exception), never with
the key or secret in it.
"""

from __future__ import annotations

import html
import json
import re
import urllib.error
import urllib.parse
import urllib.request

TIMEOUT = 60


class ErpError(Exception):
    """ERPNext said no, or couldn't be reached. `status` is the HTTP status (0: not reached)."""

    def __init__(self, message: str, status: int = 0, kind: str = "") -> None:
        super().__init__(message)
        self.status = status
        self.kind = kind  # ERPNext's exc_type, e.g. LinkValidationError, PermissionError, DuplicateEntryError


_TAGS = re.compile(r"<[^>]+>")


def _plain(text: str) -> str:
    return re.sub(r"\s+", " ", html.unescape(_TAGS.sub(" ", str(text)))).strip()


def _redact(text: str, secrets: tuple[str, ...]) -> str:
    """Every key, secret or password replaced, longest first (so one that starts with another leaves nothing)."""
    for secret in sorted((s for s in secrets if s and len(s) >= 4), key=len, reverse=True):
        text = text.replace(secret, "***")
    return text


def explain(status: int, body: bytes, secrets: tuple[str, ...] = ()) -> ErpError:
    """ERPNext's error answer as one ErpError with a readable message."""
    try:
        data = json.loads(body or b"{}")
    except ValueError:
        data = {}
    if not isinstance(data, dict):
        data = {}
    kind = str(data.get("exc_type") or "")
    if secrets:  # before anything is cut short, so no piece of a secret survives
        data = json.loads(_redact(json.dumps(data), secrets + tuple(json.dumps(s)[1:-1] for s in secrets)))
    said: list[str] = []
    raw = data.get("_server_messages")
    if raw:
        try:
            for item in json.loads(raw):
                try:
                    item = json.loads(item)
                except (TypeError, ValueError):
                    pass
                said.append(_plain(item.get("message") if isinstance(item, dict) else item))
        except (TypeError, ValueError):
            pass
    if not said and data.get("message") and isinstance(data["message"], str):
        said.append(_plain(data["message"]))
    if not said and data.get("exception"):
        said.append(_plain(str(data["exception"]).split(":", 1)[-1]))
    message = " ".join(s for s in said if s)[:600]
    if not message:
        message = {401: "ERPNext didn't accept the API key.", 403: "ERPNext's user isn't allowed to do that.",
                   404: "ERPNext has no such record or page.", 417: "ERPNext refused it."}.get(
            status, f"ERPNext answered with an error ({status}).")
    return ErpError(message, status, kind)


def _scrub(error: ErpError, *secrets: str) -> ErpError:
    """The same error with any key, secret or password in its text replaced (an echoing proxy, a debug page)."""
    return ErpError(_redact(str(error), secrets), error.status, error.kind)


class Client:
    """One ERPNext site, as one user (its API key and secret)."""

    def __init__(self, url: str, key: str = "", secret: str = "", timeout: int = TIMEOUT) -> None:
        self.url = url.rstrip("/")
        self.key, self.secret, self.timeout = key, secret, timeout

    @classmethod
    def from_pair(cls, url: str, pair: str, timeout: int = TIMEOUT) -> "Client":
        key, _, secret = (pair or "").partition(":")
        return cls(url, key, secret, timeout)

    def _request(self, method: str, path: str, query: dict | None = None, body: dict | None = None,
                 form: dict | None = None) -> dict:
        url = self.url + path
        if query:
            url += "?" + urllib.parse.urlencode({k: v if isinstance(v, str) else json.dumps(v)
                                                 for k, v in query.items() if v is not None})
        headers = {"Accept": "application/json"}
        if self.key:
            headers["Authorization"] = f"token {self.key}:{self.secret}"
        data = None
        if body is not None:
            data = json.dumps(body).encode("utf-8")
            headers["Content-Type"] = "application/json"
        elif form is not None:
            data = urllib.parse.urlencode({k: v if isinstance(v, str) else json.dumps(v)
                                           for k, v in form.items()}).encode("utf-8")
            headers["Content-Type"] = "application/x-www-form-urlencoded"
        request = urllib.request.Request(url, data=data, method=method, headers=headers)
        try:
            with urllib.request.urlopen(request, timeout=self.timeout) as response:
                raw = response.read()
        except urllib.error.HTTPError as e:
            raise _scrub(explain(e.code, e.read(), (self.key, self.secret)), self.key, self.secret) from None
        except (urllib.error.URLError, OSError) as e:
            reason = getattr(e, "reason", e)
            raise ErpError(f"Couldn't reach ERPNext at {self.url} ({type(reason).__name__}).") from None
        try:
            return json.loads(raw or b"{}")
        except ValueError:
            raise ErpError("ERPNext answered with something that isn't JSON.") from None

    # ---- records ----
    def find(self, doctype: str, filters=None, fields: list[str] | None = None, limit: int = 20,
             order_by: str = "", start: int = 0) -> list[dict]:
        query = {"fields": fields or ["name"], "limit_page_length": str(max(1, min(int(limit), 500))),
                 "limit_start": str(max(0, int(start)))}
        if filters:
            query["filters"] = filters
        if order_by:
            query["order_by"] = order_by
        return self._request("GET", f"/api/resource/{urllib.parse.quote(doctype)}", query).get("data") or []

    def get(self, doctype: str, name: str) -> dict:
        path = f"/api/resource/{urllib.parse.quote(doctype)}/{urllib.parse.quote(name, safe='')}"
        return self._request("GET", path).get("data") or {}

    def insert(self, doctype: str, doc: dict) -> dict:
        return self._request("POST", f"/api/resource/{urllib.parse.quote(doctype)}", body=doc).get("data") or {}

    def update(self, doctype: str, name: str, values: dict) -> dict:
        path = f"/api/resource/{urllib.parse.quote(doctype)}/{urllib.parse.quote(name, safe='')}"
        return self._request("PUT", path, body=values).get("data") or {}

    def submit(self, doctype: str, name: str, doc: dict | None = None) -> dict:
        """Makes a draft final (docstatus 1). Only Stackee calls this, after the owner approved. Given `doc` (the
        copy Stackee checked), ERPNext submits exactly that version: one saved since fails on its "modified"
        timestamp (TimestampMismatchError) instead of being submitted."""
        doc = doc if doc is not None else self.get(doctype, name)
        return self._request("POST", "/api/method/frappe.client.submit", form={"doc": doc}).get("message") or {}

    def count(self, doctype: str, filters=None) -> int:
        query = {"doctype": doctype}
        if filters:
            query["filters"] = filters
        return int(self._request("GET", "/api/method/frappe.client.get_count", query).get("message") or 0)

    # ---- methods and reports ----
    def method(self, name: str, **args) -> object:
        return self._request("POST", f"/api/method/{name}", form=args).get("message")

    def report(self, name: str, filters: dict) -> dict:
        """A query or script report: {"columns": [...], "result": [...]}."""
        found = self.method("frappe.desk.query_report.run", report_name=name, filters=filters, ignore_prepared_report=1)
        return found if isinstance(found, dict) else {}

    def ping(self) -> bool:
        try:
            return self._request("GET", "/api/method/ping").get("message") == "pong"
        except ErpError:
            return False

    def whoami(self) -> str:
        return str(self._request("GET", "/api/method/frappe.auth.get_logged_user").get("message") or "")


class Session:
    """Signed in with a user's password (a session cookie): only to set up a new site Stackee made, before it
    has any API key."""

    def __init__(self, url: str, user: str, password: str, timeout: int = 300) -> None:
        import http.cookiejar

        self.url = url.rstrip("/")
        self.timeout = timeout
        self._open = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar())).open
        self._password = password
        self.call("/api/method/login", {"usr": user, "pwd": password})

    def call(self, path: str, form: dict | None = None) -> object:
        data = None if form is None else urllib.parse.urlencode(
            {k: v if isinstance(v, str) else json.dumps(v) for k, v in form.items()}).encode("utf-8")
        request = urllib.request.Request(self.url + path, data=data, headers={"Accept": "application/json"})
        try:
            with self._open(request, timeout=self.timeout) as response:
                return json.loads(response.read() or b"{}").get("message")
        except urllib.error.HTTPError as e:
            raise _scrub(explain(e.code, e.read(), (self._password,)), self._password) from None
        except (urllib.error.URLError, OSError) as e:
            raise ErpError(f"Couldn't reach ERPNext at {self.url} ({type(getattr(e, 'reason', e)).__name__}).") from None
