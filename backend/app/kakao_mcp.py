"""Stackee's own KakaoTalk service: a small MCP server (stdio) that sends KakaoTalk messages with the
owner's Kakao sign-in, through Kakao's Message API.

It sends to the owner's own chat ("send to me") or to friends who also signed in to the owner's Kakao
app once (Kakao's rule: before Kakao approves the app, only members of the app's team). Kakao's messages
carry text and a link button, not files: an invoice goes as a link (to Google Drive, say).

It needs only KAKAO_ACCESS_TOKEN, which Stackee renews and hands to this process in its environment.
Run as a plain script (`python kakao_mcp.py`), with the Python standard library only.
"""

from __future__ import annotations

import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request

API = "https://kapi.kakao.com"
TEXT_LIMIT = 200  # Kakao's longest text template
MAX_TO = 5  # receivers per message, Kakao's limit
VERSION = "2025-06-18"

TOOLS = [
    {
        "name": "list_friends",
        "description": ("The owner's KakaoTalk friends who can get messages from Stackee: those who signed in to the "
                        "owner's Kakao app once. Gives each friend's name and uuid."),
        "inputSchema": {"type": "object", "properties": {}},
    },
    {
        "name": "send_to_friends",
        "description": ("Send a KakaoTalk message to one to five friends (names as list_friends gives them, or uuids). "
                        "Text only, with an optional link button (Kakao can't attach files: share a Drive link). "
                        "Text over 200 characters goes as several messages."),
        "inputSchema": {
            "type": "object",
            "properties": {
                "friends": {"type": "array", "items": {"type": "string"}, "description": "Friend names or uuids."},
                "text": {"type": "string", "description": "The message, plain text."},
                "link": {"type": "string", "description": "Optional: a web address for the button (its domain must be "
                                                          "added to the Kakao app's Web site domains)."},
                "button": {"type": "string", "description": "Optional: the button's words, like Open invoice."},
            },
            "required": ["friends", "text"],
        },
    },
    {
        "name": "send_to_me",
        "description": "Send a KakaoTalk message to the owner's own chat (Chat with myself), with an optional link button.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "text": {"type": "string", "description": "The message, plain text."},
                "link": {"type": "string", "description": "Optional: a web address for the button."},
                "button": {"type": "string", "description": "Optional: the button's words."},
            },
            "required": ["text"],
        },
    },
]


# Tools that only read: the Connections page marks them, so the owner sees which ones can send.
for _tool in TOOLS:
    if _tool["name"] in ('list_friends',):
        _tool["annotations"] = {"readOnlyHint": True}

class Trouble(Exception):
    """What went wrong, in words the bot can pass on."""


PREFIX = ""  # --env-prefix: Stackee names the variable per connection, so two never clash


def _token() -> str:
    found = os.environ.get(PREFIX + "KAKAO_ACCESS_TOKEN", "").strip()
    if not found:
        raise Trouble("KakaoTalk isn't signed in. The owner signs in under Connections, KakaoTalk.")
    return found


def _call(path: str, form: dict | None = None, query: dict | None = None) -> dict:
    url = API + path + ("?" + urllib.parse.urlencode(query) if query else "")
    data = urllib.parse.urlencode(form).encode() if form is not None else None
    request = urllib.request.Request(url, data=data, method="POST" if form is not None else "GET", headers={
        "Authorization": f"Bearer {_token()}",
        **({"Content-Type": "application/x-www-form-urlencoded;charset=utf-8"} if form is not None else {})})
    try:
        with urllib.request.urlopen(request, timeout=20) as answer:
            return json.loads(answer.read().decode("utf-8") or "{}")
    except urllib.error.HTTPError as e:
        try:
            said = json.loads(e.read().decode("utf-8") or "{}")
        except ValueError:
            said = {}
        raise Trouble(_explain(e.code, said)) from None
    except (urllib.error.URLError, TimeoutError) as e:
        raise Trouble(f"Couldn't reach Kakao ({getattr(e, 'reason', e)}).") from None


def _explain(status: int, said: dict) -> str:
    code, msg = said.get("code"), said.get("msg") or ""
    if status == 401 or code == -401:
        return "Kakao turned the sign-in away. The owner signs in to KakaoTalk again under Connections."
    if code == -402:
        return ("The owner hasn't allowed this yet (Kakao asks for it on sign-in: friends list and messages). "
                "Sign in to KakaoTalk again under Connections and allow both.")
    if code == -532:
        return "Kakao's daily message limit for this sender is reached. Try again tomorrow."
    if code == -501:
        return "This Kakao account doesn't use KakaoTalk."
    return f"Kakao said no ({msg or code or status})."


