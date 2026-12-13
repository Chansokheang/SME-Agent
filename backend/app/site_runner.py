"""Stage 4's website: the starter template, the live preview and the page screenshots.

The generated website lives in <workspace>/site. Stackee (the stage AI) writes its code;
this module copies the starter template in, runs `next dev` so the owner can try the site
while it is being built, and runs the website self-test (.claude/hooks/site_check.py: logs in
with the test accounts, opens every finished page, saves docs/04-screens/<slug>.jpg and
docs/04-check.json) after each of its turns.
"""

import importlib.util
import json
import os
import re
import secrets
import shutil
import signal
import socket
import subprocess
import sys
import threading
import time
import urllib.request
from collections import deque
from dataclasses import dataclass, field
from pathlib import Path

from . import child_env
from .config import settings
from . import workspace

SITE_TEMPLATE = settings.pipeline_dir / "templates" / "site"
# "UI + dedicated API": the website's sign-in session layer (cookies, token refresh, API client, guards).
SITE_API_TEMPLATE = settings.pipeline_dir / "templates" / "site-api"
# "UI + dedicated API": the separate API service's starter, by language.
SERVICE_TEMPLATES = {"typescript": settings.pipeline_dir / "templates" / "service-ts",
                     "python": settings.pipeline_dir / "templates" / "service-py"}
SETUP_JSON = "docs/04-setup.json"
SERVICE_PORT_FILE = ".claude/service-port"
SERVICE_LOG_FILE = ".claude/service.log"
FIRST_SERVICE_PORT = 4100

# The same helper the self-test uses to run the API service (one place for both).
_spec = importlib.util.spec_from_file_location(
    "service_proc", settings.pipeline_dir / "templates" / "workspace" / ".claude" / "hooks" / "service_proc.py")
service_proc = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(service_proc)
BUILD_JSON = "docs/04-build.json"
BUILD_MD = "docs/04-build.md"
SCREENS_DIR = "docs/04-screens"
CHECK_JSON = "docs/04-check.json"
# Where the self-test finds the running preview and its server output (see site_check.py).
PREVIEW_PORT_FILE = ".claude/preview-port"
PREVIEW_LOG_FILE = ".claude/preview.log"
FIRST_PORT = 3100


def site_path(project_id: str) -> Path:
    return workspace.workspace_path(project_id) / "site"


def read_setup(project_id: str) -> dict:
    raw = workspace.read_text(project_id, SETUP_JSON)
    try:
        return json.loads(raw) if raw else {}
    except json.JSONDecodeError:
        return {}


DESIGN_TOKENS = "docs/03-design/tokens.json"  # UI Design's colours and fonts: written once a design is chosen


def is_quick(project_id: str) -> bool:
    """A quick build (docs/plans/fast-path.md): a website built straight from the plan, with no UI Design
    before it (a team of Plan, Build team and Ship Bot). A landing page designs itself its own way."""
    if read_setup(project_id).get("setup") == "landing":
        return False
    return not (workspace.workspace_path(project_id) / DESIGN_TOKENS).exists()


