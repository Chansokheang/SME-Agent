"""The Chief's tools for the owner's own Chrome (stdio MCP): each call goes to Stackee's relay
(app/owner_chrome.py), which hands it to the Stackee Chief extension in the owner's Chrome."""

import argparse
import json
import sys
import threading
import urllib.error
import urllib.request

REF = {"ref": {"type": "integer", "description": "The element's number from chrome_read, e.g. 12 for [12]."}}

TOOLS = [
    {"name": "chrome_open",
     "description": "Open a page in the owner's own Chrome, in the tab group named Chief (your tab; the owner's "
                    "other tabs are never touched). Returns what the page shows, with numbered elements.",
     "inputSchema": {"type": "object", "properties": {
         "url": {"type": "string"},
         "new_tab": {"type": "boolean", "description": "A second tab instead of reusing yours. Default false."}},
         "required": ["url"], "additionalProperties": False}},
    {"name": "chrome_read",
     "description": "What your Chief tab shows now: its address, title, text, and the elements you can use, "
                    "numbered like [12] button \"Search\". A long page comes in parts: the answer says how many.",
     "inputSchema": {"type": "object", "properties": {
         "part": {"type": "integer", "description": "Which part of a long page, from 1 (its top). Default 1."}},
         "additionalProperties": False}},
    {"name": "chrome_click",
     "description": "Click element [ref] from chrome_read. A click that sends, books, pays, orders or confirms waits for "
                    "the owner to approve it in Chrome first (up to 15 minutes); say what it does in `why`.",
     "inputSchema": {"type": "object", "properties": {**REF, "why": {"type": "string"}},
                     "required": ["ref"], "additionalProperties": False}},
    {"name": "chrome_type",
     "description": "Type into field [ref]. Never passwords, card details or codes: those fields refuse, and the "
                    "owner types them (use chrome_ask_owner). `submit` presses Enter after.",
     "inputSchema": {"type": "object", "properties": {**REF, "text": {"type": "string"}, "submit": {"type": "boolean"}},
                     "required": ["ref", "text"], "additionalProperties": False}},
    {"name": "chrome_select",
     "description": "Choose an option in drop-down [ref], by its visible text or value.",
     "inputSchema": {"type": "object", "properties": {**REF, "option": {"type": "string"}},
                     "required": ["ref", "option"], "additionalProperties": False}},
    {"name": "chrome_scroll",
     "description": "Scroll your Chief tab, for pages that load more as you go down, then read it from its top again "
                    "(chrome_read with `part` for the rest of the text).",
     "inputSchema": {"type": "object", "properties": {"direction": {"type": "string", "enum": ["down", "up"]}},
                     "required": ["direction"], "additionalProperties": False}},
    {"name": "chrome_back",
     "description": "Go back one page in your Chief tab.",
     "inputSchema": {"type": "object", "properties": {}, "additionalProperties": False}},
    {"name": "chrome_screenshot",
     "description": "A picture of your Chief tab (only while it's the tab showing in its window).",
     "inputSchema": {"type": "object", "properties": {}, "additionalProperties": False}},
    {"name": "chrome_ask_owner",
     "description": "Ask the owner to do something themselves in your Chief tab (sign in, type a code or card, "
                    "solve a check) and wait until they press Done (up to 15 minutes). Never ask for passwords "
                    "in the chat.",
     "inputSchema": {"type": "object", "properties": {"message": {"type": "string"}},
                     "required": ["message"], "additionalProperties": False}},
]


def main(argv: list[str]) -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--server", required=True)
    parser.add_argument("--key-file", required=True)
    opts = parser.parse_args(argv)
    lock = threading.Lock()

    def send(msg: dict) -> None:
        with lock:
            sys.stdout.write(json.dumps(msg) + "\n")
            sys.stdout.flush()

    def text(msg_id, words: str, error: bool = False) -> None:
        send({"jsonrpc": "2.0", "id": msg_id, "result": {"content": [{"type": "text", "text": words}], "isError": error}})

    def step(msg_id, name: str, args: dict) -> None:
        try:
            with open(opts.key_file, encoding="utf-8") as f:
                key = f.read().strip()
            req = urllib.request.Request(
                opts.server + "/api/owner-chrome/step", method="POST",
                data=json.dumps({"name": name, "args": args}).encode(),
                headers={"Content-Type": "application/json", "X-Stackee-Key": key})
            with urllib.request.urlopen(req, timeout=16 * 60) as r:
                result = json.load(r)
        except (OSError, ValueError, urllib.error.URLError) as exc:
            text(msg_id, f"Couldn't reach Stackee: {exc}", error=True)
            return
        if result.get("error"):
            text(msg_id, str(result["error"]), error=True)
            return
        send({"jsonrpc": "2.0", "id": msg_id, "result": {"content": result.get("content") or [], "isError": False}})

    for line in sys.stdin:
        try:
            msg = json.loads(line)
        except ValueError:
            continue
        method, msg_id = msg.get("method"), msg.get("id")
        if method == "initialize":
            send({"jsonrpc": "2.0", "id": msg_id, "result": {
                "protocolVersion": (msg.get("params") or {}).get("protocolVersion") or "2025-06-18",
                "capabilities": {"tools": {}}, "serverInfo": {"name": "stackee-your-chrome", "version": "1"}}})
        elif method == "tools/list":
            send({"jsonrpc": "2.0", "id": msg_id, "result": {"tools": TOOLS}})
        elif method == "tools/call":
            params = msg.get("params") or {}
            name, args = str(params.get("name") or ""), params.get("arguments") or {}
            if name not in {t["name"] for t in TOOLS}:
                text(msg_id, "Unknown tool.", error=True)
                continue
            threading.Thread(target=step, args=(msg_id, name, args if isinstance(args, dict) else {}), daemon=True).start()
        elif msg_id is not None:
            send({"jsonrpc": "2.0", "id": msg_id, "error": {"code": -32601, "message": "Unknown method"}})


if __name__ == "__main__":
    main(sys.argv[1:])
