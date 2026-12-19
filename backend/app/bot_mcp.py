"""The services (MCP servers) a bot can reach: the connectors the owner attached to it in its
settings (team view "connectors"; the connectors themselves are set up on the Connections page, see
connectors.py), plus any server an older team still keeps on the bot (view "mcp").

A server is either remote (HTTP or SSE, by its URL) or local (a command started on this computer).
Tokens are never kept with the team: a server names the keys that hold them (kept with the connector,
or else the project's keys), and their values reach the run as environment variables only. The config the bot gets refers to them as
${NAME}, so no token is written to a file or shown in a prompt:
- local servers get each key in their environment;
- remote servers send the first key as "Authorization: Bearer <value>" (the usual way), and any
  further keys as headers of the same name.
"""

import dataclasses
import hashlib
import json
import re
import sys
from pathlib import Path

from sqlmodel import Session

from . import connectors, project_keys, service_signin
from .db import Connector, Project, engine

NAME = re.compile(r"[^A-Za-z0-9_-]+")


def _view(project: Project | None) -> dict:
    from . import lead

    return (lead.view(project) if project else None) or {}


def servers(project: Project | None, key: str) -> list[dict]:
    """The bot's servers that are switched on and complete. "keys" are the ones that come from the
    project's keys (a connector's own are in "all_keys" too), so a check against the project's keys
    stays right."""
    out = []
    for c in connectors.for_bot(project, key):
        if not connectors._complete(c.transport, c.url, c.command):
            continue
        names, held = connectors.keys_of(c), connectors.values_of(c)
        out.append({"name": c.name, "transport": c.transport, "url": c.url, "command": c.command,
                    "keys": [k for k in names if not held.get(k)], "all_keys": names, "connector": c.id})
    seen = {(s["transport"], s["url"], s["command"]) for s in out}
    found = (_view(project).get("mcp") or {}).get(key)
    for item in found if isinstance(found, list) else []:
        if not isinstance(item, dict) or item.get("enabled") is False:
            continue
        transport = item.get("transport")
        url, command = str(item.get("url") or "").strip(), str(item.get("command") or "").strip()
        if transport in ("http", "sse") and not re.match(r"^https?://\S+$", url):
            continue
        if transport == "stdio" and not command:
            continue
        if transport not in ("http", "sse", "stdio"):
            continue
        if (transport, url, command) in seen:  # moved to a connector already
            continue
        keys = item.get("keys") if isinstance(item.get("keys"), list) else ([item["keyName"]] if item.get("keyName") else [])
        keys = [str(k) for k in keys if project_keys.NAME.match(str(k))]
        out.append({"name": str(item.get("name") or "server"), "transport": transport, "url": url, "command": command,
                    "keys": keys, "all_keys": keys})
    return out


# Services Stackee runs itself: the command the owner sees, and the script it stands for.
BUILT_IN = {"stackee-telegram": Path(__file__).with_name("telegram_mcp.py"),
            "stackee-email": Path(__file__).with_name("email_mcp.py"),
            "stackee-kakao": Path(__file__).with_name("kakao_mcp.py")}
# Built-in services that save or upload files: each gets its own setting names (two mailboxes on one bot
# don't overwrite each other) and the bot's own folder for files.
WITH_FILES = ("stackee-email",)
# Built-in services that read their settings under a name of their own (--env-prefix): two Telegram bots or
# two mailboxes on one bot (or on the Chief) each keep their own token.
PREFIXED = ("stackee-email", "stackee-telegram")
# Google's Drive service can't take a file from this computer: a bot with it signed in also gets this
# bridge, which uploads files from the bot's own folder with the same sign-in.
DRIVE_HOST = "drivemcp.googleapis.com"
DRIVE_BRIDGE = Path(__file__).with_name("drive_files_mcp.py")
# Nor can Google's Gmail service hand over an attachment: each signed-in Gmail also gets this bridge,
# which saves a message's attachments into the bot's own folder with the same sign-in.
GMAIL_HOST = "gmailmcp.googleapis.com"
GMAIL_BRIDGE = Path(__file__).with_name("gmail_files_mcp.py")


def files_folder(project_id: str, key: str) -> tuple[str, str]:
    """(the bot's folder for saved files, absolute; the same as the bot sees it, from its workspace)."""
    from . import workspace

    shown = f"docs/bots/{key}/files"
    return str(workspace.workspace_path(project_id) / shown), shown


def _split_words(command: str) -> list[str]:
    parts = re.findall(r'"[^"]*"|\S+', command)
    return [p[1:-1] if len(p) > 1 and p[0] == p[-1] == '"' else p for p in parts]


