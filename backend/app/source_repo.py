"""The GitHub repository connector: a repository the owner connects for the bots that have their
"GitHub repository" switch on (bots the owner made on the team view).

The platform copies the repository into the workspace's `repo/` and does every git operation itself,
so no bot sees the token or runs git. A bot asks to save its changes by writing
`docs/bots/<bot>/push.json` ({"message", "summary"}); approving that bot's work saves them the way the
owner chose for the repository (SAVE_MODES): a pull request from a new branch (the default), a push
straight to the branch, or never (clone only). Separate from GitHubConnection, which is where Stackee
saves a website it built.
"""

import asyncio
import json
import re
import threading
from datetime import datetime
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field as PydanticField
from sqlmodel import Session, select

from . import errors, github, pull_requests, secrets_store, workspace
from .db import Project, Run, SourceRepo, engine, get_session, utcnow

router = APIRouter()

REPO_DIR = "repo"
REPO_JSON = "docs/github/repo.json"  # which repository and where the copy is (never the token)


def copy_path(project_id: str) -> Path:
    """The shared copy: the base every bot's own copy is made from. Bots don't change it."""
    return workspace.workspace_path(project_id) / REPO_DIR


# Each bot with the GitHub switch works in its own copy, a git worktree of repo/ at repo-work/<bot>/: bots
# on the same team can change the code at the same time, and approving one saves only that bot's changes.
WORK_DIR = "repo-work"
_making: dict[str, threading.Lock] = {}


def work_rel(key: str) -> str:
    return f"{WORK_DIR}/{key}"


def work_path(project_id: str, key: str) -> Path:
    return workspace.workspace_path(project_id) / WORK_DIR / key


def _old_owner(project_id: str) -> str | None:
    """Changes left in repo/ from before each bot had its own copy: the bot they belong to (the newest
    GitHub bot task still open)."""
    from . import custom_bots
    from .db import LeadTask

    with Session(engine) as session:
        project = session.get(Project, project_id)
        if not project:
            return None
        tasks = session.exec(select(LeadTask).where(LeadTask.project_id == project_id,
                                                    LeadTask.status.in_(("waiting", "doing")))
                             .order_by(LeadTask.id.desc())).all()
    return next((t.bot for t in tasks if custom_bots.tools(project, t.bot).get("github")), None)


def work_copy(project_id: str, key: str, make: bool = False) -> Path:
    """The bot's own copy. Made from repo/ when `make` (before its run), or when repo/ holds changes from
    before copies were per bot and they're this bot's (moved into its copy, so approving still saves them).
    Otherwise it may not exist yet: no copy, no changes."""
    work = work_path(project_id, key)
    main = copy_path(project_id)
    if github.is_copy(work) or not (main / ".git").is_dir():
        return work
    with _making.setdefault(project_id, threading.Lock()):
        if github.is_copy(work):
            return work
        adopt = bool(github.changes(main)) and _old_owner(project_id) == key
        if make or adopt:
            try:
                github.add_worktree(main, work)
                if adopt:
                    github.move_changes(main, work)
            except github.GitHubError:
                if make:
                    raise  # before a run: the bot's note says why
                errors.log.exception("Making %s's own copy of the repository failed", key)
    return work


def _copies(project_id: str) -> list[Path]:
    """The shared copy and every bot's own."""
    work = workspace.workspace_path(project_id) / WORK_DIR
    return [copy_path(project_id), *(sorted(p for p in work.iterdir() if github.is_copy(p)) if work.is_dir() else [])]


def waiting_anywhere(project_id: str) -> bool:
    """Changes not saved to GitHub in any copy (the shared one, or a bot's)."""
    return any(github.changes(p) for p in _copies(project_id))


def _drop_work(project_id: str) -> None:
    """The bots' own copies go with the shared copy they were made from (it's being replaced)."""
    github.remove_tree(workspace.workspace_path(project_id) / WORK_DIR)


# How approved changes go back to GitHub.
SAVE_MODES = ("pr", "push", "clone")


def save_mode(row: SourceRepo | None) -> str:
    """Approved work always goes back as a pull request the owner merges in the team chat (the old
    "push" and "clone" choices are gone: one skipped the review, the other never saved anything)."""
    return "pr"