def ensure_site(project_id: str) -> None:
    """Copies the starter template into site/ on the first build, and keeps a local .env.
    With "UI + dedicated API", also the API service's starter into service/."""
    site = site_path(project_id)
    if not (site / "package.json").exists():
        shutil.copytree(SITE_TEMPLATE, site, dirs_exist_ok=True)
    # Sites started before the vetted motion effects existed get them too (never overwritten).
    effects = site / "src" / "components" / "effects"
    if not effects.exists() and (SITE_TEMPLATE / "src" / "components" / "effects").exists():
        shutil.copytree(SITE_TEMPLATE / "src" / "components" / "effects", effects)
    env = site / ".env"
    if not env.exists() and (site / ".env.example").exists():
        shutil.copy2(site / ".env.example", env)
    setup = read_setup(project_id)
    with_service = setup.get("setup") == "api_service"
    service_env = workspace.workspace_path(project_id) / "service" / ".env"
    # One value for both sides: the API believes the visitor address only the website's server sends.
    proxy = env_value(env, "SITE_PROXY_SECRET") or env_value(service_env, "SITE_PROXY_SECRET") or secrets.token_urlsafe(32)
    # One encryption key for the project, as online (platform_secret): what one side encrypts, the other reads.
    # The API's key wins when it has one: its database holds the encrypted data.
    data_key = env_value(service_env, "DATA_ENCRYPTION_KEY") or env_value(env, "DATA_ENCRYPTION_KEY") or secrets.token_urlsafe(32)
    fill_local_secrets(env, ["AUTH_SECRET", "DATA_ENCRYPTION_KEY"] + (["SITE_PROXY_SECRET"] if with_service else []),
                       {"SITE_PROXY_SECRET": proxy, "DATA_ENCRYPTION_KEY": data_key})
    if with_service:
        ensure_service(project_id, setup.get("api_language") or "typescript", proxy, data_key)


PLACEHOLDER = re.compile(r"dev-only|change-me", re.I)
NEWLINE = chr(10)


def _env_text_value(text: str, name: str) -> str:
    found = re.search(rf"^{name}=(.*)$", text, re.MULTILINE)
    value = found.group(1).strip().strip("'\"") if found else ""
    return "" if not value or PLACEHOLDER.search(value) else value


def env_value(env: Path, name: str) -> str:
    """A real (not placeholder) value of NAME in a .env file, else ""."""
    return _env_text_value(env.read_text(encoding="utf-8", errors="replace"), name) if env.exists() else ""


def fill_local_secrets(env: Path, names: list[str], shared: dict[str, str] | None = None) -> None:
    """Gives a local .env its own random secrets: fills placeholders ("dev-only-...") and missing names.
    A real value already there is never changed (data encrypted with it must stay readable)."""
    text = env.read_text(encoding="utf-8", errors="replace") if env.exists() else ""
    changed = False
    for name in names:
        if _env_text_value(text, name):
            continue
        line = f'{name}="{(shared or {}).get(name) or secrets.token_urlsafe(32)}"'
        pattern = re.compile(rf"^{name}=.*$", re.MULTILINE)
        if pattern.search(text):
            text = pattern.sub(lambda _: line, text, count=1)
        else:
            text = (text.rstrip(NEWLINE) + NEWLINE if text.strip() else "") + line + NEWLINE
        changed = True
    if changed:
        env.write_text(text, encoding="utf-8")


def ensure_service(project_id: str, language: str, proxy_secret: str | None = None, data_key: str | None = None) -> None:
    root = workspace.workspace_path(project_id)
    service = root / "service"
    if not service_proc.exists(root):
        shutil.copytree(SERVICE_TEMPLATES.get(language, SERVICE_TEMPLATES["typescript"]), service, dirs_exist_ok=True)
    env = service / ".env"
    if not env.exists() and (service / ".env.example").exists():
        shutil.copy2(service / ".env.example", env)
    # Local secrets of its own, never the example's.
    fill_local_secrets(env, ["SERVICE_JWT_SECRET", "DATA_ENCRYPTION_KEY", "SITE_PROXY_SECRET"],
                       {"SITE_PROXY_SECRET": proxy_secret or "", "DATA_ENCRYPTION_KEY": data_key or ""})
    # The website's session layer, for sites that don't talk to the API yet (never over existing code).
    site = site_path(project_id)
    if (site / "package.json").exists() and SITE_API_TEMPLATE.exists() and not (site / "src" / "lib" / "api.ts").exists()             and not (site / "src" / "middleware.ts").exists():
        shutil.copytree(SITE_API_TEMPLATE, site, dirs_exist_ok=True)
        # The starter's database client belongs to the API here (the website has no database of its own).
        db_file = site / "src" / "lib" / "db.ts"
        if db_file.exists() and db_file.read_bytes() == (SITE_TEMPLATE / "src" / "lib" / "db.ts").read_bytes():
            db_file.unlink()


