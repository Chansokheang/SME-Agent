"""Saves the generated website (site/) to the owner's own GitHub repository.

The owner gives a repository ("owner/name") and a token that can write to it. The token is
stored encrypted (secrets_store) and is passed to git only through environment variables,
never on a command line, in .git/config or in a log.
"""

import base64
import json
import os
import re
import shutil
import subprocess
import time

from . import child_env
from .config import settings
import urllib.error
import urllib.request
from pathlib import Path

API = "https://api.github.com"
AUTHOR = ("Stackee", "gagesite@users.noreply.github.com")


class GitHubError(Exception):
    """A plain-language reason the connection or the push failed."""


def _api(method: str, path: str, token: str, body: dict | None = None) -> dict:
    request = urllib.request.Request(
        API + path,
        data=json.dumps(body).encode() if body is not None else None,
        method=method,
        headers={
            "Authorization": f"Bearer {token}",
            "Accept": "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
            "User-Agent": "Stackee",
        },
    )
    with urllib.request.urlopen(request, timeout=20) as response:
        raw = response.read()
        return json.loads(raw) if raw.strip() else {}


def normalize_repo(value: str) -> str:
    """"https://github.com/me/site(.git)" or "me/site" -> "me/site"."""
    repo = value.strip().removesuffix(".git").rstrip("/")
    repo = repo.split("github.com/")[-1]
    parts = [p for p in repo.split("/") if p]
    if len(parts) != 2:
        raise GitHubError('Give the repository as "your-name/repository-name" or its GitHub address.')
    return "/".join(parts)


def _with_owner(value: str, token: str) -> str:
    """A bare repository name ("my-shop") goes in the token's own account."""
    name = value.strip().removesuffix(".git").strip("/")
    if not name or "/" in name:
        return normalize_repo(value)
    try:
        login = _api("GET", "/user", token).get("login", "")
    except urllib.error.HTTPError as exc:
        if exc.code == 401:
            raise GitHubError("GitHub didn't accept that token. Check it was copied completely and hasn't expired.") from None
        raise GitHubError(f"GitHub answered with an error ({exc.code}). Try again in a moment.") from None
    except urllib.error.URLError:
        raise GitHubError("GitHub couldn't be reached. Check the internet connection.") from None
    if not login:
        raise GitHubError('Give the repository as "your-name/repository-name".')
    return f"{login}/{name}"


def connect(repo: str, token: str, new: bool = False) -> dict:
    """Checks the token can write to the repository, creating it (private) when it doesn't exist yet.
    `repo` is "owner/name", a GitHub address, or just a name for the token's own account. `new`: the
    owner asked for a new repository, so one that already exists is an error rather than reused."""
    repo = _with_owner(repo, token)
    try:
        info = _api("GET", f"/repos/{repo}", token)
        if new:
            raise GitHubError(f"{repo} already exists. Pick it under Existing repository, or choose another name.")
    except urllib.error.HTTPError as exc:
        if exc.code == 401:
            raise GitHubError("GitHub didn't accept that token. Check it was copied completely and hasn't expired.") from None
        if exc.code != 404:
            raise GitHubError(f"GitHub answered with an error ({exc.code}). Try again in a moment.") from None
        info = _create(repo, token)
    except urllib.error.URLError:
        raise GitHubError("GitHub couldn't be reached. Check the internet connection.") from None
    if not (info.get("permissions") or {}).get("push"):
        raise GitHubError("That token can read the repository but not save to it. Give it write access (Contents: Read and write).")
    return {"repo": info["full_name"], "url": info["html_url"], "private": info.get("private", True)}


def account(token: str) -> dict:
    """The account a token belongs to and the repositories it can save to, newest first (never the token)."""
    try:
        me = _api("GET", "/user", token)
        found = _api("GET", "/user/repos?per_page=100&sort=pushed&affiliation=owner,collaborator,organization_member", token)
    except urllib.error.HTTPError as exc:
        if exc.code == 401:
            raise GitHubError("GitHub didn't accept that token. Check it was copied completely and hasn't expired.") from None
        raise GitHubError(f"GitHub answered with an error ({exc.code}). Try again in a moment.") from None
    except urllib.error.URLError:
        raise GitHubError("GitHub couldn't be reached. Check the internet connection.") from None
    repos = [
        {"repo": r["full_name"], "url": r["html_url"], "private": r.get("private", True),
         "pushed_at": r.get("pushed_at") or r.get("updated_at")}
        for r in found if isinstance(r, dict) and (r.get("permissions") or {}).get("push")
    ]
    return {"login": me.get("login", ""), "repos": repos}