def _pr_branch(message: str) -> str:
    """A new branch for a pull request: stackee/<the change, in a few words>-<when>."""
    slug = re.sub(r"[^a-z0-9]+", "-", message.lower()).strip("-")[:40].rstrip("-") or "changes"
    return f"stackee/{slug}-{datetime.now():%m%d-%H%M%S}"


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
        "save_mode": save_mode(row),
        "commit": row.last_commit, "pulled_at": row.pulled_at.isoformat() if row.pulled_at else None,
        "pushed_at": row.pushed_at.isoformat() if row.pushed_at else None,
    }, indent=2), encoding="utf-8")


def info(project_id: str, key: str | None = None) -> dict:
    """The connection and the copy (the bot's own, given its key), as the bot's Work tab shows it (never
    the token)."""
    row = row_for(project_id)
    cloned = (copy_path(project_id) / ".git").is_dir()
    copy = work_copy(project_id, key) if key and cloned else copy_path(project_id)
    changed = github.changes(copy) if cloned else []
    return {
        "connected": bool(row), "repo": row.repo if row else None, "url": row.url if row else None,
        "branch": row.branch if row else None, "can_push": bool(row and row.can_push), "cloned": cloned,
        "changes": changed[:200], "change_count": len(changed),
        "pulled_at": row.pulled_at if row else None, "pushed_at": row.pushed_at if row else None,
        "last_commit": row.last_commit if row else None, "last_error": row.last_error if row else None,
        "save_mode": save_mode(row), "last_pr_url": row.last_pr_url if row else None,
    }


MAX_COMMITS = 40


def _repo_path(value) -> str | None:
    """A path the bot gave, as a repository path; None when it isn't one inside its copy."""
    text = str(value or "").strip().replace("\\", "/")
    while text.startswith("./"):
        text = text[2:]
    if text.startswith(f"{WORK_DIR}/") and text.count("/") >= 2:
        text = text.split("/", 2)[2]  # repo-work/<bot>/src/app.py
    elif text.startswith(f"{REPO_DIR}/"):
        text = text[len(REPO_DIR) + 1:]
    parts = text.split("/")
    if not text or text.startswith("/") or ":" in parts[0] or any(part in ("", ".", "..") for part in parts):
        return None
    return text


def push_request(project_id: str, key: str) -> dict | None:
    """The bot asked to save the copy's changes to GitHub, and there are changes to save (never on a
    repository set to clone only: its changes don't go back).

    `{"message", "summary"}` saves everything as one commit. `{"commits": [{"message", "files"}],
    "summary"}` saves one commit per entry, in order: every changed file in exactly one of them.
    `problems` lists what's wrong with the request; the work can't be approved until it's empty."""
    if save_mode(row_for(project_id)) == "clone":
        return None
    raw = workspace.read_text(project_id, push_file(key))
    if not raw:
        return None
    try:
        asked = json.loads(raw)
    except json.JSONDecodeError:
        return None
    if not isinstance(asked, dict):
        return None
    changed = github.changed_paths(work_copy(project_id, key))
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
                problems.append(f"push.json: commit {n}: {str(item)[:120]!r} isn't a file path inside your copy.")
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


def _implied_request(project_id: str, key: str) -> dict | None:
    """A bot that changes code left changes but no save request (no GitHub bot on the team to write one):
    approving its work saves them anyway, titled after its task and described by its report, so the owner
    never has to add a bot just to save."""
    from . import custom_bots

    with Session(engine) as session:
        project = session.get(Project, project_id)
        if not project or save_mode(session.get(SourceRepo, project_id)) == "clone":
            return None
        if not custom_bots.tools(project, key).get("code"):
            return None
        from .db import LeadTask

        task = session.exec(select(LeadTask).where(LeadTask.project_id == project_id, LeadTask.bot == key)
                            .order_by(LeadTask.id.desc())).first()
    changed = github.changed_paths(work_copy(project_id, key))
    if not changed:
        return None
    name = (custom_bots.look(project, key) or {}).get("name") or key
    title = re.sub(r"\s+", " ", (task.title if task else "") or f"Changes from {name}").strip()[:120]
    report = (workspace.read_text(project_id, custom_bots.report_file(key)) or "").strip()
    summary = (report[:2500] if report else f"{name}'s changes, approved by the owner in Stackee.")
    return {"message": title, "summary": summary, "commits": [{"message": title, "files": sorted(changed)}],
            "grouped": False, "problems": []}


