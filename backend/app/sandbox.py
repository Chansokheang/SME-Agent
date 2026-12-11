"""The bots' computer: a Linux box per project (a Docker container) where a bot with its "Use a computer"
switch on runs its commands (installs, builds, tests, scripts) instead of on the owner's computer.

- The bot itself still runs here (Claude or Codex, with its sign-in); only its commands go into the box,
  through the `sandbox` tool (`run`), served by `sandbox_mcp.py` (`serve` below). The shell on this
  computer stays closed to it.
- The box sees only the project's folder, at /work. Its own packages (node_modules of the site, the
  API and the repository copy) live in Docker volumes, so Linux packages never land in the folder the
  website preview on this computer uses. It runs as a normal user with no Linux privileges, a read-only
  system, and caps on processor, memory and processes.
- Its only way out is the filtering proxy (pipeline/templates/sandbox/proxy.py): public sites on ports 80
  and 443. The box's own network has no route out, so it can't reach Stackee's server, the owner's
  computer or their local network.
- One box per project, shared by its bots. Started when a bot first runs a command, stopped after IDLE
  with no run of the project (`reap`), removed with its volumes by `reset`.
- Each command is logged per bot (steps.json) for the bot's live view.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import threading
import time
from datetime import datetime, timezone
from pathlib import Path

from .config import settings

SERVER = "sandbox"  # the bot's tool is mcp__sandbox__run
IMAGE = "stackee-sandbox:1"
IMAGE_DIR = Path(__file__).resolve().parents[2] / "pipeline" / "templates" / "sandbox"
LAUNCHER = Path(__file__).resolve().parents[1] / "sandbox_mcp.py"
NETWORK = "stackee-sandbox-net"
PROXY = "stackee-sandbox-proxy"
PROXY_PORT = 3128
ROOT = settings.data_dir / "bot-sandbox"
CODE_DIRS = ("site", "service", "repo")
# Folders of a code folder that hold its installed packages: kept in volumes, never in the project folder.
PACKAGE_DIRS = ("node_modules",)  # Python's environment: UV_PROJECT_ENVIRONMENT, in the box's home
LIMITS = ["--cpus", "2", "--memory", "4g", "--memory-swap", "4g", "--pids-limit", "512"]
IDLE = 20 * 60  # seconds a box stays up with no run of its project
DEFAULT_TIMEOUT, MAX_TIMEOUT = 120, 900  # seconds a command may take
OUTPUT_HEAD, OUTPUT_TAIL = 2_000, 10_000  # characters of a command's output the bot gets back
BOX_VERSION = "4"  # bump when run_args changes, so existing boxes are made again
KEY = re.compile(r"^[A-Za-z0-9_-]{1,80}$")
NO_WINDOW = subprocess.CREATE_NO_WINDOW if sys.platform == "win32" else 0

_lock = threading.Lock()
_building: dict = {"state": "idle", "error": None, "at": None}


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _docker(*args: str, timeout: float = 60, check: bool = False) -> subprocess.CompletedProcess:
    exe = shutil.which("docker") or "docker"
    return subprocess.run([exe, *args], capture_output=True, text=True, encoding="utf-8", errors="replace",
                          timeout=timeout, check=check, creationflags=NO_WINDOW)


def name(project_id: str) -> str:
    if not KEY.match(project_id):
        raise ValueError("bad project")
    return f"stackee-sbx-{project_id.lower()}"


def volume(project_id: str, part: str) -> str:
    return f"{name(project_id)}-{part}"


# ---------- can it work here ----------

_seen: dict = {"at": 0.0, "problem": None}


def problem(fresh: bool = False) -> str | None:
    """Why bots can't have a computer here, in plain words. None: they can. Cached for a minute."""
    if not fresh and time.time() - _seen["at"] < 60:
        return _seen["problem"]
    found: str | None
    if not shutil.which("docker"):
        found = "Docker isn't installed on this computer (install Docker Desktop, then try again)."
    else:
        try:
            info = _docker("info", "--format", "{{.OSType}}", timeout=20)
            if info.returncode != 0:
                found = "Docker isn't running (start Docker Desktop, then try again)."
            elif info.stdout.strip() != "linux":
                found = "Docker runs Windows containers; switch Docker Desktop to Linux containers."
            elif _docker("image", "inspect", IMAGE, timeout=20).returncode != 0:
                found = "The bots' computer isn't set up yet (Set up the computer, in a bot's settings)."
            else:
                found = None
        except (OSError, subprocess.TimeoutExpired):
            found = "Docker didn't answer (restart Docker Desktop, then try again)."
    _seen.update(at=time.time(), problem=found)
    return found