def _create(repo: str, token: str, readme: bool = False, description: str = "Website built with Stackee") -> dict:
    """A new private repository. `readme`: GitHub starts it with a README, so it has a first commit and a
    default branch to clone and open pull requests into."""
    owner, name = repo.split("/")
    try:
        me = _api("GET", "/user", token)
        path = "/user/repos" if me.get("login", "").lower() == owner.lower() else f"/orgs/{owner}/repos"
        return _api("POST", path, token, {"name": name, "private": True, "description": description, "auto_init": readme})
    except urllib.error.HTTPError:
        raise GitHubError(
            f"The repository {repo} doesn't exist, and this token can't create it. "
            "Create an empty repository with that name on GitHub first, then connect again."
        ) from None


def _git(site: Path, *args: str, token: str | None = None) -> subprocess.CompletedProcess:
    env = child_env.safe_env({"GIT_TERMINAL_PROMPT": "0"})
    if token:
        basic = base64.b64encode(f"x-access-token:{token}".encode()).decode()
        env.update({
            "GIT_CONFIG_COUNT": "1",
            "GIT_CONFIG_KEY_0": "http.https://github.com/.extraheader",
            "GIT_CONFIG_VALUE_0": f"AUTHORIZATION: basic {basic}",
        })
    # --no-optional-locks: a status check (the page polls the copy's card) must never hold the
    # index lock while a save is adding and committing. If another git still holds it, wait briefly.
    # Hooks and fsmonitor run programs: a bot's change to the copy's .git must never run one here.
    no_hooks = settings.data_dir / "no-git-hooks"
    no_hooks.mkdir(parents=True, exist_ok=True)
    command = [shutil.which("git") or "git", "--no-optional-locks", "-c", f"core.hooksPath={no_hooks}",
               "-c", "core.fsmonitor=false", *args]
    for attempt in range(4):
        result = subprocess.run(command, cwd=site, env=env, capture_output=True, text=True,
                                encoding="utf-8", errors="replace", timeout=180)
        if result.returncode == 0 or "index.lock" not in result.stderr or attempt == 3:
            return result
        time.sleep(0.5 * (attempt + 1))
    return result


def check_source(repo: str, token: str) -> dict:
    """A repository the GitHub bot works on: it must exist and the token must read it. Whether the
    token can also save to it decides whether changes can go back."""
    repo = _with_owner(repo, token)
    try:
        info = _api("GET", f"/repos/{repo}", token)
    except urllib.error.HTTPError as exc:
        if exc.code == 401:
            raise GitHubError("GitHub didn't accept that token. Check it was copied completely and hasn't expired.") from None
        if exc.code == 404:
            raise GitHubError(f"GitHub can't find {repo} with this token. Check the name, and that the token "
                              "has access to that repository.") from None
        raise GitHubError(f"GitHub answered with an error ({exc.code}). Try again in a moment.") from None
    except urllib.error.URLError:
        raise GitHubError("GitHub couldn't be reached. Check the internet connection.") from None
    return {"repo": info["full_name"], "url": info["html_url"], "branch": info.get("default_branch") or "main",
            "can_push": bool((info.get("permissions") or {}).get("push")), "private": info.get("private", True)}


def create_source(repo: str, token: str) -> dict:
    """A new private repository for the bots to work on (the owner asked for one), started with a README
    so it has a main branch. One that already exists is an error, never reused by surprise."""
    repo = _with_owner(repo, token)
    if not re.fullmatch(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]{1,100}", repo):
        raise GitHubError("Use letters, numbers, dashes, dots or underscores for the repository's name.")
    try:
        _api("GET", f"/repos/{repo}", token)
        raise GitHubError(f"{repo} already exists. Connect it under Existing repository, or choose another name.")
    except urllib.error.HTTPError as exc:
        if exc.code == 401:
            raise GitHubError("GitHub didn't accept that token. Check it was copied completely and hasn't expired.") from None
        if exc.code != 404:
            raise GitHubError(f"GitHub answered with an error ({exc.code}). Try again in a moment.") from None
    except urllib.error.URLError:
        raise GitHubError("GitHub couldn't be reached. Check the internet connection.") from None
    info = _create(repo, token, readme=True, description="Code the Stackee bots work on")
    return {"repo": info["full_name"], "url": info["html_url"], "branch": info.get("default_branch") or "main",
            "can_push": True, "private": info.get("private", True)}


