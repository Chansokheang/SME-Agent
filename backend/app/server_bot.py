"""The owner's own servers, worked on by a bot with its "Use my server" switch on (the Server bot).

Every command waits for the owner:
- The bot's `server_run` tool (served by `server_mcp.py`, `serve` below) only *asks*: it saves the command as a
  ServerCommand row ("asking") and waits. It never holds the server's key.
- The owner allows or denies it: in the bot's chat, on the "What needs your OK" page, or with a tap on their
  phone (gateway.py). Stackee itself then runs it over SSH (server_ssh.py) and saves the output, which the tool
  hands back to the bot. No answer within ASK_WAIT: it doesn't run.
- A few commands are never run, even with an OK (REFUSED): wiping disks or the whole system, piping a download
  into a shell, changing who can sign in, reading private keys or password hashes.
- sudo: the owner chooses which commands their account may run with sudo without a password, in a file under
  /etc/sudoers.d (sudoers_example). Stackee never types a password: a sudo command outside that list fails.
  Docker counts as sudo (being able to run it is the same as being root).

Output is shortened to its end and lines that look like secrets are masked before the bot or a log sees them.
"""

import asyncio
import json
import re
import shlex
import sys
import threading
import time
from datetime import datetime, timezone

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field as PydanticField
from sqlalchemy import update
from sqlmodel import Session, select

from . import errors, project_keys, secrets_store
from .db import OwnerServer, ServerCommand, engine, utcnow

router = APIRouter()

SERVER = "server"  # the bot's tools are mcp__server__*
ASK_WAIT = 15 * 60  # seconds a command waits for the owner's answer
DEFAULT_TIMEOUT, MAX_TIMEOUT = 120, 900  # seconds a command may run once allowed
MAX_OUTPUT = 12_000  # characters of output kept (its end)
MAX_COMMAND = 4000
WAITING = "asking"
OVER = ("done", "failed", "denied", "expired", "refused", "stopped")
HOST = re.compile(r"^[A-Za-z0-9.\-:\[\]]{1,253}$")
USER = re.compile(r"^[a-z_][a-z0-9_.\-]{0,31}\$?$")

# ---------- what a command is ----------

# Never run, even when the owner allows it: each a (pattern, why) the bot and the owner read.
REFUSED = [
    (re.compile(r"\brm\s+(-[A-Za-z]*\s+)*(-[A-Za-z]*[rR][A-Za-z]*\s+)(-[A-Za-z]*\s+)*"
                r"(--no-preserve-root\s+)?(/|/\*|~/?|\$HOME/?|/(bin|boot|dev|etc|home|lib|lib64|opt|proc|root|sbin|srv|sys|usr|var)/?)(\s|$|;|&|\|)"),
     "it deletes the whole system, a system folder or the home folder"),
    (re.compile(r"--no-preserve-root"), "it deletes the whole system"),
    (re.compile(r"\b(mkfs(\.\w+)?|wipefs|shred|sgdisk|fdisk|parted|mkswap)\b"), "it erases or re-partitions a disk"),
    (re.compile(r"\bdd\b[^|;&]*\bof=/dev/"), "it writes straight onto a disk"),
    (re.compile(r">\s*/dev/(sd|nvme|vd|xvd|hd|mmcblk)"), "it writes straight onto a disk"),
    (re.compile(r":\(\)\s*\{"), "it would overload the server"),
    (re.compile(r"\b(curl|wget|fetch)\b[^|;&]*\|\s*(sudo\s+(-\S+\s+)*)?(ba|z|da|k)?sh\b"),
     "it runs a script straight from the internet; download it, read it, then run it as its own step"),
    (re.compile(r"\b(bash|sh|zsh)\s+<\(\s*(curl|wget)"), "it runs a script straight from the internet"),
    (re.compile(r"(/etc/sudoers|\bvisudo\b|/etc/ssh/sshd_config|sshd_config\.d|/etc/shadow|/etc/gshadow|/etc/pam\.d)"),
     "it touches who can sign in or use sudo; the owner changes that themselves"),
    (re.compile(r"authorized_keys"), "it touches which keys can sign in; the owner changes that themselves"),
    (re.compile(r"\b(passwd|chpasswd|usermod|userdel|deluser|adduser|useradd|groupmod|gpasswd)\b"),
     "it changes accounts or passwords; the owner does that themselves"),
    (re.compile(r"\.ssh/(id_[A-Za-z0-9_]+)(?!\.pub)\b|\bssh_host_[a-z0-9]+_key(?!\.pub)\b"), "it reads a private key"),
    (re.compile(r"\b(chmod|chown)\s+(-\S+\s+)*-R\s+\S+\s+/(\s|$)|\b(chmod|chown)\s+-R\s+(\S+\s+)?/(\s|$)"),
     "it changes the permissions of the whole system"),
    (re.compile(r"\b(ufw\s+disable|iptables\s+-F|nft\s+flush\s+ruleset)\b"), "it turns the firewall off"),
    (re.compile(r"\bhistory\s+-c\b|>\s*~?/?\.bash_history|/var/log/(auth|secure|wtmp|btmp|lastlog)\b.*(>|truncate|rm\b)"),
     "it erases the record of what was done"),
]

