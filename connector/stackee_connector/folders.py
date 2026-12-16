"""The web's folder browser (`GET /api/local/folders?path=...`), answered by the connector itself: the
subfolders of a folder, only inside the folders you allowed (`connect.py allow <folder>`)."""

from pathlib import Path

LIMIT = 500
SKIP = {"System Volume Information", "node_modules", "__pycache__"}


def _inside(target: Path, roots: list[Path]) -> bool:
    return any(target == root or target.is_relative_to(root) for root in roots)


def listing(raw: str, roots: list[Path]) -> tuple[int, dict]:
    if not raw:
        return 200, {"path": None, "parent": None, "folders": [{"name": str(r), "path": str(r)} for r in roots],
                     "more": False}
    try:
        target = Path(raw).resolve()  # links are followed first, so one can't lead outside
    except (OSError, ValueError):
        return 400, {"detail": "That isn't a folder path."}
    if not _inside(target, roots):
        return 403, {"detail": "That folder isn't one you allowed. Add it on your PC: connect.py allow <folder>"}
    if not target.is_dir():
        return 404, {"detail": "That folder isn't there."}
    found = []
    try:
        for child in target.iterdir():
            if child.name.startswith((".", "$")) or child.name in SKIP:
                continue
            try:
                if child.is_dir():
                    found.append(child)
            except OSError:
                continue
    except OSError:
        return 403, {"detail": "This PC won't let Stackee look in that folder."}
    found.sort(key=lambda p: p.name.lower())
    parent = None if target in roots else str(target.parent)
    return 200, {"path": str(target), "parent": parent,
                 "folders": [{"name": p.name, "path": str(p)} for p in found[:LIMIT]], "more": len(found) > LIMIT}
