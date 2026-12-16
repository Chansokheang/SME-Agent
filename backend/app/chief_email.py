"""The Chief's email card: an email the owner asked it to draft, shown in the chat where the owner edits
the To, Cc, Subject and text, then saves it to the Drafts of one of their mailboxes or sends it. It's sent
only by the owner: their press of Send, or their own message telling the Chief to send it (chief.py "now").

Mailboxes: a signed-in Gmail (Google's Gmail service, whose sign-in includes making drafts), or a mailbox
on Stackee's own Email service (IMAP, its app password).
"""

import base64
import json
import re
import threading
import urllib.error
import urllib.parse
import urllib.request

from sqlmodel import Session, select

from . import connectors, email_mcp, service_signin
from .db import Connector

GMAIL_HOST = "gmailmcp.googleapis.com"
DRAFTS = "https://gmail.googleapis.com/gmail/v1/users/me/drafts"
SEND = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send"
MAX_BODY = 20_000
_mail_lock = threading.Lock()  # email_mcp reads its settings through one function: one mailbox at a time


class NotSaved(Exception):
    """Why the draft wasn't saved, in plain words (the card stays waiting, so the owner can try again)."""


def _kind(c: Connector) -> str:
    if c.transport in ("http", "sse") and GMAIL_HOST in (c.url or ""):
        return "gmail"
    if c.transport == "stdio" and (c.command or "").split()[:1] == ["stackee-email"]:
        return "imap"
    return ""


def mailboxes(session: Session) -> list[dict]:
    """The owner's mailboxes a draft can be saved to, ready ones first."""
    out = []
    for c in session.exec(select(Connector)).all():
        kind = _kind(c)
        if kind == "gmail":
            ready = service_signin.status(c)["signed_in"]
        elif kind == "imap":
            held = connectors.values_of(c)
            ready = bool(held.get("EMAIL_ADDRESS") and held.get("EMAIL_PASSWORD"))
        else:
            continue
        out.append({"id": c.id, "name": c.name, "ready": ready})
    return sorted(out, key=lambda m: not m["ready"])


def _text(value, limit: int) -> str:
    return str(value or "").strip()[:limit]


def card(session: Session, action: dict) -> dict | None:
    """The email the Chief drafted, as a card the owner edits. None when there's nothing to draft."""
    body = _text(action.get("body"), MAX_BODY)
    if not body:
        return None
    boxes = mailboxes(session)
    wanted = str(action.get("account") or "")
    account = wanted if any(m["id"] == wanted for m in boxes) else (boxes[0]["id"] if boxes else "")
    subject = " ".join(_text(action.get("subject"), 300).split())
    return {"type": "email", "status": "waiting", "to": _text(action.get("to"), 1000), "cc": _text(action.get("cc"), 1000),
            "subject": subject, "body": body, "account": account, "accounts": boxes,
            "label": f'Email: {subject or "(no subject)"}'}


def _gmail(c: Connector, message, sending: bool = False) -> str:
    token = service_signin.token(c)
    if not token:
        raise NotSaved(f"Sign in to {c.name} again under Connections, then try again.")
    raw = base64.urlsafe_b64encode(message.as_bytes()).decode()
    payload = {"raw": raw} if sending else {"message": {"raw": raw}}
    request = urllib.request.Request(SEND if sending else DRAFTS, data=json.dumps(payload).encode(), method="POST",
                                     headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(request, timeout=20) as answer:
            json.loads(answer.read().decode("utf-8") or "{}")
    except urllib.error.HTTPError as e:
        if e.code in (401, 403):
            raise NotSaved(f"Gmail didn't let Stackee {'send' if sending else 'save drafts'} for {c.name}. Sign in "
                           "to it again under Connections, then try again.") from None
        raise NotSaved(f"Gmail didn't {'send the email' if sending else 'keep the draft'} (answer {e.code}).") from None
    except (urllib.error.URLError, TimeoutError):
        raise NotSaved("Couldn't reach Gmail. Check the internet connection and try again.") from None
    if sending:
        return f"Sent from {c.name} to {', '.join(_everyone(message))}."
    return f"Saved to Drafts in {c.name}. Open Gmail to send it."


def _everyone(message) -> list[str]:
    return [a.strip() for part in (message.get("To", ""), message.get("Cc", "")) for a in str(part).split(",") if a.strip()]


def _imap(c: Connector, fields: dict, sending: bool = False) -> str:
    held = connectors.values_of(c)
    with _mail_lock:
        before = email_mcp._env
        email_mcp._env = lambda name: held.get(name, "")
        try:
            said = email_mcp.send(fields) if sending else email_mcp.draft(fields)
        except email_mcp.Trouble as e:
            raise NotSaved(str(e)) from None
        finally:
            email_mcp._env = before
    return said.replace("not sent. The owner can open it there and send it.", "not sent. Open it there to send it.")


def keep(card: dict, edits: dict | None) -> None:
    """The owner's edits on the card, kept on it (as they type, and before Save or Send)."""
    for key, limit in (("to", 1000), ("cc", 1000), ("subject", 300), ("body", MAX_BODY), ("account", 64)):
        if edits and key in edits and edits[key] is not None:
            card[key] = _text(edits[key], limit)
    card["subject"] = " ".join(card.get("subject", "").split())
    card["label"] = f'Email: {card["subject"] or "(no subject)"}'


PLACEHOLDER = re.compile(r"\[[^\]\n]{2,60}\]")


def save(session: Session, card: dict, edits: dict | None, sending: bool = False) -> str:
    """Save (the draft goes to the mailbox the owner picked) or Send (it goes out from that mailbox), with the
    owner's edits first."""
    keep(card, edits)
    c = session.get(Connector, card.get("account") or "")
    if not c or not _kind(c):
        raise NotSaved("Pick the mailbox to use. Connect Gmail or Email under Connections first.")
    fields = {"to": card.get("to", ""), "cc": card.get("cc", ""), "subject": card["subject"], "body": card.get("body", "")}
    left = PLACEHOLDER.findall(fields["body"] + " " + fields["subject"]) if sending else []
    if left:
        raise NotSaved(f"Fill in {', '.join(dict.fromkeys(left))} first, then send it.")
    if _kind(c) == "imap":
        return _imap(c, fields, sending)
    sender = service_signin.status(c)["account"] or "me"
    try:
        message = email_mcp.compose(fields, sender)
    except email_mcp.Trouble as e:
        raise NotSaved(str(e)) from None
    return _gmail(c, message, sending)