def save_changes(project_id: str, key: str) -> None:
    """Approving the bot's work with a save request waiting: save the copy's changes the owner's way.
    "pr": commit them on a new branch, push it and open a pull request into the branch, then put the copy
    back on the branch (the next fix starts from GitHub's code). "push": commit and push to the branch."""
    asked = push_request(project_id, key) or _implied_request(project_id, key)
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
        copy = work_copy(project_id, key)  # only this bot's changes
        mode = save_mode(row)
        title = asked.get("message") or (asked["commits"][0]["message"] if asked.get("commits") else "Changes from Stackee")
        # The owner asked for changes on an open pull request: the fix goes to that pull request's branch.
        fixing = pull_requests.fixing_for(project_id) if mode == "pr" else None
        target = fixing.head if fixing else _pr_branch(title) if mode == "pr" else row.branch

        def send() -> str:
            if asked["grouped"]:
                return github.commit_each(copy, target, asked["commits"], token)[-1]
            return github.commit_push(copy, target, asked["message"], token)

        pr_url = None
        try:
            try:
                commit = send()
            except github.GitHubError as exc:
                if mode == "pr" or "newer changes" not in str(exc):
                    raise
                # GitHub moved on since the copy was made: bring those commits in (the waiting changes
                # stay on top, or the copy is left as it was if they clash), then save once more.
                github.pull(copy, row.branch, token)
                row.pulled_at = utcnow()
                commit = send()
            if fixing:
                commit = github.back_to(copy, row.branch, token)
                row.pulled_at = utcnow()
            elif mode == "pr":
                body = (asked.get("summary") or "").strip()
                if asked.get("grouped") and len(asked["commits"]) > 1:
                    body += "\n\nCommits:\n" + "\n".join(f"- {c['message']}" for c in asked["commits"])
                body = (body + "\n\nOpened by Stackee after the owner approved the bot's work. Merge it from the "
                               "team chat, after Stackee's review and GitHub's checks.").strip()
                pr_url = github.open_pull_request(row.repo, row.branch, target, title, body, token) \
                    or f"https://github.com/{row.repo}/compare/{row.branch}...{target}?expand=1"
                commit = github.back_to(copy, row.branch, token)
                row.pulled_at = utcnow()
        except github.GitHubError as exc:
            row.last_error = str(exc)
            session.add(row)
            session.commit()
            raise HTTPException(409, str(exc)) from None
        row.pushed_at, row.last_commit, row.last_error = utcnow(), commit, None
        if pr_url:
            row.last_pr_url = pr_url
        session.add(row)
        session.commit()
        session.refresh(row)
        _write_state(project_id, row)
        branch, repo = row.branch, row.repo
    (workspace.workspace_path(project_id) / push_file(key)).unlink(missing_ok=True)
    from . import lead

    if fixing:
        pull_requests.updated(fixing.id, project_id)
    elif pr_url and "/pull/" in pr_url:
        pull_requests.record(project_id, "repo", key, repo, pr_url, branch, target, title)
    elif pr_url:
        lead.say(project_id, f"The changes are on GitHub in the branch {target}, but the token can't open pull "
                             f"requests. Open one here: {pr_url}", kind="note", bot=key)


