"""Saves the generated website (site/) to the owner's own GitHub repository.

The owner gives a repository ("owner/name") and a token that can write to it. The token is
stored encrypted (secrets_store) and is passed to git only through environment variables,
never on a command line, in .git/config or in a log.
"""

import base64
import json
import os
import shutil
import subprocess
import time

from . import child_env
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
        return json.load(response)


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


def _create(repo: str, token: str) -> dict:
    owner, name = repo.split("/")
    try:
        me = _api("GET", "/user", token)
        path = "/user/repos" if me.get("login", "").lower() == owner.lower() else f"/orgs/{owner}/repos"
        return _api("POST", path, token, {"name": name, "private": True, "description": "Website built with Stackee"})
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
    command = [shutil.which("git") or "git", "--no-optional-locks", *args]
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


def changes(dest: Path) -> list[str]:
    """The copy's changes not saved to GitHub yet ("M path", "?? path"...)."""
    if not (dest / ".git").is_dir():
        return []
    result = _git(dest, "status", "--porcelain", "--untracked-files=all")
    return [line.rstrip() for line in result.stdout.splitlines() if line.strip()]


def changed_paths(dest: Path) -> set[str]:
    """Every file the copy's waiting changes touch, as repository paths (a rename gives both names)."""
    if not (dest / ".git").is_dir():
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


def back_to(dest: Path, branch: str, token: str) -> str:
    """Puts the copy back on GitHub's `branch` exactly (after its changes went to a pull request branch).
    Returns the commit."""
    _fail(_git(dest, "fetch", "origin", branch, token=token), "bring in the latest changes")
    _git(dest, "reset", "-q", "--hard", "FETCH_HEAD")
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