# Commands that only look: the first word of each part of a command line.
READ_ONLY = {
    "ls", "cat", "head", "tail", "less", "more", "grep", "egrep", "fgrep", "rg", "find", "du", "df", "free", "uptime",
    "ps", "top", "htop", "pgrep", "whoami", "id", "hostname", "hostnamectl", "uname", "date", "timedatectl", "which",
    "whereis", "type", "stat", "file", "wc", "sort", "uniq", "cut", "awk", "tr", "echo", "printf", "pwd", "env",
    "printenv", "ss", "netstat", "ip", "ifconfig", "ping", "dig", "nslookup", "host", "lsblk", "blkid", "mount",
    "findmnt", "lscpu", "lsof", "nproc", "vmstat", "iostat", "last", "w", "who", "journalctl", "dmesg", "test", "true",
    "realpath", "readlink", "basename", "dirname", "tree", "md5sum", "sha256sum", "diff", "column", "jq", "getent",
    "openssl", "nc", "traceroute", "tracepath", "curl", "wget",
}
# Their read-only uses, for commands that also change things.
READ_SUBCOMMANDS = {
    "systemctl": {"status", "is-active", "is-enabled", "is-failed", "list-units", "list-unit-files", "list-timers",
                  "show", "cat", "--failed", "list-sockets"},
    "git": {"status", "log", "diff", "show", "branch", "remote", "rev-parse", "describe", "tag", "ls-files"},
    "docker": {"ps", "images", "logs", "inspect", "stats", "version", "info", "top", "port", "events"},
    "apt": {"list", "show", "policy", "search"}, "apt-cache": {"policy", "show", "search", "depends"},
    "dpkg": {"-l", "-L", "-s", "--list", "--status"}, "snap": {"list", "info"}, "crontab": {"-l"},
    "nginx": {"-t", "-T", "-v", "-V"}, "caddy": {"version", "validate", "list-modules", "fmt"},
    "ufw": {"status"}, "pm2": {"list", "ls", "logs", "status", "show", "describe"},
    "node": {"-v", "--version"}, "npm": {"-v", "--version", "ls", "list", "view"}, "python3": {"--version", "-V"},
}
ADMIN = re.compile(r"(^|[\s;&|(])(sudo|doas|su|pkexec|docker|docker-compose|podman)(\s|$)")
SPLIT = re.compile(r"\|\||&&|[;|\n]")
WRITES = re.compile(r"(?<![0-9&])>{1,2}(?!&)\s*(?!/dev/null)\S|\btee\b|\bsed\s+(-\S*\s+)*-i")


def refused(command: str) -> str:
    """Why this command is never run, or ""."""
    for pattern, why in REFUSED:
        if pattern.search(command):
            return why
    return ""


def risk(command: str) -> str:
    """read (only looks) | change | sudo (sudo or docker: full control of the server)."""
    if ADMIN.search(command):
        return "sudo"
    if WRITES.search(command):
        return "change"
    for part in SPLIT.split(command):
        try:
            words = shlex.split(part.strip(), posix=True)
        except ValueError:
            return "change"
        while words and "=" in words[0] and not words[0].startswith("-"):
            words = words[1:]  # NAME=value before the command
        if not words:
            continue
        name = words[0].rsplit("/", 1)[-1]
        if name in ("curl", "wget") and any(w in ("-o", "-O", "--output", "-X", "--data", "-d", "--upload-file",
                                                  "-T", "-F") or w.startswith(("-X", "-o", "-d")) for w in words[1:]):
            return "change"
        if name == "find" and any(w in ("-delete", "-exec", "-execdir", "-ok") for w in words[1:]):
            return "change"
        if name in READ_ONLY:
            continue
        subs = READ_SUBCOMMANDS.get(name)
        if subs and len(words) > 1 and words[1] in subs:
            continue
        if name == "docker" and words[1:2] == ["compose"] and words[2:3] and words[2] in ("ps", "logs", "config", "ls"):
            continue
        return "change"
    return "read"


