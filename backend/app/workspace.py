"""Project workspaces: one folder per project where `claude -p` runs and writes stage outputs."""

import hashlib
import io
import json
import os
import shutil
import zipfile
from pathlib import Path

from .config import settings

TEMPLATE_DIR = settings.pipeline_dir / "templates" / "workspace"
UPLOADS_DIR = ".uploads"
# Left out of downloads: platform internals and the owner's raw uploads, not part of the project.


# Projects that live in a folder the owner picked on their computer (loaded at start, set on create).
_folders: dict[str, Path] = {}


def workspace_path(project_id: str) -> Path:
    return _folders.get(project_id) or settings.workspaces_dir / project_id


def _host_root() -> str:
    return (settings.host_projects_root or "").replace("\\", "/").rstrip("/")


def inside(folder: str | Path) -> Path:
    """A folder as this backend sees it. In Docker the computer's projects folder (host_projects_root,
    e.g. C:\\Users\\me\\Gagesite Projects) is mounted at projects_root, so a project folder picked on
    the computer maps into it. Outside Docker (no host root) a folder is just itself."""
    root = _host_root()
    text = str(folder).replace("\\", "/").rstrip("/")
    if root and (text.lower() == root.lower() or text.lower().startswith(root.lower() + "/")):
        return settings.projects_root / text[len(root):].lstrip("/")
    return Path(folder)


def outside(path: Path) -> str:
    """The folder as the owner sees it on their computer (what's stored and shown)."""
    root = _host_root()
    if not root:
        return str(path)
    try:
        rest = path.relative_to(settings.projects_root)
    except ValueError:
        return str(path)
    host = host_root_display()
    sep = "\\" if "\\" in host else "/"
    return host + "".join(sep + part for part in rest.parts)


def host_root_display() -> str:
    """host_projects_root written the computer's way (C:\\Users\\me\\Gagesite Projects on Windows)."""
    host = (settings.host_projects_root or "").rstrip("/\\")
    return host.replace("/", "\\") if "\\" in host or ":" in host[:3] else host


def set_folder(project_id: str, folder: str | Path | None) -> None:
    if folder:
        _folders[project_id] = inside(folder)
    else:
        _folders.pop(project_id, None)


def has_own_folder(project_id: str) -> bool:
    return project_id in _folders


class FolderError(ValueError):
    """A picked folder Gagesite can't use, with the reason in plain words."""


def check_folder(raw: str) -> Path:
    """The folder a new project's files go into, on this computer: new, or empty, and not Gagesite's own."""
    from .config import REPO_ROOT

    text = (raw or "").strip().strip('"')
    if not text:
        raise FolderError("Pick a folder for the project.")
    if _host_root():  # in Docker: only folders inside the mounted projects folder exist here
        path = inside(text)
        if not (path == settings.projects_root or settings.projects_root in path.parents):
            raise FolderError(f"Gagesite runs in Docker, so a project's folder goes inside {host_root_display()}.")
    path = inside(text).expanduser()
    if not path.is_absolute():
        raise FolderError(r"Use a full path, like D:\Projects\my-shop.")
    path = path.resolve()
    home = Path.home().resolve()
    if path == Path(path.anchor) or path == home:
        raise FolderError("Pick a folder of its own, not a whole drive or your home folder.")
    blocked = [REPO_ROOT.resolve(), settings.data_dir.resolve()]
    for env in ("SystemRoot", "ProgramFiles", "ProgramFiles(x86)", "ProgramData"):
        if os.environ.get(env):
            blocked.append(Path(os.environ[env]).resolve())
    for root in blocked:
        if path == root or root in path.parents:
            raise FolderError("That folder belongs to Gagesite or to the system. Pick another one.")
    if any(path == other.resolve() or other.resolve() in path.parents or path in other.resolve().parents
           for other in _folders.values()):
        raise FolderError("Another project already uses that folder, or one inside or around it.")
    if path.exists():
        if not path.is_dir():
            raise FolderError("That's a file, not a folder.")
        if any(child.name.lower() not in ("desktop.ini", ".ds_store") for child in path.iterdir()):
            raise FolderError("That folder isn't empty. Pick an empty folder or a new one: the project's files go in it.")
    return path


REMOVED_PREFIX = ".removed-"


def removed_path(project_id: str) -> Path:
    return settings.workspaces_dir / f"{REMOVED_PREFIX}{project_id}"


def _clear_read_only(func, path, _exc) -> None:
    # git keeps its object files read-only; Windows refuses to delete those until the flag is cleared.
    import os
    import stat

    os.chmod(path, stat.S_IWRITE)
    func(path)


