"""Reference documents: what one bot finished and the next bot builds on.

When the lead hands a task to a bot that starts after other bots, it doesn't repeat what those bots
already agreed (the plan, the database, the design). It attaches their documents instead: the bot
reads them with its Read tool, and the chats show them as documents "from" the bot that made them.
"""

import json

from . import workspace

# Each bot's own documents, in the order worth reading. Only the ones that exist are attached.
DOCS: dict[str, list[tuple[str, str]]] = {
    "01-scope": [("docs/01-scope.json", "The plan")],
    "02-database": [("docs/02-database.md", "Database design"), ("docs/02-schema.json", "Database tables")],
    "03-design": [("docs/03-design/blueprint.json", "UI design"), ("docs/03-design-kit.json", "Design kit")],
    "04-build": [("docs/04-build.md", "Build notes")],
    "05-deploy": [("docs/05-deploy.md", "Deployment notes")],
}
NAMES = {
    "01-scope": "Scope analyst",
    "02-database": "Data architect",
    "03-design": "UI designer",
    "04-build": "Build team",
    "05-deploy": "Ship Bot",
}


def docs_for(stage: str) -> list[tuple[str, str]]:
    """A bot's documents: Gagesite's own bots' fixed ones, or a bot the owner made: its report and task board."""
    if stage in DOCS:
        return DOCS[stage]
    return [(f"docs/bots/{stage}/report.md", "Report"), (f"docs/bots/{stage}/output.json", "Task board")]
KIND = "reference"


def describe(project_id: str, stages: list[str], names: dict[str, str] | None = None) -> list[dict]:
    """The documents of these bots that exist, as chat attachments: path, title, who made it."""
    root = workspace.workspace_path(project_id)
    out: list[dict] = []
    for stage in stages:
        for path, title in docs_for(stage):
            if (root / path).is_file():
                out.append({"file": path, "name": title, "kind": KIND, "stage": stage,
                            "from": (names or {}).get(stage) or NAMES.get(stage, stage)})
    return out


def prompt_block(refs: list[dict]) -> str:
    """What the bot is told about them: where they are, and that they settle what they cover."""
    if not refs:
        return ""
    lines = "\n".join(f"- {r['file']} ({r['name']}, from {r['from']})" for r in refs)
    return (
        "\n\n<reference-docs>\nYour task builds on your teammates' finished work. Open each of these with the Read "
        "tool before you start: they are the agreed source for everything they cover, so follow them and don't ask "
        "the owner again for what they already settle. Read them; never edit them.\n" + lines + "\n</reference-docs>"
    )


def merge(files_json: str | None, refs: list[dict]) -> str | None:
    """The message's attachments: the owner's files, then the reference documents."""
    files = json.loads(files_json) if files_json else []
    return json.dumps(files + refs) if files or refs else None