SECRET_LINE = re.compile(r"(?i)^(\s*(export\s+)?[A-Z0-9_]*(SECRET|PASSWORD|PASSWD|TOKEN|API_?KEY|PRIVATE|CREDENTIAL)"
                         r"[A-Z0-9_]*\s*[=:]\s*)(\S.*)$", re.M)


def mask(text: str) -> str:
    """The output with secret-looking values hidden: lines like PASSWORD=..., and known key formats."""
    text = SECRET_LINE.sub(lambda m: m.group(1) + "(hidden by Stackee)", text or "")
    for pattern in project_keys.SECRET_PATTERNS:
        text = pattern.sub("(hidden by Stackee)", text)
    if "PRIVATE KEY-----" in text:
        text = re.sub(r"-----BEGIN [A-Z ]*PRIVATE KEY-----.*?(-----END [A-Z ]*PRIVATE KEY-----|$)",
                      "(a private key, hidden by Stackee)", text, flags=re.S)
    return text


def _short(text: str) -> str:
    text = mask(text)
    return text if len(text) <= MAX_OUTPUT else "(earlier output cut)\n" + text[-MAX_OUTPUT:]


# ---------- the owner's servers ----------

def _make_key(name: str) -> tuple[str, str]:
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

    key = Ed25519PrivateKey.generate()
    private = key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.OpenSSH,
                                serialization.NoEncryption()).decode()
    public = key.public_key().public_bytes(serialization.Encoding.OpenSSH, serialization.PublicFormat.OpenSSH).decode()
    label = re.sub(r"[^A-Za-z0-9_.-]+", "-", name).strip("-")[:30] or "server"
    return f"{public} stackee-server-bot-{label}", secrets_store.encrypt(private)


def sudoers_example(user: str) -> str:
    """A starting point for the owner's own sudo list (they edit and install it themselves)."""
    return "\n".join([
        f"# /etc/sudoers.d/stackee-{user}: what Stackee's Server bot may run with sudo, without a password.",
        "# Install it yourself:  sudo visudo -f /etc/sudoers.d/stackee-" + user,
        "# Keep each line to one exact command with its full path (check paths with: command -v systemctl).",
        "# Never use ALL, a shell (bash, sh), an editor, or a wildcard (*): any of those gives full control.",
        f"{user} ALL=(root) NOPASSWD: /usr/bin/systemctl restart myapp.service",
        f"{user} ALL=(root) NOPASSWD: /usr/bin/systemctl reload caddy",
        f"{user} ALL=(root) NOPASSWD: /usr/bin/systemctl status --no-pager myapp.service",
        f"{user} ALL=(root) NOPASSWD: /usr/bin/journalctl --no-pager -n 200 -u myapp.service",
        f"{user} ALL=(root) NOPASSWD: /usr/sbin/nginx -t",
    ])


def _out(row: OwnerServer) -> dict:
    return {"id": row.id, "name": row.name, "host": row.host, "port": row.port, "user": row.user,
            "public_key": row.public_key, "connected": bool(row.host_key), "sudoers": sudoers_example(row.user),
            "created_at": row.created_at}


def servers() -> list[dict]:
    with Session(engine) as session:
        return [_out(r) for r in session.exec(select(OwnerServer).order_by(OwnerServer.created_at)).all()]


class ServerBody(BaseModel):
    name: str = PydanticField(min_length=1, max_length=60)
    host: str = PydanticField(min_length=1, max_length=253)
    port: int = PydanticField(default=22, ge=1, le=65535)
    user: str = PydanticField(min_length=1, max_length=32)


