"""Stackee's own Telegram service: a small MCP server (stdio) for the owner's Telegram bot.

Bots and the Chief use it to message the owner, or a chat the owner's bot is in, through the Telegram Bot
API. It needs only TELEGRAM_BOT_TOKEN, the token BotFather gives (kept encrypted by Stackee and handed
to this process in its environment). Run as a plain script (`python telegram_mcp.py`), with the Python
standard library only, so connecting Telegram downloads nothing.

Which chat: a message goes to the chat_id given, else TELEGRAM_CHAT_ID when set, else the chat that
last wrote to the bot (the owner opens their bot in Telegram and presses Start once).
"""

from __future__ import annotations

import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request

API = "https://api.telegram.org"
LIMIT = 4096  # Telegram's longest message
VERSION = "2025-06-18"

TOOLS = [
    {
        "name": "send_message",
        "description": ("Send a text message from the owner's Telegram bot. Without chat_id it goes to the chat that last "
                        "wrote to the bot (usually the owner). Long text is split into several messages."),
        "inputSchema": {
            "type": "object",
            "properties": {
                "text": {"type": "string", "description": "The message, plain text."},
                "chat_id": {"type": "string", "description": "Optional: the chat to send to (a number, or @channelname)."},
            },
            "required": ["text"],
        },
    },
    {
        "name": "recent_messages",
        "description": "The latest messages people sent to the bot, with each chat's id and name (newest last).",
        "inputSchema": {
            "type": "object",
            "properties": {"limit": {"type": "integer", "description": "How many, 1 to 50. Default 10."}},
        },
    },
    {
        "name": "bot_info",
        "description": "The bot's name and username, to check the token works.",
        "inputSchema": {"type": "object", "properties": {}},
    },
]


# Tools that only read: the Connections page marks them, so the owner sees which ones can send.
for _tool in TOOLS:
    if _tool["name"] in ('recent_messages', 'bot_info'):
        _tool["annotations"] = {"readOnlyHint": True}

class Trouble(Exception):
    pass


PREFIX = ""  # --env-prefix: Stackee names the settings per connection, so two bots never clash


def _token() -> str:
    token = os.environ.get(PREFIX + "TELEGRAM_BOT_TOKEN", "").strip()
    if not token:
        raise Trouble("The bot's token isn't set: the owner adds it on the Telegram connector, under Connections in Stackee.")
    return token


def _call(method: str, params: dict | None = None) -> object:
    """One Bot API call. Errors never carry the token (it's part of the address)."""
    data = urllib.parse.urlencode(params or {}).encode()
    request = urllib.request.Request(f"{API}/bot{_token()}/{method}", data=data, method="POST")
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            body = json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        try:
            body = json.loads(e.read().decode("utf-8"))
        except ValueError:
            raise Trouble(f"Telegram answered {e.code}.") from None
    except (urllib.error.URLError, TimeoutError, OSError):
        raise Trouble("Couldn't reach Telegram. Check this computer's internet connection.") from None
    if not body.get("ok"):
        description = str(body.get("description") or "unknown problem")
        if body.get("error_code") == 401:
            description = "the bot token isn't valid (copy it again from BotFather)"
        raise Trouble(f"Telegram refused it: {description}.")
    return body.get("result")


def _messages(limit: int = 10) -> list[dict]:
    updates = _call("getUpdates", {"limit": 100, "timeout": 0}) or []
    out = []
    for update in updates if isinstance(updates, list) else []:
        message = update.get("message") or update.get("channel_post") or update.get("edited_message")
        if not isinstance(message, dict):
            continue
        chat = message.get("chat") or {}
        sender = message.get("from") or {}
        out.append({
            "chat_id": chat.get("id"),
            "chat": chat.get("title") or " ".join(x for x in (chat.get("first_name"), chat.get("last_name")) if x) or chat.get("username"),
            "from": sender.get("first_name") or sender.get("username"),
            "text": message.get("text") or message.get("caption") or "(not text)",
            "date": message.get("date"),
        })
    return out[-max(1, min(limit, 50)):]


def _send(text: str, chat_id: str | None) -> str:
    text = text.strip()
    if not text:
        raise Trouble("There's no text to send.")
    target = (chat_id or "").strip() or os.environ.get(PREFIX + "TELEGRAM_CHAT_ID", "").strip()
    if not target:
        latest = _messages(50)
        if not latest:
            raise Trouble("No chat to send to yet: the owner needs to open the bot in Telegram and press Start "
                          "(or send it any message) once.")
        target = str(latest[-1]["chat_id"])
    parts = [text[i:i + LIMIT] for i in range(0, len(text), LIMIT)]
    for part in parts:
        _call("sendMessage", {"chat_id": target, "text": part})
    return f"Sent to chat {target}" + (f" in {len(parts)} messages." if len(parts) > 1 else ".")


def _run(name: str, args: dict) -> str:
    if name == "send_message":
        return _send(str(args.get("text") or ""), args.get("chat_id") and str(args["chat_id"]))
    if name == "recent_messages":
        try:
            limit = int(args.get("limit") or 10)
        except (TypeError, ValueError):
            limit = 10
        found = _messages(limit)
        return json.dumps(found, ensure_ascii=False) if found else "No messages to the bot yet."
    if name == "bot_info":
        me = _call("getMe") or {}
        return json.dumps({"name": me.get("first_name"), "username": me.get("username")}, ensure_ascii=False)
    raise Trouble(f"There's no tool called {name}.")


def _answer(request: dict) -> dict | None:
    method, rid = request.get("method"), request.get("id")
    if rid is None:  # a notification: nothing to answer
        return None
    if method == "initialize":
        asked = (request.get("params") or {}).get("protocolVersion")
        result = {"protocolVersion": asked or VERSION, "capabilities": {"tools": {}},
                  "serverInfo": {"name": "stackee-telegram", "version": "1.0.0"}}
    elif method == "ping":
        result = {}
    elif method == "tools/list":
        result = {"tools": TOOLS}
    elif method == "tools/call":
        params = request.get("params") or {}
        try:
            text, failed = _run(str(params.get("name")), params.get("arguments") or {}), False
        except Trouble as e:
            text, failed = str(e), True
        result = {"content": [{"type": "text", "text": text}], "isError": failed}
    else:
        return {"jsonrpc": "2.0", "id": rid, "error": {"code": -32601, "message": f"Unknown method {method}"}}
    return {"jsonrpc": "2.0", "id": rid, "result": result}


def main() -> None:
    global PREFIX
    if "--env-prefix" in sys.argv[1:-1]:
        PREFIX = sys.argv[sys.argv.index("--env-prefix") + 1]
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
        reply = _answer(request) if isinstance(request, dict) else None
        if reply is not None:
            sys.stdout.write(json.dumps(reply, ensure_ascii=False) + "\n")
            sys.stdout.flush()


if __name__ == "__main__":
    main()
