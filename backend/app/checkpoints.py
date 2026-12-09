"""A before-copy of the website and the API (site/, service/) for the owner's OK on a code bot's work.

Changes to the repository copy (repo/) wait as a pull request. The website's and the API's folders have
no such step: a bot writes there directly. So before a bot that changes code starts, Stackee records
how those folders look, in a hidden git store of its own (data/checkpoints/<project>/git; the project
folder gets no .git). The bot's "Needs your OK" card then shows what it changed, and the owner can undo
it all. Approving drops the before-copy.

- One before-copy per project, taken by the first bot that starts with none waiting, and kept through
  "Ask for changes" rounds, so the card shows all the unapproved work.
- Installed packages, build output and secret files (.env and the like) are never copied, never shown
  and never undone.
"""
from __future__ import annotations

import json
import shutil
import threading
from datetime import datetime, timezone
from pathlib import Path

from . import github, workspace
from .config import settings

ROOT = settings.data_dir / "checkpoints"
FOLDERS = ("site", "service")
# Never copied: packages, build output, caches, and files with keys or passwords (sandbox.SECRET's kind).
EXCLUDE = """node_modules/
.next/
.venv/
venv/
__pycache__/
dist/
build/
out/
.turbo/
.cache/
coverage/
*.tsbuildinfo
.env
.env.*
!.env.example
!.env.sample
*.pem
*.key
*.p12
*.pfx
.npmrc
.pypirc
.netrc
id_rsa*
id_ed25519*
credentials.json
*.log
*.db
*.sqlite
*.sqlite3
"""
_lock = threading.Lock()


def _store(project_id: str) -> Path:
    return ROOT / project_id


def _git(project_id: str, *args: str):
    here = workspace.workspace_path(project_id)
    store = _store(project_id) / "git"
    # Exact bytes in and out: no line-ending changes, no file-mode noise.
    return github._git(here, f"--git-dir={store}", f"--work-tree={here}", "-c", "core.autocrlf=false",
                       "-c", "core.filemode=false", "-c", "core.quotepath=false", *args)


def _folders(project_id: str) -> list[str]:
    here = workspace.workspace_path(project_id)
    return [f for f in FOLDERS if (here / f).is_dir()]


def waiting(project_id: str) -> dict | None:
    """The before-copy waiting for the owner's OK: {commit, bot, at}. None: none."""
    try:
        return json.loads((_store(project_id) / "waiting.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def undone(project_id: str, bot: str | None = None) -> dict | None:
    """The owner's last undo, until the next before-copy: {bot, at, files}. Only that bot's, when one is given."""
    try:
        found = json.loads((_store(project_id) / "undone.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return found if not bot or found.get("bot") == bot else None


def take(project_id: str, bot: str) -> None:
    """Records site/ and service/ before a code bot starts, unless a before-copy already waits."""
    with _lock:
        if waiting(project_id) or not _folders(project_id):
            return
        store = _store(project_id)
        if not (store / "git" / "HEAD").exists():
            store.mkdir(parents=True, exist_ok=True)
            done = github._git(store, "init", "--quiet", "--bare", "git")
            if done.returncode != 0:
                return
        (store / "git" / "info").mkdir(parents=True, exist_ok=True)
        (store / "git" / "info" / "exclude").write_text(EXCLUDE, encoding="utf-8")
        _git(project_id, "add", "--all", "--", *_folders(project_id))
        done = _git(project_id, "-c", "user.name=Stackee", "-c", "user.email=stackee@localhost",
                    "commit", "--quiet", "--allow-empty", "--no-verify", "-m", f"Before {bot}")
        sha = _git(project_id, "rev-parse", "HEAD").stdout.strip()
        if done.returncode != 0 or not sha:
            return
        (store / "waiting.json").write_text(json.dumps({
            "commit": sha, "bot": bot, "at": datetime.now(timezone.utc).isoformat()}), encoding="utf-8")
        (store / "undone.json").unlink(missing_ok=True)


def changes(project_id: str, bot: str | None = None) -> list[dict]:
    """What changed in site/ and service/ since the before-copy, as GitHub lists a pull request's files
    (names with their folder: "site/src/app/page.tsx"). Only for that bot's before-copy, when one is given."""
    found = waiting(project_id)
    if not found or (bot and found.get("bot") != bot):
        return []
    with _lock:
        _git(project_id, "add", "--all", "--", *_folders(project_id))
        diff = _git(project_id, "diff", "--cached", found["commit"], "-M", "--no-color", "--no-ext-diff").stdout
    return github.diff_files(diff)


def undo(project_id: str) -> int:
    """Puts site/ and service/ back as they were before the bot started; returns how many files changed back."""
    found = waiting(project_id)
    if not found:
        return 0
    here = workspace.workspace_path(project_id)
    with _lock:
        _git(project_id, "add", "--all", "--", *_folders(project_id))
        listed = _git(project_id, "diff", "--cached", "--name-status", "--no-renames", found["commit"]).stdout
        rows = [line.split("\t", 1) for line in listed.splitlines() if "\t" in line]
        for status, path in rows:
            if status.startswith("A"):  # new since: removed (the before-copy has no such file)
                target = (here / path).resolve()
                if target.is_relative_to(here.resolve()) and target.is_file():
                    target.unlink()
        _git(project_id, "reset", "--quiet", found["commit"], "--", *_folders(project_id))
        _git(project_id, "checkout-index", "--all", "--force")
        (_store(project_id) / "waiting.json").unlink(missing_ok=True)
        (_store(project_id) / "undone.json").write_text(json.dumps({
            "bot": found.get("bot"), "at": datetime.now(timezone.utc).isoformat(), "files": len(rows)}),
            encoding="utf-8")
    return len(rows)


def drop(project_id: str) -> None:
    """The owner approved: the work stays, and the next code bot starts a new before-copy."""
    (_store(project_id) / "waiting.json").unlink(missing_ok=True)
    (_store(project_id) / "undone.json").unlink(missing_ok=True)


def forget(project_id: str) -> None:
    """The project is gone: its before-copies too."""
    shutil.rmtree(_store(project_id), ignore_errors=True)