async def prepare(project_id: str, key: str) -> str:
    """Before the run of a bot with the GitHub switch on: fresh code (copied in, or brought up to date
    when no changes wait), and a note on the repository's state for its message."""
    row = row_for(project_id)
    if not row:
        return ("\n\n[No GitHub repository is connected yet, so `repo/` is empty. The owner connects one in your "
                "settings, under GitHub repository (the repository and a token). If your task needs the code, say "
                "so plainly and stop there.]")
    main = copy_path(project_id)
    copy = work_path(project_id, key)
    notes = []
    token = secrets_store.decrypt(row.encrypted_token)
    fixing = pull_requests.fixing_for(project_id)
    # The PR reviewer reviewing a pull request of this repository: the copy goes on its branch too.
    reviewing = None if fixing else pull_requests.review_for(project_id, key)
    reviewing = reviewing if reviewing and reviewing.source == "repo" else None
    try:
        commit = row.last_commit
        if not (main / ".git").is_dir():
            _drop_work(project_id)
            commit = await asyncio.to_thread(github.clone, main, row.repo, row.branch, token)
            notes.append(f"Stackee copied it in (commit {commit}).")
        copy = await asyncio.to_thread(work_copy, project_id, key, True)
        if fixing and not github.changes(copy):
            commit = await asyncio.to_thread(github.checkout_branch, copy, fixing.head, token)
            # The bot has no token: fetch the base for it, so it can bring newer changes in locally.
            await asyncio.to_thread(github._git, copy, "fetch", "origin", row.branch, token=token)
            notes.append(f"The owner asked for changes on pull request #{fixing.number} ({fixing.title}): the copy is "
                         f"on its branch {fixing.head} (commit {commit}). Make the changes there and save them as "
                         "usual (push.json): they go to the same pull request, which Stackee reviews again. If it "
                         f"clashes with newer changes on {row.branch}, bring them in with `git merge origin/{row.branch}` "
                         "(Stackee fetched it already) and resolve the clash in the files.")
        elif reviewing and not github.changes(copy):
            commit = await asyncio.to_thread(github.checkout_branch, copy, reviewing.head, token)
            await asyncio.to_thread(github._git, copy, "fetch", "origin", row.branch, token=token)
            notes.append(f"For your review, the copy is on pull request #{reviewing.number}'s branch "
                         f"{reviewing.head} (commit {commit}); origin/{row.branch} is fetched to compare with.")
        elif not fixing and not github.changes(copy):
            commit = await asyncio.to_thread(github.back_to, copy, row.branch, token)
            notes.append(f"Stackee brought your copy up to date with GitHub (commit {commit}).")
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
    elif github.is_copy(copy):
        notes.append("The copy matches GitHub: no changes waiting.")
    mode = save_mode(row)
    access = (" The token can only read it: changes can't be saved back to GitHub." if not row.can_push
              else " The owner set it to clone only: changes are never saved back to GitHub, so don't write push.json."
              if mode == "clone"
              else (" Approved saves go to GitHub as a pull request from a new branch. Stackee reviews it and the "
                    "owner merges it from the team chat. Nothing is ever pushed straight to the branch: if asked "
                    "to, say it goes as a pull request the owner merges in one tap.") if mode == "pr"
              else f" Approved saves are pushed straight to {row.branch}.")
    here = work_rel(key)
    return (f"\n\n[GitHub repository: {row.repo}, branch {row.branch}. Your own copy of it is `{here}/` (a git "
            f"worktree: other bots have their own, so you never change the same files at once). Wherever your "
            f"instructions say `{REPO_DIR}/`, use `{here}/`; never change `{REPO_DIR}/` itself, the shared base the "
            f"copies are made from.{access} " + " ".join(notes) + "]")


# ---------- connecting the repository ----------

class ConnectRepo(BaseModel):
    repo: str = PydanticField(min_length=1, max_length=200)
    # Empty: keep the token already saved (to switch the branch, say).
    token: str = PydanticField(default="", max_length=400)
    branch: str = PydanticField(default="", max_length=120)
    # The owner asked for a new repository: Stackee creates it (private, with a README) before copying it in.
    new: bool = False


def _project(session: Session, project_id: str) -> Project:
    project = session.get(Project, project_id)
    if not project:
        raise HTTPException(404, "Team not found")
    return project


def _busy(session: Session, project_id: str) -> bool:
    """A bot is working: the copy mustn't change under it."""
    return session.exec(select(Run).where(Run.project_id == project_id, Run.status == "running")).first() is not None


def create_for_owner(project_id: str, name: str) -> dict:
    """The owner asked the lead for a new repository: Stackee makes it (private, with a README) with the
    owner's connected GitHub account and connects it, as the card's New repository does. Raises
    github.GitHubError with a plain reason."""
    from .main import account_token  # main imports this module, so only here

    with Session(engine) as session:
        if _busy(session, project_id):
            raise github.GitHubError("a bot is working on the current copy right now. Ask me again when it's done.")
        old = session.get(SourceRepo, project_id)
        token = account_token(session)[0] or (secrets_store.decrypt(old.encrypted_token) if old else "")
    if not token:
        raise github.GitHubError("no GitHub account is connected yet. Connect it once with the card below.")
    copy = copy_path(project_id)
    if waiting_anywhere(project_id):
        raise github.GitHubError("the current copy has changes not saved to GitHub yet. Approve or drop them "
                                 "first, or they'd be lost.")
    found = github.create_source(name, token)
    _drop_work(project_id)
    commit = github.clone(copy, found["repo"], found["branch"], token)
    with Session(engine) as session:
        row = session.get(SourceRepo, project_id) or SourceRepo(project_id=project_id, repo=found["repo"],
                                                                url=found["url"], branch=found["branch"],
                                                                encrypted_token="")
        row.repo, row.url, row.branch, row.can_push = found["repo"], found["url"], found["branch"], True
        row.encrypted_token = secrets_store.encrypt(token)
        row.pulled_at, row.last_commit, row.last_error = utcnow(), commit, None
        session.add(row)
        session.commit()
        session.refresh(row)
        _write_state(project_id, row)
    return found