def _checked(body: ServerBody) -> ServerBody:
    host, user = body.host.strip(), body.user.strip()
    if not HOST.match(host):
        raise HTTPException(400, "Write the server's address only, like 203.0.113.5 or server.example.com.")
    if not USER.match(user):
        raise HTTPException(400, "Write the account name only, like ubuntu.")
    if user == "root":
        raise HTTPException(400, "Use your own account, not root. Let it run the few commands it needs with sudo "
                                 "through your sudo list.")
    return ServerBody(name=body.name.strip(), host=host, port=body.port, user=user)


@router.get("/api/servers")
def list_servers():
    return servers()


@router.post("/api/servers")
def add_server(body: ServerBody):
    body = _checked(body)
    public, private = _make_key(body.name)
    with Session(engine) as session:
        row = OwnerServer(name=body.name, host=body.host, port=body.port, user=body.user, public_key=public,
                          encrypted_key=private)
        session.add(row)
        session.commit()
        session.refresh(row)
        return _out(row)


@router.put("/api/servers/{server_id}")
def change_server(server_id: str, body: ServerBody):
    body = _checked(body)
    with Session(engine) as session:
        row = session.get(OwnerServer, server_id)
        if not row:
            raise HTTPException(404, "No such server.")
        if (row.host, row.port) != (body.host, body.port):
            row.host_key = None  # a different machine: its key is learned again
        row.name, row.host, row.port, row.user = body.name, body.host, body.port, body.user
        session.add(row)
        session.commit()
        session.refresh(row)
        return _out(row)


@router.delete("/api/servers/{server_id}")
def remove_server(server_id: str):
    with Session(engine) as session:
        row = session.get(OwnerServer, server_id)
        if row:
            for ask in session.exec(select(ServerCommand).where(ServerCommand.server_id == server_id,
                                                                 ServerCommand.status == WAITING)).all():
                ask.status = "stopped"
                session.add(ask)
            session.delete(row)
            session.commit()
    return {"ok": True}


@router.post("/api/servers/{server_id}/test")
def test_server(server_id: str):
    """The owner's own check (their click): signs in, says who it is and what sudo allows without a password.
    Two steps, so a sudo that hangs still shows that signing in works."""
    from .server_ssh import Server, SshError

    try:
        with Server.owner(server_id) as server:
            code, who = server.run("echo \"$(whoami)@$(hostname) | $(uname -sr)\"", timeout=20)
            if code != 0:
                return {"ok": False, "problem": who.strip()[-300:]}
            try:
                _, listed = server.run("sudo -n -l 2>&1 | sed -n '/may run the following/,$p' | tail -n +2",
                                       timeout=SUDO_CHECK)
            except Exception:  # sudo didn't answer (it can't be stopped from this account once it runs)
                name = who.split("@", 1)[-1].split(" |", 1)[0].strip() or "<this server's name>"
                return {"ok": True, "who": who.strip()[:200], "sudo": [],
                        "sudo_problem": SUDO_HANGS.format(name=name)}
    except SshError as e:
        return {"ok": False, "problem": str(e)}
    except Exception:
        return {"ok": False, "problem": "The server stopped answering. Try again in a minute."}
    lines = [l.strip() for l in listed.splitlines() if l.strip()]
    return {"ok": True, "who": who.strip()[:200], "sudo": [mask(l)[:200] for l in lines][:30]}


SUDO_CHECK = 15  # seconds
SUDO_HANGS = ("Signing in works, but sudo didn't answer within 15 seconds. This usually means the server can't "
              "look up its own name: add the line \"127.0.1.1 {name}\" to /etc/hosts on the server (as yourself, "
              "with sudo), then test again. Until then, every sudo command the bot asks for will hang.")


# ---------- one command: asked, answered, run ----------

def _row(row: ServerCommand, names: dict | None = None) -> dict:
    return {"id": row.id, "server_id": row.server_id, "server": (names or {}).get(row.server_id, ""),
            "project_id": row.project_id, "bot": row.bot, "command": row.command, "why": row.why, "risk": row.risk,
            "status": row.status, "exit_code": row.exit_code, "output": row.output, "answered_via": row.answered_via,
            "asked_at": row.asked_at, "answered_at": row.answered_at, "finished_at": row.finished_at}


def _names() -> dict:
    with Session(engine) as session:
        return {r.id: r.name for r in session.exec(select(OwnerServer)).all()}


