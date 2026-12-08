"""The language the owner uses Stackee in (English or Korean), picked with the switch in the app.

The screens translate themselves; this side tells the AI which language to write in: the Chief, the
lead and every bot get one paragraph in their instructions. They answer in the language the owner
writes in; the switch is the default where there's nothing to go by. Kept in one small file in the
data folder.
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
