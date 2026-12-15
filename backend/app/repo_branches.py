"""The branch chip under the lead chat: the connected repository's branches (which one the team is on,
and which belong to a bot's open pull request) and its recent saves, read from GitHub with the saved
token (never sent to the browser). Switching the branch goes through source_repo's connect route (it
refuses while bots work or changes wait to be saved).
"""

import re
import threading
import time
import urllib.parse

from fastapi import APIRouter, Depends, HTTPException
from sqlmodel import Session, select

from . import github, secrets_store
from .db import Project, PullRequest, SourceRepo, get_session

router = APIRouter()

FRESH = 30  # seconds a project's answer from GitHub stays good
MAX_BRANCHES = 100
RECENT = 8
_cache: dict[str, tuple[float, dict]] = {}
_guard = threading.Lock()


def _first_line(message: str) -> str:
    line = (message or "").strip().splitlines()[0] if (message or "").strip() else ""
    return line[:160]


def _pr_number(message: str) -> int | None:
    """The pull request a commit came from: GitHub's "Merge pull request #12" or a squash's "(#12)"."""
    found = re.search(r"Merge pull request #(\d+)", message or "") or re.search(r"\(#(\d+)\)\s*$", _first_line(message))
    return int(found.group(1)) if found else None


def _is_stackee(commit: dict) -> bool:
    """Saved by Stackee itself (a push of approved work), whatever name it signed with back then."""
    author = (commit.get("commit") or {}).get("author") or {}
    return author.get("email") == github.AUTHOR[1] or author.get("name") in ("Stackee", "Gagesite")


def build(row: SourceRepo, prs: list[PullRequest], branches: list[dict], commits: list[dict]) -> dict:
    """The chip's data from GitHub's answers and this team's pull requests (no network: tested alone).

    Only this team's own git: its branch, its bots' open pull-request branches and the owner's own
    branches (not other teams' bot branches), and only the saves this team made since it started on the
    repository (its merged pull requests and its pushes), one line per pull request."""
    open_by_head = {p.head: p for p in prs if p.state == "open"}
    by_number = {p.number: p for p in prs}
    by_sha = {p.head_sha: p for p in prs if p.head_sha}
    listed = []
    for b in branches[:MAX_BRANCHES]:
        name = b.get("name") or ""
        pr = open_by_head.get(name)
        if name.startswith("stackee/") and not pr and name != row.branch:
            continue  # another team's bot (or a finished pull request): not this team's
        listed.append({"name": name, "current": name == row.branch,
                       "bot": pr.bot if pr else None, "pr_url": pr.url if pr else None})
    if not any(b["current"] for b in listed):  # the team's branch, even when GitHub's list was cut short
        listed.insert(0, {"name": row.branch, "current": True, "bot": None, "pr_url": None})
    # The team's branch first, then the bots' open pull requests, then the rest by name.
    listed.sort(key=lambda b: (not b["current"], b["bot"] is None, b["name"].lower()))
    recent, seen = [], set()
    for c in commits:
        message = (c.get("commit") or {}).get("message") or ""
        number = _pr_number(message)
        pr = by_number.get(number) if number else by_sha.get(c.get("sha"))
        if pr is None and not _is_stackee(c):
            continue  # someone's own edit on GitHub, not the team's
        if pr is not None:
            if pr.number in seen:
                continue  # the pull request's own commit, after its merge: one line is enough
            seen.add(pr.number)
        author = (c.get("commit") or {}).get("author") or {}
        recent.append({
            "sha": c.get("sha"), "short": (c.get("sha") or "")[:7],
            "message": pr.title if pr and number else _first_line(message),
            "author": "Stackee", "date": author.get("date"), "url": c.get("html_url"),
            "bot": pr.bot if pr else None,
        })
        if len(recent) >= RECENT:
            break
    return {"connected": True, "repo": row.repo, "url": row.url, "branch": row.branch,
            "branches": listed, "recent": recent, "error": None}


def _fetch(row: SourceRepo) -> tuple[list[dict], list[dict]]:
    token = secrets_store.decrypt(row.encrypted_token)
    branches = github._call("GET", f"/repos/{row.repo}/branches?per_page={MAX_BRANCHES}", token, "list the branches")
    sha = urllib.parse.quote(row.branch, safe="")
    # Only since the team started on this repository: the history before it isn't the team's.
    since = row.connected_at.strftime("%Y-%m-%dT%H:%M:%SZ")
    commits = github._call("GET", f"/repos/{row.repo}/commits?sha={sha}&since={since}&per_page=50", token,
                           "read the recent saves")
    return (branches if isinstance(branches, list) else []), (commits if isinstance(commits, list) else [])


@router.get("/api/projects/{project_id}/repo/branches")
def repo_branches(project_id: str, fresh: bool = False, session: Session = Depends(get_session)):
    if not session.get(Project, project_id):
        raise HTTPException(404, "Project not found")
    row = session.get(SourceRepo, project_id)
    if not row:
        return {"connected": False, "repo": None, "url": None, "branch": None, "branches": [], "recent": [], "error": None}
    key = f"{project_id}:{row.repo}:{row.branch}"
    with _guard:
        hit = _cache.get(key)
    if hit and not fresh and time.monotonic() - hit[0] < FRESH:
        return hit[1]
    prs = session.exec(select(PullRequest).where(PullRequest.project_id == project_id, PullRequest.source == "repo",
                                                 PullRequest.repo == row.repo)).all()
    try:
        branches, commits = _fetch(row)
    except github.GitHubError as exc:
        # Still the team's branch, so the chip shows where the team is; the menu says what went wrong.
        answer = build(row, list(prs), [], [])
        answer["error"] = str(exc)
        return answer
    answer = build(row, list(prs), branches, commits)
    with _guard:
        _cache[key] = (time.monotonic(), answer)
    return answer

