"""Online Stackees (docs/plans/hosted-stackee.md): for the people on the owner's list (HUB_ONLINE_EMAILS), a
Stackee of their own on this server, so they can use the AI assistant without a PC. Each is one Docker
container from the backend image:

- its own files only: <HUB_INSTANCES_DIR>/<user id>/data (database, encryption key, workspaces) and
  /claude (Claude Code's own files); nothing else of this server, and never Docker's socket;
- its own port on 127.0.0.1, which only the hub uses;
- its own secret (its HUB_SECRET, in an env file next to its data, not on a command line): the hub signs that
  user's requests with it, so no one else, another user's Stackee included, can reach it around the hub;
- limits on memory, CPU and processes, no extra privileges, and a restart if it crashes.

Only the hub runs Docker. The containers keep running when the hub restarts.
"""

import secrets
import subprocess
from pathlib import Path

import httpx
from sqlmodel import Session, select

from . import signing
from .config import settings
from .db import Instance, User

PORT_INSIDE = 8001  # where Stackee listens inside its container (backend/Dockerfile)


def name(user_id: str) -> str:
    return f"stackee-u-{user_id}"


def emails() -> set[str]:
    return {e.strip().lower() for e in settings.online_emails.split(",") if e.strip()}


def allowed(user: User) -> bool:
    """On the owner's list, and online use is set up on this hub. Never the owner: theirs is HUB_OWNER_INSTANCE."""
    return bool(settings.instances_dir) and not user.is_owner and user.email.lower() in emails()


def of(session: Session, user: User) -> Instance | None:
    return session.get(Instance, user.id)


def address(instance: Instance) -> str:
    return f"http://127.0.0.1:{instance.port}"


def _ports() -> range:
    low, _, high = settings.instance_ports.partition("-")
    return range(int(low), int(high or low) + 1)


def _free_port(session: Session) -> int:
    taken = set(session.exec(select(Instance.port)).all())
    for port in _ports():
        if port not in taken:
            return port
    raise RuntimeError("No free port left for another online Stackee (HUB_INSTANCE_PORTS).")


def folder(user_id: str) -> Path:
    return Path(settings.instances_dir) / user_id


def _docker(*args: str, timeout: float = 120) -> subprocess.CompletedProcess:
    return subprocess.run([settings.docker, *args], capture_output=True, text=True, encoding="utf-8",
                          errors="replace", timeout=timeout)


def _write_env(instance: Instance) -> Path:
    """The container's settings that must not show in a process list (docker run's command line)."""
    path = folder(instance.user_id) / "hub.env"
    path.write_text(f"HUB_SECRET={instance.secret}\n", encoding="utf-8")
    try:
        path.chmod(0o600)
    except OSError:
        pass
    return path


def run_command(instance: Instance) -> list[str]:
    """`docker run` for this user's Stackee (without the docker command itself)."""
    home = folder(instance.user_id)
    mounts = ["-v", f"{home / 'data'}:/data", "-v", f"{home / 'claude'}:/home/builder/.claude"]
    if settings.instance_code:  # trying it on a PC: this repo's backend code, read-only
        code = Path(settings.instance_code)
        for here, there in [(code / "backend" / "app", "/app/app"), (code / "backend" / "image_mcp.py", "/app/image_mcp.py"),
                            (code / "backend" / "browser_mcp.py", "/app/browser_mcp.py"), (code / "pipeline", "/pipeline")]:
            mounts += ["-v", f"{here}:{there}:ro"]
    return ["run", "-d", "--name", name(instance.user_id), "--restart", "unless-stopped",
            "--label", f"stackee.user={instance.user_id}",
            "-p", f"127.0.0.1:{instance.port}:{PORT_INSIDE}",
            "--env-file", str(home / "hub.env"), "-e", "BIND_HOST=0.0.0.0", "-e", f"BACKEND_PORT={PORT_INSIDE}",
            "-e", "HOSTED=1",
            "--memory", settings.instance_memory, "--memory-swap", settings.instance_memory,
            "--cpus", settings.instance_cpus, "--pids-limit", str(settings.instance_pids),
            "--security-opt", "no-new-privileges", "--cap-drop", "ALL",
            *mounts, settings.instance_image]


def create(session: Session, user: User) -> Instance:
    """Makes this user's online Stackee (its row, folders and secret) and starts it. Once per user."""
    instance = of(session, user)
    if instance is None:
        instance = Instance(user_id=user.id, port=_free_port(session), secret=secrets.token_urlsafe(32))
        session.add(instance)
        session.commit()
        session.refresh(instance)
    start(instance)
    return instance


def state(instance: Instance) -> str:
    """"running", "stopped" or "missing" (no container yet, or it was removed)."""
    done = _docker("inspect", "-f", "{{.State.Running}}", name(instance.user_id), timeout=30)
    if done.returncode != 0:
        return "missing"
    return "running" if done.stdout.strip() == "true" else "stopped"


def start(instance: Instance) -> str | None:
    """Starts it, making the container when there is none. None, or what went wrong."""
    home = folder(instance.user_id)
    (home / "data").mkdir(parents=True, exist_ok=True)
    (home / "claude").mkdir(parents=True, exist_ok=True)
    _write_env(instance)
    now = state(instance)
    if now == "running":
        return None
    done = _docker("start", name(instance.user_id)) if now == "stopped" else _docker(*run_command(instance))
    return None if done.returncode == 0 else (done.stderr.strip() or done.stdout.strip() or "Docker said no.")[:500]


def stop(instance: Instance) -> None:
    """Stops it and keeps its files (the owner took this user off the list)."""
    _docker("stop", name(instance.user_id), timeout=60)


async def ready(instance: Instance) -> bool:
    """It answers the hub (a signed request, as every one the hub passes on)."""
    path = "/api/busy"
    try:
        async with httpx.AsyncClient(timeout=3) as client:
            answer = await client.get(address(instance) + path,
                                      headers=signing.headers(instance.secret, instance.user_id, "GET", path))
    except httpx.HTTPError:
        return False
    return answer.status_code == 200