# A GitHub repository named in the owner's words: github.com/owner/name (with or without .git).
REPO_LINK = re.compile(r"github\.com[/:]([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))/([A-Za-z0-9._-]+?)(?:\.git)?(?=$|[/\s)\]>,;'\"`]|\.(?:\s|$))")


def named_repo(text: str) -> str | None:
    """The first GitHub repository the text links to, as "owner/name"."""
    found = REPO_LINK.search(text or "")
    return f"{found.group(1)}/{found.group(2)}" if found else None


def connect_named(project_id: str, repo: str) -> dict | None:
    """The owner named this repository for the team's GitHub bot and their GitHub account is already
    connected (the GitHub connector in Settings, or another project): check it and copy it in, as the
    repository card does, without asking for the token again. None when there's no token to use or a bot
    is working on the copy; raises github.GitHubError with a plain reason."""
    from .main import account_token  # main imports this module, so only here

    with Session(engine) as session:
        if session.get(SourceRepo, project_id) or _busy(session, project_id):
            return None
        token = account_token(session)[0]
    if not token:
        return None
    found = github.check_source(repo, token)
    copy = copy_path(project_id)
    if waiting_anywhere(project_id):
        raise github.GitHubError("the team's copy has changes that aren't on GitHub, so it wasn't replaced.")
    _drop_work(project_id)
    commit = github.clone(copy, found["repo"], found["branch"], token)
    with Session(engine) as session:
        row = SourceRepo(project_id=project_id, repo=found["repo"], url=found["url"], branch=found["branch"],
                         encrypted_token=secrets_store.encrypt(token), can_push=found["can_push"],
                         pulled_at=utcnow(), last_commit=commit)
        session.add(row)
        session.commit()
        session.refresh(row)
        _write_state(project_id, row)
    return found


@router.get("/api/projects/{project_id}/repo/changes")
def repo_changes(project_id: str, bot: str | None = None, session: Session = Depends(get_session)):
    """The changes not saved to GitHub yet, file by file with their lines (the owner's preview of a bot's
    work before approving it): that bot's own copy, given its key."""
    _project(session, project_id)
    row = session.get(SourceRepo, project_id)
    if bot is not None and not re.fullmatch(r"[A-Za-z0-9_-]{1,80}", bot):
        raise HTTPException(400, "Unknown bot")
    copy = work_copy(project_id, bot) if bot else copy_path(project_id)
    return {"repo": row.repo if row else None, "branch": row.branch if row else None,
            "files": github.local_changes(copy) if row else []}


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
        # The owner's GitHub account, already connected (in setup or another project): no token to paste again.
        from .main import account_token  # main imports this module, so only here
        token = account_token(session)[0]
    if not token:
        raise HTTPException(400, "Add a GitHub token that can read this repository.")
    branch = body.branch.strip()
    if branch and not re.fullmatch(r"[A-Za-z0-9._/-]{1,120}", branch):
        raise HTTPException(400, "That isn't a valid branch name.")
    try:
        found = await asyncio.to_thread(github.create_source if body.new else github.check_source, body.repo, token)
    except github.GitHubError as exc:
        raise HTTPException(400, str(exc)) from None
    branch = branch or found["branch"]
    copy = copy_path(project_id)
    same = bool(old) and (old.repo, old.branch) == (found["repo"], branch) and (copy / ".git").is_dir()
    if not same and waiting_anywhere(project_id):
        raise HTTPException(409, "The copy has changes not saved to GitHub. Save them first (approve the work "
                                 "of the bot that made them), or they'd be lost.")
    if not same:
        _drop_work(project_id)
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


class SaveModeBody(BaseModel):
    mode: str = PydanticField(pattern="^(pr|push|clone)$")


@router.put("/api/projects/{project_id}/repo/save-mode")
def set_save_mode(project_id: str, body: SaveModeBody, session: Session = Depends(get_session)):
    """How approved changes go back: a pull request, a push to the branch, or never (clone only)."""
    _project(session, project_id)
    row = session.get(SourceRepo, project_id)
    if not row:
        raise HTTPException(409, "Connect a GitHub repository first.")
    row.save_mode = body.mode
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
    if waiting_anywhere(project_id):
        raise HTTPException(409, "The copy has changes not saved to GitHub yet. Save them first, or they'd be lost.")
    row = session.get(SourceRepo, project_id)
    if row:
        session.delete(row)
        session.commit()
    _drop_work(project_id)
    github.remove_tree(copy)
    _write_state(project_id, None)
    return info(project_id)
