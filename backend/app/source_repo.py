"""The GitHub repository connector: a repository the owner connects for the bots that have their
"GitHub repository" switch on (bots the owner made on the team view).

The platform copies the repository into the workspace's `repo/` and does every git operation itself,
so no bot sees the token or runs git. A bot asks to save its changes by writing
`docs/bots/<bot>/push.json` ({"message", "summary"}); approving that bot's work commits and pushes
them. Separate from GitHubConnection, which is where Stackee saves a website it built.
"""

import asyncio
import json
import re
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field as PydanticField
from sqlmodel import Session, select

from . import github, secrets_store, workspace
from .db import Project, Run, SourceRepo, engine, get_session, utcnow

router = APIRouter()

REPO_DIR = "repo"
REPO_JSON = "docs/github/repo.json"  # which repository and where the copy is (never the token)


def copy_path(project_id: str) -> Path:
    return workspace.workspace_path(project_id) / REPO_DIR


def push_file(key: str) -> str:
    return f"docs/bots/{key}/push.json"


def row_for(project_id: str) -> SourceRepo | None:
    with Session(engine) as session:
        return session.get(SourceRepo, project_id)


def _write_state(project_id: str, row: SourceRepo | None) -> None:
    path = workspace.workspace_path(project_id) / REPO_JSON
    if not row:
        path.unlink(missing_ok=True)
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps({
        "repo": row.repo, "url": row.url, "branch": row.branch, "can_push": row.can_push, "folder": f"{REPO_DIR}/",
        "commit": row.last_commit, "pulled_at": row.pulled_at.isoformat() if row.pulled_at else None,
        "pushed_at": row.pushed_at.isoformat() if row.pushed_at else None,
    }, indent=2), encoding="utf-8")


def info(project_id: str) -> dict:
    """The connection and the copy, as the bot's Work tab shows it (never the token)."""
    row = row_for(project_id)
    copy = copy_path(project_id)
    cloned = (copy / ".git").is_dir()
    changed = github.changes(copy) if cloned else []
    return {
        "connected": bool(row), "repo": row.repo if row else None, "url": row.url if row else None,
        "branch": row.branch if row else None, "can_push": bool(row and row.can_push), "cloned": cloned,
        "changes": changed[:200], "change_count": len(changed),
        "pulled_at": row.pulled_at if row else None, "pushed_at": row.pushed_at if row else None,
        "last_commit": row.last_commit if row else None, "last_error": row.last_error if row else None,
    }


MAX_COMMITS = 40


def _repo_path(value) -> str | None:
    """A path the bot gave, as a repository path; None when it isn't one inside `repo/`."""
    text = str(value or "").strip().replace("\\", "/")
    while text.startswith("./"):
        text = text[2:]
    if text.startswith(f"{REPO_DIR}/"):
        text = text[len(REPO_DIR) + 1:]
    parts = text.split("/")
    if not text or text.startswith("/") or ":" in parts[0] or any(part in ("", ".", "..") for part in parts):
        return None
    return text


def push_request(project_id: str, key: str) -> dict | None:
    """The bot asked to save the copy's changes to GitHub, and there are changes to save.

    `{"message", "summary"}` saves everything as one commit. `{"commits": [{"message", "files"}],
    "summary"}` saves one commit per entry, in order: every changed file in exactly one of them.
    `problems` lists what's wrong with the request; the work can't be approved until it's empty."""
    raw = workspace.read_text(project_id, push_file(key))
    if not raw:
        return None
    try:
        asked = json.loads(raw)
    except json.JSONDecodeError:
        return None
    if not isinstance(asked, dict):
        return None
    changed = github.changed_paths(copy_path(project_id))
    if not changed:
        return None
    summary = str(asked.get("summary") or "").strip()[:3000]
    if "commits" not in asked:
        message = str(asked.get("message") or "").strip()[:300]
        if not message:
            return None
        return {"message": message, "summary": summary, "commits": [{"message": message, "files": sorted(changed)}],
                "grouped": False, "problems": []}

    given = asked.get("commits")
    problems, commits, owner = [], [], {}
    if not isinstance(given, list) or not given:
        problems.append("push.json: `commits` must be a list of {\"message\", \"files\"}.")
        given = []
    if len(given) > MAX_COMMITS:
        problems.append(f"push.json: at most {MAX_COMMITS} commits at once.")
    for n, entry in enumerate(given[:MAX_COMMITS], 1):
        entry = entry if isinstance(entry, dict) else {}
        message = str(entry.get("message") or "").strip()[:300]
        files = entry.get("files")
        if not message:
            problems.append(f"push.json: commit {n} has no message.")
        if not isinstance(files, list) or not files:
            problems.append(f"push.json: commit {n} lists no files.")
            files = []
        kept = []
        for item in files[:200]:
            path = _repo_path(item)
            if path is None:
                problems.append(f"push.json: commit {n}: {str(item)[:120]!r} isn't a file path inside repo/.")
            elif path in owner:
                problems.append(f"push.json: {path} is in commit {owner[path]} and commit {n}; a file goes in one commit.")
            elif path not in changed:
                problems.append(f"push.json: commit {n}: {path} has no changes to save.")
            else:
                owner[path] = n
                kept.append(path)
        commits.append({"message": message, "files": kept})
    left = sorted(changed - owner.keys())
    if left:
        problems.append("push.json: changed but in no commit: " + ", ".join(left[:20])
                        + (f" and {len(left) - 20} more" if len(left) > 20 else "") + ".")
    return {"message": commits[0]["message"] if commits else "", "summary": summary, "commits": commits,
            "grouped": True, "problems": problems[:30]}


