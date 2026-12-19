"""Runs a bot's turn with the Codex CLI (`codex exec --json`) when the bot is set to an OpenAI account.

It plays the same part as `claude -p` in runner.py and publishes the same events, so the browser,
the run history and the lead see no difference. Where Codex differs:

- Stackee's instructions for the step (and the workspace's CLAUDE.md) go in the first message of
  a conversation, inside <gagesite-instructions>; later messages resume the same Codex thread.
- Codex picks its own conversation ids (the thread id), which become the stage's session id.
  A stage last run on Claude can't be resumed by Codex (nor the other way round): the run starts a
  fresh conversation with a recap, as after switching Claude accounts.
- Codex has no Stop hook, so Stackee runs the workspace's end-of-turn check itself after each
  turn, and sends what it finds back into the same thread until the work passes (the check limits
  the rounds itself).
- Runs are sandboxed to the workspace (workspace-write); steps that use a shell also get network
  access (npm), and the research steps get web search. The owner's own Codex config isn't loaded,
  like Claude runs that don't load the owner's plugins.
"""

import json
import os
import queue
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import uuid
from pathlib import Path

from . import bot_browser, image_tool, openai_accounts, work_view
from .config import settings
from .stages import Stage

INSTRUCTIONS_TAG = "gagesite-instructions"
RECAP_INTRO = (
    "<conversation-restarted>\nThis step was worked on earlier in another conversation (for example on another AI "
    "account), so it continues in a fresh one. Everything decided so far is in the project's files: read them before "
    "you answer, and carry on as if nothing happened. Do not mention this to the owner.\n</conversation-restarted>"
)
CHECK_INTRO = (
    "<end-of-turn-check>\nStackee checked your work before ending the turn and found problems. Fix them now, then "
    "finish your turn. Do not mention this check to the owner.\n\n{problems}\n</end-of-turn-check>"
)
MAX_CHECK_ROUNDS = 8  # the check also limits itself; this is only a backstop
THREAD_LOST = ("not found", "no session", "no thread", "no rollout", "could not find")
# The shell Codex wraps each command in: `"C:\...\powershell.exe" -NoProfile -Command '...'`, `bash -lc '...'`.
_SHELL = re.compile(r'^"?[^"\s]*?(powershell|pwsh|cmd|bash|sh)(\.exe)?"?(\s+-(?!Command\b|c\b|lc\b)\w+)*\s+(-Command|/c|-lc|-c)\s+',
                    re.IGNORECASE)


def is_thread(session_id: str | None) -> bool:
    """Codex thread ids are time-ordered UUIDs (version 7); Stackee's Claude sessions are version 4."""
    try:
        return uuid.UUID(session_id or "").version == 7
    except ValueError:
        return False


def _commands(stage: Stage) -> list[str]:
    """The shell commands the step may run (Claude's allow-list: "Bash(npm run site:build)")."""
    if "Bash" in stage.disallowed_tools:
        return []
    found = [re.fullmatch(r"Bash\((.*)\)", tool) for tool in stage.allowed_tools]
    return [m.group(1).rstrip(":*").strip() for m in found if m] or (["any"] if "Bash" in stage.allowed_tools else [])


def _uses_shell(stage: Stage) -> bool:
    return bool(_commands(stage))


def _tool_rules(stage: Stage) -> str:
    """Codex can't be limited to a list of tools the way Claude is: say the step's limits in words."""
    commands = _commands(stage)
    if commands == ["any"]:
        run = "You may run shell commands in this folder."
    elif commands:
        run = ("Besides reading and writing files, run only these commands (with their arguments): "
               + "; ".join(f"`{c}`" for c in commands) + ".")
    else:
        run = "Use the shell only to read, search and write files in this folder: don't install or run anything else."
    web = " You may search the web." if _uses_web(stage) else " Don't browse the web."
    images = ""
    if _makes_images(stage):
        images = (" You may make images with your built-in image generation tool, and copy each file it saves (under "
                  "your CODEX_HOME's `generated_images` folder) into your folder's `images/`: that is the one place "
                  "outside this folder you may read.")
    return (f"<tool-rules>\n{run}{web}{images} Never read or change files outside this folder, and never read "
            "`.uploads/` unless the owner's message names a file in it.\n</tool-rules>")


