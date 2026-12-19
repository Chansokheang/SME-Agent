"""Connectors: the services the owner sets up once, on the Connections page, for every project.

A connector is an MCP server: remote (HTTP or SSE, by its URL) or local (a command started on this
computer). Its tokens are kept here, encrypted, and set only on the Connections page. Bots don't hold
services any more: the owner attaches connectors to a bot in its settings, saved in the team view as
"connectors" (bot key -> connector ids), and bot_mcp turns them into the run's MCP config.

Older teams kept each bot's servers in the view's "mcp"; `migrate` moves those here at startup. A
key a connector doesn't hold still comes from the project's keys, as it did before.
"""

import json
import re
import uuid

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field as PydanticField
from sqlmodel import Session, select

from . import project_keys, secrets_store, service_signin
from .db import Connector, GitHubConnection, Project, engine, utcnow

router = APIRouter()

TRANSPORTS = ("http", "sse", "stdio")
URL = re.compile(r"^https?://\S+$")
MAX_CONNECTORS = 60
MAX_KEYS = 8
MAX_VALUE = 8000


def keys_of(connector: Connector) -> list[str]:
    try:
        found = json.loads(connector.keys or "[]")
    except ValueError:
        return []
    return [str(k) for k in found if project_keys.NAME.match(str(k))] if isinstance(found, list) else []


def values_of(connector: Connector) -> dict[str, str]:
    """Its tokens, decrypted (for a run's environment only)."""
    if not connector.encrypted_values:
        return {}
    try:
        found = json.loads(secrets_store.decrypt(connector.encrypted_values))
    except Exception:  # noqa: BLE001 - a key file that changed: the tokens have to be set again
        return {}
    return {k: v for k, v in found.items() if isinstance(v, str) and v} if isinstance(found, dict) else {}


def _view(project: Project) -> tuple[dict, dict]:
    try:
        data = json.loads(project.team_config or "{}")
    except ValueError:
        data = {}
    data = data if isinstance(data, dict) else {}
    view = data.get("view")
    return data, (view if isinstance(view, dict) else {})


def attached_ids(project: Project | None, key: str) -> list[str]:
    if project is None:
        from . import chief

        return chief.tools()["connectors"] if key == chief.ID else []  # the Chief's services (its settings)
    found = (_view(project)[1].get("connectors") or {}).get(key)
    return [str(i) for i in found if isinstance(i, str)] if isinstance(found, list) else []


def for_bot(project: Project | None, key: str) -> list[Connector]:
    """The connectors attached to a bot, in the order the owner attached them."""
    ids = attached_ids(project, key)
    if not ids:
        return []
    with Session(engine) as session:
        found = {c.id: c for c in session.exec(select(Connector).where(Connector.id.in_(ids))).all()}  # type: ignore[attr-defined]
    return [found[i] for i in ids if i in found]


def _complete(transport: str, url: str, command: str) -> bool:
    return (transport in ("http", "sse") and bool(URL.match(url))) or (transport == "stdio" and bool(command))


def _same(c: Connector, transport: str, url: str, command: str) -> bool:
    return c.transport == transport and c.url.strip() == url.strip() and c.command.strip() == command.strip()


# ---------- moving older teams' servers over ----------

def migrate() -> None:
    """Moves the servers older teams kept on each bot (view "mcp") into connectors, attaching the
    ones that were on. Runs at startup; does nothing once they're moved."""
    with Session(engine) as session:
        known = list(session.exec(select(Connector)).all())
        for project in session.exec(select(Project)).all():
            data, view = _view(project)
            legacy = view.get("mcp")
            if not isinstance(legacy, dict) or not legacy:
                continue
            attached = view.get("connectors") if isinstance(view.get("connectors"), dict) else {}
            for key, items in legacy.items():
                for item in items if isinstance(items, list) else []:
                    if not isinstance(item, dict):
                        continue
                    transport = item.get("transport")
                    url, command = str(item.get("url") or "").strip(), str(item.get("command") or "").strip()
                    if transport not in TRANSPORTS or not _complete(transport, url, command):
                        continue
                    if transport == "stdio":
                        url = ""
                    else:
                        command = ""
                    keys = item.get("keys") if isinstance(item.get("keys"), list) else (
                        [item["keyName"]] if item.get("keyName") else [])
                    keys = [str(k) for k in keys if project_keys.NAME.match(str(k))][:MAX_KEYS]
                    connector = next((c for c in known if _same(c, transport, url, command)), None)
                    if connector is None:
                        connector = Connector(id=uuid.uuid4().hex[:12], name=str(item.get("name") or "Service")[:60],
                                              transport=transport, url=url, command=command, keys=json.dumps(keys))
                        session.add(connector)
                        known.append(connector)
                    if item.get("enabled") is not False:
                        ids = attached.setdefault(key, [])
                        if connector.id not in ids:
                            ids.append(connector.id)
            view.pop("mcp", None)
            view["connectors"] = attached
            data["view"] = view
            project.team_config = json.dumps(data)
            session.add(project)
        session.commit()


# ---------- routes ----------