def ask(server_id: str, project_id: str, bot: str, command: str, why: str,
        timeout: int = DEFAULT_TIMEOUT) -> ServerCommand:
    """Saves the bot's command for the owner's answer (or as refused). Never runs it."""
    command = command.strip()[:MAX_COMMAND]
    no = refused(command)
    with Session(engine) as session:
        row = ServerCommand(server_id=server_id, project_id=project_id, bot=bot, command=command,
                            why=re.sub(r"\s+", " ", why or "").strip()[:400], risk=risk(command),
                            timeout=max(5, min(int(timeout or DEFAULT_TIMEOUT), MAX_TIMEOUT)),
                            status="refused" if no else WAITING, output=f"Stackee never runs this: {no}." if no else "")
        session.add(row)
        session.commit()
        session.refresh(row)
        return row


def _move(command_id: int, to: str, **values) -> bool:
    """asking -> `to`, only if it is still asking (two answers, or an answer and the time running out)."""
    with Session(engine) as session:
        done = session.exec(update(ServerCommand).where(ServerCommand.id == command_id, ServerCommand.status == WAITING)
                            .values(status=to, **values))
        session.commit()
        return bool(done.rowcount)


def get(command_id: int) -> ServerCommand | None:
    with Session(engine) as session:
        return session.get(ServerCommand, command_id)


def decide(command_id: int, allow: bool, via: str = "stackee") -> dict:
    """The owner's answer. Allowed: Stackee runs it now (in the background) and the bot gets its output."""
    row = get(command_id)
    if not row:
        raise HTTPException(404, "No such command.")
    if row.status != WAITING:
        return _row(row, _names())
    if refused(row.command):  # the rules may have grown since it was asked
        _move(command_id, "refused", answered_at=utcnow(), output=f"Stackee never runs this: {refused(row.command)}.")
    elif _move(command_id, "running" if allow else "denied", answered_at=utcnow(), answered_via=via):
        if allow:
            threading.Thread(target=execute, args=(command_id,), daemon=True).start()
    _told_owner(command_id)
    return _row(get(command_id), _names())


def execute(command_id: int) -> None:
    """Runs an allowed command on its server and saves how it went."""
    from .server_ssh import Server, SshError

    row = get(command_id)
    if not row or row.status != "running":
        return
    limit = max(5, min(int(row.timeout or DEFAULT_TIMEOUT), MAX_TIMEOUT))
    code, output, status = None, "", "failed"
    try:
        with Server.owner(row.server_id) as server:
            code, output = server.run(row.command, timeout=limit)
        status = "done" if code == 0 else "failed"
    except SshError as e:
        output = str(e)
    except Exception as e:  # a timeout or a dropped connection
        output = f"It didn't finish within {limit} seconds, or the connection dropped ({type(e).__name__})."
        if ADMIN.search(row.command):
            output += (" sudo itself may be hanging: on some servers it can't look up the server's own name. Tell "
                       "the owner to test the connection in Settings, Your servers, which says how to fix it.")
        errors.log.info("Server bot: command %s stopped: %s", command_id, type(e).__name__)
    with Session(engine) as session:
        row = session.get(ServerCommand, command_id)
        if row:
            row.status, row.exit_code, row.output, row.finished_at = status, code, _short(output), utcnow()
            session.add(row)
            session.commit()


def wait(command_id: int, step: float = 1.0) -> ServerCommand:
    """In the bot's tool: until the owner answers and the command has run, or the wait is over."""
    deadline = time.time() + ASK_WAIT
    while True:
        row = get(command_id)
        if row is None:
            raise RuntimeError("The command was removed.")
        if row.status in OVER:
            return row
        if row.status == WAITING and time.time() > deadline:
            if _move(command_id, "expired", answered_at=utcnow()):
                return get(command_id)
        if row.status == "running" and time.time() > deadline + MAX_TIMEOUT + 60:
            return row  # Stackee went away mid-run: the bot says so
        time.sleep(step)


