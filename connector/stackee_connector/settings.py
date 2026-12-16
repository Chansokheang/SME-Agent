"""The connector's own settings file: which hub, this PC's token for it, this PC's Stackee, and the folders the
web may browse. In your home folder (`.stackee/connector.json`), readable only by you."""

import json
import os
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from pathlib import Path

LOCAL_STACKEE = "http://127.0.0.1:8001"


def path() -> Path:
    custom = os.environ.get("STACKEE_CONNECTOR_CONFIG")
    return Path(custom) if custom else Path.home() / ".stackee" / "connector.json"


@dataclass
class Settings:
    hub: str = ""
    token: str = ""  # proves to the hub that this is your PC; keep it private
    # Your Stackee's own key for the hub (its phone chats through the hub's Telegram bot); keep it private
    instance_key: str = ""
    stackee: str = LOCAL_STACKEE
    # Folders the web's folder browser may show (and their subfolders). Empty: your home folder.
    folders: list[str] = field(default_factory=list)

    def roots(self) -> list[Path]:
        chosen = [Path(f) for f in self.folders] or [Path.home()]
        return [p.resolve() for p in chosen if p.is_dir()]


def load() -> Settings:
    try:
        data = json.loads(path().read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return Settings()
    known = Settings.__dataclass_fields__
    return Settings(**{k: v for k, v in data.items() if k in known})


def save(settings: Settings) -> None:
    target = path()
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(asdict(settings), indent=2), encoding="utf-8")
    try:
        os.chmod(target, 0o600)  # only you (on Windows the home folder is already private)
    except OSError:
        pass


def state_path() -> Path:
    return path().with_name("connector-state.json")


def write_state(connected: bool, message: str) -> None:
    """How the link is doing, for Stackee's Settings (it starts this connector and shows this)."""
    try:
        state_path().parent.mkdir(parents=True, exist_ok=True)
        state_path().write_text(json.dumps({"connected": connected, "message": message, "pid": os.getpid(),
                                            "at": datetime.now(timezone.utc).isoformat()}), encoding="utf-8")
    except OSError:
        pass
