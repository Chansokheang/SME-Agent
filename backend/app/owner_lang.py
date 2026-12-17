"""The language the owner uses Stackee in (English or Korean), picked with the switch in the app.

The screens translate themselves; this side tells the AI which language to write in: the Chief, the
lead and every bot get one paragraph in their instructions. They answer in the language the owner
writes in; the switch is the default where there's nothing to go by. Kept in one small file in the
data folder.
"""

import json
import re

from .config import settings

LANGS = {"en": "English", "ko": "Korean"}
_FILE = settings.data_dir / "owner-language.json"


def get() -> str:
    try:
        lang = json.loads(_FILE.read_text(encoding="utf-8")).get("language")
    except (OSError, ValueError, AttributeError):
        return "en"
    return lang if lang in LANGS else "en"


def set_(lang: str) -> str:
    if lang not in LANGS:
        raise ValueError("Choose English or Korean")
    _FILE.parent.mkdir(parents=True, exist_ok=True)
    _FILE.write_text(json.dumps({"language": lang}), encoding="utf-8")
    return lang


_HANGUL = re.compile("[가-힣]")


def korean(text: str) -> bool:
    """The text is written in Korean: more Hangul letters than Latin ones (an English message that names
    a Korean shop is still English)."""
    hangul = len(_HANGUL.findall(text or ""))
    return hangul > 0 and hangul >= len(re.findall("[A-Za-z]", text or "")) / 3


def talk(project_id: str) -> str | None:
    """The language the owner last wrote in for this project (in any of its chats): "ko" or "en", or
    None when they haven't written. A bot or a call that doesn't see the owner's message itself (a
    brief, a summary for an approval) goes by this instead of the app's switch."""
    from sqlmodel import Session, select

    from .db import Message, engine

    from .lead import TASK_OPENS

    with Session(engine) as session:
        recent = session.exec(select(Message.content).where(Message.project_id == project_id, Message.role == "user")
                              .order_by(Message.id.desc()).limit(50)).all()
    # A task the lead gives a bot is stored as that bot's "user" message, but it's the lead's words, not the
    # owner's: it may quote the Korean site's text while the owner writes in English.
    last = next((m for m in recent if m and m.strip() and not m.lstrip().startswith(TASK_OPENS)), None)
    if not last:
        return None
    # Mostly Hangul, not any Hangul at all: an English message quoting a Korean line is still English.
    return "ko" if korean(last) else "en"


def told(lang: str | None) -> str:
    """One line for a prompt or a brief: the language the owner writes in, when it's known."""
    if lang == "ko":
        return ("The owner writes in Korean: write everything the owner reads (your reply, report, summary, "
                "questions and their choices) in natural, polite Korean (해요체).")
    if lang == "en":
        return "The owner writes in English: write everything the owner reads in English."
    return ""


def prompt_part() -> str:
    """The instruction for the AI: answer in the language the owner writes in; the switch is the default.

    The owner's own words win: an English question gets an English answer even with Korean picked,
    and the other way round. The switch decides only where the owner hasn't written anything to go by.
    """
    default = LANGS[get()]
    korean = "natural, polite Korean (해요체)"
    return (
        "# LANGUAGE\n"
        "Answer in the language the owner writes in: look at the owner's latest message and reply in "
        f"that language (for Korean, {korean}). Where the owner hasn't written anything to go by (a "
        "first greeting, a status note, a document or summary written for the owner), write in "
        f"{default if default == 'English' else korean}, the language the owner picked in the app. "
        "Questions and their choices go in the same language as the reply around them. Keep in English "
        "only what the system reads: JSON keys, file names, code, commands, and fixed markers your "
        "instructions give in English (for example \"Only you can answer these:\")."
    )