def save_changes(project_id: str, key: str) -> None:
    """Approving the bot's work with a save request waiting: commit and push the copy's changes."""
    asked = push_request(project_id, key)
    if not asked:
        return
    if asked["problems"]:
        raise HTTPException(409, "The bot's save request has problems to fix first: " + " ".join(asked["problems"][:3]))
    with Session(engine) as session:
        row = session.get(SourceRepo, project_id)
        if not row:
            raise HTTPException(409, "Connect the GitHub repository again first.")
        if not row.can_push:
            raise HTTPException(409, "This token can only read the repository. Connect it again with a token "
                                     "that can save to it (Contents: Read and write).")
        token = secrets_store.decrypt(row.encrypted_token)
        copy = copy_path(project_id)

        def send() -> str:
            if asked["grouped"]:
                return github.commit_each(copy, row.branch, asked["commits"], token)[-1]
            return github.commit_push(copy, row.branch, asked["message"], token)

        try:
            try:
                commit = send()
            except github.GitHubError as exc:
                if "newer changes" not in str(exc):
                    raise
                # GitHub moved on since the copy was made: bring those commits in (the waiting changes
                # stay on top, or the copy is left as it was if they clash), then save once more.
                github.pull(copy, row.branch, token)
                row.pulled_at = utcnow()
                commit = send()
        except github.GitHubError as exc:
            row.last_error = str(exc)
            session.add(row)
            session.commit()
            raise HTTPException(409, str(exc)) from None
        row.pushed_at, row.last_commit, row.last_error = utcnow(), commit, None
        session.add(row)
        session.commit()
        session.refresh(row)
        _write_state(project_id, row)
    (workspace.workspace_path(project_id) / push_file(key)).unlink(missing_ok=True)


async def prepare(project_id: str, key: str) -> str:
    """Before the run of a bot with the GitHub switch on: fresh code (copied in, or brought up to date
    when no changes wait), and a note on the repository's state for its message."""
    row = row_for(project_id)
    if not row:
        return ("\n\n[No GitHub repository is connected yet, so `repo/` is empty. The owner connects one in your "
                "settings, under GitHub repository (the repository and a token). If your task needs the code, say "
                "so plainly and stop there.]")
    copy = copy_path(project_id)
    notes = []
    token = secrets_store.decrypt(row.encrypted_token)
    try:
        commit = row.last_commit
        if not (copy / ".git").is_dir():
            commit = await asyncio.to_thread(github.clone, copy, row.repo, row.branch, token)
            notes.append(f"Stackee copied it in (commit {commit}).")
        elif not github.changes(copy):
            commit = await asyncio.to_thread(github.pull, copy, row.branch, token)
            notes.append(f"Stackee brought the copy up to date with GitHub (commit {commit}).")
        with Session(engine) as session:
            saved = session.get(SourceRepo, project_id)
            saved.pulled_at, saved.last_commit, saved.last_error = utcnow(), commit, None
            session.add(saved)
            session.commit()
            session.refresh(saved)
            _write_state(project_id, saved)
    except github.GitHubError as exc:
        notes.append(f"Stackee couldn't update the copy from GitHub: {exc}")
    changed = github.changes(copy)
    if changed:
        listed = "\n".join(changed[:60]) + (f"\n... and {len(changed) - 60} more" if len(changed) > 60 else "")
        notes.append(f"The copy has {len(changed)} change(s) not saved to GitHub yet (git status):\n{listed}")
    elif (copy / ".git").is_dir():
        notes.append("The copy matches GitHub: no changes waiting.")
    access = "" if row.can_push else " The token can only read it: changes can't be saved back to GitHub."
    return (f"\n\n[GitHub repository: {row.repo}, branch {row.branch}, copied in `{REPO_DIR}/`.{access} "
            + " ".join(notes) + "]")


# ---------- connecting the repository ----------