def _makes_images(stage: Stage) -> bool:
    """A bot the owner made with "Generate images" on, running on Codex: it keeps Codex's image tool."""
    return image_tool.CODEX_TOOL in stage.allowed_tools


def _uses_web(stage: Stage) -> bool:
    return not any(name in ("WebFetch", "WebSearch") for name in stage.disallowed_tools) and any(
        tool.startswith(("WebFetch", "WebSearch")) for tool in stage.allowed_tools)


def _toml(value) -> str:
    """A value for `-c key=value` (TOML): strings and lists as JSON, which TOML reads the same."""
    if isinstance(value, dict):
        return "{" + ", ".join(f"{json.dumps(k)} = {_toml(v)}" for k, v in value.items()) + "}"
    return json.dumps(value)


def mcp_options(mcp_config: str) -> list[str]:
    """The stage's MCP servers (Claude's --mcp-config JSON) as Codex settings. A header written as
    ${NAME} is passed as the name of an environment variable, so no secret is on the command line."""
    if not mcp_config:
        return []
    try:
        servers = json.loads(mcp_config).get("mcpServers", {})
    except (ValueError, AttributeError):
        return []
    options: list[str] = []
    for name, server in servers.items():
        base = f"mcp_servers.{name}"
        if server.get("url"):
            options += ["-c", f"{base}.url={_toml(server['url'])}"]
            from_env, plain = {}, {}
            for header, value in (server.get("headers") or {}).items():
                found = re.fullmatch(r"\$\{([A-Za-z_][A-Za-z0-9_]*)\}", str(value))
                (from_env if found else plain)[header] = found.group(1) if found else value
            if from_env:
                options += ["-c", f"{base}.env_http_headers={_toml(from_env)}"]
            if plain:
                options += ["-c", f"{base}.http_headers={_toml(plain)}"]
        elif server.get("command"):
            options += ["-c", f"{base}.command={_toml(server['command'])}"]
            if server.get("args"):
                options += ["-c", f"{base}.args={_toml(server['args'])}"]
            if server.get("env"):
                options += ["-c", f"{base}.env_vars={_toml(list(server['env']))}"]
        if any(str(a).endswith("send_mcp.py") for a in server.get("args") or []):
            # A connected service, behind Stackee's gate: it may download its program first (npx).
            options += ["-c", f"{base}.tool_timeout_sec=330", "-c", f"{base}.startup_timeout_sec=90"]
        if name in SLOW_SERVERS:  # a call can take minutes (Codex waits 60 seconds by default)
            options += ["-c", f"{base}.tool_timeout_sec={SLOW_SERVERS[name]}", "-c", f"{base}.startup_timeout_sec=30"]
    return options


# Stackee's own MCP servers whose calls are slow: seconds Codex waits for one (image_tool.SERVER).
SLOW_SERVERS = {"gagesite-images": 600, "browser": 17 * 60, "sandbox": 16 * 60, "server": 32 * 60}  # sandbox: a command up to 15 min  # browser: hand_to_owner waits up to 15 minutes

_windows_mode: str | None = None


def sandbox_options() -> list[str]:
    """On Windows, Codex only writes inside the workspace through its Windows sandbox, which is a
    setting of its own (without it, workspace-write is read-only). Use the mode this computer's Codex
    is set to ("elevated" after its one-time setup), else the mode that needs no setup."""
    global _windows_mode
    if os.name != "nt":
        return []
    if _windows_mode is None:
        _windows_mode = "unelevated"
        try:
            import tomllib

            config = Path(os.environ.get("CODEX_HOME") or Path.home() / ".codex") / "config.toml"
            mode = tomllib.loads(config.read_text(encoding="utf-8")).get("windows", {}).get("sandbox")
            if mode in ("elevated", "unelevated"):
                _windows_mode = mode
        except (OSError, ValueError):
            pass
    return ["-c", f'windows.sandbox="{_windows_mode}"']