def page_slug(path: str) -> str:
    slug = re.sub(r"[\[\]]", "", path.strip("/")).replace("/", "-")
    return slug or "home"


def read_build(project_id: str) -> dict | None:
    raw = workspace.read_text(project_id, BUILD_JSON)
    try:
        return json.loads(raw) if raw else None
    except json.JSONDecodeError:
        return None


def npm_bin() -> str:
    return shutil.which("npm") or "npm"


@dataclass
class Preview:
    project_id: str
    port: int
    status: str = "starting"  # installing | building | starting | running | stopped | failed
    # "dev" while Stackee works on the site (changes show at once); "production" once the build is
    # finished, so the owner reviews exactly what goes online (next build + next start).
    mode: str = "dev"
    process: subprocess.Popen | None = None
    # The separate API service ("UI + dedicated API"), started before the website.
    service: subprocess.Popen | None = None
    service_port: int = 0
    log: deque = field(default_factory=lambda: deque(maxlen=200))
    started_at: float = field(default_factory=time.time)

    @property
    def url(self) -> str:
        return f"http://localhost:{self.port}"


class PreviewManager:
    """One preview server per project, on its own port: `next dev` while the site is being built,
    the production build (`next build` + `next start`) once it is finished."""

    def __init__(self) -> None:
        self.previews: dict[str, Preview] = {}
        self.lock = threading.Lock()
        # Projects Stackee is building right now: their preview stays in dev mode.
        self.working: set[str] = set()

    def wanted_mode(self, project_id: str) -> str:
        build = read_build(project_id) or {}
        return "production" if build.get("status") == "ready" and project_id not in self.working else "dev"

    def set_working(self, project_id: str, working: bool) -> None:
        """A build run starts (dev mode, so changes show at once) or ends (the finished site is
        previewed as its production build). A running preview in the other mode starts again."""
        if working:
            self.working.add(project_id)
        else:
            self.working.discard(project_id)
        current = self.get(project_id)
        # A build run with none running starts one, so the Build team's browser can check its pages (only
        # once the site's packages are in: it never installs under the bot's feet).
        active = current and current.status in ("installing", "building", "starting", "running")
        if working and not active and (site_path(project_id) / "node_modules").is_dir():
            self.start(project_id)
            return
        if current and current.status in ("installing", "building", "starting", "running")                 and current.mode != self.wanted_mode(project_id):
            self.stop(project_id)
            self.start(project_id)

    def get(self, project_id: str) -> Preview | None:
        preview = self.previews.get(project_id)
        if preview and preview.process and preview.process.poll() is not None and preview.status in ("starting", "running"):
            preview.status = "failed" if preview.status == "starting" else "stopped"
        return preview

    def info(self, project_id: str) -> dict:
        preview = self.get(project_id)
        # A separate API service ("UI + dedicated API"): it starts and stops with the website.
        has_api = service_proc.exists(workspace.workspace_path(project_id))
        if not preview:
            return {"status": "stopped", "mode": self.wanted_mode(project_id), "url": None, "api_url": None,
                    "port": None, "api_port": None, "has_api": has_api, "log": []}
        running = preview.status == "running"
        up = preview.status in ("installing", "building", "starting", "running")
        return {
            "status": preview.status,
            "mode": preview.mode,
            "url": preview.url if running else None,
            # "UI + dedicated API": where its own API answers (its docs are at /docs), to try it directly.
            "api_url": f"http://localhost:{preview.service_port}" if running and preview.service_port else None,
            # The ports it holds on this computer, while it runs or starts (the servers list shows them).
            "port": preview.port if up else None,
            "api_port": preview.service_port if up and preview.service_port else None,
            "has_api": has_api,
            "log": list(preview.log)[-40:],
        }

    def _free_port(self) -> int:
        used = {p.port for p in self.previews.values() if p.status not in ("stopped", "failed")}
        port = FIRST_PORT
        while True:
            if port not in used:
                with socket.socket() as probe:
                    if probe.connect_ex(("127.0.0.1", port)) != 0:
                        return port
            port += 1

    def restart_if_running(self, project_id: str) -> None:
        """After the owner changes a key: a running preview starts again with the new values."""
        current = self.get(project_id)
        if current and current.status in ("installing", "building", "starting", "running"):
            self.stop(project_id)
            self.start(project_id)

    def start(self, project_id: str) -> dict:
        with self.lock:
            current = self.get(project_id)
            if current and current.status in ("installing", "building", "starting", "running"):
                return self.info(project_id)
            ensure_site(project_id)
            preview = Preview(project_id=project_id, port=self._free_port(), mode=self.wanted_mode(project_id))
            self.previews[project_id] = preview
        threading.Thread(target=self._run, args=(preview,), daemon=True).start()
        return self.info(project_id)

    def _pump(self, preview: Preview, stream) -> None:
        # Keep reading whatever happens to the log file: an unread pipe would stall the website preview.
        log_path = workspace.workspace_path(preview.project_id) / PREVIEW_LOG_FILE
        try:
            log = open(log_path, "w", encoding="utf-8", errors="replace")
        except OSError:
            log = None
        try:
            for line in stream:
                preview.log.append(line.rstrip())
                if log:
                    try:
                        log.write(line)
                        log.flush()
                    except OSError:
                        log = None
        except (OSError, ValueError):
            pass  # the preview stopped and its output closed
        finally:
            if log:
                log.close()

    def _ready(self, preview: Preview) -> None:
        preview.status = "running"
        (workspace.workspace_path(preview.project_id) / PREVIEW_PORT_FILE).write_text(str(preview.port))

    def _start_service(self, preview: Preview) -> dict[str, str]:
        """Installs (first time) and starts the API service; returns the settings that point the website at it."""
        root = workspace.workspace_path(preview.project_id)
        if not service_proc.exists(root):
            return {}
        if not service_proc.installed(root):
            preview.status = "installing"
            done = subprocess.run(["node", ".claude/hooks/service.cjs", "install"], cwd=root,
                                  env=child_env.safe_env({"GAGESITE_PYTHON": sys.executable}),
                                  capture_output=True, text=True, encoding="utf-8", errors="replace")
            preview.log.extend(("[api] " + line for line in (done.stdout + done.stderr).splitlines()[-20:]))
            if done.returncode != 0:
                raise RuntimeError("the API service's packages could not be installed")
        port = FIRST_SERVICE_PORT
        while True:
            with socket.socket() as probe:
                if probe.connect_ex(("127.0.0.1", port)) != 0:
                    break
            port += 1
        log = open(root / SERVICE_LOG_FILE, "w", encoding="utf-8", errors="replace")
        preview.service = service_proc.start(root, port, log, reload=preview.mode == "dev",
                                             extra_env={"ALLOWED_ORIGINS": f"http://localhost:{preview.port}",
                                                        **self._keys(preview.project_id)})
        url = f"http://localhost:{port}"
        if not service_proc.wait_healthy(url, preview.service):
            log.close()
            raise RuntimeError("the API service did not start (see its log)")
        preview.service_port = port
        (root / SERVICE_PORT_FILE).write_text(str(port))
        preview.log.append(f"[api] API service running on {url}")
        return {"API_URL": url, "NEXT_PUBLIC_API_URL": url}

    @staticmethod
    def _keys(project_id: str) -> dict[str, str]:
        from . import project_keys

        return project_keys.run_env(project_id)

    def _run(self, preview: Preview) -> None:
        site = site_path(preview.project_id)
        # STACKEE_PREVIEW: the website may be shown inside Stackee's window (next.config.ts framing rules).
        env = child_env.safe_env({"PORT": str(preview.port), "NEXT_TELEMETRY_DISABLED": "1", "STACKEE_PREVIEW": "1"})
        # The owner's keys (a model's address and key, an email key...): only the running website
        # gets the values, never the AI's runs or any file in the workspace.
        from . import project_keys

        env.update(project_keys.run_env(preview.project_id))
        try:
            env.update(self._start_service(preview))
            if not (site / "node_modules").is_dir():
                preview.status = "installing"
                done = subprocess.run([npm_bin(), "install", "--no-audit", "--no-fund"], cwd=site, env=env,
                                      capture_output=True, text=True, encoding="utf-8", errors="replace")
                preview.log.extend((done.stdout + done.stderr).splitlines()[-30:])
                if done.returncode != 0:
                    preview.status = "failed"
                    return
            if preview.mode == "production" and not self._build(preview, site, env):
                if preview.status == "stopped":  # stopped (or switched back to dev) while building
                    return
                preview.mode = "dev"  # the finished site can still be tried, as in development
            preview.status = "starting"
            preview.process = subprocess.Popen(
                [npm_bin(), "run", "dev" if preview.mode == "dev" else "start", "--", "-p", str(preview.port)],
                cwd=site, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                text=True, encoding="utf-8", errors="replace",
                creationflags=(subprocess.CREATE_NEW_PROCESS_GROUP | subprocess.CREATE_NO_WINDOW) if os.name == "nt" else 0,
                start_new_session=os.name != "nt",
            )
            threading.Thread(target=self._pump, args=(preview, preview.process.stdout), daemon=True).start()
            deadline = time.time() + 120
            while time.time() < deadline and preview.process.poll() is None:
                try:
                    urllib.request.urlopen(preview.url, timeout=60)
                    self._ready(preview)
                    return
                except urllib.error.HTTPError:  # the server answers (even with an error page): it's up
                    self._ready(preview)
                    return
                except Exception:
                    time.sleep(1.5)
            preview.status = "failed"
        except Exception as exc:
            preview.log.append(f"Could not start the preview: {exc}")
            preview.status = "failed"

    def _build(self, preview: Preview, site: Path, env: dict) -> bool:
        """The production build of the finished site (what Vercel builds too). False if it fails."""
        preview.status = "building"
        preview.log.append("Building the final version of the website...")
        try:
            done = subprocess.run([npm_bin(), "run", "build"], cwd=site, env=env, capture_output=True, text=True,
                                  encoding="utf-8", errors="replace", timeout=900,
                                  creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0)
        except subprocess.TimeoutExpired:
            preview.log.append("The final version took too long to build: showing the development version.")
            return False
        preview.log.extend((done.stdout + done.stderr).splitlines()[-30:])
        if done.returncode != 0:
            preview.log.append("The final version could not be built: showing the development version.")
            return False
        return preview.status == "building"  # not stopped meanwhile

    def stop(self, project_id: str) -> None:
        preview = self.previews.get(project_id)
        if not preview:
            return
        process = preview.process
        if process and process.poll() is None:
            if os.name == "nt":  # npm -> node -> next: end the whole tree
                subprocess.run(["taskkill", "/T", "/F", "/PID", str(process.pid)], capture_output=True)
            else:
                os.killpg(process.pid, signal.SIGTERM)
        service_proc.stop(preview.service)
        preview.service = None
        preview.status = "stopped"
        (workspace.workspace_path(project_id) / PREVIEW_PORT_FILE).unlink(missing_ok=True)
        (workspace.workspace_path(project_id) / SERVICE_PORT_FILE).unlink(missing_ok=True)

    def stop_all(self) -> None:
        for project_id in list(self.previews):
            self.stop(project_id)


