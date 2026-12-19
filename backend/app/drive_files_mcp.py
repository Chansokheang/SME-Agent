"""Stackee's Drive bridge: a small MCP server (stdio) that uploads a file from the bot's own folder to the
owner's Google Drive.

Google's own Drive service can't take a file saved on this computer, so a job like "save each receipt
email's PDF to Drive" needs this step. bot_mcp starts it for a bot that has the Google Drive connector
attached and signed in, with that sign-in's token in its environment (never on the command line), and
the bot's own folder: only files there can be uploaded. Standard library only.
"""

from __future__ import annotations

import hashlib
import json
import mimetypes
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
import uuid
from pathlib import Path

VERSION = "2025-06-18"
API = "https://www.googleapis.com/drive/v3/files"
UPLOAD = "https://www.googleapis.com/upload/drive/v3/files"
FOLDER = "application/vnd.google-apps.folder"
FILE_LIMIT = 25 * 1024 * 1024
TIMEOUT = 60


def _arg(name: str) -> str:
    argv = sys.argv[1:]
    for i, a in enumerate(argv[:-1]):
        if a == name:
            return argv[i + 1]
    return ""


PREFIX = _arg("--env-prefix")
FILES = _arg("--files")  # the bot's own folder, absolute
SHOWN = _arg("--shown") or FILES  # the same folder as the bot sees it

TOOLS = [
    {
        "name": "upload_file",
        "description": ("Upload a file from your own folder (for example one saved by save_attachments) to the owner's "
                        "Google Drive, into a folder path like \"Receipts/Anthropic/2026-12\" (made if missing). A file "
                        "with the same name and content already there isn't uploaded again. Returns its Drive link."),
        "inputSchema": {
            "type": "object",
            "properties": {
                "file": {"type": "string", "description": "The file's path, as save_attachments returned it."},
                "folder": {"type": "string", "description": "The Drive folder path, folders separated by /. Empty for My Drive."},
                "name": {"type": "string", "description": "Optional: the name it gets in Drive. Default: its own name."},
            },
            "required": ["file"],
        },
    },
]


class Trouble(Exception):
    pass


def _token() -> str:
    found = os.environ.get(PREFIX + "GOOGLE_DRIVE_TOKEN", "").strip()
    if not found:
        raise Trouble("Google Drive isn't signed in: the owner signs in to it on Stackee's Connections page.")
    return found


def _call(method: str, url: str, body: bytes | None = None, content_type: str = "application/json") -> dict:
    request = urllib.request.Request(url, data=body, method=method, headers={
        "Authorization": "Bearer " + _token(), **({"Content-Type": content_type} if body is not None else {})})
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT) as r:
            return json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        if e.code == 401:
            raise Trouble("Google Drive's sign-in ran out: the owner signs in again on the Connections page.") from None
        if e.code == 403:
            raise Trouble("Google Drive refused this (no permission for that folder or file).") from None
        raise Trouble(f"Google Drive answered {e.code}.") from None
    except urllib.error.URLError as e:
        raise Trouble(f"Couldn't reach Google Drive: {e.reason}.") from None


def _quoted(text: str) -> str:
    return text.replace("\\", "\\\\").replace("'", "\\'")


def _find(name: str, parent: str, folder: bool) -> list[dict]:
    q = f"name = '{_quoted(name)}' and '{parent}' in parents and trashed = false"
    q += f" and mimeType {'=' if folder else '!='} '{FOLDER}'"
    query = urllib.parse.urlencode({"q": q, "fields": "files(id,name,md5Checksum,webViewLink)", "pageSize": "10",
                                    "spaces": "drive"})
    return _call("GET", f"{API}?{query}").get("files") or []


def folder_id(path: str) -> str:
    """The Drive folder at this path under My Drive, made (folder by folder) when missing."""
    parent = "root"
    for part in [p.strip() for p in (path or "").replace("\\", "/").split("/") if p.strip()]:
        if len(part) > 120:
            raise Trouble("A folder name is too long.")
        found = _find(part, parent, folder=True)
        if found:
            parent = found[0]["id"]
            continue
        made = _call("POST", f"{API}?fields=id", json.dumps({"name": part, "mimeType": FOLDER, "parents": [parent]}).encode())
        parent = made["id"]
    return parent