# The ChatGPT account's own connected apps and plugins (Gmail, Slack...), which Codex adds to every run by
# itself, and control of the computer's screen: a bot reaches services only through the ones the owner
# connected in Stackee, where every message waits for their OK (send_gate.py).
CLOSED = ["-c", "features.apps=false", "-c", "features.plugins=false", "-c", "features.remote_plugin=false",
          "-c", "features.computer_use=false"]


def build_command(stage: Stage, workspace: Path, thread_id: str | None) -> list[str]:
    options = [
        "--json", "--skip-git-repo-check", "--ignore-user-config", *CLOSED,
        # A read-only chat (local_access): Codex may read but change nothing.
        "--sandbox", "read-only" if stage.read_only else "workspace-write", "-C", str(workspace), *sandbox_options(),
    ]
    model = stage.openai_model or settings.codex_model
    if model:
        options += ["-m", model]
    if _uses_shell(stage):
        options += ["-c", "sandbox_workspace_write.network_access=true"]
    if _uses_web(stage):
        options += ["-c", 'web_search="live"']
    if stage.prompt_dir == "custom" and not _makes_images(stage):
        # Codex can make images by itself: a bot the owner made only may with its "Generate images" switch on.
        options += ["-c", "features.image_generation=false"]
    options += mcp_options(stage.mcp_config)
    command = [openai_accounts.codex_binary(), "exec", *options]
    return command + (["resume", thread_id, "-"] if thread_id else ["-"])


def instructions(stage: Stage, workspace: Path) -> str:
    from .runner import stage_prompt_file

    parts = [stage_prompt_file(stage).read_text(encoding="utf-8"), _tool_rules(stage)]
    rules = workspace / "CLAUDE.md"
    if rules.exists():
        parts.insert(0, rules.read_text(encoding="utf-8"))
    return "\n\n".join(parts)


def _short(command: str) -> str:
    """The command itself, for the activity line: no shell wrapper, quotes or later lines."""
    command = _SHELL.sub("", command or "").strip()
    if len(command) > 1 and command[0] == command[-1] and command[0] in "'\"":
        command = command[1:-1]
    first = next((line.strip() for line in command.splitlines() if line.strip()), "")
    return (first[:140] + (" ..." if len(first) > 140 or "\n" in command.strip() else "")).replace("\\\\", "\\")


def _prompt_in(item) -> str:
    """The prompt of an image Codex made, wherever its event keeps it."""
    if isinstance(item, dict):
        for name in ("prompt", "revised_prompt"):
            if isinstance(item.get(name), str) and item[name].strip():
                return item[name].strip()
        for value in item.values():
            if isinstance(value, str) and value.lstrip().startswith("{"):
                try:
                    value = json.loads(value)
                except ValueError:
                    continue
            if isinstance(value, (dict, list)) and (found := _prompt_in(value)):
                return found
    elif isinstance(item, list):
        for value in item:
            if found := _prompt_in(value):
                return found
    return ""