previews = PreviewManager()


def _command_lines() -> list[tuple[int, str]]:
    """Every process on this computer with its command line ([] when they can't be listed)."""
    try:
        if os.name == "nt":
            out = subprocess.run(
                ["powershell", "-NoProfile", "-NonInteractive", "-Command",
                 "Get-CimInstance Win32_Process | ForEach-Object { \"$($_.ProcessId)`t$($_.CommandLine)\" }"],
                capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=30).stdout
            pairs = (line.partition("	") for line in out.splitlines())
        else:
            out = subprocess.run(["ps", "-eo", "pid=,args="], capture_output=True, text=True, timeout=30).stdout
            pairs = (line.strip().partition(" ") for line in out.splitlines())
    except (OSError, subprocess.SubprocessError):
        return []
    return [(int(pid), cmd) for pid, _, cmd in pairs if pid.strip().isdigit()]


def stop_strays(project_id: str) -> int:
    """End what still runs from a team's own folder that Stackee lost track of, such as a website preview
    a backend started before it restarted: it keeps the folder's files open, so the team can't be removed.
    Only for the folder Stackee made, never one the owner picked (their own servers may run there)."""
    if workspace.has_own_folder(project_id):
        return 0
    folder = str(workspace.workspace_path(project_id).resolve())
    norm = (lambda text: text.replace("/", "\\").lower()) if os.name == "nt" else (lambda text: text)
    needle = norm(folder)
    found = [pid for pid, cmd in _command_lines() if pid != os.getpid() and needle in norm(cmd)]
    for pid in found:
        try:
            if os.name == "nt":
                subprocess.run(["taskkill", "/T", "/F", "/PID", str(pid)], capture_output=True, timeout=15)
            else:
                os.kill(pid, signal.SIGTERM)
        except (OSError, subprocess.SubprocessError):
            pass
    return len(found)