def _local(file: str) -> Path:
    """The file, only when it's inside the bot's own folder."""
    if not FILES:
        raise Trouble("Uploading isn't set up here: Stackee gives bots a folder for it.")
    root = Path(FILES).resolve()
    raw = (file or "").strip().replace("\\", "/")
    shown = SHOWN.rstrip("/") + "/"
    if raw.startswith(shown):
        raw = raw[len(shown):]
    path = (root / raw).resolve() if not Path(raw).is_absolute() else Path(raw).resolve()
    if root != path and root not in path.parents:
        raise Trouble("Only files in your own folder can be uploaded (save them there first).")
    if not path.is_file():
        raise Trouble(f"There's no file {file} in your folder.")
    if path.stat().st_size > FILE_LIMIT:
        raise Trouble("That file is larger than 25 MB.")
    return path


def upload(args: dict) -> dict:
    path = _local(str(args.get("file") or ""))
    name = str(args.get("name") or "").strip()[:200] or path.name
    data = path.read_bytes()
    parent = folder_id(str(args.get("folder") or ""))
    md5 = hashlib.md5(data).hexdigest()  # noqa: S324 - Drive's own checksum, to spot the same file
    for f in _find(name, parent, folder=False):
        if f.get("md5Checksum") == md5:
            return {"uploaded": False, "already_there": True, "name": name, "link": f.get("webViewLink", "")}
    boundary = "stackee" + uuid.uuid4().hex
    meta = json.dumps({"name": name, "parents": [parent]}).encode()
    kind = mimetypes.guess_type(name)[0] or "application/octet-stream"
    body = (f"--{boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n".encode() + meta
            + f"\r\n--{boundary}\r\nContent-Type: {kind}\r\n\r\n".encode() + data + f"\r\n--{boundary}--".encode())
    made = _call("POST", f"{UPLOAD}?uploadType=multipart&fields=id,webViewLink", body,
                 f"multipart/related; boundary={boundary}")
    return {"uploaded": True, "name": name, "folder": args.get("folder") or "My Drive", "link": made.get("webViewLink", "")}


def _answer(request: dict) -> dict | None:
    method, rid = request.get("method"), request.get("id")
    if rid is None:
        return None
    if method == "initialize":
        result = {"protocolVersion": (request.get("params") or {}).get("protocolVersion") or VERSION,
                  "capabilities": {"tools": {}}, "serverInfo": {"name": "stackee-drive-files", "version": "1.0.0"}}
    elif method == "ping":
        result = {}
    elif method == "tools/list":
        result = {"tools": TOOLS}
    elif method == "tools/call":
        params = request.get("params") or {}
        try:
            if params.get("name") != "upload_file":
                raise Trouble(f"There's no tool called {params.get('name')}.")
            text, failed = json.dumps(upload(params.get("arguments") or {}), ensure_ascii=False), False
        except Trouble as e:
            text, failed = str(e), True
        except Exception as e:  # noqa: BLE001
            text, failed = f"Something went wrong with Google Drive: {str(e)[:200]}", True
        result = {"content": [{"type": "text", "text": text}], "isError": failed}
    else:
        return {"jsonrpc": "2.0", "id": rid, "error": {"code": -32601, "message": f"Unknown method {method}"}}
    return {"jsonrpc": "2.0", "id": rid, "result": result}


def main() -> None:
    sys.stdin.reconfigure(encoding="utf-8")  # type: ignore[union-attr]
    sys.stdout.reconfigure(encoding="utf-8")  # type: ignore[union-attr]
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            request = json.loads(line)
        except ValueError:
            continue
        reply = _answer(request) if isinstance(request, dict) else None
        if reply is not None:
            sys.stdout.write(json.dumps(reply, ensure_ascii=False) + "\n")
            sys.stdout.flush()


if __name__ == "__main__":
    main()