def _fail(result: subprocess.CompletedProcess, what: str) -> None:
    if result.returncode == 0:
        return
    output = (result.stderr or result.stdout).lower()
    if "workflow" in output and "scope" in output:
        raise GitHubError(f"GitHub refused to {what}: they change a workflow file (.github/workflows), and the "
                          "token doesn't have the workflow permission. Give the token that permission, or leave "
                          "workflow files out of the save.")
    if "403" in output or "permission" in output or "denied" in output:
        raise GitHubError(f"GitHub refused to {what}: the token needs access to this repository.")
    if "not found" in output and "branch" in output or "remote branch" in output:
        raise GitHubError(f"GitHub couldn't {what}: that branch doesn't exist.")
    raise GitHubError(f"GitHub couldn't {what}. Try again in a moment.")


def remove_tree(path: Path) -> None:
    """Deletes a copy of a repository (git marks some of its files read-only, which Windows refuses to delete)."""
    def force(func, target, _info):
        os.chmod(target, 0o700)
        func(target)

    if path.exists():
        shutil.rmtree(path, onerror=force)


def clone(dest: Path, repo: str, branch: str, token: str) -> str:
    """Copies the repository's branch into `dest` (a fresh folder). Returns the commit it's at."""
    remove_tree(dest)
    dest.parent.mkdir(parents=True, exist_ok=True)
    result = _git(dest.parent, "clone", "--branch", branch, "--single-branch",
                  f"https://github.com/{repo}.git", dest.name, token=token)
    _fail(result, "copy the repository")
    return _git(dest, "rev-parse", "--short", "HEAD").stdout.strip()


def is_copy(dest: Path) -> bool:
    """A copy of a repository: a clone (.git folder) or a worktree of one (.git file)."""
    return (dest / ".git").exists()


def is_worktree(dest: Path) -> bool:
    return (dest / ".git").is_file()


def add_worktree(main: Path, dest: Path) -> str:
    """A worktree of the clone `main` at `dest`, on main's current commit (detached: a branch can only be
    checked out in one worktree). Returns the commit."""
    remove_tree(dest)
    dest.parent.mkdir(parents=True, exist_ok=True)
    _git(main, "worktree", "prune")
    _fail(_git(main, "worktree", "add", "-q", "--detach", str(dest), "HEAD"), "make a copy for the bot")
    return _git(dest, "rev-parse", "--short", "HEAD").stdout.strip()


def remove_worktree(main: Path, dest: Path) -> None:
    if is_copy(main):
        _git(main, "worktree", "remove", "--force", str(dest))
        _git(main, "worktree", "prune")
    remove_tree(dest)


def move_changes(source: Path, dest: Path) -> None:
    """Moves the waiting changes of one copy to another of the same repository on the same commit (the
    stash is shared by a clone and its worktrees). If they can't be applied there, they go back."""
    if not changes(source):
        return
    if _git(source, "stash", "push", "--include-untracked", "-m", "stackee: moving to the bot's copy").returncode != 0:
        raise GitHubError("The waiting changes couldn't be set aside to move them.")
    if _git(dest, "stash", "pop").returncode != 0:
        _git(dest, "reset", "--hard", "-q")
        _git(dest, "clean", "-fdq")
        _git(source, "stash", "pop")
        raise GitHubError("The waiting changes couldn't be moved to the bot's own copy.")


def changes(dest: Path) -> list[str]:
    """The copy's changes not saved to GitHub yet ("M path", "?? path"...)."""
    if not is_copy(dest):
        return []
    result = _git(dest, "status", "--porcelain", "--untracked-files=all")
    return [line.rstrip() for line in result.stdout.splitlines() if line.strip()]


DIFF_CHARS = 300_000  # of the waiting changes shown to the owner (the rest is listed by name)