def _split(command: str) -> list[str]:
    parts = _split_words(command)
    if parts and parts[0] in BUILT_IN:  # this Python, so it runs wherever Stackee does
        parts = [sys.executable, str(BUILT_IN[parts[0]]), *parts[1:]]
    return parts


@dataclasses.dataclass
class Bare:
    """The bit of a run's settings `direct` fills in, when there's no run (send_gate.py)."""

    mcp_config: str = ""
    allowed_tools: list[str] = dataclasses.field(default_factory=list)


def apply(stage, project: Project | None, project_id: str, key: str):
    """(the bot's run settings with its services added, what to add to its environment, a note for its message on
    services it can't use). Unchanged when it has none. Each service is reached through Stackee's gate
    (send_gate.py), which keeps every message for the owner's OK. The gate looks the sign-ins up itself, so
    none of them is in the run's environment, where the bot's own commands could read it."""
    from . import send_gate

    refs: dict[str, tuple[str, str]] = {}
    stage, env, note = direct(stage, project, project_id, key, refs)
    if not refs:
        return stage, env, note
    config = json.loads(stage.mcp_config)
    for name, (ref, _label) in refs.items():
        config["mcpServers"][name] = send_gate.mcp_entry(project_id, key, ref)
    return dataclasses.replace(stage, mcp_config=json.dumps(config)), {}, note


def _ref(server: dict) -> str:
    """Which service this is, for the gate: its connector, or (an older team's own server) its address."""
    if server.get("connector"):
        return str(server["connector"])
    address = "|".join((server["name"], server["transport"], server["url"], server["command"]))
    return "own-" + hashlib.sha256(address.encode()).hexdigest()[:16]