def tool_text(row: ServerCommand) -> str:
    """What the bot reads back."""
    if row.status == "refused":
        return row.output + " Don't try another way to do the same; tell the owner what you wanted and why."
    if row.status == "denied":
        return "The owner said no. Don't run it, or anything like it; tell them what you wanted and ask what they prefer."
    if row.status == "expired":
        return (f"The owner didn't answer within {ASK_WAIT // 60} minutes, so it didn't run. Finish what you can and "
                "say in your reply what's waiting for their OK.")
    if row.status == "stopped":
        return "The owner stopped it, or removed the server. Don't run it again; say so in your reply."
    if row.status == "running":
        return "It's still running on the server, or Stackee restarted while it ran. Check its result with a new command."
    head = f"Exit code {row.exit_code}." if row.exit_code is not None else "It didn't run to the end."
    note = ("" if row.exit_code != 1 or "sudo" not in row.command else
            " If sudo said a password is required, that command isn't on the owner's sudo list: tell them the exact "
            "line to add to it, don't look for another way.")
    return f"{head}{note}\n\n{row.output or '(no output)'}"


@router.get("/api/server-commands")
def list_commands(status: str = "", project_id: str = "", bot: str = "", limit: int = 30):
    with Session(engine) as session:
        query = select(ServerCommand)
        if status:
            query = query.where(ServerCommand.status == status)
        if project_id:
            query = query.where(ServerCommand.project_id == project_id)
        if bot:
            query = query.where(ServerCommand.bot == bot)
        rows = session.exec(query.order_by(ServerCommand.id.desc()).limit(max(1, min(limit, 200)))).all()
    names = _names()
    return [_row(r, names) for r in rows]


class AnswerBody(BaseModel):
    allow: bool


@router.post("/api/server-commands/{command_id}/answer")
def answer(command_id: int, body: AnswerBody):
    return decide(command_id, body.allow, "stackee")


def asking() -> list[dict]:
    """Every command waiting for the owner (for the "What needs your OK" page)."""
    return list_commands(status=WAITING, limit=50)


# ---------- the owner's phone ----------

_told: dict[int, int] = {}  # command id -> the Telegram message that asked


def _phone_text(row: ServerCommand, names: dict) -> str:
    badge = {"read": "Only looks", "change": "Changes something", "sudo": "Uses sudo (full control)"}[row.risk]
    lines = [f"<b>Server bot asks to run on {_html(names.get(row.server_id, 'your server'))}</b> ({badge}):",
             f"<pre>{_html(row.command[:1500])}</pre>"]
    if row.why:
        lines.append("Why: " + _html(row.why))
    return "\n".join(lines)


def _html(text: str) -> str:
    import html

    return html.escape(text or "", quote=False)


def tell_phone() -> None:
    """New asks to the owner's paired phone, with Allow and Deny buttons (gateway handles the taps)."""
    from . import gateway

    data = gateway.state()
    if not data.get("on") or not data.get("chat") or not gateway.token():
        return
    names = _names()
    with Session(engine) as session:
        rows = session.exec(select(ServerCommand).where(ServerCommand.status == WAITING)).all()
    for row in rows:
        if row.id in _told:
            continue
        buttons = {"inline_keyboard": [[{"text": "Allow", "callback_data": f"srv:{row.id}:y"},
                                        {"text": "Deny", "callback_data": f"srv:{row.id}:n"}]]}
        try:
            sent = gateway.call("sendMessage", {"chat_id": data["chat"], "text": _phone_text(row, names),
                                                "parse_mode": "HTML", "reply_markup": json.dumps(buttons)})
            _told[row.id] = int((sent or {}).get("message_id") or 0)
        except gateway.Trouble:
            _told[row.id] = 0  # not again; it still waits in Stackee
            errors.log.info("Server bot: couldn't tell the phone about command %s", row.id)


def _told_owner(command_id: int) -> None:
    """After an answer: the phone's ask shows what happened, without its buttons."""
    from . import gateway

    message = _told.get(command_id)
    row = get(command_id)
    if not message or not row:
        return
    data = gateway.state()
    said = {"running": "Allowed. Running it now.", "denied": "Denied. It won't run.",
            "refused": "Stackee never runs this.", "expired": "No answer in time; it didn't run."}.get(row.status, "")
    try:
        gateway.call("editMessageText", {"chat_id": data.get("chat"), "message_id": message, "parse_mode": "HTML",
                                         "text": _phone_text(row, _names()) + "\n\n<b>" + said + "</b>"})
    except gateway.Trouble:
        pass