def purge_removed() -> None:
    """Delete folders of removed projects. Anything still locked is retried at the next start or removal."""
    if not settings.workspaces_dir.exists():
        return
    for folder in settings.workspaces_dir.glob(f"{REMOVED_PREFIX}*"):
        try:
            shutil.rmtree(folder, onerror=_clear_read_only)
        except OSError:
            pass


def suggest_folder(name: str) -> Path:
    """A free folder for a new project under projects_root, named after it (my-shop, my-shop-2...)."""
    import re
    import unicodedata

    # Café -> cafe; letters of other scripts (한글...) stay, as Windows folder names allow them.
    plain = "".join(c for c in unicodedata.normalize("NFKD", name) if not unicodedata.combining(c))
    slug = re.sub(r"[\W_]+", "-", plain.lower()).strip("-")[:60] or "project"
    used = {p.resolve() for p in _folders.values()}
    for n in range(1, 500):
        path = settings.projects_root / (slug if n == 1 else f"{slug}-{n}")
        if path.resolve() not in used and (not path.exists() or path.is_dir() and not any(path.iterdir())):
            return path
    return settings.projects_root / f"{slug}-{os.getpid()}"


def create_workspace(project_id: str, folder: Path | None = None) -> Path:
    if folder:
        set_folder(project_id, folder)
    path = workspace_path(project_id)
    shutil.copytree(TEMPLATE_DIR, path, dirs_exist_ok=bool(folder))
    return path


def refresh_platform_files(project_id: str) -> None:
    """Re-copy CLAUDE.md and .claude/ from the template so older workspaces get current rules and hooks."""
    path = workspace_path(project_id)
    shutil.copy2(TEMPLATE_DIR / "CLAUDE.md", path / "CLAUDE.md")
    shutil.copy2(TEMPLATE_DIR / "package.json", path / "package.json")
    shutil.copytree(TEMPLATE_DIR / ".claude", path / ".claude", dirs_exist_ok=True)


def uploads_path(project_id: str) -> Path:
    path = workspace_path(project_id) / UPLOADS_DIR
    path.mkdir(exist_ok=True)
    return path


def stage_prompt_path(stage_key: str) -> Path:
    return settings.pipeline_dir / "stages" / stage_key / "system.md"


def read_text(project_id: str, relative: str) -> str | None:
    path = workspace_path(project_id) / relative
    return path.read_text(encoding="utf-8") if path.exists() else None


def file_hash(project_id: str, relative: str) -> str | None:
    path = workspace_path(project_id) / relative
    return hashlib.sha256(path.read_bytes()).hexdigest() if path.exists() else None


def write_pipeline_state(project_id: str, stages: dict[str, dict], database: dict | None = None) -> None:
    """Mirror stage state into docs/pipeline.json so later stages can read it. Never holds secrets."""
    path = workspace_path(project_id) / "docs" / "pipeline.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps({"stages": stages, "database": database}, indent=2), encoding="utf-8")


def purge_uploads(project_id: str) -> int:
    """Delete the owner's raw uploaded files (called once their rows are imported). Returns files removed."""
    folder = workspace_path(project_id) / UPLOADS_DIR
    if not folder.exists():
        return 0
    count = sum(1 for p in folder.iterdir() if p.is_file())
    shutil.rmtree(folder)
    return count


# What the owner downloads is the website itself: its code and README. Nothing of Gagesite's own
# working files (the plan, QA verdicts, agent reports, instructions), no secrets, no build output.
CODE_DIRS = ("site", "service")
CODE_EXCLUDES = {"node_modules", ".next", ".next-build", ".next-check", ".git", ".vercel", ".claude",
                 ".env", ".env.local", "dev.db", "dev.db-journal", "__pycache__", ".venv"}
CODE_EXCLUDE_SUFFIXES = (".tsbuildinfo", ".pyc", ".log")


def has_code(project_id: str) -> bool:
    return (workspace_path(project_id) / "site" / "package.json").exists()


def zip_code(project_id: str) -> bytes:
    """The website's code: site/ at the top of the zip, or site/ and service/ side by side when the
    website has its own API service."""
    root = workspace_path(project_id)
    parts = [d for d in CODE_DIRS if (root / d).is_dir()]
    nested = len(parts) > 1
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        for part in parts:
            base = root / part
            for path in base.rglob("*"):
                relative = path.relative_to(base)
                if (not path.is_file() or CODE_EXCLUDES.intersection(relative.parts)
                        or path.name.endswith(CODE_EXCLUDE_SUFFIXES)):
                    continue
                archive.write(path, (f"{part}/" if nested else "") + relative.as_posix())
    return buffer.getvalue()