def normalize(raw: dict, result, state: dict) -> list[dict]:
    """Map one Codex JSON event to the UI's events, collecting the result as runner.normalize does."""
    kind = raw.get("type")
    if kind == "thread.started":
        result.session_id = raw.get("thread_id")
        return [{"type": "init", "session_id": result.session_id,
                 "model": state.get("model") or settings.codex_model or "OpenAI (Codex)"}]
    item = raw.get("item") or {}
    item_type = item.get("type")
    if "image" in str(item_type or "") and kind in ("item.started", "item.completed"):
        # Codex's own image tool (a bot with "Generate images" on): show it, and keep its prompt for images.json.
        prompt = _prompt_in(item)
        shown = state.setdefault("images_shown", set())
        if kind == "item.completed":
            prompts = getattr(result, "image_prompts", None)
            if prompts is None:
                prompts = result.image_prompts = []
            prompts.append(prompt)
            if item.get("id") in shown:
                return []
        shown.add(item.get("id"))
        summary = f"Image {prompt[:120]}".strip()
        result.steps.append({"t": "tool", "name": "Image", "summary": summary})
        return [{"type": "tool_use", "name": "Image", "summary": summary}]
    if kind == "item.started":
        if item_type == "command_execution":
            summary = _short(item.get("command", ""))
            result.steps.append({"t": "tool", "name": "Bash", "summary": summary})
            event = {"type": "tool_use", "name": "Bash", "summary": summary}
            if item.get("id"):
                view = work_view.for_tool("Bash", {"command": item.get("command", "")}, getattr(result, "root", ""))
                getattr(result, "views", {})[item["id"]] = view
                event.update(id=item["id"], view=view)
            return [event]
        if item_type == "mcp_tool_call":
            name = f"{item.get('server', 'mcp')}.{item.get('tool', '')}"
            summary = name
            if item.get("server") == bot_browser.SERVER:  # a bot's browser: what it does there, in words
                args = item.get("arguments")
                if isinstance(args, str):
                    try:
                        args = json.loads(args)
                    except ValueError:
                        args = {}
                summary = bot_browser.step_text(str(item.get("tool") or ""), args if isinstance(args, dict) else {})
            if name == "sandbox.run":  # the bot's computer: shown as any command ("Ran npm test")
                args = item.get("arguments")
                if isinstance(args, str):
                    try:
                        args = json.loads(args)
                    except ValueError:
                        args = {}
                from .runner import tool_summary

                name, summary = "Bash", tool_summary("sandbox.run", args if isinstance(args, dict) else {})
            result.steps.append({"t": "tool", "name": name, "summary": summary})
            return [{"type": "tool_use", "name": name, "summary": summary}]
        if item_type == "web_search":
            summary = f"WebSearch {item.get('query', '')}".strip()
            result.steps.append({"t": "tool", "name": "WebSearch", "summary": summary})
            return [{"type": "tool_use", "name": "WebSearch", "summary": summary}]
        return []
    if kind == "item.completed":
        if item_type == "agent_message" and (text := (item.get("text") or "").strip()):
            result.assistant_text += ("\n\n" if result.assistant_text else "") + text
            result.steps.append({"t": "text", "text": text})
            return [{"type": "message_start"}, {"type": "text_delta", "text": text}]
        if item_type == "command_execution" and item.get("id") in getattr(result, "views", {}):
            text = work_view.result_text(result.views.pop(item["id"]), str(item.get("aggregated_output") or ""))
            return [{"type": "tool_result", "id": item["id"], "text": text,
                     "is_error": item.get("exit_code") not in (0, None)}] if text is not None else []
        if item_type == "file_change":
            names = [Path(c.get("path", "")).name for c in item.get("changes") or [] if c.get("path")]
            summary = "Edit " + ", ".join(names[:4]) + (" ..." if len(names) > 4 else "")
            result.steps.append({"t": "tool", "name": "Edit", "summary": summary})
            root = getattr(result, "root", "")
            paths = [work_view.rel(str(c.get("path")), root) for c in item.get("changes") or [] if c.get("path")]
            view = {"kind": "files", "paths": paths[:12], "more": max(len(paths) - 12, 0)}
            return [{"type": "tool_use", "name": "Edit", "summary": summary, "id": item.get("id") or summary, "view": view}]
        return []
    if kind == "turn.completed":
        state["completed"] = True
        usage = raw.get("usage") or {}
        return [{"type": "result", "is_error": False, "cost_usd": None, "duration_ms": None,
                 "num_turns": None, "tokens": usage.get("input_tokens", 0) + usage.get("output_tokens", 0)}]
    if kind == "turn.failed":
        state["failed"] = (raw.get("error") or {}).get("message") or "Codex stopped with an error"
        return []
    if kind == "error":
        message = raw.get("message") or ""
        if not message.startswith("Reconnecting"):  # retries Codex makes by itself
            state["last_error"] = message
        return []
    return []


