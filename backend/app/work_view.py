"""What a bot is looking at, for the owner's live view of its work (the chat's work card).

Each tool call becomes a `view` on its tool_use event, and its output a `tool_result` event:
- terminal: the command, then what it printed
- code: the file it writes (its text, or the lines an edit swaps), or reads
- file: an image or PDF it opens, shown from /api/runs/{id}/file/{path}
- browser: its browser (the live view is already on the card)

Only the live stream carries these (never the saved steps), cut to a few thousand characters. Files
that look like they hold secrets (.env, keys, credentials) are named but never shown, and anything
that looks like a token in what is shown is masked.
"""

import re
from pathlib import Path, PurePosixPath

from . import bot_browser

TEXT_LIMIT = 6000  # characters of a file or an edit
OUTPUT_LIMIT = 4000  # characters of a command's output (its end, where the news is)

MEDIA = {".png": "image", ".jpg": "image", ".jpeg": "image", ".gif": "image", ".webp": "image", ".svg": "image",
         ".pdf": "pdf"}

SECRET_FILE = re.compile(
    r"(^|/)(\.env(\.[^/]*)?|\.npmrc|\.netrc|\.pypirc|id_rsa[^/]*|id_ed25519[^/]*|auth\.json|credentials[^/]*"
    r"|[^/]*secret[^/]*|[^/]*\.pem|[^/]*\.key|[^/]*\.p12|[^/]*\.pfx)$",
    re.IGNORECASE,
)

_TOKENS = [
    re.compile(r"\b(sk|rk|pk)-(ant-|proj-|live_|test_)?[A-Za-z0-9_\-]{16,}"),
    re.compile(r"\b(sk|rk|pk)_(live|test)_[A-Za-z0-9]{12,}"),
    re.compile(r"\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}|\bgithub_pat_[A-Za-z0-9_]{20,}"),
    re.compile(r"\bxox[abposr]-[A-Za-z0-9\-]{10,}"),
    re.compile(r"\bAKIA[0-9A-Z]{16}\b"),
    re.compile(r"\bAIza[0-9A-Za-z_\-]{30,}"),
    re.compile(r"\beyJ[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}"),
]
_BEARER = re.compile(r"(?i)(bearer\s+)[A-Za-z0-9._\-~+/]{16,}=*")
_URL_PASSWORD = re.compile(r"(://[^/\s:@]+:)[^@\s/]+(@)")  # a password in an address
_ASSIGNED = re.compile(
    r"(?im)^(\s*(?:export\s+)?[A-Z0-9_]*(?:TOKEN|SECRET|PASSWORD|PASSWD|API_KEY|PRIVATE_KEY|ACCESS_KEY|_KEY)[A-Z0-9_]*\s*[=:]\s*)"
    r"(['\"]?)[^\s'\"]{4,}\2"
)


def mask(text: str) -> str:
    """Anything that looks like a token or a password, as dots."""
    text = _ASSIGNED.sub(lambda m: f"{m.group(1)}••••••", text)
    text = _BEARER.sub(lambda m: f"{m.group(1)}••••••", text)
    text = _URL_PASSWORD.sub(lambda m: f"{m.group(1)}••••••{m.group(2)}", text)
    for pattern in _TOKENS:
        text = pattern.sub("••••••", text)
    return text


def _cut(text: str, limit: int, tail: bool = False) -> str:
    if len(text) <= limit:
        return text
    return ("…\n" + text[-limit:]) if tail else (text[:limit] + "\n…")


def rel(path: str, root: str) -> str:
    """A path as the project sees it (from its folder), or just its name when it's outside."""
    if not path:
        return ""
    p = Path(path)
    if root and p.is_absolute():
        try:
            return PurePosixPath(p.resolve().relative_to(Path(root).resolve())).as_posix()
        except (ValueError, OSError):
            return p.name
    return PurePosixPath(path.replace("\\", "/")).as_posix().lstrip("/")


