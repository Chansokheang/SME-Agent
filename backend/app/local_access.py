"""What the owner lets each bot do (in the bot's settings): edit files or only read them, and one folder
outside the project it may read. A bot with nothing set of its own follows the project's setting.

- mode "edit" (the default): bots read and change the project's files, as always.
- mode "read": bots read and answer, and change no file at all (their own reports included).
- folders: at most one folder on the owner's computer, outside the project, that bots may read (never change).

Kept in Stackee's data folder, not in the project's workspace or team layout, so a bot can never read
or change its own permissions, and saving the team canvas can't overwrite them.
"""

import json
import os
from dataclasses import replace
from pathlib import Path

from .config import REPO_ROOT, settings
from .stages import Stage

MODES = ("edit", "read")
# One folder outside the project at most: the smallest opening that covers the usual need (a library
# or a folder of specs next to the project). Kept as a list so the API's shape stays the same.
MAX_FOLDERS = 1
WRITE_TOOLS = ("Edit", "Write", "NotebookEdit", "MultiEdit")
# Files a readable folder may hold that bots must still never read.
SECRET_FILES = ("**/.env", "**/.env.*", "**/*.pem", "**/*.key", "**/*.p12", "**/*.pfx", "**/id_rsa*",
                "**/id_ed25519*", "**/credentials*", "**/.npmrc", "**/.pypirc", "**/.netrc")


class AccessError(ValueError):
    """A folder that can't be shared with the bots, in plain words."""


def _file(project_id: str) -> Path:
    return settings.data_dir / "access" / f"{project_id}.json"


def _private() -> list[Path]:
    """Folders bots never read: Stackee itself (its keys and data) and where this computer keeps
    logins and keys."""
    home = Path.home()
    return [REPO_ROOT, settings.data_dir, settings.workspaces_dir] + [
        home / name for name in (".ssh", ".codex", ".claude", ".aws", ".azure", ".config", ".gnupg", ".docker",
                                 ".kube", "AppData")]


def _inside(path: Path, folder: Path) -> bool:
    try:
        path.relative_to(folder)
        return True
    except ValueError:
        return False


def check_folder(raw: str) -> str:
    """The folder as bots will read it (absolute, real), or AccessError saying why not."""
    text = (raw or "").strip().strip('"').strip()
    if not text:
        raise AccessError("Type the folder's full path, for example D:\\Projects\\shop.")
    path = Path(os.path.expandvars(text)).expanduser()
    if not path.is_absolute():
        raise AccessError("Use the folder's full path, starting with the drive (for example D:\\Projects\\shop).")
    try:
        path = path.resolve(strict=True)
    except OSError:
        raise AccessError("There's no folder at that path on this computer.") from None
    if not path.is_dir():
        raise AccessError("That's a file. Pick the folder it's in.")
    if "," in str(path):
        raise AccessError("Folders with a comma in their path can't be shared yet. Rename it or pick another.")
    if path.parent == path or path == Path.home().resolve():
        raise AccessError("That's a whole drive or your whole user folder. Pick the folder you need.")
    for private in _private():
        private = private.resolve() if private.exists() else private
        if _inside(path, private):
            raise AccessError("That folder holds Stackee's own files or this computer's logins and keys, "
                              "so bots can't read it.")
        if _inside(private, path):
            raise AccessError("That folder contains Stackee's own files or this computer's logins and keys. "
                              "Pick a folder inside it instead.")
    return str(path)


def _load(project_id: str) -> dict:
    try:
        data = json.loads(_file(project_id).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        data = {}
    return data if isinstance(data, dict) else {}


def get(project_id: str, bot: str | None = None) -> dict:
    """{mode, folders} for a bot (its own setting, else the project's) as saved; folders gone or no
    longer allowed since then are left out."""
    data = _load(project_id)
    own = (data.get("bots") or {}).get(bot) if bot else None
    if isinstance(own, dict):
        data = own
    mode = data.get("mode") if data.get("mode") in MODES else "edit"
    folders = []
    for folder in data.get("folders") or []:
        try:
            folders.append(check_folder(str(folder)))
        except AccessError:
            continue
    return {"mode": mode, "folders": list(dict.fromkeys(folders))[:MAX_FOLDERS]}


def save(project_id: str, mode: str, folders: list[str], bot: str | None = None) -> dict:
    if mode not in MODES:
        raise AccessError("Unknown mode.")
    checked = list(dict.fromkeys(check_folder(f) for f in folders))
    if len(checked) > MAX_FOLDERS:
        raise AccessError("Bots can read one folder outside the team's folder. Remove the current one to pick another.")
    data = _load(project_id)
    if bot:
        data["bots"] = {**(data.get("bots") or {}), bot: {"mode": mode, "folders": checked}}
    else:
        data.update(mode=mode, folders=checked)
    path = _file(project_id)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2), encoding="utf-8")
    return {"mode": mode, "folders": checked}


def rule_path(folder: str) -> str:
    """A folder as Claude Code's permission rules name it: //c/Users/... on Windows, //home/... elsewhere."""
    posix = Path(folder).as_posix()
    if len(posix) > 1 and posix[1] == ":":
        posix = "/" + posix[0].lower() + posix[2:]
    return "/" + posix if posix.startswith("/") else "//" + posix


def apply(stage: Stage, project_id: str, bot: str | None = None) -> tuple[Stage, str]:
    """The run with the bot's permissions applied, and a note for the bot's message."""
    access = get(project_id, bot)
    notes = []
    allowed, disallowed = list(stage.allowed_tools), list(stage.disallowed_tools)
    if access["mode"] == "read":
        allowed = [t for t in allowed if t.split("(")[0] not in WRITE_TOOLS]
        disallowed += [t for t in WRITE_TOOLS if t not in disallowed]
        notes.append("The owner set you to read only: don't create, change or delete any file, your own "
                     "report and task board included. Read what you need and answer in your reply; if the answer "
                     "needs changes, describe them and say the owner can let you edit files in your settings.")
    folders = access["folders"]
    for folder in folders:
        root = rule_path(folder)
        disallowed += [f"{tool}({root}/**)" for tool in WRITE_TOOLS]
        disallowed += [f"Read({root}/{pattern})" for pattern in SECRET_FILES]
    if folders:
        listed = "\n".join(f"- {folder}" for folder in folders)
        notes.append("The owner lets you read this folder on their computer, outside the project. Read it "
                     "with its full path when the work needs it. Never change anything there, and never "
                     f"read key or password files (.env, keys, credentials):\n{listed}")
    note = "".join(f"\n\n<owner-permissions>\n{n}\n</owner-permissions>" for n in notes)
    return replace(stage, allowed_tools=allowed, disallowed_tools=disallowed, add_dirs=folders,
                   read_only=access["mode"] == "read"), note