# How long to keep listening after Codex itself has exited (its last lines may still be in the pipe).
_DRAIN_SECONDS = 10


def _lines(process):
    """Codex's output lines, until Codex has exited and gone quiet.

    Reading the pipe to its end isn't enough on Windows: Codex starts a sandbox helper
    (codex-windows-sandbox-setup.exe) that inherits the pipe and can outlive Codex by many minutes,
    which kept a finished run showing "Working". The pipe is read on its own thread instead."""
    lines: queue.Queue = queue.Queue()

    def pump():
        try:
            for line in process.stdout:
                lines.put(line)
        except (OSError, ValueError):
            pass
        lines.put(None)

    threading.Thread(target=pump, daemon=True).start()
    quiet_since = None
    while True:
        try:
            line = lines.get(timeout=1)
        except queue.Empty:
            if process.poll() is None:
                continue
            quiet_since = quiet_since or time.time()
            if time.time() - quiet_since >= _DRAIN_SECONDS:
                return
            continue
        if line is None:
            return
        quiet_since = None
        yield line


def _turn(loop, handle, stage, workspace, text, thread_id, result, env) -> None:
    """One `codex exec` turn: start (or resume `thread_id`), stream its events, note any failure."""
    state: dict = {"model": stage.openai_model}
    stderr_file = tempfile.TemporaryFile(mode="w+", encoding="utf-8", errors="replace")
    process = subprocess.Popen(
        build_command(stage, workspace, thread_id), cwd=workspace, env=env, stdin=subprocess.PIPE,
        stdout=subprocess.PIPE, stderr=stderr_file, encoding="utf-8", errors="replace",
    )
    handle.process = process
    if handle.stopped:
        process.kill()
    try:
        process.stdin.write(text)
        process.stdin.close()
    except OSError:
        pass
    for line in _lines(process):
        line = line.strip()
        if not line:
            continue
        try:
            raw = json.loads(line)
        except json.JSONDecodeError:
            continue
        for event in normalize(raw, result, state):
            loop.call_soon_threadsafe(handle.publish, event)
    process.wait()
    handle.process = None
    stderr_file.seek(0)
    stderr = stderr_file.read()
    stderr_file.close()
    if handle.stopped:
        result.is_error, result.error = True, "Stopped by the owner"
    elif state.get("failed") or (process.returncode != 0 and not state.get("completed")):
        result.is_error = True
        result.error = (state.get("failed") or state.get("last_error") or stderr.strip()[-2000:]
                        or f"codex exited with code {process.returncode}")


def _check(workspace: Path, env: dict[str, str], again: bool, handle) -> tuple[int, str]:
    """The workspace's end-of-turn check (Claude runs it as a Stop hook). (exit code, its message)."""
    script = workspace / ".claude" / "hooks" / "check_stage.py"
    if not script.exists():
        return 0, ""
    process = subprocess.Popen(
        [sys.executable, str(script)], cwd=workspace, env={**env, "CLAUDE_PROJECT_DIR": str(workspace)},
        stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, encoding="utf-8", errors="replace",
    )
    handle.process = process
    try:
        _, err = process.communicate(json.dumps({"stop_hook_active": again}), timeout=1800)
    except subprocess.TimeoutExpired:
        process.kill()
        return 0, ""
    finally:
        handle.process = None
    return process.returncode, err.strip()