def local_changes(dest: Path) -> list[dict]:
    """The copy's waiting changes as GitHub shows a pull request's files: name, status (added, modified,
    removed, renamed), additions, deletions and the patch (its hunks), new files included."""
    if not is_copy(dest):
        return []
    files = diff_files(_git(dest, "diff", "HEAD", "-M", "--no-color", "--no-ext-diff").stdout)
    for name in _git(dest, "ls-files", "--others", "--exclude-standard").stdout.splitlines():
        path = dest / name
        try:
            text = path.read_text(encoding="utf-8") if path.stat().st_size <= 200_000 else None
        except (OSError, UnicodeDecodeError):
            text = None
        lines = text.splitlines() if text is not None else []
        files.append({"name": name, "status": "added", "additions": len(lines), "deletions": 0,
                      "patch": (f"@@ -0,0 +1,{len(lines)} @@\n" + "\n".join("+" + ln for ln in lines)) if lines else ""})
    return trim_patches(files)


def diff_files(diff: str) -> list[dict]:
    """`git diff` output as GitHub lists a pull request's files: name, status, additions, deletions, patch."""
    files: list[dict] = []
    for block in re.split(r"(?m)^diff --git ", diff)[1:]:
        head, _, body = block.partition("\n@@")
        name = next((ln[6:] for ln in head.splitlines() if ln.startswith("+++ b/")), None) \
            or next((ln[10:] for ln in head.splitlines() if ln.startswith("rename to ")), None) \
            or next((ln[6:] for ln in head.splitlines() if ln.startswith("--- a/")), "")
        status = ("added" if "new file mode" in head else "removed" if "deleted file mode" in head
                  else "renamed" if "rename from" in head else "modified")
        patch = ("@@" + body) if body else ""
        lines = patch.splitlines()
        files.append({"name": name, "status": status, "patch": patch,
                      "additions": sum(1 for ln in lines if ln.startswith("+")),
                      "deletions": sum(1 for ln in lines if ln.startswith("-"))})
    return trim_patches(files)


def trim_patches(files: list[dict]) -> list[dict]:
    used = 0
    for f in files:  # a huge change: the first files in full, the rest by name
        used += len(f["patch"])
        if used > DIFF_CHARS:
            f["patch"], f["too_long"] = "", True
    return files


def changed_paths(dest: Path) -> set[str]:
    """Every file the copy's waiting changes touch, as repository paths (a rename gives both names)."""
    if not is_copy(dest):
        return set()
    parts = _git(dest, "status", "--porcelain=v1", "-z", "--untracked-files=all").stdout.split("\0")
    paths, i = set(), 0
    while i < len(parts):
        entry = parts[i]
        i += 1
        if len(entry) < 4:
            continue
        paths.add(entry[3:])
        if entry[0] in "RC" and i < len(parts):  # -z puts a rename's old name in the next field
            paths.add(parts[i])
            i += 1
    return paths


def pull(dest: Path, branch: str, token: str) -> str:
    """Brings the copy up to date with GitHub. Changes waiting to be saved are kept on top; if GitHub's
    newer changes touch the same lines, the copy is left exactly as it was. Returns the commit."""
    before = _git(dest, "rev-parse", "HEAD").stdout.strip()
    stashed = bool(changes(dest))
    if stashed and _git(dest, "stash", "push", "--include-untracked", "-m", "gagesite: waiting changes").returncode != 0:
        raise GitHubError("The waiting changes couldn't be set aside to bring in GitHub's newer ones.")
    pulled = _git(dest, "pull", "--ff-only", "origin", branch, token=token)
    if stashed and _git(dest, "stash", "pop").returncode != 0:
        # They clash: back to how it was, the waiting changes on the old code.
        _git(dest, "reset", "--hard", before)
        _git(dest, "clean", "-fd")
        _git(dest, "stash", "pop")
        raise GitHubError("GitHub has newer changes to the same lines as the changes waiting here, so they "
                          "can't be combined automatically. Ask the bot to redo its fix on the latest code.")
    _fail(pulled, "bring in the latest changes")
    return _git(dest, "rev-parse", "--short", "HEAD").stdout.strip()