def tap(data: str, chat: str) -> str:
    """A tap on Allow or Deny on the owner's phone (gateway checked it came from the paired chat)."""
    match = re.fullmatch(r"srv:(\d+):([yn])", data or "")
    if not match:
        return "That button is out of date."
    row = get(int(match.group(1)))
    if not row:
        return "That command is gone."
    if row.status != WAITING:
        return "Already answered."
    decide(row.id, match.group(2) == "y", "telegram")
    return "Allowed. Running it now." if match.group(2) == "y" else "Denied."


async def watch_forever() -> None:
    """Started with the app: tells the phone about new asks, and closes asks whose bot stopped waiting."""
    while True:
        try:
            await asyncio.to_thread(tell_phone)
            await asyncio.to_thread(_close_stale)
        except Exception:
            errors.log.exception("Server bot: the watcher failed once")
        await asyncio.sleep(2)


def _close_stale() -> None:
    """An ask older than its wait (its bot's run ended or Stackee restarted): it can't run any more."""
    cutoff = utcnow().timestamp() - ASK_WAIT - 30
    with Session(engine) as session:
        old = session.exec(select(ServerCommand).where(ServerCommand.status.in_([WAITING, "running"]))).all()
        ids = [r.id for r in old if _ts(r.asked_at) < cutoff - (MAX_TIMEOUT if r.status == "running" else 0)]
    for command_id in ids:
        row = get(command_id)
        if row and row.status == WAITING:
            _move(command_id, "expired", answered_at=utcnow())
            _told_owner(command_id)
        elif row and row.status == "running":
            with Session(engine) as session:
                found = session.get(ServerCommand, command_id)
                found.status, found.output = "failed", "Stackee restarted while it ran; its result is unknown."
                session.add(found)
                session.commit()


def _ts(value: datetime) -> float:
    return (value if value.tzinfo else value.replace(tzinfo=timezone.utc)).timestamp()


def after_restart() -> None:
    """At start: commands that were running when Stackee stopped have an unknown result."""
    with Session(engine) as session:
        for row in session.exec(select(ServerCommand).where(ServerCommand.status == "running")).all():
            row.status, row.output = "failed", "Stackee restarted while it ran; its result is unknown."
            session.add(row)
        session.commit()


# ---------- the bot's tool (server_mcp.py) ----------

def mcp_entry(project_id: str, key: str) -> dict:
    from pathlib import Path

    launcher = Path(__file__).resolve().parents[1] / "server_mcp.py"
    return {"command": sys.executable, "args": [str(launcher), "--project", project_id, "--bot", key]}


def prompt_part() -> str:
    """The bot's "Your servers" section: which servers, and how asking works."""
    names = servers()
    if not names:
        return ("- Use my server: on, but the owner hasn't added a server yet (Settings, Your servers). Tell them to add "
                "one; you can't reach any server until then")
    listed = "; ".join(f"\"{s['name']}\" ({s['user']}@{s['host']})" for s in names)
    return ("- Use my server: on. Your servers: " + listed + ". Run commands there with `server_run` (mcp__server__"
            "server_run). EVERY command waits for the owner's OK in Stackee or on their phone, so: one clear step per "
            "command, a short `why` in plain words, and never a long chain of unrelated steps. sudo only works for the "
            "exact commands on the owner's sudo list (run `sudo -n -l` to see it); never ask for their password")


VERSION = "2025-06-18"
TOOLS = [
    {
        "name": "server_run",
        "description": (
            "Run one shell command (bash, as the owner's account) on one of the owner's servers. It waits for the "
            "owner to allow it (up to 15 minutes), then Stackee runs it and you get the exit code and the output. "
            "Some commands are never run (wiping disks, piping downloads into a shell, changing sign-in or sudo "
            "rules, reading private keys). sudo works only for the commands on the owner's sudo list: it never "
            "asks for a password. Use --no-pager with systemctl and journalctl."),
        "inputSchema": {
            "type": "object",
            "properties": {
                "command": {"type": "string", "description": "The command, e.g. `df -h` or `sudo systemctl restart myapp.service`."},
                "why": {"type": "string", "description": "In plain words for the owner: what this does and why (one sentence)."},
                "server": {"type": "string", "description": "The server's name, when the owner has more than one."},
                "timeout_seconds": {"type": "integer", "description": f"Up to {MAX_TIMEOUT} once allowed. Default {DEFAULT_TIMEOUT}."},
            },
            "required": ["command", "why"],
        },
    },
    {
        "name": "server_list",
        "description": "The owner's servers you can use: name, address and account.",
        "inputSchema": {"type": "object", "properties": {}},
    },
]