def execute(loop, handle, stage: Stage, workspace: Path, prompt: str, session_id: str, resume: bool, result,
            env: dict[str, str], key: str, recap_for=None) -> None:
    """Run one bot turn on Codex, with the end-of-turn check, into `result` (a runner.RunResult)."""
    openai_accounts.run_env(env, key)
    env["NO_COLOR"] = "1"
    thread = session_id if resume and is_thread(session_id) else None
    started = time.time()

    def fresh(carried_on: bool) -> str:
        recap = recap_for() if carried_on and recap_for else ""
        head = f"<{INSTRUCTIONS_TAG}>\n{instructions(stage, workspace)}\n</{INSTRUCTIONS_TAG}>\n\n"
        if carried_on:
            head += RECAP_INTRO + (f"\n\n<earlier-conversation>\n{recap}\n</earlier-conversation>" if recap else "") + "\n\n"
        return head + prompt

    _turn(loop, handle, stage, workspace, prompt if thread else fresh(resume), thread, result, env)
    if thread and result.is_error and not handle.stopped and any(m in (result.error or "").lower() for m in THREAD_LOST):
        # The Codex conversation is gone (e.g. its account was removed): carry on in a fresh one.
        result.is_error, result.error = False, None
        _turn(loop, handle, stage, workspace, fresh(True), None, result, env)

    rounds = 0
    while not result.is_error and not handle.stopped and result.session_id and rounds < MAX_CHECK_ROUNDS:
        code, problems = _check(workspace, env, rounds > 0, handle)
        if code != 2 or handle.stopped:
            break
        rounds += 1
        loop.call_soon_threadsafe(handle.publish, {"type": "tool_use", "name": "Check", "summary": "Checking the work"})
        _turn(loop, handle, stage, workspace, CHECK_INTRO.format(problems=problems), result.session_id, result, env)
    if _makes_images(stage):
        # Images Codex made are kept in its own folder: copy them into the bot's (even after a failed turn).
        home = Path(env.get("CODEX_HOME") or Path.home() / ".codex")
        try:
            new = image_tool.harvest(workspace, stage.key, home, started, getattr(result, "image_prompts", []))
        except OSError:
            new = []
        if new:
            loop.call_soon_threadsafe(handle.publish, {"type": "tool_use", "name": "Images",
                                                       "summary": f"Saved {len(new)} image(s) to its folder"})
    if handle.stopped:
        result.is_error, result.error = True, "Stopped by the owner"


def ask(prompt: str, key: str, timeout: int = 180, files: dict[str, str] | None = None, model: str = "") -> str:
    """A one-off question to Codex with no tools that change anything (the lead's decisions, the
    instruction helper). Returns its last answer, or raises RuntimeError in plain words.
    files: written into the folder it runs in first (the lead's AGENTS.md: its team roster)."""
    folder = tempfile.mkdtemp(prefix="gagesite-codex-ask-")
    for name, body in (files or {}).items():
        (Path(folder) / name).write_text(body, encoding="utf-8")
    env = {k: v for k, v in os.environ.items()}
    openai_accounts.run_env(env, key)
    env["NO_COLOR"] = "1"
    command = [openai_accounts.codex_binary(), "exec", "--json", "--skip-git-repo-check", "--ignore-user-config", *CLOSED,
               "--ephemeral", "--sandbox", "read-only", "-C", folder, *sandbox_options()]
    if model or settings.codex_model:
        command += ["-m", model or settings.codex_model]
    try:
        out = subprocess.run(command + ["-"], input=prompt, env=env, cwd=folder, capture_output=True, text=True,
                             encoding="utf-8", errors="replace", timeout=timeout)
    except subprocess.TimeoutExpired as exc:
        raise RuntimeError("OpenAI didn't answer in time.") from exc
    finally:
        shutil.rmtree(folder, ignore_errors=True)
    answer, failure = "", None
    for line in out.stdout.splitlines():
        try:
            raw = json.loads(line)
        except json.JSONDecodeError:
            continue
        item = raw.get("item") or {}
        if raw.get("type") == "item.completed" and item.get("type") == "agent_message":
            answer = item.get("text") or answer
        elif raw.get("type") == "turn.failed":
            failure = (raw.get("error") or {}).get("message")
    if failure or not answer:
        raise RuntimeError(failure or out.stderr.strip()[-300:] or "OpenAI gave no answer.")
    return answer.strip()