def _used_by(session: Session) -> dict[str, list[dict]]:
    used: dict[str, list[dict]] = {}
    for project in session.exec(select(Project)).all():
        data, view = _view(project)
        attached = view.get("connectors")
        if not isinstance(attached, dict):
            continue
        names = {b["key"]: b.get("name") or b["key"] for b in data.get("bots") or [] if isinstance(b, dict) and b.get("key")}
        for bot in view.get("custom") or []:
            if isinstance(bot, dict) and bot.get("id"):
                names.setdefault(bot["id"], bot.get("name") or bot["id"])
        for key, ids in attached.items():
            for cid in ids if isinstance(ids, list) else []:
                used.setdefault(cid, []).append({"project_id": project.id, "project": project.name,
                                                 "bot": key, "bot_name": names.get(key, key)})
    return used


def _last_problem(c: Connector) -> str:
    """The last check's trouble (connector_tools); empty when it worked, wasn't checked, or the connector
    changed since (a new token, address or sign-in). Never starts a check: a local service only starts
    when the owner asks."""
    from . import connector_tools

    cached = connector_tools.last_check(c)
    return str(cached.get("error") or "") if cached and not cached.get("ok") else ""


def _out(c: Connector, used: list[dict]) -> dict:
    held = values_of(c)
    keys = keys_of(c)
    return {"id": c.id, "name": c.name, "brand": c.brand, "transport": c.transport, "url": c.url, "command": c.command,
            "keys": keys, "set": [k for k in keys if held.get(k)], "used_by": used,
            # Signs in instead of a token (OAuth), and whether the owner has.
            "signin": service_signin.can_sign_in(c), **service_signin.status(c),
            # Turns callers away and has no sign-in Stackee can use (GitHub): it takes a pasted token.
            "token_only": service_signin.needs_token(c),
            # What went wrong the last time Stackee checked it (its Connection and tools), if it did.
            "problem": _last_problem(c),
            "updated_at": c.updated_at.isoformat()}


def _unfinished(c: Connector, used: dict) -> bool:
    """A Google service entry no one signed in to and no bot uses: left by a sign-in that didn't finish
    (Google refused it, or the window was closed)."""
    return bool(service_signin._google(c)) and c.id not in used and not service_signin._saved(c).get("access_token")


def drop_unfinished(url: str, keep: str) -> None:
    """A Google service just signed in: the empty entries of that service, left by earlier tries, go."""
    with Session(engine) as session:
        used = _used_by(session)
        for c in session.exec(select(Connector).where(Connector.url == url)).all():
            if c.id != keep and _unfinished(c, used):
                session.delete(c)
        session.commit()


def _all() -> dict:
    with Session(engine) as session:
        used = _used_by(session)
        rows = session.exec(select(Connector).order_by(Connector.name)).all()
        service_signin.check(list(rows))  # which keyless remote services ask for a sign-in
        return {"connectors": [_out(c, used.get(c.id, [])) for c in rows]}


class ConnectorBody(BaseModel):
    name: str = PydanticField(min_length=1, max_length=60)
    brand: str | None = PydanticField(default=None, max_length=30)
    transport: str
    url: str = PydanticField(default="", max_length=500)
    command: str = PydanticField(default="", max_length=1000)
    keys: list[str] = PydanticField(default_factory=list, max_length=MAX_KEYS)


def _check(body: ConnectorBody) -> tuple[str, str, list[str]]:
    if body.transport not in TRANSPORTS:
        raise HTTPException(400, "Choose HTTP, SSE or Local")
    url, command = body.url.strip(), body.command.strip()
    if body.transport == "stdio":
        if not command:
            raise HTTPException(400, "A local service needs the command that starts it")
        url = ""
    else:
        if not URL.match(url):
            raise HTTPException(400, "Enter the service's address, starting with https://")
        command = ""
    keys = []
    for k in body.keys:
        k = k.strip()
        # Checked as typed: a token turned into capitals no longer looks like one (and would be shown back).
        if project_keys.looks_secret(k):
            raise HTTPException(400, "That looks like a token. Put the key's name here, and its value under the connector")
        k = k.upper()
        if not project_keys.NAME.match(k):
            shown = k if len(k) <= 30 else "That"
            raise HTTPException(400, f"{shown or 'A key name'} isn't a key name. Use capitals, digits and _, like NOTION_TOKEN")
        if k not in keys:
            keys.append(k)
    if project_keys.looks_secret(url) or project_keys.looks_secret(command):
        raise HTTPException(400, "Don't put a token in the address or command. Name a key for it instead")
    return url, command, keys


@router.get("/api/services")
def list_connectors():
    return _all()