def _pick(name: str) -> tuple[dict | None, str]:
    found = servers()
    if not found:
        return None, "The owner hasn't added a server yet: ask them to add one in Settings, Your servers."
    if not name:
        if len(found) == 1:
            return found[0], ""
        return None, "The owner has several servers: say which with `server` (" + ", ".join(s["name"] for s in found) + ")."
    match = [s for s in found if s["name"].lower() == name.strip().lower() or s["id"] == name.strip()]
    if not match:
        return None, f"There's no server called {name}. The owner's servers: " + ", ".join(s["name"] for s in found) + "."
    return match[0], ""


def call_tool(project_id: str, key: str, name: str, args: dict) -> tuple[str, bool]:
    if name == "server_list":
        found = servers()
        return (json.dumps([{"name": s["name"], "host": s["host"], "user": s["user"]} for s in found])
                if found else "The owner hasn't added a server yet."), False
    if name != "server_run":
        return f"There's no tool called {name}.", True
    command = str(args.get("command") or "").strip()
    if not command:
        return "Give the command to run.", True
    if len(command) > MAX_COMMAND:
        return f"That's too long for one step (over {MAX_COMMAND} characters): split it, or put a script in a file first.", True
    server, problem = _pick(str(args.get("server") or ""))
    if not server:
        return problem, True
    try:
        wanted = int(args.get("timeout_seconds") or DEFAULT_TIMEOUT)
    except (TypeError, ValueError):
        wanted = DEFAULT_TIMEOUT
    row = ask(server["id"], project_id, key, command, str(args.get("why") or ""), wanted)
    if row.status == "refused":
        return tool_text(row), True
    row = wait(row.id)
    return tool_text(row), row.status != "done"


def _answer(request: dict, project_id: str, key: str) -> dict | None:
    method, rid = request.get("method"), request.get("id")
    if rid is None:
        return None
    if method == "initialize":
        asked = (request.get("params") or {}).get("protocolVersion")
        result = {"protocolVersion": asked or VERSION, "capabilities": {"tools": {}},
                  "serverInfo": {"name": "stackee-server", "version": "1.0.0"}}
    elif method == "ping":
        result = {}
    elif method == "tools/list":
        result = {"tools": TOOLS}
    elif method == "tools/call":
        params = request.get("params") or {}
        args = params.get("arguments") if isinstance(params.get("arguments"), dict) else {}
        try:
            text, failed = call_tool(project_id, key, str(params.get("name") or ""), args)
        except Exception as e:
            text, failed = f"Stackee couldn't do that: {type(e).__name__}.", True
        result = {"content": [{"type": "text", "text": text}], "isError": failed}
    else:
        return {"jsonrpc": "2.0", "id": rid, "error": {"code": -32601, "message": f"Unknown method {method}"}}
    return {"jsonrpc": "2.0", "id": rid, "result": result}


def serve(argv: list[str]) -> None:
    """stdio MCP server for one bot's run: --project <id> --bot <key>. Each call runs in its own thread, so a
    call waiting for the owner doesn't hold up the rest."""
    opts = dict(zip(argv[::2], argv[1::2]))
    project_id, key = opts.get("--project", ""), opts.get("--bot", "")
    sys.stdin.reconfigure(encoding="utf-8")  # type: ignore[union-attr]
    sys.stdout.reconfigure(encoding="utf-8")  # type: ignore[union-attr]
    out = threading.Lock()
    calls: list[threading.Thread] = []

    def reply(request: dict) -> None:
        answer_ = _answer(request, project_id, key)
        if answer_ is not None:
            with out:
                sys.stdout.write(json.dumps(answer_, ensure_ascii=False, default=str) + "\n")
                sys.stdout.flush()

    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            request = json.loads(line)
        except ValueError:
            continue
        if request.get("method") == "tools/call":
            worker = threading.Thread(target=reply, args=(request,), daemon=True)
            worker.start()
            calls.append(worker)
        else:
            reply(request)
    for worker in calls:  # the run closed its side: answer what is still in hand first
        worker.join(ASK_WAIT + MAX_TIMEOUT)