class ConnectRepo(BaseModel):
    repo: str = PydanticField(min_length=1, max_length=200)
    # Empty: keep the token already saved (to switch the branch, say).
    token: str = PydanticField(default="", max_length=400)
    branch: str = PydanticField(default="", max_length=120)


def _project(session: Session, project_id: str) -> Project:
    project = session.get(Project, project_id)
    if not project:
        raise HTTPException(404, "Project not found")
    return project


def _busy(session: Session, project_id: str) -> bool:
    """A bot is working: the copy mustn't change under it."""
    return session.exec(select(Run).where(Run.project_id == project_id, Run.status == "running")).first() is not None


@router.get("/api/projects/{project_id}/repo")
def repo_info(project_id: str, session: Session = Depends(get_session)):
    _project(session, project_id)
    return info(project_id)


@router.put("/api/projects/{project_id}/repo")
async def connect_repo(project_id: str, body: ConnectRepo, session: Session = Depends(get_session)):
    """Checks the repository and the token with GitHub, keeps the token encrypted, and copies the code in."""
    _project(session, project_id)
    if _busy(session, project_id):
        raise HTTPException(409, "Wait for the bots to finish first.")
    old = session.get(SourceRepo, project_id)
    token = "".join(body.token.split()) or (secrets_store.decrypt(old.encrypted_token) if old else "")
    if not token:
        raise HTTPException(400, "Add a GitHub token that can read this repository.")
    branch = body.branch.strip()
    if branch and not re.fullmatch(r"[A-Za-z0-9._/-]{1,120}", branch):
        raise HTTPException(400, "That isn't a valid branch name.")
    try:
        found = await asyncio.to_thread(github.check_source, body.repo, token)
    except github.GitHubError as exc:
        raise HTTPException(400, str(exc)) from None
    branch = branch or found["branch"]
    copy = copy_path(project_id)
    same = bool(old) and (old.repo, old.branch) == (found["repo"], branch) and (copy / ".git").is_dir()
    if not same and github.changes(copy):
        raise HTTPException(409, "The copy has changes not saved to GitHub. Save them first (approve the work "
                                 "of the bot that made them), or they'd be lost.")
    try:
        commit = (old.last_commit or "") if same else await asyncio.to_thread(github.clone, copy, found["repo"], branch, token)
    except github.GitHubError as exc:
        raise HTTPException(400, str(exc)) from None
    row = old or SourceRepo(project_id=project_id, repo=found["repo"], url=found["url"], branch=branch,
                            encrypted_token="")
    row.repo, row.url, row.branch, row.can_push = found["repo"], found["url"], branch, found["can_push"]
    row.encrypted_token = secrets_store.encrypt(token)
    row.pulled_at, row.last_commit, row.last_error = utcnow(), commit, None
    session.add(row)
    session.commit()
    session.refresh(row)
    _write_state(project_id, row)
    return info(project_id)


@router.post("/api/projects/{project_id}/repo/pull")
async def pull_repo(project_id: str, session: Session = Depends(get_session)):
    """Brings the copy up to date with GitHub, keeping any changes that wait to be saved on top."""
    _project(session, project_id)
    row = session.get(SourceRepo, project_id)
    if not row:
        raise HTTPException(409, "Connect a GitHub repository first.")
    if _busy(session, project_id):
        raise HTTPException(409, "Wait for the bots to finish first.")
    copy = copy_path(project_id)
    token = secrets_store.decrypt(row.encrypted_token)
    try:
        commit = await asyncio.to_thread(github.pull, copy, row.branch, token) if (copy / ".git").is_dir() \
            else await asyncio.to_thread(github.clone, copy, row.repo, row.branch, token)
    except github.GitHubError as exc:
        row.last_error = str(exc)
        session.add(row)
        session.commit()
        raise HTTPException(400, str(exc)) from None
    row.pulled_at, row.last_commit, row.last_error = utcnow(), commit, None
    session.add(row)
    session.commit()
    session.refresh(row)
    _write_state(project_id, row)
    return info(project_id)


@router.delete("/api/projects/{project_id}/repo")
def disconnect_repo(project_id: str, session: Session = Depends(get_session)):
    """Forgets the repository and its token, and removes the copy (refused while changes wait)."""
    _project(session, project_id)
    if _busy(session, project_id):
        raise HTTPException(409, "Wait for the bots to finish first.")
    copy = copy_path(project_id)
    if github.changes(copy):
        raise HTTPException(409, "The copy has changes not saved to GitHub yet. Save them first, or they'd be lost.")
    row = session.get(SourceRepo, project_id)
    if row:
        session.delete(row)
        session.commit()
    github.remove_tree(copy)
    _write_state(project_id, None)
    return info(project_id)