def build_state() -> dict:
    return dict(_building)


def build() -> None:
    """Builds the image (the owner pressed Set up). Downloads the base images once. Runs in a thread."""
    if _building["state"] == "building":
        return
    _building.update(state="building", error=None, at=_now())
    try:
        done = _docker("build", "-t", IMAGE, str(IMAGE_DIR), timeout=30 * 60)
        if done.returncode != 0:
            _building.update(state="failed", error=(done.stderr or done.stdout).strip()[-600:])
        else:
            _building.update(state="done")
    except (OSError, subprocess.TimeoutExpired) as e:
        _building.update(state="failed", error=str(e)[:600])
    problem(fresh=True)


# ---------- the network and its proxy ----------

def _ensure_network() -> None:
    if _docker("network", "inspect", NETWORK, timeout=20).returncode != 0:
        _docker("network", "create", "--internal", "--label", "stackee.sandbox=1", NETWORK, timeout=30, check=True)
    state = _docker("inspect", "--format", "{{.State.Running}}", PROXY, timeout=20)
    if state.returncode == 0 and state.stdout.strip() == "true":
        return
    if state.returncode == 0:
        _docker("rm", "-f", PROXY, timeout=30)
    _docker("run", "-d", "--name", PROXY, "--label", "stackee.sandbox=1", "--restart", "unless-stopped",
            "--cap-drop", "ALL", "--security-opt", "no-new-privileges", "--read-only",
            "--memory", "256m", "--pids-limit", "128",
            IMAGE, "python3", "/opt/stackee/proxy.py", str(PROXY_PORT), timeout=60, check=True)
    # On Docker's normal network (its way out) and on the boxes' network (where they reach it).
    _docker("network", "connect", NETWORK, PROXY, timeout=30, check=True)


# ---------- a project's box ----------

def package_mounts(workspace: Path) -> list[str]:
    """The package folders kept in volumes: one per existing code folder and kind ("site/node_modules")."""
    return [f"{d}/{p}" for d in CODE_DIRS if (workspace / d).is_dir() for p in PACKAGE_DIRS]


# Files that hold keys and passwords: the box sees them empty (its way out could carry them off).
SECRET = re.compile(r"^(\.env(\..+)?|\.npmrc|\.pypirc|\.netrc|id_(rsa|ed25519|ecdsa)|credentials\.json|"
                    r"service-account.*\.json|.*\.(pem|key|p12|pfx))$", re.IGNORECASE)
NOT_SECRET = re.compile(r"\.(example|sample|template|dist)$", re.IGNORECASE)
SKIP_DIRS = {"node_modules", ".git", ".next", ".venv", "venv", "__pycache__", "dist", "build", ".turbo", ".cache"}
EMPTY = ROOT / "hidden" / "empty"


def hidden_paths(workspace: Path, depth: int = 5) -> tuple[list[str], list[str]]:
    """What the box must not read or change, relative to the project folder: secret files (shown empty)
    and git folders (read-only, so nothing there can make git on this computer run a program)."""
    secrets: list[str] = []
    gits: list[str] = []
    root = str(workspace)
    for here, dirs, files in os.walk(workspace):
        rel = os.path.relpath(here, root).replace("\\", "/")
        rel = "" if rel == "." else rel + "/"
        if ".git" in dirs:
            gits.append(rel + ".git")
        dirs[:] = [d for d in dirs if d not in SKIP_DIRS and rel.count("/") < depth]
        secrets += [rel + f for f in files if SECRET.match(f) and not NOT_SECRET.search(f)]
    return sorted(secrets)[:200], sorted(gits)[:50]


def shape(workspace: Path) -> str:
    """What the box's mounts depend on: when it changes (a new folder, a new .env), the box is made again."""
    parts = [*package_mounts(workspace), "|", *(x for group in hidden_paths(workspace) for x in [*group, "|"])]
    return hashlib.sha1("/".join(parts).encode()).hexdigest()[:16]