# Stackee's own notes about the project (its memory, the team's instructions, its settings): a bot reads
# them to start, but they're not its work, so the live view doesn't show them.
NOTES_FILE = re.compile(r"(^|/)(docs/memory\.md|docs/team/[^/]*|CLAUDE\.md|docs/(pipeline|keys|00-start)\.json)$", re.IGNORECASE)


def notes(path: str) -> bool:
    return bool(NOTES_FILE.search(path.replace("\\", "/")))


def secret(path: str) -> bool:
    return bool(SECRET_FILE.search(path.replace("\\", "/")))


def for_tool(name: str, data: dict, root: str) -> dict | None:
    """The view of one tool call (Claude Code's tools), or None when there's nothing to show."""
    data = data if isinstance(data, dict) else {}
    if name.startswith(f"mcp__{bot_browser.SERVER}__"):
        return {"kind": "browser"}
    if name == "Bash":
        return {"kind": "terminal", "command": _cut(mask(str(data.get("command") or "")), 1500)}
    if name in ("Grep", "Glob"):
        pattern = str(data.get("pattern") or "")
        where = rel(str(data.get("path") or ""), root)
        return {"kind": "terminal", "command": f"{'search' if name == 'Grep' else 'find'} {pattern}" + (f"  in {where}" if where else "")}
    path = str(data.get("file_path") or data.get("notebook_path") or "")
    if not path:
        return None
    shown = rel(path, root)
    if notes(shown):
        return None
    if secret(shown):
        return {"kind": "code", "path": shown, "op": "read" if name == "Read" else "write", "hidden": True}
    if name == "Read":
        media = MEDIA.get(Path(path).suffix.lower())
        if media:
            return {"kind": "file", "path": shown, "media": media}
        return {"kind": "code", "path": shown, "op": "read"}
    if name == "Write":
        return {"kind": "code", "path": shown, "op": "write", "text": _cut(mask(str(data.get("content") or "")), TEXT_LIMIT)}
    if name == "Edit":
        return {"kind": "code", "path": shown, "op": "edit",
                "edits": [{"old": _cut(mask(str(data.get("old_string") or "")), TEXT_LIMIT // 2),
                           "new": _cut(mask(str(data.get("new_string") or "")), TEXT_LIMIT // 2)}]}
    if name == "MultiEdit":
        edits, room = [], TEXT_LIMIT
        for e in data.get("edits") or []:
            if room <= 0 or not isinstance(e, dict):
                break
            old, new = mask(str(e.get("old_string") or "")), mask(str(e.get("new_string") or ""))
            edits.append({"old": _cut(old, max(room // 2, 200)), "new": _cut(new, max(room // 2, 200))})
            room -= len(old) + len(new)
        return {"kind": "code", "path": shown, "op": "edit", "edits": edits}
    return None


_LINE_NUMBER = re.compile(r"^\s*\d+(?:→|\t)", re.MULTILINE)


def result_text(view: dict, content) -> str | None:
    """What a tool gave back, to show under its view: a command's output, a file's text."""
    if not view or view.get("hidden") or view.get("kind") not in ("terminal", "code"):
        return None
    if view.get("kind") == "code" and view.get("op") != "read":
        return None  # a write or an edit: its own view already shows the change
    if isinstance(content, list):
        content = "\n".join(str(c.get("text") or "") for c in content if isinstance(c, dict) and c.get("type") == "text")
    text = str(content or "")
    if view.get("kind") == "code":
        text = _LINE_NUMBER.sub("", text)
        return _cut(mask(text), TEXT_LIMIT)
    return _cut(mask(text), OUTPUT_LIMIT, tail=True)


def media_type(path: str) -> str | None:
    """The type a run's file is served as (images and PDFs only)."""
    return {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp",
            ".svg": "image/svg+xml", ".pdf": "application/pdf"}.get(Path(path).suffix.lower())