def direct(stage, project: Project | None, project_id: str, key: str, refs: dict[str, tuple[str, str]] | None = None):
    """The same with the services themselves, and the environment their tokens travel in: for the gate only,
    never for a run. `refs` is filled with each one's (ref, name for the owner), by its name in the config."""
    refs = {} if refs is None else refs
    wanted = servers(project, key)
    if not wanted:
        return stage, {}, ""
    saved = project_keys.saved_values(project_id)
    held = {c.id: connectors.values_of(c) for c in connectors.for_bot(project, key)}
    try:
        config = json.loads(stage.mcp_config) if stage.mcp_config else {"mcpServers": {}}
    except ValueError:
        config = {"mcpServers": {}}
    config.setdefault("mcpServers", {})
    env: dict[str, str] = {}
    tools, missing, used = [], [], set(config["mcpServers"])
    shared: dict[str, str] = {}  # the values other programs' servers read under their own setting names
    for server in wanted:
        values = {**saved, **held.get(server.get("connector") or "", {})}  # the connector's own first
        names = server["all_keys"]
        # A service the owner signs in to: its token, renewed when it runs out.
        signed = None
        kakao = server["transport"] == "stdio" and (_split_words(server["command"]) or [""])[0] == "stackee-kakao"
        if server.get("connector") and (server["transport"] != "stdio" or kakao):
            with Session(engine) as session:
                row = session.get(Connector, server["connector"])
            if row and service_signin.can_sign_in(row):
                signed = service_signin.token(row)
                if not signed:
                    missing.append(f"{server['name']} (the owner hasn't signed in to it yet)")
                    continue
            elif row and service_signin.needs_token(row):  # it turns callers away: no use without its token
                missing.append(f"{server['name']} (needs a token)")
                continue
        lacking = [k for k in names if not values.get(k)]
        if lacking:
            missing.append(f"{server['name']} (needs {', '.join(lacking)})")
            continue
        first_word = (_split_words(server["command"]) or [""])[0] if server["transport"] == "stdio" else ""
        if server["transport"] == "stdio" and not kakao and first_word not in PREFIXED and any(
                k in shared and shared[k] != values[k] for k in names):
            # Another program on this bot reads a setting of the same name with another value: one run
            # environment can't hold both, so this one waits rather than use the other's account.
            missing.append(f"{server['name']} (uses the same setting names as another service on this bot, with "
                           "other values: the owner attaches only one of them)")
            continue
        name = NAME.sub("-", server["name"].lower()).strip("-")[:40] or "server"
        while name in used:
            name += "-2"
        used.add(name)
        refs[name] = (_ref(server), server["name"])
        if server["transport"] == "stdio":
            first = (_split_words(server["command"]) or [""])[0]
            parts = _split(server["command"])
            entry = {"command": parts[0], "args": parts[1:], "env": {k: "${" + k + "}" for k in names}}
            if kakao:
                # Only the sign-in goes to it: the Kakao app's key and secret stay with Stackee.
                var = f"STACKEE_KAKAO_{len(used)}"
                entry["args"] += ["--env-prefix", var + "_"]
                entry["env"] = {var + "_KAKAO_ACCESS_TOKEN": "${" + var + "_KAKAO_ACCESS_TOKEN}"}
                env[var + "_KAKAO_ACCESS_TOKEN"] = signed or ""
                config["mcpServers"][name] = entry
                tools.append(f"mcp__{name}")
                continue
            if first in PREFIXED:
                prefix = f"STACKEE_{len(used)}_"
                entry["args"] += ["--env-prefix", prefix]
                if first in WITH_FILES and project is not None:
                    absolute, shown = files_folder(project_id, key)
                    entry["args"] += ["--files", absolute, "--shown", shown]
                own = {k: values[k] for k in names}
                if first == "stackee-telegram" and not values.get("TELEGRAM_CHAT_ID"):
                    # The owner's phone bot: Stackee's gateway reads its messages, so "the chat that last wrote"
                    # isn't there to find, and the owner's paired chat is where a message without a chat goes.
                    # Only that bot's: another Telegram bot (a team's, for customers) never writes to the owner.
                    from . import gateway

                    with Session(engine) as session:
                        phone = gateway._connector(session)
                    paired = gateway.state().get("chat")
                    if paired and phone is not None and phone.id == server.get("connector"):
                        own["TELEGRAM_CHAT_ID"] = str(paired)
                entry["env"] = {prefix + k: "${" + prefix + k + "}" for k in own}
                env.update({prefix + k: v for k, v in own.items()})
                config["mcpServers"][name] = entry
                tools.append(f"mcp__{name}")
                continue
        else:
            headers = {}
            for i, k in enumerate(names):
                # Each service's own variable: two services with the same key name (two GitHub accounts) don't
                # clash. It holds the whole header ("Bearer ..."), as Codex reads a header from a variable.
                var = f"STACKEE_{len(used)}_{k}"
                headers["Authorization" if i == 0 else k] = "${" + var + "}"
                env[var] = f"Bearer {values[k]}" if i == 0 else values[k]
            if signed:
                var = f"STACKEE_SIGNIN_{len(used)}"
                headers["Authorization"] = "${" + var + "}"
                env[var] = f"Bearer {signed}"
            entry = {"type": server["transport"], "url": server["url"], **({"headers": headers} if headers else {})}
        config["mcpServers"][name] = entry
        tools.append(f"mcp__{name}")
        if server["transport"] == "stdio":  # another program's own setting names (it reads them as they are)
            env.update({k: values[k] for k in names})
            shared.update({k: values[k] for k in names})
        if signed and project is not None and GMAIL_HOST in server["url"]:
            # One per mailbox, each with its own token (two Gmail accounts on one bot don't clash).
            bridge = f"{name}-files"[:48]
            while bridge in used:
                bridge += "-2"
            used.add(bridge)
            refs[bridge] = (_ref(server) + ":files", server["name"])
            absolute, shown = files_folder(project_id, key)
            prefix = f"STACKEE_GMAIL_{len(used)}_"
            var = prefix + "GOOGLE_GMAIL_TOKEN"
            config["mcpServers"][bridge] = {
                "command": sys.executable, "args": [str(GMAIL_BRIDGE), "--env-prefix", prefix, "--files", absolute,
                                                    "--shown", shown, "--account", server["name"]],
                "env": {var: "${" + var + "}"}}
            env[var] = signed
            tools.append(f"mcp__{bridge}")
        if signed and project is not None and DRIVE_HOST in server["url"] and "drive-files" not in used:
            used.add("drive-files")
            refs["drive-files"] = (_ref(server) + ":files", server["name"])
            absolute, shown = files_folder(project_id, key)
            var = "STACKEE_DRIVE_GOOGLE_DRIVE_TOKEN"
            config["mcpServers"]["drive-files"] = {
                "command": sys.executable, "args": [str(DRIVE_BRIDGE), "--env-prefix", "STACKEE_DRIVE_",
                                                    "--files", absolute, "--shown", shown],
                "env": {var: "${" + var + "}"}}
            env[var] = signed
            tools.append("mcp__drive-files")
    note = ""
    if missing:
        note = ("\n\n[Some of your MCP servers aren't connected yet: the owner hasn't set their keys or signed in "
                "to them under Connections in Stackee: "
                + "; ".join(missing) + ". Work without them, and say so if your task needs them.]")
    if not tools:
        return stage, {}, note
    stage = dataclasses.replace(stage, mcp_config=json.dumps(config),
                                allowed_tools=[*stage.allowed_tools, *[t for t in tools if t not in stage.allowed_tools]])
    return stage, env, note