def run_args(project_id: str, workspace: Path) -> list[str]:
    """`docker run` arguments for the project's box."""
    box = name(project_id)
    mounts = package_mounts(workspace)
    secrets, gits = hidden_paths(workspace)
    proxy = f"http://{PROXY}:{PROXY_PORT}"
    args = [
        "run", "-d", "--name", box, "--hostname", "sandbox",
        "--label", "stackee.sandbox=1", "--label", f"stackee.project={project_id}",
        "--label", f"stackee.mounts={shape(workspace)}", "--label", f"stackee.box={BOX_VERSION}",
        "--network", NETWORK,
        "--user", "1000:1000", "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
        "--read-only", "--tmpfs", "/tmp:rw,exec,nosuid,size=1g",
        *LIMITS,
        "--mount", f"type=bind,source={workspace},target=/work",
        "--mount", f"type=volume,source={volume(project_id, 'home')},target=/home/bot",
    ]
    for path in mounts:
        args += ["--mount", f"type=volume,source={volume(project_id, path.replace('/', '-'))},target=/work/{path}"]
    for path in secrets:
        args += ["--mount", f"type=bind,source={EMPTY},target=/work/{path},readonly"]
    for path in gits:
        args += ["--mount", f"type=bind,source={workspace / path},target=/work/{path},readonly"]
    for key in ("HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy"):
        args += ["-e", f"{key}={proxy}"]
    # The project folder belongs to this computer's user, not the box's: let git work in it anyway.
    # Files keep this computer's line endings, so git there shouldn't call them changed.
    args += ["-e", "GIT_CONFIG_COUNT=2", "-e", "GIT_CONFIG_KEY_0=safe.directory", "-e", "GIT_CONFIG_VALUE_0=*",
             "-e", "GIT_CONFIG_KEY_1=core.autocrlf", "-e", "GIT_CONFIG_VALUE_1=input",
             "-e", "UV_PROJECT_ENVIRONMENT=/home/bot/venv", "-e", "GIT_OPTIONAL_LOCKS=0"]
    args += ["-e", "NO_PROXY=localhost,127.0.0.1", "-e", "no_proxy=localhost,127.0.0.1", IMAGE, "sleep", "infinity"]
    return args


def _own_volumes(project_id: str, mounts: list[str]) -> None:
    """New volumes belong to root: hand them to the box's user (a one-off container, before the box starts)."""
    paths = ["home", *(m.replace("/", "-") for m in mounts)]
    args = ["run", "--rm", "--user", "0:0", "--network", "none"]
    for i, part in enumerate(paths):
        args += ["--mount", f"type=volume,source={volume(project_id, part)},target=/v/{i}"]
    _docker(*args, IMAGE, "chown", "1000:1000", *(f"/v/{i}" for i in range(len(paths))), timeout=120, check=True)


def _inspect(box: str) -> dict | None:
    done = _docker("inspect", box, timeout=20)
    if done.returncode != 0:
        return None
    try:
        return json.loads(done.stdout)[0]
    except (ValueError, IndexError):
        return None


def ensure(project_id: str, workspace: Path) -> str:
    """The project's box, running (made or started as needed). Raises RuntimeError in plain words."""
    trouble = problem()
    if trouble:
        raise RuntimeError(trouble)
    box = name(project_id)
    with _lock:
        _ensure_network()
        found = _inspect(box)
        mounts = package_mounts(workspace)
        labels = (found or {}).get("Config", {}).get("Labels") or {}
        EMPTY.parent.mkdir(parents=True, exist_ok=True)
        if not EMPTY.exists() or EMPTY.stat().st_size:
            EMPTY.write_bytes(b"")
        if found and (labels.get("stackee.mounts") != shape(workspace) or labels.get("stackee.box") != BOX_VERSION
                      or found.get("Config", {}).get("Image") != IMAGE):
            _docker("rm", "-f", box, timeout=60)  # a new code folder (or a new image): make it again
            found = None
        if not found:
            _own_volumes(project_id, mounts)
            _docker(*run_args(project_id, workspace), timeout=120, check=True)
        elif not found.get("State", {}).get("Running"):
            _docker("start", box, timeout=60, check=True)
    touch(project_id)
    return box


def touch(project_id: str) -> None:
    path = ROOT / project_id / "used.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps({"at": time.time()}), encoding="utf-8")


def running_boxes() -> list[str]:
    done = _docker("ps", "--filter", "label=stackee.project", "--format", "{{.Label \"stackee.project\"}}", timeout=20)
    return [line.strip() for line in done.stdout.splitlines() if line.strip()] if done.returncode == 0 else []


