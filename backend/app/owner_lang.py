"""The language the owner uses Stackee in (English or Korean), picked with the switch in the app.

The screens translate themselves; this side tells the AI which language to write in: the Chief, the
lead and every bot get one line in their instructions. Kept in one small file in the data folder.
"""

import json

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


def prompt_part() -> str:
    """The instruction for the AI, empty for English (everything else is written in English already)."""
    if get() != "ko":
        return ""
    return (
        "# LANGUAGE\n"
        "The owner uses Stackee in Korean. Write everything the owner reads in natural, polite Korean "
        "(해요체): chat replies, questions and their choices, notes, summaries and the documents written "
        "for the owner. Keep in English only what the system reads: JSON keys, file names, code, "
        "commands, and fixed markers your instructions give in English (for example \"Only you can "
        "answer these:\")."
    )