def commit_push(dest: Path, branch: str, message: str, token: str) -> str:
    """Commits every change in the copy and pushes it to the branch. Returns the new commit."""
    _git(dest, "config", "user.name", AUTHOR[0])
    _git(dest, "config", "user.email", AUTHOR[1])
    _git(dest, "add", "-A")
    committed = _git(dest, "commit", "-m", message)
    if committed.returncode != 0 and "nothing to commit" not in committed.stdout + committed.stderr:
        raise GitHubError("The changes couldn't be prepared for saving.")
    sent = _git(dest, "push", "origin", f"HEAD:{branch}", token=token)
    if sent.returncode != 0:
        if committed.returncode == 0:
            # Not saved: take the commit back, so the changes still wait to be saved (and stay visible).
            _git(dest, "reset", "--soft", "HEAD~1")
        output = sent.stderr.lower()
        if "rejected" in output or "fetch first" in output or "non-fast-forward" in output:
            raise GitHubError("The repository has newer changes on GitHub. Bring them in first, then save again.")
    _fail(sent, "save the changes")
    return _git(dest, "rev-parse", "--short", "HEAD").stdout.strip()


def open_pull_request(repo: str, base: str, head: str, title: str, body: str, token: str) -> str | None:
    """Opens a pull request from `head` into `base`. Returns its address, or None when the token may push
    but not open pull requests (the branch is on GitHub anyway, and the owner can open it there)."""
    try:
        made = _api("POST", f"/repos/{repo}/pulls", token,
                    {"title": title[:240], "head": head, "base": base, "body": body[:60000]})
    except urllib.error.HTTPError as exc:
        if exc.code in (401, 403, 404, 422):
            return None
        raise GitHubError(f"GitHub answered with an error ({exc.code}) opening the pull request.") from None
    except urllib.error.URLError:
        raise GitHubError("GitHub couldn't be reached to open the pull request.") from None
    return made.get("html_url")


def _on(dest: Path, branch: str) -> None:
    """Puts the copy on what was just fetched: the clone on the branch itself; a bot's worktree on its commit
    (detached, since the clone or another bot's worktree may have the branch checked out). Saving pushes
    HEAD to the branch either way."""
    if is_worktree(dest):
        _git(dest, "checkout", "-q", "-f", "--detach", "FETCH_HEAD")
    else:
        _git(dest, "checkout", "-q", "-f", "-B", branch, "FETCH_HEAD")


def back_to(dest: Path, branch: str, token: str) -> str:
    """Puts the copy back on GitHub's `branch` exactly (after its changes went to a pull request branch).
    Returns the commit."""
    _fail(_git(dest, "fetch", "origin", branch, token=token), "bring in the latest changes")
    _on(dest, branch)  # on the branch again (after a pull request's)
    _git(dest, "clean", "-fdq")
    return _git(dest, "rev-parse", "--short", "HEAD").stdout.strip()


def checkout_branch(dest: Path, branch: str, token: str) -> str:
    """Puts the copy on GitHub's `branch` (an open pull request's, to change it). Returns the commit."""
    _fail(_git(dest, "fetch", "origin", branch, token=token), "bring in the pull request's branch")
    _on(dest, branch)
    _git(dest, "clean", "-fdq")
    return _git(dest, "rev-parse", "--short", "HEAD").stdout.strip()


def commit_each(dest: Path, branch: str, commits: list[dict], token: str) -> list[str]:
    """One commit per {message, files}, in order, then a single push. Returns the new commits, oldest
    first. If anything fails, the copy is put back with every change still waiting, uncommitted."""
    _git(dest, "config", "user.name", AUTHOR[0])
    _git(dest, "config", "user.email", AUTHOR[1])
    before = _git(dest, "rev-parse", "HEAD").stdout.strip()

    def undo() -> None:
        _git(dest, "reset", "-q", "--soft", before)
        _git(dest, "reset", "-q")

    _git(dest, "reset", "-q")  # nothing staged but what each commit adds
    made = []
    for commit in commits:
        added = _git(dest, "--literal-pathspecs", "add", "-A", "--", *commit["files"])
        committed = _git(dest, "commit", "-m", commit["message"]) if added.returncode == 0 else added
        if committed.returncode != 0:
            undo()
            said = [line.strip() for line in (committed.stderr or committed.stdout).splitlines() if line.strip()]
            why = f" Git said: {said[-1][:200]}" if said else ""
            raise GitHubError(f"The commit “{commit['message']}” couldn't be prepared for saving.{why}")
        made.append(_git(dest, "rev-parse", "--short", "HEAD").stdout.strip())
    sent = _git(dest, "push", "origin", f"HEAD:{branch}", token=token)
    if sent.returncode != 0:
        undo()
        output = sent.stderr.lower()
        if "rejected" in output or "fetch first" in output or "non-fast-forward" in output:
            raise GitHubError("The repository has newer changes on GitHub. Bring them in first, then save again.")
    _fail(sent, "save the changes")
    return made