def reap(busy) -> None:
    """Stops boxes idle for IDLE with no run of their project (busy(project_id) False). Every minute."""
    if problem():
        return
    for project_id in running_boxes():
        try:
            used = json.loads((ROOT / project_id / "used.json").read_text(encoding="utf-8")).get("at", 0)
        except (OSError, ValueError):
            used = 0
        if time.time() - float(used) < IDLE:
            continue
        try:
            if not busy(project_id):
                _docker("stop", "-t", "5", name(project_id), timeout=60)
        except Exception:  # noqa: BLE001 - one box never stops the rest
            continue


def reset(project_id: str) -> None:
    """Removes the project's box and its volumes (installed packages, its home folder)."""
    box = name(project_id)
    _docker("rm", "-f", box, timeout=60)
    listed = _docker("volume", "ls", "--quiet", "--filter", f"name={box}-", timeout=30)
    gone = [v for v in listed.stdout.split() if v.startswith(f"{box}-")]
    if gone:
        _docker("volume", "rm", "-f", *gone, timeout=60)


# ---------- running a command ----------

def folder_in_box(folder: str) -> str | None:
    """'site' -> '/work/site'. None for anything outside the project folder."""
    parts = [p for p in re.split(r"[\\/]+", (folder or "").strip()) if p not in ("", ".")]
    if any(p == ".." for p in parts):
        return None
    if parts[:1] == ["work"]:  # "/work/site" given as is
        parts = parts[1:]
    return "/work" + "".join(f"/{p}" for p in parts)


def trim(output: str) -> str:
    if len(output) <= OUTPUT_HEAD + OUTPUT_TAIL:
        return output
    cut = len(output) - OUTPUT_HEAD - OUTPUT_TAIL
    return f"{output[:OUTPUT_HEAD]}\n\n[... {cut} characters left out ...]\n\n{output[-OUTPUT_TAIL:]}"


def run(project_id: str, workspace: Path, command: str, folder: str = "", timeout: int = DEFAULT_TIMEOUT) -> dict:
    """Runs one shell command in the box: {code, output, seconds, timed_out}."""
    command = (command or "").strip()
    if not command:
        raise RuntimeError("There's no command to run.")
    where = folder_in_box(folder)
    if not where:
        raise RuntimeError("The folder must be inside the project folder (like `site` or `repo`).")
    if where != "/work" and not (workspace / where[len("/work/"):]).is_dir():
        raise RuntimeError(f"There's no folder `{where[len('/work/'):]}` in the project.")
    seconds = max(5, min(int(timeout or DEFAULT_TIMEOUT), MAX_TIMEOUT))
    box = ensure(project_id, workspace)
    started = time.time()
    # `timeout` inside the box ends the command itself (ending `docker exec` alone would leave it running).
    exe = shutil.which("docker") or "docker"
    try:
        done = subprocess.run(
            [exe, "exec", "-w", where, box, "timeout", "-k", "5", str(seconds), "bash", "-lc", command],
            capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=seconds + 30,
            creationflags=NO_WINDOW)
        code, output = done.returncode, (done.stdout or "") + (done.stderr or "")
    except subprocess.TimeoutExpired as e:
        code, output = 124, str(e.stdout or "")
    touch(project_id)
    timed_out = code in (124, 137)
    if timed_out:
        output += f"\n[Stopped: it ran longer than {seconds} seconds.]"
    return {"code": code, "output": trim(output.strip()), "seconds": round(time.time() - started, 1),
            "timed_out": timed_out}


# ---------- the live view's steps ----------

def home(project_id: str, key: str) -> Path:
    if not KEY.match(project_id) or not KEY.match(key):
        raise ValueError("bad bot")
    return ROOT / project_id / key


def steps(project_id: str, key: str) -> list[dict]:
    try:
        return json.loads((home(project_id, key) / "steps.json").read_text(encoding="utf-8")).get("steps", [])
    except (OSError, ValueError):
        return []


def log_step(project_id: str, key: str, step: dict) -> None:
    path = home(project_id, key) / "steps.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    found = [*steps(project_id, key), {"at": _now(), **step}][-30:]
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps({"steps": found}, ensure_ascii=False), encoding="utf-8")
    tmp.replace(path)


def mcp_entry(workspace: Path, project_id: str, key: str) -> dict:
    """The bot's MCP server: the launcher, by ids only."""
    return {"command": sys.executable,
            "args": [str(LAUNCHER), "--workspace", str(workspace), "--project", project_id, "--bot", key]}


