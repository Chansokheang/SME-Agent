"""The services (MCP servers) a bot can reach: the connectors the owner attached to it in its
settings (team view "connectors"; the connectors themselves are set up on the Connectors page, see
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
            "stackee-email": Path(__file__).with_name("email_mcp.py")}


def _split(command: str) -> list[str]:
    parts = re.findall(r'"[^"]*"|\S+', command)
    parts = [p[1:-1] if len(p) > 1 and p[0] == p[-1] == '"' else p for p in parts]
    if parts and parts[0] in BUILT_IN:  # this Python, so it runs wherever Stackee does
        parts = [sys.executable, str(BUILT_IN[parts[0]]), *parts[1:]]
    return parts


def apply(stage, project: Project | None, project_id: str, key: str):
    """(the bot's run settings with its MCP servers added, the environment its tokens travel in,
    a note for its message on servers it can't use). Unchanged when it has none."""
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
    for server in wanted:
        values = {**saved, **held.get(server.get("connector") or "", {})}  # the connector's own first
        names = server["all_keys"]
        # A service the owner signs in to: its token, renewed when it runs out.
        signed = None
        if server.get("connector") and server["transport"] != "stdio":
            with Session(engine) as session:
                row = session.get(Connector, server["connector"])
            if row and service_signin.can_sign_in(row):
                signed = service_signin.token(row)
                if not signed:
                    missing.append(f"{server['name']} (the owner hasn't signed in to it yet)")
                    continue
        lacking = [k for k in names if not values.get(k)]
        if lacking:
            missing.append(f"{server['name']} (needs {', '.join(lacking)})")
            continue
        name = NAME.sub("-", server["name"].lower()).strip("-")[:40] or "server"
        while name in used:
            name += "-2"
        used.add(name)
        if server["transport"] == "stdio":
            parts = _split(server["command"])
            entry = {"command": parts[0], "args": parts[1:], "env": {k: "${" + k + "}" for k in names}}
            if parts[0] == "stackee-telegram" and not values.get("TELEGRAM_CHAT_ID"):
                # Stackee's gateway reads the bot's messages, so "the chat that last wrote" isn't there to
                # find: the owner's paired chat is where a message without a chat goes.
                from . import gateway

                paired = gateway.state().get("chat")
                if paired:
                    entry["env"]["TELEGRAM_CHAT_ID"] = "${TELEGRAM_CHAT_ID}"
                    env["TELEGRAM_CHAT_ID"] = str(paired)
        else:
            headers = {}
            for i, k in enumerate(names):
                headers["Authorization" if i == 0 else k] = ("Bearer ${" + k + "}") if i == 0 else "${" + k + "}"
            if signed:
                var = f"STACKEE_SIGNIN_{len(used)}"
                headers["Authorization"] = "Bearer ${" + var + "}"
                env[var] = signed
            entry = {"type": server["transport"], "url": server["url"], **({"headers": headers} if headers else {})}
        config["mcpServers"][name] = entry
        tools.append(f"mcp__{name}")
        env.update({k: values[k] for k in names})
    note = ""
    if missing:
        note = ("\n\n[Some of your MCP servers aren't connected yet: the owner hasn't set their keys or signed in "
                "to them on the Services page: "
                + "; ".join(missing) + ". Work without them, and say so if your task needs them.]")
    if not tools:
        return stage, {}, note
    stage = dataclasses.replace(stage, mcp_config=json.dumps(config),
                                allowed_tools=[*stage.allowed_tools, *[t for t in tools if t not in stage.allowed_tools]])
    return stage, env, note
