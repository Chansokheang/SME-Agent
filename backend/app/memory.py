"""A project's shared memory: the lasting decisions, business facts and owner preferences the whole
team should know, one short note each.

Not the chats: those stay in the database as they are. The lead is the only writer. Each time it reads
an owner message, a bot's report or a bot's reply, it may add, update or remove a few notes in the same
answer (`apply`). The owner can fix or delete notes in Details. `docs/memory.md` in the project folder
is the notes' read-only copy for the bots: their CLAUDE.md says it's there, and they open it only when
a task touches something settled elsewhere.
"""

import re

from sqlmodel import Session, select

from . import workspace
from .db import MemoryNote, engine, utcnow

FILE = "docs/memory.md"
KINDS = {"decision": "Decisions", "fact": "Business facts", "preference": "Owner preferences"}
MAX_NOTES = 80  # past this the lead merges old notes instead of adding
MAX_TEXT = 300
MAX_OPS = 8  # changes from one answer of the lead

# Never kept: anything that looks like a key, token or password (those live only in the encrypted store).
_SECRET = re.compile(
    r"(sk-[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_\w{20,}|xox[abp]-[\w-]{10,}|AKIA[0-9A-Z]{16}"
    r"|eyJ[\w-]{20,}\.[\w-]{10,}|postgres(ql)?://\S*:\S*@|\bpass(word)?\s*[:=]\s*\S+|\b[A-Za-z0-9+/_-]{40,}\b)",
    re.I)

# For the lead's prompts: what the field means and how to fill it.
REMEMBER = """"remember": [<changes to the project memory, usually none: {"op": "add", "kind": "decision | fact | preference", "text": "<one short line>", "by": "<who settled it: Owner, Lead or the bot's name>"}, {"op": "update", "id": <number>, "text": "<the new line>"}, {"op": "remove", "id": <number>}>]"""

REMEMBER_RULES = """The project memory is the team's shared notes: lasting decisions, business facts the owner gave and
the owner's preferences, one short line each. Every bot can read it. Keep it in "remember":
- Add only what the team will still need later and can't find elsewhere: a choice the owner made, a fact
  about their business in their own words, a standing wish ("no stock photos of people"), a decision a
  bot or you settled that other bots must follow. When a project document holds the details, the note
  says what was decided and names the document (e.g. "see docs/03-design.md") instead of copying it.
- Never progress or status (who is working, what is done), greetings, questions still open, or guesses.
  Never keys, tokens or passwords.
- Something that changes a note: "update" that note (or "remove" it when it no longer holds), never a
  second note that contradicts it. Already in the memory: nothing to add.
- A line in a bot's reply or report starting "For the team:" is something it settled for the others:
  remember it unless the memory already holds it.
- Most of the time there is nothing to remember: []."""


def notes(project_id: str) -> list[MemoryNote]:
    with Session(engine) as session:
        return list(session.exec(select(MemoryNote).where(MemoryNote.project_id == project_id)
                                 .order_by(MemoryNote.id)).all())


def _line(note: MemoryNote) -> str:
    return f"- [{note.id}] {note.updated_at:%Y-%m-%d} · {note.source or 'Lead'} · {note.text}"


def render(rows: list[MemoryNote]) -> str:
    """The notes grouped by kind, one line each, with the id the lead uses to change them."""
    parts = []
    for kind, title in KINDS.items():
        lines = [_line(n) for n in rows if n.kind == kind]
        if lines:
            parts.append(f"## {title}\n" + "\n".join(lines))
    return "\n\n".join(parts)


def for_prompt(project_id: str) -> str:
    return render(notes(project_id)) or "(empty)"


def write_file(project_id: str) -> None:
    """Mirror the notes into docs/memory.md for the bots (removed when there are none)."""
    path = workspace.workspace_path(project_id) / FILE
    rows = notes(project_id)
    if not rows:
        path.unlink(missing_ok=True)
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        "# Project memory\n\n"
        "What the team has settled for this project: decisions, the owner's business facts and their\n"
        "preferences. Kept by the Stackee lead and the owner; read it, never edit it. To add something the\n"
        "team should know, end your reply with a line starting \"For the team:\".\n\n"
        + render(rows) + "\n", encoding="utf-8")


def _clean(text: object) -> str:
    text = " ".join(str(text or "").split()).removeprefix("- ").strip()
    return "" if _SECRET.search(text) else text[:MAX_TEXT]


def apply(project_id: str, changes: object, by: str = "Lead") -> int:
    """Carry out the lead's "remember" changes. Anything malformed, secret-looking or past the limits
    is skipped. Returns how many notes changed."""
    if not isinstance(changes, list):
        return 0
    done = 0
    with Session(engine) as session:
        count = len(session.exec(select(MemoryNote.id).where(MemoryNote.project_id == project_id)).all())
        for change in changes[:MAX_OPS]:
            if not isinstance(change, dict):
                continue
            op, text = change.get("op"), _clean(change.get("text"))
            if op == "add":
                kind = change.get("kind") if change.get("kind") in KINDS else "decision"
                same = session.exec(select(MemoryNote).where(MemoryNote.project_id == project_id,
                                                             MemoryNote.text == text)).first()
                if text and not same and count < MAX_NOTES:
                    source = _clean(change.get("by"))[:40] or by
                    session.add(MemoryNote(project_id=project_id, kind=kind, text=text, source=source))
                    count += 1
                    done += 1
                continue
            try:
                note = session.get(MemoryNote, int(change.get("id")))
            except (TypeError, ValueError):
                continue
            if not note or note.project_id != project_id:
                continue
            if op == "remove":
                session.delete(note)
                count -= 1
                done += 1
            elif op == "update" and text and text != note.text:
                note.text, note.updated_at = text, utcnow()
                if change.get("kind") in KINDS:
                    note.kind = change["kind"]
                session.add(note)
                done += 1
        session.commit()
    if done:
        write_file(project_id)
    return done


# ---------- the owner's own edits (Details) ----------

def as_dict(note: MemoryNote) -> dict:
    return {"id": note.id, "kind": note.kind, "text": note.text, "source": note.source,
            "updated_at": note.updated_at.isoformat()}


def owner_add(project_id: str, kind: str, text: str) -> MemoryNote:
    text = _clean(text)
    if not text:
        raise ValueError("Write the note, without keys or passwords.")
    with Session(engine) as session:
        note = MemoryNote(project_id=project_id, kind=kind if kind in KINDS else "fact", text=text, source="Owner")
        session.add(note)
        session.commit()
        session.refresh(note)
    write_file(project_id)
    return note


def owner_edit(project_id: str, note_id: int, kind: str | None, text: str | None) -> MemoryNote | None:
    with Session(engine) as session:
        note = session.get(MemoryNote, note_id)
        if not note or note.project_id != project_id:
            return None
        if text is not None:
            clean = _clean(text)
            if not clean:
                raise ValueError("Write the note, without keys or passwords.")
            note.text = clean
        if kind in KINDS:
            note.kind = kind
        note.updated_at = utcnow()
        session.add(note)
        session.commit()
        session.refresh(note)
    write_file(project_id)
    return note


def owner_remove(project_id: str, note_id: int) -> bool:
    with Session(engine) as session:
        note = session.get(MemoryNote, note_id)
        if not note or note.project_id != project_id:
            return False
        session.delete(note)
        session.commit()
    write_file(project_id)
    return True