def _friends() -> list[dict]:
    out, offset = [], 0
    while len(out) < 500:
        page = _call("/v1/api/talk/friends", query={"offset": offset, "limit": 100, "friend_order": "nickname"})
        found = page.get("elements") or []
        out += [{"name": f.get("profile_nickname") or "", "uuid": f.get("uuid") or ""} for f in found if f.get("uuid")]
        if not page.get("after_url") or not found:
            break
        offset += len(found)
    return out


def _pieces(text: str) -> list[str]:
    text = text.strip()
    if not text:
        raise Trouble("The message is empty.")
    out = []
    while text:
        if len(text) <= TEXT_LIMIT:
            out.append(text)
            break
        cut = text.rfind("\n", 0, TEXT_LIMIT)
        cut = cut if cut > TEXT_LIMIT // 2 else text.rfind(" ", 0, TEXT_LIMIT)
        cut = cut if cut > TEXT_LIMIT // 2 else TEXT_LIMIT
        out.append(text[:cut].rstrip())
        text = text[cut:].lstrip()
    return out[:10]


def _template(text: str, link: str | None, button: str | None) -> str:
    if link and not link.startswith(("https://", "http://")):
        raise Trouble("The link must be a web address (https://...).")
    target = {"web_url": link, "mobile_web_url": link} if link else {}
    found = {"object_type": "text", "text": text, "link": target}
    if link:
        found["button_title"] = (button or "Open")[:14]
    return json.dumps(found, ensure_ascii=False)


def _who(names: list[str]) -> list[str]:
    if not names:
        raise Trouble("Say which friends to send it to.")
    if len(names) > MAX_TO:
        raise Trouble(f"Kakao sends to at most {MAX_TO} friends at once.")
    known = _friends()
    out = []
    for name in names:
        name = str(name).strip()
        match = [f for f in known if f["uuid"] == name] or [f for f in known if f["name"].lower() == name.lower()]
        if not match:
            listed = ", ".join(f["name"] for f in known[:20]) or "none yet"
            raise Trouble(f"{name} isn't among the friends Stackee can message ({listed}). They sign in to the "
                          "owner's Kakao app once first (the invite link under Connections, KakaoTalk).")
        if len(match) > 1:
            raise Trouble(f"Two friends are called {name}: use their uuid from list_friends.")
        out.append(match[0]["uuid"])
    return out


def _send_friends(args: dict) -> str:
    names = args.get("friends")
    names = [names] if isinstance(names, str) else [str(n) for n in names or []]
    uuids = _who(names)
    reached: set[str] = set()
    for piece in _pieces(str(args.get("text") or "")):
        answer = _call("/v1/api/talk/friends/message/default/send", form={
            "receiver_uuids": json.dumps(uuids), "template_object": _template(piece, args.get("link"), args.get("button"))})
        reached |= set(answer.get("successful_receiver_uuids") or [])
        failed = answer.get("failure_info") or []
        if failed and not reached:
            raise Trouble(f"Kakao didn't deliver it ({failed[0].get('msg') or failed[0].get('code')}).")
    if not reached:
        raise Trouble("Kakao didn't deliver it to anyone.")
    return f"Sent to {len(reached)} of {len(uuids)} on KakaoTalk."


def _send_me(args: dict) -> str:
    for piece in _pieces(str(args.get("text") or "")):
        _call("/v2/api/talk/memo/default/send", form={"template_object": _template(piece, args.get("link"), args.get("button"))})
    return "Sent to your own KakaoTalk chat."


def _run(name: str, args: dict) -> str:
    if name == "list_friends":
        found = _friends()
        return json.dumps(found, ensure_ascii=False) if found else (
            "No friends can get messages yet: each one signs in to the owner's Kakao app once (the invite link "
            "under Connections, KakaoTalk), and before Kakao approves the app they must be on its team.")
    if name == "send_to_friends":
        return _send_friends(args)
    if name == "send_to_me":
        return _send_me(args)
    raise Trouble(f"There's no tool called {name}.")


def _answer(request: dict) -> dict | None:
    method, rid = request.get("method"), request.get("id")
    if rid is None:
        return None
    if method == "initialize":
        asked = (request.get("params") or {}).get("protocolVersion")
        result = {"protocolVersion": asked or VERSION, "capabilities": {"tools": {}},
                  "serverInfo": {"name": "stackee-kakao", "version": "1.0.0"}}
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