def read_check(project_id: str) -> dict | None:
    raw = workspace.read_text(project_id, CHECK_JSON)
    try:
        return json.loads(raw) if raw else None
    except json.JSONDecodeError:
        return None


FEATURES_JSON = "docs/04-features.json"


def read_features(project_id: str) -> dict | None:
    """The feature tests' last results (the self-test's final run, or `site:features`), each with the plan's
    name for its feature: {passed, failed, skipped, missing, partial, checked_at, results}. None before any."""
    try:
        report = json.loads(workspace.read_text(project_id, FEATURES_JSON) or "null")
        plan = json.loads(workspace.read_text(project_id, "docs/01-scope.json") or "{}")
    except json.JSONDecodeError:
        return None
    if not isinstance(report, dict):
        return None
    names = {f.get("id"): f.get("name") for f in plan.get("features") or [] if isinstance(f, dict)}
    results = [{"feature": r.get("feature") or "", "name": names.get(r.get("feature")) or r.get("file") or "",
                "status": r.get("status"), "problem": str(r.get("problem") or "")[:600],
                "proves": [str(x) for x in r.get("proves") or []][:6]}
               for r in report.get("results") or [] if isinstance(r, dict)]
    return {"checked_at": report.get("checked_at"), "partial": bool(report.get("partial")),
            "passed": sum(r["status"] == "passed" for r in results),
            "failed": sum(r["status"] == "failed" for r in results),
            "skipped": sum(r["status"] == "skipped" for r in results),
            "missing": [{"feature": m.get("feature"), "name": m.get("name")} for m in report.get("missing") or []
                        if isinstance(m, dict)],
            "results": results}


def run_check(project_id: str, timeout: int = 900) -> dict | None:
    """Runs the website self-test (which also saves the page screenshots); returns its report."""
    script = workspace.workspace_path(project_id) / ".claude" / "hooks" / "site_check.py"
    if not script.exists() or not (site_path(project_id) / "node_modules").is_dir():
        return None
    try:
        subprocess.run([sys.executable, str(script)], cwd=workspace.workspace_path(project_id), capture_output=True,
                       timeout=timeout)
    except subprocess.TimeoutExpired:
        return None
    return read_check(project_id)