def push(site: Path, repo: str, token: str, message: str) -> dict:
    """Commits everything in site/ (minus .gitignore'd files) and pushes it to the repository's main branch."""
    if not ((site / "package.json").exists() or (site / "requirements.txt").exists()):
        raise GitHubError("There is no website to save yet.")
    if not (site / ".git").is_dir():
        _git(site, "init", "-b", "main")
    _git(site, "config", "user.name", AUTHOR[0])
    _git(site, "config", "user.email", AUTHOR[1])
    _git(site, "add", "-A")
    committed = _git(site, "commit", "-m", message)
    if committed.returncode != 0 and "nothing to commit" not in committed.stdout + committed.stderr:
        if "does not have any commits" not in committed.stderr:
            raise GitHubError("The changes couldn't be prepared for saving.")
    sent = _git(site, "push", f"https://github.com/{repo}.git", "HEAD:main", token=token)
    if sent.returncode != 0:
        output = sent.stderr.lower()
        if "rejected" in output or "fetch first" in output or "non-fast-forward" in output:
            raise GitHubError(
                "The repository already has changes that aren't from Stackee. Use an empty repository, "
                "or bring those changes into this team's code first."
            )
        if "403" in output or "permission" in output:
            raise GitHubError("GitHub refused the save: the token needs write access to this repository.")
        raise GitHubError("Saving to GitHub failed. Try again in a moment.")
    head = _git(site, "rev-parse", "--short", "HEAD").stdout.strip()
    return {"commit": head}


# ---------- pull requests: their state, checks, files, merging (pull_requests.py) ----------

def _call(method: str, path: str, token: str, what: str, body: dict | None = None):
    try:
        return _api(method, path, token, body)
    except urllib.error.HTTPError as exc:
        if exc.code == 401:
            raise GitHubError("GitHub didn't accept the token any more. Connect the repository again.") from None
        if exc.code in (403, 404):
            raise GitHubError(f"GitHub refused to {what}: the token needs the Pull requests permission "
                              "(read and write) on this repository.") from None
        raise GitHubError(f"GitHub answered with an error ({exc.code}) trying to {what}.") from None
    except urllib.error.URLError:
        raise GitHubError(f"GitHub couldn't be reached to {what}. Check the internet connection.") from None


def pull_request(repo: str, number: int, token: str) -> dict:
    """The pull request as GitHub has it now: state, merged, mergeable (None while GitHub works it out)."""
    pr = _call("GET", f"/repos/{repo}/pulls/{number}", token, "read the pull request")
    return {"state": "merged" if pr.get("merged") else pr.get("state", "open"), "mergeable": pr.get("mergeable"),
            "merge_state": pr.get("mergeable_state"), "head_sha": (pr.get("head") or {}).get("sha"),
            "url": pr.get("html_url"), "title": pr.get("title")}


def pull_files(repo: str, number: int, token: str, pages: int = 3) -> list[dict]:
    """The files the pull request changes (up to 300), each with its patch when GitHub gives one."""
    found: list[dict] = []
    for page in range(1, pages + 1):
        batch = _call("GET", f"/repos/{repo}/pulls/{number}/files?per_page=100&page={page}", token,
                      "list the pull request's files")
        if not isinstance(batch, list):
            break
        found += [{"name": f.get("filename"), "status": f.get("status"), "additions": f.get("additions", 0),
                   "deletions": f.get("deletions", 0), "patch": f.get("patch") or ""} for f in batch]
        if len(batch) < 100:
            break
    return found


PASSING = ("success", "neutral", "skipped")


def checks(repo: str, sha: str, token: str) -> dict:
    """GitHub's checks on a commit (check runs and commit statuses), summed up: passing, failing, pending,
    or none when the repository runs no checks."""
    runs: list[dict] = []
    try:
        listed = _call("GET", f"/repos/{repo}/commits/{sha}/check-runs?per_page=100", token, "read the checks")
        for run in listed.get("check_runs", []):
            if run.get("status") != "completed":
                state = "pending"
            else:
                state = "passing" if run.get("conclusion") in PASSING else "failing"
            runs.append({"name": run.get("name", "check"), "state": state, "url": run.get("html_url")})
    except GitHubError:
        pass  # a token without the Checks permission: commit statuses still tell
    try:
        combined = _call("GET", f"/repos/{repo}/commits/{sha}/status", token, "read the checks")
    except GitHubError:
        combined = {}
    for status in combined.get("statuses", []):
        state = {"success": "passing", "pending": "pending"}.get(status.get("state"), "failing")
        runs.append({"name": status.get("context", "status"), "state": state, "url": status.get("target_url")})
    if not runs:
        return {"state": "none", "runs": []}
    states = {r["state"] for r in runs}
    overall = "failing" if "failing" in states else "pending" if "pending" in states else "passing"
    return {"state": overall, "runs": runs[:30]}