# What the box can't do, for every bot that has it: it has no browser (and pages served in it can't be
# opened from outside it), so a bot looks at pages with its own browser tools instead.
NO_BROWSER = ("The computer has no browser and can't run one: don't install Playwright, Chrome or system packages "
              "there, and don't start the website in it to look at it (nothing outside the box can open its pages). "
              "To see pages, use your browser tools (browser_*) on the website's preview")


# ---------- the tool server (sandbox_mcp.py) ----------

VERSION = "2025-06-18"
TOOLS = [{
    "name": "run",
    "description": (
        "Run one shell command (bash) on your computer: a Linux box with Node 24 (npm, pnpm), Python 3 with uv, "
        "git and build tools. The project folder is /work there; `folder` picks where it runs (like `site`, "
        "`service` or `repo`; default the project folder). Files you change with your file tools are the same "
        "files. Installed packages (node_modules, Python's environment) stay in the box. It reaches public websites (to install "
        "packages) but not this computer or its network. Returns the exit code and the output."),
    "inputSchema": {
        "type": "object",
        "properties": {
            "command": {"type": "string", "description": "The command, e.g. `npm test` or `npm install && npm run build`."},
            "folder": {"type": "string", "description": "Where to run it, inside the project folder. Default: the project folder."},
            "timeout_seconds": {"type": "integer", "description": f"Up to {MAX_TIMEOUT}. Default {DEFAULT_TIMEOUT}."},
        },
        "required": ["command"],
    },
}]


def _answer(request: dict, project_id: str, key: str, workspace: Path) -> dict | None:
    method, rid = request.get("method"), request.get("id")
    if rid is None:
        return None
    if method == "initialize":
        asked = (request.get("params") or {}).get("protocolVersion")
        result = {"protocolVersion": asked or VERSION, "capabilities": {"tools": {}},
                  "serverInfo": {"name": "stackee-sandbox", "version": "1.0.0"}}
    elif method == "ping":
        result = {}
    elif method == "tools/list":
        result = {"tools": TOOLS}
    elif method == "tools/call":
        params = request.get("params") or {}
        args = params.get("arguments") or {}
        if params.get("name") != "run":
            text, failed = f"There's no tool called {params.get('name')}.", True
        else:
            command, folder = str(args.get("command") or ""), str(args.get("folder") or "")
            try:
                done = run(project_id, workspace, command, folder, int(args.get("timeout_seconds") or DEFAULT_TIMEOUT))
                failed = done["code"] != 0
                text = (f"Exit code {done['code']} after {done['seconds']}s.\n\n{done['output'] or '(no output)'}")
                log_step(project_id, key, {"command": command[:500], "folder": folder or ".", "code": done["code"],
                                           "seconds": done["seconds"], "output": done["output"][-1200:]})
            except (RuntimeError, ValueError, subprocess.CalledProcessError) as e:
                why = str(e) if not isinstance(e, subprocess.CalledProcessError) else (
                    "Docker couldn't start the computer: " + ((e.stderr or "") if isinstance(e.stderr, str) else "").strip()[-300:])
                text, failed = why, True
                log_step(project_id, key, {"command": command[:500], "folder": folder or ".", "code": None,
                                           "seconds": 0, "output": why[:1200]})
        result = {"content": [{"type": "text", "text": text}], "isError": failed}
    else:
        return {"jsonrpc": "2.0", "id": rid, "error": {"code": -32601, "message": f"Unknown method {method}"}}
    return {"jsonrpc": "2.0", "id": rid, "result": result}


def serve(argv: list[str]) -> None:
    """stdio MCP server for one bot's run: --workspace <folder> --project <id> --bot <key>."""
    opts = dict(zip(argv[::2], argv[1::2]))
    workspace, project_id, key = Path(opts["--workspace"]), opts["--project"], opts["--bot"]
    home(project_id, key)  # checks the ids
    sys.stdin.reconfigure(encoding="utf-8")  # type: ignore[union-attr]
    sys.stdout.reconfigure(encoding="utf-8")  # type: ignore[union-attr]
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            request = json.loads(line)
        except ValueError:
            continue
        reply = _answer(request, project_id, key, workspace)
        if reply is not None:
            sys.stdout.write(json.dumps(reply, ensure_ascii=False) + "\n")
            sys.stdout.flush()