@router.post("/api/services")
def add_connector(body: ConnectorBody):
    url, command, keys = _check(body)
    with Session(engine) as session:
        # Connect again after a sign-in that didn't finish: the empty entry it left is used, not a second one.
        used = _used_by(session)
        again = next((c for c in session.exec(select(Connector).where(Connector.url == url)).all()
                      if _unfinished(c, used)), None) if url else None
        if again:
            # Named and marked as this Connect asks (the earlier try may have used another name).
            again.name, again.brand = body.name.strip(), body.brand
            session.add(again)
            session.commit()
            return {**_all(), "id": again.id, "reused": True}
        if len(session.exec(select(Connector)).all()) >= MAX_CONNECTORS:
            raise HTTPException(400, f"You can have up to {MAX_CONNECTORS} connectors")
        made = uuid.uuid4().hex[:12]
        session.add(Connector(id=made, name=body.name.strip(), brand=body.brand, transport=body.transport,
                              url=url, command=command, keys=json.dumps(keys)))
        session.commit()
    return {**_all(), "id": made, "reused": False}


@router.put("/api/services/{connector_id}")
def change_connector(connector_id: str, body: ConnectorBody):
    url, command, keys = _check(body)
    with Session(engine) as session:
        c = session.get(Connector, connector_id)
        if not c:
            raise HTTPException(404, "That connector was removed")
        if (c.transport, c.url) != (body.transport, url):
            c.encrypted_oauth = ""  # another address: its sign-in was for the old one
        c.name, c.brand, c.transport, c.url, c.command = body.name.strip(), body.brand, body.transport, url, command
        c.keys = json.dumps(keys)
        held = {k: v for k, v in values_of(c).items() if k in keys}  # a key taken off loses its value
        c.encrypted_values = secrets_store.encrypt(json.dumps(held)) if held else ""
        c.updated_at = utcnow()
        session.add(c)
        session.commit()
    return _all()


class ValuesBody(BaseModel):
    # Key name -> its value; null takes it away.
    values: dict[str, str | None] = PydanticField(max_length=MAX_KEYS)


@router.put("/api/services/{connector_id}/values")
def set_values(connector_id: str, body: ValuesBody):
    with Session(engine) as session:
        c = session.get(Connector, connector_id)
        if not c:
            raise HTTPException(404, "That connector was removed")
        keys = keys_of(c)
        held = values_of(c)
        for name, value in body.values.items():
            if name not in keys:
                raise HTTPException(400, f"{c.name} doesn't use a key named {name}")
            value = (value or "").strip()
            if len(value) > MAX_VALUE:
                raise HTTPException(400, "That value is too long")
            if value:
                held[name] = value
            else:
                held.pop(name, None)
        c.encrypted_values = secrets_store.encrypt(json.dumps(held)) if held else ""
        c.updated_at = utcnow()
        session.add(c)
        session.commit()
    return _all()


class TokenBody(BaseModel):
    key: str = PydanticField(min_length=1, max_length=60)
    value: str = PydanticField(default="", max_length=MAX_VALUE)
    # Instead of a value: the token of the GitHub account already connected to this project (it never
    # leaves the server).
    github_project: str | None = PydanticField(default=None, max_length=40)


@router.put("/api/services/{connector_id}/token")
def set_token(connector_id: str, body: TokenBody):
    """Gives a connector a token, adding the key it travels in when the connector has none yet (a
    service that turned out to take a token rather than a sign-in, like GitHub)."""
    key = body.key.strip()
    if project_keys.looks_secret(key) or not project_keys.NAME.match(key.upper()):
        raise HTTPException(400, "That isn't a key name. Use capitals, digits and _, like GITHUB_TOKEN")
    key = key.upper()
    with Session(engine) as session:
        c = session.get(Connector, connector_id)
        if not c:
            raise HTTPException(404, "That connector was removed")
        value = body.value.strip()
        if body.github_project:
            row = session.get(GitHubConnection, body.github_project)
            if not row:
                raise HTTPException(404, "That team isn't connected to GitHub any more")
            try:
                value = secrets_store.decrypt(row.encrypted_token)
            except Exception:  # noqa: BLE001 - a key file that changed
                raise HTTPException(400, "That team's GitHub token can't be read any more. Paste a token instead") from None
        if not value:
            raise HTTPException(400, "Paste the token")
        keys = keys_of(c)
        if key not in keys:
            if len(keys) >= MAX_KEYS:
                raise HTTPException(400, f"A connector can hold up to {MAX_KEYS} keys")
            keys.append(key)
        held = values_of(c)
        held[key] = value
        c.keys = json.dumps(keys)
        c.encrypted_values = secrets_store.encrypt(json.dumps(held))
        c.updated_at = utcnow()
        session.add(c)
        session.commit()
    return _all()


@router.delete("/api/services/{connector_id}")
def remove_connector(connector_id: str):
    with Session(engine) as session:
        c = session.get(Connector, connector_id)
        if c:
            session.delete(c)
        for project in session.exec(select(Project)).all():  # taken off every bot it was attached to
            data, view = _view(project)
            attached = view.get("connectors")
            if not isinstance(attached, dict) or not any(connector_id in (ids or []) for ids in attached.values()):
                continue
            view["connectors"] = {k: [i for i in ids if i != connector_id] for k, ids in attached.items() if isinstance(ids, list)}
            data["view"] = view
            project.team_config = json.dumps(data)
            session.add(project)
        session.commit()
    return _all()