def merge_pull(repo: str, number: int, sha: str, title: str, token: str) -> str:
    """Squash-merges the pull request, only if its head is still `sha` (the commit that was reviewed).
    Returns the merge commit."""
    try:
        done = _api("PUT", f"/repos/{repo}/pulls/{number}/merge", token,
                    {"merge_method": "squash", "sha": sha, "commit_title": f"{title[:200]} (#{number})"})
    except urllib.error.HTTPError as exc:
        try:
            said = json.loads(exc.read() or b"{}").get("message", "")
        except ValueError:
            said = ""
        if exc.code == 409:
            raise GitHubError("New changes reached the pull request after it was reviewed. Stackee is reading "
                              "them; merge once the review is done.") from None
        if exc.code == 405:
            raise GitHubError("GitHub won't merge it yet" + (f": {said}" if said else "") + ".") from None
        if exc.code in (403, 404):
            raise GitHubError("GitHub refused to merge: the token needs the Contents and Pull requests "
                              "permissions (read and write) on this repository.") from None
        raise GitHubError(f"GitHub answered with an error ({exc.code}) merging the pull request.") from None
    except urllib.error.URLError:
        raise GitHubError("GitHub couldn't be reached to merge. Check the internet connection.") from None
    return str(done.get("sha") or "")[:12]


def close_pull(repo: str, number: int, token: str) -> None:
    _call("PATCH", f"/repos/{repo}/pulls/{number}", token, "close the pull request", {"state": "closed"})


def delete_branch(repo: str, branch: str, token: str) -> None:
    """Removes a merged or closed pull request's branch (never the base). Failing here changes nothing."""
    try:
        _api("DELETE", f"/repos/{repo}/git/refs/heads/{branch}", token)
    except (urllib.error.HTTPError, urllib.error.URLError):
        pass


def branch_exists(repo: str, branch: str, token: str) -> bool:
    try:
        _api("GET", f"/repos/{repo}/branches/{branch}", token)
        return True
    except urllib.error.HTTPError as exc:
        if exc.code == 404:
            return False
        raise GitHubError(f"GitHub answered with an error ({exc.code}) looking for the branch {branch}.") from None
    except urllib.error.URLError:
        raise GitHubError("GitHub couldn't be reached. Check the internet connection.") from None


def push_site_branch(site: Path, repo: str, token: str, branch: str, message: str) -> str:
    """Commits everything in site/ and pushes it to `branch` (a pull request's branch). Returns the commit."""
    if not ((site / "package.json").exists() or (site / "requirements.txt").exists()):
        raise GitHubError("There is no website to save yet.")
    if not (site / ".git").is_dir():
        _git(site, "init", "-b", "main")
    _git(site, "config", "user.name", AUTHOR[0])
    _git(site, "config", "user.email", AUTHOR[1])
    _git(site, "add", "-A")
    committed = _git(site, "commit", "-m", message)
    if committed.returncode != 0 and "nothing to commit" not in committed.stdout + committed.stderr:
        raise GitHubError("The changes couldn't be prepared for saving.")
    sent = _git(site, "push", f"https://github.com/{repo}.git", f"HEAD:refs/heads/{branch}", token=token)
    _fail(sent, "save the website's changes")
    return _git(site, "rev-parse", "--short", "HEAD").stdout.strip()


def align_site(site: Path, repo: str, base: str, token: str) -> None:
    """After a merge: site/'s history becomes GitHub's `base` (the files stay as they are), so the next
    pull request holds only what changed since."""
    if not (site / ".git").is_dir():
        return
    fetched = _git(site, "fetch", f"https://github.com/{repo}.git", base, token=token)
    if fetched.returncode == 0:
        _git(site, "reset", "-q", "--mixed", "FETCH_HEAD")
