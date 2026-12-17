"""Stop hook: blocks Claude from ending its turn until the stage's outputs are in place.

Exit code 2 sends the stderr message back to Claude, which keeps working.
The platform sets PIPELINE_STAGE in the environment of every `claude -p` run.
Standard library only: this runs inside the generated workspace.
"""

import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(os.environ.get("CLAUDE_PROJECT_DIR", Path(__file__).resolve().parents[2]))
MAX_ROUNDS = 3  # how many times one turn can be sent back to fix its outputs


def block(message: str) -> None:
    print(message, file=sys.stderr)
    sys.exit(2)


# Exact shapes of the plan's business parts: (allowed fields, example shown to Claude when wrong).
SCOPE_LIST_SHAPES = {
    ("brief", "goals"): ({"goal", "measure"}, '[{ "goal": "...", "measure": "how the owner will know, with a number if possible" }]'),
    ("brief", "customers"): ({"name", "needs"}, '[{ "name": "...", "needs": ["...", "..."] }]'),
    ("content_checklist",): ({"item", "detail", "status", "kind", "files", "sample_keywords", "samples"}, '[{ "item": "Photos of drinks", "detail": "...", "status": "needed" | "provided" | "placeholder", "kind": "image" | "text" | "info", "files": [], "sample_keywords": "latte,coffee" }]'),
    ("compliance",): ({"item", "why"}, '[{ "item": "Privacy policy page", "why": "..." }]'),
    ("brief", "discovery"): ({"channel", "action"}, '[{ "channel": "Naver Place", "action": "..." }]'),
    ("brief", "launch", "owner_time"): ({"task", "time"}, '[{ "task": "...", "time": "about 10 minutes a day" }]'),
    ("brief", "launch", "timeline"): ({"step", "when", "who"}, '[{ "step": "...", "when": "Week 1", "who": "You" }]'),
    ("brief", "economics", "costs"): ({"item", "amount", "period"}, '[{ "item": "Domain name", "amount": "about ₩20,000", "period": "once" | "month" | "year" }]'),
    ("details", "hours"): ({"days", "time"}, '[{ "days": "Mon-Fri", "time": "10:00-22:00" }]'),
    ("details", "links"): ({"name", "url"}, '[{ "name": "Instagram", "url": "..." }]'),
    ("details", "other"): ({"label", "value", "hint"}, '[{ "label": "Shipping fee", "value": "", "hint": "Fee per order and the free-shipping minimum" }]'),
    ("permissions",): ({"action", "roles"}, '[{ "action": "Request a table", "roles": ["Visitor"] }]'),
    ("flows",): ({"id", "name", "role", "goal", "features", "steps", "problems"}, '[{ "id": "FL1", "name": "...", "role": "Visitor", "goal": "...", "features": ["F2"], "steps": [...], "problems": [...] }]'),
    ("lifecycles",): ({"thing", "states", "changes"}, '[{ "thing": "Reservation", "states": [...], "changes": [...] }]'),
    ("notifications",): ({"name", "to", "when", "channel"}, '[{ "name": "...", "to": "Customer", "when": "...", "channel": "email" | "screen" | "sms" | "kakao" }]'),
}
SCOPE_OBJECT_SHAPES = {
    ("brief", "main_action"): ({"label", "why"}, '{ "label": "Request a table", "why": "..." }'),
    ("brief", "value"): ({"proposition", "revenue", "saves", "competitors"}, '{ "proposition": "one sentence", "revenue": ["..."], "saves": ["..."], "competitors": ["..."] }'),
    ("brief", "running"): ({"updates", "monthly_cost", "notes"}, '{ "updates": ["Owner: menu and hours"], "monthly_cost": "...", "notes": "..." }'),
    ("details",): ({"phone", "email", "address", "hours", "links", "legal_name", "representative", "registration_number", "domain", "other", "not_needed"}, '{ "phone": "", "email": "", "address": "", "hours": [...], "links": [...], "legal_name": "", "representative": "", "registration_number": "", "domain": "", "other": [...] }'),
    ("brief", "economics"): ({"costs", "expected_return", "payback", "basis"}, '{ "costs": [...], "expected_return": "...", "payback": "...", "basis": "..." }'),
    ("brief", "launch"): ({"owner_time", "timeline"}, '{ "owner_time": [...], "timeline": [...] }'),
    ("data_storage",): ({"needs_database", "why", "existing", "owner_said"}, '{ "needs_database": true | false | null, "why": "...", "existing": "" | "database" | "spreadsheets" | "other", "owner_said": "the owner\'s own words" }'),
    ("program_access",): ({"needed", "why", "users", "reads", "writes", "owner_said"}, '{ "needed": true | false | null, "why": "...", "users": ["Partner labs analysis scripts"], "reads": ["Proteins with their results"], "writes": [], "owner_said": "the owner\'s own words" }'),
    ("existing_site",): ({"url", "owned", "keep"}, '{ "url": "https://...", "owned": true | false | null, "keep": "..." }'),
}


def scope_shape_problems(scope: dict) -> list[str]:
    def get(path):
        value = scope
        for key in path:
            if not isinstance(value, dict):
                return None
            value = value.get(key)
        return value

    problems = []
    if "brief" in scope and not isinstance(scope["brief"], dict):
        return ['"brief" must be an object with main_action, goals, customers, value, running']
    for path, (fields, example) in SCOPE_OBJECT_SHAPES.items():
        value = get(path)
        if value is None:
            continue
        if not isinstance(value, dict) or set(value) - fields:
            problems.append(f'{".".join(path)} must look like {example} (no other fields)')
    for path, (fields, example) in SCOPE_LIST_SHAPES.items():
        value = get(path)
        if value is None:
            continue
        bad = not isinstance(value, list) or any(not isinstance(i, dict) or set(i) - fields for i in value)
        if not bad and path == ("content_checklist",):
            bad = any(i.get("status", "needed") not in ("needed", "provided", "placeholder") for i in value)
        if bad:
            problems.append(f'{".".join(path)} must look like {example} (each item an object, no other fields)')
    skippable = {"address", "hours", "links", "representative", "registration_number", "domain"}
    not_needed = (scope.get("details") or {}).get("not_needed") if isinstance(scope.get("details"), dict) else None
    if not_needed is not None and (not isinstance(not_needed, list) or set(not_needed) - skippable):
        problems.append("details.not_needed may only list: " + ", ".join(sorted(skippable)))
    for key in ("business_rules", "not_doing"):
        value = scope.get(key)
        if value is not None and (not isinstance(value, list) or any(not isinstance(i, str) for i in value)):
            problems.append(f"{key} must be a list of plain sentences")
    for flow in scope.get("flows", []) or []:
        if not isinstance(flow, dict):
            continue
        steps, flow_problems = flow.get("steps", []), flow.get("problems", [])
        if not isinstance(steps, list) or any(not isinstance(i, dict) or set(i) - {"actor", "page", "action", "result"} for i in steps):
            problems.append('flows[].steps must look like [{ "actor": "Visitor" | "Owner" | "System", "page": "Reserve a Table", "action": "...", "result": "..." }]')
            break
        if not isinstance(flow_problems, list) or any(not isinstance(i, dict) or set(i) - {"when", "then"} for i in flow_problems):
            problems.append('flows[].problems must look like [{ "when": "The time is already full", "then": "Show the next free times" }]')
            break
    for cycle in scope.get("lifecycles", []) or []:
        if not isinstance(cycle, dict):
            continue
        states, changes = cycle.get("states", []), cycle.get("changes", [])
        if not isinstance(states, list) or any(not isinstance(i, dict) or set(i) - {"name", "meaning"} for i in states):
            problems.append('lifecycles[].states must look like [{ "name": "pending", "meaning": "..." }]')
            break
        if not isinstance(changes, list) or any(not isinstance(i, dict) or set(i) - {"from", "to", "trigger"} for i in changes):
            problems.append('lifecycles[].changes must look like [{ "from": "pending", "to": "confirmed", "trigger": "Owner confirms" }]')
            break
    for feature in scope.get("features", []) or []:
        done = feature.get("done_when") if isinstance(feature, dict) else None
        if done is not None and (not isinstance(done, list) or any(not isinstance(i, str) for i in done)):
            problems.append("features[].done_when must be a list of plain sentences")
            break
    return problems


def check_scope() -> None:
    scope_path = ROOT / "docs" / "01-scope.json"
    if not scope_path.exists():
        block(
            "docs/01-scope.json does not exist yet. Before ending your turn, write the "
            "current draft of the scope there (status 'draft'), even if many fields are empty."
        )
    try:
        scope = json.loads(scope_path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        block(f"docs/01-scope.json is not valid JSON ({exc}). Fix the file.")

    required = ["status", "business", "pages", "features", "open_questions"]
    missing = [key for key in required if key not in scope]
    if missing:
        block(f"docs/01-scope.json is missing top-level keys: {', '.join(missing)}.")
    # The app and later stages read these exact keys; anything else is invisible to them.
    known = {
        "version", "status", "business", "details", "brief", "site_type", "site_category", "site_categories", "roles", "pages", "features",
        "business_rules", "not_doing", "permissions", "flows", "lifecycles", "notifications", "data_storage",
        "program_access", "existing_site", "entities", "integrations", "keys", "branding", "content_checklist",
        "compliance", "assumptions", "open_questions", "gpu_work",
    }
    unknown = sorted(set(scope) - known)
    if unknown:
        block(
            f"docs/01-scope.json has keys the app does not read: {', '.join(unknown)}. Use exactly the "
            "structure in your instructions: the main action, goals with measures, customer needs, business "
            "value and running the site go inside 'brief' (main_action, goals, customers, value, running); "
            "what the owner must send goes in 'content_checklist'; legal items go in 'compliance'. Move the "
            "content there and remove the other keys. Keep every other part of the plan as it was."
        )

    problems = scope_shape_problems(scope)
    if problems:
        block(
            "docs/01-scope.json uses shapes the app cannot read. Fix these and keep the content: "
            + " ".join(f"({i}) {p}" for i, p in enumerate(problems[:8], 1))
        )

    if scope.get("status") == "ready":
        if not (ROOT / "docs" / "01-scope.md").exists():
            block("Scope status is 'ready' but docs/01-scope.md (the plain-language summary) is missing.")
        if not scope.get("business", {}).get("name"):
            block("Scope status is 'ready' but business.name is empty.")
        if not scope.get("pages") or not scope.get("features"):
            block("Scope status is 'ready' but it has no pages or no features.")
        brief = scope.get("brief") or {}
        problems = []
        if not (brief.get("main_action") or {}).get("label"):
            problems.append("brief.main_action.label is empty (the one thing visitors should do)")
        if not any(g.get("goal") and g.get("measure") for g in brief.get("goals") or []):
            problems.append("brief.goals needs at least one goal with a measure")
        undone = [f.get("name") or f.get("id") for f in scope.get("features", [])
                  if f.get("priority") == "must" and not f.get("done_when")]
        if undone:
            problems.append("these must-have features have no done_when checks: " + ", ".join(map(str, undone)))
        if not scope.get("content_checklist"):
            problems.append("content_checklist is empty (what the owner needs to provide)")
        if not ((brief.get("economics") or {}).get("expected_return")):
            problems.append("brief.economics.expected_return is empty (a simple estimate in won)")
        if not brief.get("discovery"):
            problems.append("brief.discovery is empty (how customers will find the business)")
        if not ((brief.get("launch") or {}).get("timeline")):
            problems.append("brief.launch.timeline is empty (steps from approval to launch)")
        if not scope.get("permissions"):
            problems.append("permissions is empty (who may do what)")
        if not any(str(i).strip() for i in scope.get("not_doing") or []):
            problems.append("not_doing is empty (what this version won't do, so nobody assumes it: propose 3 to 6 "
                            "items and check them with the owner)")
        access = scope.get("program_access") or {}
        if access.get("needed") not in (True, False):
            problems.append("program_access.needed must be true or false (do other programs need to fetch the data?)")
        elif access.get("needed") and not access.get("reads"):
            problems.append("program_access.reads is empty (what other programs may fetch)")
        used = {fid for flow in scope.get("flows", []) or [] if isinstance(flow, dict) for fid in flow.get("features", []) or []}
        unused = [f.get("name") or f.get("id") for f in scope.get("features", [])
                  if f.get("priority") == "must" and f.get("id") not in used]
        if unused:
            problems.append("these must-have features are not used by any flow (add them to a flow's features): " + ", ".join(map(str, unused)))
        if problems:
            block("Scope status is 'ready' but the project brief is incomplete: " + "; ".join(problems) + ".")


def prisma_validate(schema_path: Path) -> str | None:
    """Returns Prisma's error text, or None when valid or when Prisma can't be run at all."""
    npx = shutil.which("npx")
    if not npx:
        return None
    try:
        result = subprocess.run(
            [npx, "--yes", "prisma@6", "validate", "--schema", str(schema_path)],
            capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=180, cwd=ROOT,
        )
    except (OSError, subprocess.TimeoutExpired):
        return None
    if result.returncode == 0:
        return None
    output = (result.stdout + result.stderr).strip()
    # Only block on real schema errors, not on npm/network trouble fetching Prisma.
    if "validat" in output.lower() or "error code: p1012" in output.lower():
        return output[-3000:]
    return None


def check_database() -> None:
    schema_path = ROOT / "docs" / "02-schema.json"
    if not schema_path.exists():
        block(
            "docs/02-schema.json does not exist yet. Before ending your turn, write your current "
            "database design there (status 'draft')."
        )
    try:
        schema = json.loads(schema_path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        block(f"docs/02-schema.json is not valid JSON ({exc}). Fix the file.")

    missing = [key for key in ("status", "tables", "relations", "open_questions") if key not in schema]
    if missing:
        block(f"docs/02-schema.json is missing top-level keys: {', '.join(missing)}.")

    if schema.get("mode") == "none":
        # A simple site without a database: content lives in files, forms send email.
        files = schema.get("content_files")
        forms = schema.get("email_forms", [])
        if not isinstance(files, list) or any(not isinstance(f, dict) or not f.get("file") for f in files):
            block('content_files must look like [{ "file": "content/menu.json", "holds": "..." }].')
        if not isinstance(forms, list) or any(not isinstance(f, dict) or not f.get("form") for f in forms):
            block('email_forms must look like [{ "form": "Contact form", "to": "Owner", "note": "..." }].')
        if schema.get("tables"):
            block('mode is "none" (no database) but tables are listed. Empty "tables" and "relations", '
                  "or set mode to \"database\".")
        if schema.get("status") == "ready":
            if not files:
                block("Status is 'ready' but content_files is empty: list the files that hold the site's content.")
            if not (ROOT / "docs" / "02-database.md").exists():
                block("Status is 'ready' but docs/02-database.md (the plain-language summary) is missing.")
        return

    tables = {t.get("name"): {c.get("name") for c in t.get("columns", [])} for t in schema.get("tables", [])}
    problems = []
    for table in schema.get("tables", []):
        for col in table.get("columns", []):
            ref = col.get("references")
            if ref and ref.get("column") not in tables.get(ref.get("table"), set()):
                problems.append(f"{table.get('name')}.{col.get('name')} references missing {ref.get('table')}.{ref.get('column')}")
    if problems:
        block("docs/02-schema.json has broken references: " + "; ".join(problems))

    prisma_path = ROOT / "docs" / "02-schema.prisma"
    if tables and not prisma_path.exists():
        block("docs/02-schema.json has tables but docs/02-schema.prisma is missing. Write the Prisma schema too.")

    if schema.get("status") == "ready":
        if not (ROOT / "docs" / "02-database.md").exists():
            block("Status is 'ready' but docs/02-database.md (the plain-language summary) is missing.")
        # Every entity from the approved scope needs a table, or an explanation in assumptions.
        scope = json.loads((ROOT / "docs" / "01-scope.json").read_text(encoding="utf-8"))
        names = " ".join(
            f"{t.get('name', '')} {t.get('label', '')}" for t in schema.get("tables", [])
        ).lower() + " " + " ".join(schema.get("assumptions", [])).lower()
        uncovered = [e["name"] for e in scope.get("entities", []) if e.get("name") and e["name"].lower() not in names]
        if uncovered:
            block(
                "These entities from the approved scope have no table: " + ", ".join(uncovered)
                + ". Add a table for each, or explain in `assumptions` (mentioning the entity by name) why not."
            )
        error = prisma_validate(prisma_path)
        if error:
            block("docs/02-schema.prisma fails `prisma validate`. Fix it so it matches the JSON:\n" + error)
        security = database_security_problems(schema)
        if security:
            block("The data design must protect people's data (see the database instructions). Fix these:\n- "
                  + "\n- ".join(security[:12]))


ADMIN_PAGE = re.compile(r"admin|login|log-in|sign-in|dashboard|account|관리|로그인", re.IGNORECASE)


def site_pages(scope: dict) -> list[dict]:
    """The plan's pages, minus admin and login pages when the site has no database."""
    try:
        schema = json.loads((ROOT / "docs" / "02-schema.json").read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        schema = {}
    pages = [p for p in scope.get("pages", []) if isinstance(p, dict)]
    if schema.get("mode") != "none":
        return pages
    return [p for p in pages if not ADMIN_PAGE.search(f"{p.get('path', '')} {p.get('name', '')}")]


def page_slug(path: str) -> str:
    slug = path.strip("/").replace("/", "-")
    return slug or "home"


def check_html(relative: str) -> str | None:
    """A mockup must be a full page that works on phones and contains no filler text."""
    path = ROOT / "docs" / "03-design" / relative
    if not path.exists():
        return f"{relative} is missing"
    html = path.read_text(encoding="utf-8", errors="replace").lower()
    if "<html" not in html or "name=\"viewport\"" not in html:
        return f"{relative} must be a full HTML document with a viewport meta tag"
    if "lorem ipsum" in html:
        return f"{relative} contains 'Lorem ipsum'; use real content"
    if "cdn.tailwindcss.com" not in html:
        return f"{relative} must load Tailwind from https://cdn.tailwindcss.com"
    return None


def require_review(files: list[str]) -> None:
    """Every preview must have been screenshotted (and so looked at) after its last change."""
    design = ROOT / "docs" / "03-design"
    stale = []
    for rel in files:
        page = design / rel
        slug = re.sub(r"[^a-z0-9]+", "-", rel.lower().removesuffix(".html")).strip("-")
        shot = design / ".shots" / f"{slug}-desktop.png"
        if page.exists() and (not shot.exists() or shot.stat().st_mtime < page.stat().st_mtime):
            stale.append(rel)
    if stale:
        block("Look at your work before finishing: run `npm run design-shot -- " + " ".join(stale) + "`, Read every "
              "screenshot, fix what is wrong (see 'Check your own work'), and screenshot again.")


def _json_list(path: Path) -> list:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return []
    return data if isinstance(data, list) else []


def design_craft_problems(first_styles: bool) -> list[str]:
    """The inspiration research is done before the first styles, and marketing pages get photos (or the
    reason they can't yet is written down)."""
    notes = _read(ROOT / "docs" / "03-design" / "inspiration.md")
    problems: list[str] = []
    if first_styles and "Inspiration unavailable:" not in notes:
        shots = _json_list(ROOT / "docs" / "03-research" / "inspiration.json")
        if len(notes.strip()) < 400:
            problems.append("Do the inspiration research first (\"Look before you draw\"): search the web for the "
                            "best-designed sites of this kind, screenshot 5-8 with `npm run design-inspiration -- <url> "
                            "<url> ...`, LOOK at them and write docs/03-design/inspiration.md. If the web or the browser "
                            "can't be reached, write `Inspiration unavailable:` and the reason in that file instead.")
        elif len(shots) < 3:
            problems.append("Screenshot at least 3 of the sites in docs/03-design/inspiration.md with `npm run "
                            "design-inspiration -- <url> ...` and look at them (or write `Inspiration unavailable:` "
                            "and the reason there).")
    try:
        scope = json.loads((ROOT / "docs" / "01-scope.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        scope = {}
    try:
        kit = json.loads((ROOT / "docs" / "03-design-kit.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        kit = {}
    marketing = any(p.get("type") == "landing" for p in site_pages(scope))
    owner_photos = isinstance(kit, dict) and bool(kit.get("photos"))
    pending = "Photos pending:" in notes or "Photos pending:" in _read(ROOT / "docs" / "03-design.md")
    if marketing and not owner_photos and not _json_list(ROOT / "docs" / "03-design" / "imagery.json") and not pending:
        problems.append("The marketing pages have no photos: find them with `npm run design-images -- \"<english "
                        "keywords>\" <count>` (a busy service gets retried; try other words too) and use them as the "
                        "\"Photos\" section says, never empty frames. If every search keeps failing, write `Photos "
                        "pending:` and the reason in docs/03-design/inspiration.md so the Build step searches again.")
    return problems


def check_design() -> None:
    design_path = ROOT / "docs" / "03-design" / "design.json"
    if not design_path.exists():
        block("docs/03-design/design.json does not exist yet. Write it before ending your turn (status 'choosing').")
    try:
        design = json.loads(design_path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        block(f"docs/03-design/design.json is not valid JSON ({exc}).")

    status = design.get("status")
    if status not in ("choosing", "designing", "ready"):
        block("docs/03-design/design.json: status must be 'choosing', 'designing' or 'ready'.")
    craft = design_craft_problems(first_styles=status == "choosing")
    if craft:
        block("Before the owner sees the design (human-craft skill):\n- " + "\n- ".join(craft))

    if status == "choosing":
        directions_path = ROOT / "docs" / "03-design" / "directions.json"
        try:
            directions = json.loads(directions_path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            block("docs/03-design/directions.json is missing or not valid JSON. Describe the style there.")
        if not isinstance(directions, list) or not 1 <= len(directions) <= 3:
            block("docs/03-design/directions.json must list one to three styles (ids 1-3); update them instead of adding more.")
        ids = [d.get("id") for d in directions if isinstance(d, dict)]
        if sorted(ids) != list(range(1, len(directions) + 1)):
            block("docs/03-design/directions.json: give the styles ids 1, 2, 3 in order.")
        if len(directions) > 1 and sum(1 for d in directions if d.get("recommended")) != 1:
            block('Mark exactly one style with "recommended": true (the one you would pick).')
        problems = [p for p in (check_html(f"directions/{d.get('id')}.html") for d in directions) if p]
        if problems:
            block("Direction previews need fixing: " + "; ".join(problems))
        require_review([f"directions/{d.get('id')}.html" for d in directions])

    if status == "ready":
        try:
            json.loads((ROOT / "docs" / "03-design" / "tokens.json").read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            block("Status is 'ready' but docs/03-design/tokens.json is missing or not valid JSON.")
        if not (ROOT / "docs" / "03-design.md").exists():
            block("Status is 'ready' but docs/03-design.md (the plain-language description) is missing.")
        scope = json.loads((ROOT / "docs" / "01-scope.json").read_text(encoding="utf-8"))
        slugs = [page_slug(pg.get("path", "")) for pg in site_pages(scope)]
        key_pages = design.get("key_pages")
        if not isinstance(key_pages, list) or not 1 <= len(key_pages) <= 3:
            block('design.json needs "key_pages": the slugs of the one or two most important pages you drew.')
        bare = {s.replace("[", "").replace("]", "") for s in slugs}  # "papers-id" = "papers-[id]"
        unknown = [k for k in key_pages if k not in slugs and str(k).replace("[", "").replace("]", "") not in bare]
        if unknown:
            block(f"key_pages must be page slugs from the plan ({', '.join(slugs)}); unknown: {', '.join(map(str, unknown))}")
        problems = [p for p in (check_html(f"pages/{slug}.html") for slug in key_pages) if p]
        if problems:
            block("The key pages need a finished mockup: " + "; ".join(problems))
        require_review([f"pages/{slug}.html" for slug in key_pages])
        check_components()


def check_components() -> None:
    """The component library: components.json entries, each with a matching section in components.html."""
    try:
        components = json.loads((ROOT / "docs" / "03-design" / "components.json").read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        block("docs/03-design/components.json (the component library) is missing or not valid JSON.")
    if not isinstance(components, list) or len(components) < 6:
        block("docs/03-design/components.json should list every reusable component the pages use (at least 6).")
    incomplete = [str(c.get("id", "?")) for c in components if not all(c.get(k) for k in ("id", "name", "group"))]
    if incomplete:
        block("Every entry in components.json needs id, name and group. Fix: " + ", ".join(incomplete))
    problem = check_html("components.html")
    if problem:
        block("Component library: " + problem)
    html = (ROOT / "docs" / "03-design" / "components.html").read_text(encoding="utf-8", errors="replace")
    missing = [c.get("id") for c in components if f'id="{c.get("id")}"' not in html]
    if missing:
        block("components.html needs a <section id=\"...\"> for: " + ", ".join(map(str, missing)))


def site_routes() -> dict[str, Path]:
    """Route path -> page file, from site/src/app (route groups like "(admin)" don't count)."""
    app = ROOT / "site" / "src" / "app"
    routes: dict[str, Path] = {}
    for page in app.rglob("page.tsx") if app.is_dir() else []:
        parts = [p for p in page.parent.relative_to(app).parts if not (p.startswith("(") and p.endswith(")"))]
        routes["/" + "/".join(parts)] = page
    return routes


def npm(script: str, timeout: int) -> tuple[bool, str]:
    """Runs one of the workspace's site:* scripts; (passed, last lines of output)."""
    npm_bin = shutil.which("npm") or "npm"
    try:
        done = subprocess.run([npm_bin, "run", script], cwd=ROOT, capture_output=True, text=True,
                              encoding="utf-8", errors="replace", timeout=timeout)
    except subprocess.TimeoutExpired:
        return False, f"npm run {script} took longer than {timeout}s"
    lines = (done.stdout + "\n" + done.stderr).strip().splitlines()
    return done.returncode == 0, "\n".join(lines[-40:])


def build_file() -> tuple[dict, list, list, dict]:
    """docs/04-build.json must exist, be well formed and list every page of the plan."""
    build_path = ROOT / "docs" / "04-build.json"
    if not build_path.exists():
        block("docs/04-build.json does not exist yet. Write it with every page of the plan before ending your turn.")
    try:
        build = json.loads(build_path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        block(f"docs/04-build.json is not valid JSON ({exc}).")
    status = build.get("status")
    if status not in ("building", "ready"):
        block("docs/04-build.json: status must be 'building' or 'ready'.")
    pages = build.get("pages")
    if not isinstance(pages, list) or any(not isinstance(p, dict) or not p.get("path") for p in pages):
        block('docs/04-build.json "pages" must look like [{ "path": "/", "name": "Home", "status": "todo", "preview": "/" }].')
    try:
        setup = json.loads((ROOT / "docs" / "04-setup.json").read_text(encoding="utf-8")).get("setup")
    except (OSError, json.JSONDecodeError):
        setup = "all_in_one"
    scope = json.loads((ROOT / "docs" / "01-scope.json").read_text(encoding="utf-8"))
    listed = {p["path"] for p in pages}
    if setup == "landing":
        # A landing page folds the plan's pages into sections of one page: only "/" is required.
        if "/" not in listed:
            block('docs/04-build.json must list the landing page: { "path": "/", "name": "Landing page", ... }.')
    else:
        missing = [p.get("path") for p in site_pages(scope) if p.get("path") and p.get("path") not in listed]
        if missing:
            block("docs/04-build.json must list every page of the plan. Missing: " + ", ".join(missing))
    api = build.get("api", [])
    # A dedicated service: /api/v1/... (projects started before the layered starter used /v1/...).
    api_prefix = ("/api/v1/", "/v1/") if setup == "api_service" else ("/api/",)
    if not isinstance(api, list) or any(not isinstance(e, dict) or not str(e.get("path", "")).startswith(api_prefix) for e in api):
        block('docs/04-build.json "api" must look like [{ "method": "GET", "path": "/api/v1/products", "name": "...", '
              '"status": "todo", "preview": "/api/v1/products?limit=5" }].')
    if setup == "api_service":
        check_service()
    if setup == "static_external":
        own_backend = [str(path.relative_to(ROOT)).replace("\\", "/")
                       for folder in ("src", "prisma") if (ROOT / "site" / folder).is_dir()
                       for path in (ROOT / "site" / folder).rglob("*.ts*")
                       if re.search(r"@prisma/client|from ['\"]next-auth|['\"]use server['\"]",
                                    path.read_text(encoding="utf-8", errors="replace"))]
        if own_backend:
            block('The owner chose "static UI + another service\'s API" (docs/04-setup.json): no backend or database '
                  "of our own. Remove these (load the data from the service instead): " + ", ".join(own_backend[:8]))
    if (scope.get("program_access") or {}).get("needed") and not api:
        block('The plan gives other programs access to the data (program_access), but docs/04-build.json has no "api" '
              'list. List every API address there (see "Access for other programs") and build them.')
    return build, pages, api, scope


def check_service() -> None:
    """UI + dedicated API: the service exists and type-checks; the website keeps no database of its own."""
    service = ROOT / "service"
    if not ((service / "package.json").exists() or (service / "requirements.txt").exists()):
        block("The owner chose UI + a dedicated API service, but service/ is missing. It should have been set up "
              "from the starter: say so to the owner.")
    if (service / "node_modules").is_dir() or (service / ".venv").is_dir():
        passed, output = npm("service:typecheck", 240)
        if not passed:
            block("The API service has errors. Fix them, then run `npm run service:typecheck` again:\n" + output)
    site_db = [str(path.relative_to(ROOT)).replace("\\", "/") for path in (ROOT / "site" / "src").rglob("*.ts*")
               if (ROOT / "site" / "src").is_dir()
               and re.search(r"@prisma/client|from ['\"]next-auth", path.read_text(encoding="utf-8", errors="replace"))]
    if site_db:
        block("With a dedicated API service the website only calls the service: no database or Auth.js in site/. "
              "Move this to the service: " + ", ".join(site_db[:8]))
    check_security(site=False, service=True)


PIECE_ID = re.compile(r"^P\d{1,3}$")
PIECE_EXAMPLE = ('[{ "id": "P1", "feature": "F2", "title": "Booking table and seed rows", "pages": [], '
                 '"checks": ["site:typecheck passes"], "passes": false }]')


def piece_problems(build: dict, pages: list, scope: dict) -> list[str]:
    """The build split into small pieces (see "Build in small pieces"): every must feature has one, each has real
    checks, and a piece only passes once its pages are done. Empty when all is well."""
    pieces = build.get("pieces")
    if not isinstance(pieces, list) or not pieces:
        return ['docs/04-build.json needs a "pieces" list: split every must feature of the plan into small pieces, '
                "data first, then server logic, then pages (see \"Build in small pieces\"). It must look like "
                + PIECE_EXAMPLE]
    features = {str(f.get("id")): f for f in scope.get("features", []) or [] if isinstance(f, dict) and f.get("id")}
    status = {p["path"]: p.get("status") for p in pages}
    problems: list[str] = []
    seen: set[str] = set()
    for piece in pieces:
        pid = str(piece.get("id", "")) if isinstance(piece, dict) else ""
        if not PIECE_ID.match(pid):
            problems.append(f"each piece needs an id like P1 and must look like {PIECE_EXAMPLE} (found {pid or 'none'})")
            continue
        if pid in seen:
            problems.append(f"{pid} is used twice")
        seen.add(pid)
        if not str(piece.get("title", "")).strip():
            problems.append(f"{pid} has no title")
        feature = str(piece.get("feature") or "")
        if feature and feature not in features:
            problems.append(f"{pid} names feature {feature}, which the plan doesn't have")
        own = piece.get("pages", [])
        if not isinstance(own, list) or any(not isinstance(p, str) for p in own):
            problems.append(f"{pid}: pages must be a list of page paths")
            own = []
        unknown = [p for p in own if p not in status]
        if unknown:
            problems.append(f"{pid} names pages that docs/04-build.json does not list: " + ", ".join(unknown))
        checks = piece.get("checks")
        if not isinstance(checks, list) or not (1 <= len(checks) <= 6) or any(not str(c).strip() for c in checks):
            problems.append(f"{pid}: give 1 to 6 concrete checks")
            checks = []
        text = " ".join(str(c) for c in checks).lower()
        if checks and "typecheck" not in text:
            problems.append(f'{pid}: its checks must include "site:typecheck passes"')
        if checks and own and "site:check" not in text:
            problems.append(f'{pid} changes pages, so its checks must include "site:check passes for {", ".join(own)}"')
        if not isinstance(piece.get("passes"), bool):
            problems.append(f"{pid}: passes must be true or false")
        elif piece["passes"]:
            unbuilt = [p for p in own if status.get(p) != "done"]
            if unbuilt:
                problems.append(f"{pid} is marked passed but its pages aren't done: {', '.join(unbuilt)} (set passes "
                                "back to false until they are, then run its checks)")
    covered = {str(p.get("feature")) for p in pieces if isinstance(p, dict)}
    uncovered = [f"{fid} ({f.get('name') or fid})" for fid, f in features.items()
                 if f.get("priority") == "must" and fid not in covered]
    if uncovered:
        problems.append("these must-have features have no piece: " + ", ".join(uncovered))
    return problems


def check_build() -> None:
    build, pages, api, scope = build_file()
    status = build.get("status")
    if build_setup() != "landing":
        problems = piece_problems(build, pages, scope)
        if problems:
            block("The build's pieces need fixing (docs/04-build.json):\n- " + "\n- ".join(problems[:10]))
    routes = site_routes()
    final_passed = False
    done = [p for p in pages if p.get("status") == "done"]
    built = {r.rstrip("/") or "/" for r in routes}
    absent = [p["path"] for p in done if (p["path"].rstrip("/") or "/") not in built]
    if absent:
        block("These pages are marked done but have no page.tsx under site/src/app: " + ", ".join(absent))

    if not (ROOT / "site" / "package.json").exists():
        block("site/package.json is missing: the website's code lives in site/.")
    if done and not (ROOT / "site" / "node_modules").is_dir():
        block("Install the packages first: run `npm run site:install`, then check your work with `npm run site:typecheck`.")
    config = ROOT / "site" / "next.config.ts"
    if config.exists() and "NEXT_DIST_DIR" not in config.read_text(encoding="utf-8"):
        block('site/next.config.ts must keep `distDir: process.env.NEXT_DIST_DIR || ".next"` so checks and builds never '
              "disturb the owner's live preview. Put it back.")
    if (ROOT / "site" / "node_modules").is_dir():
        passed, output = npm("site:typecheck", 240)
        if not passed:
            block("The website's code has type errors. Fix them, then run `npm run site:typecheck` again:\n" + output)
        check_keys_usage()
        check_security(site=True, service=False)
        check_forms()
        if done and os.environ.get("GAGESITE_LEAD_TASK") != "1":
            # Open the website like the owner would: log in, open every finished page, follow links.
            # Not for one task from the lead (a fix, a change): the bot proves that with its own test.
            python = os.environ.get("GAGESITE_PYTHON") or sys.executable
            try:
                checked = subprocess.run([python, str(ROOT / ".claude" / "hooks" / "site_check.py")], cwd=ROOT,
                                         capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=900)
                final_passed = checked.returncode == 0 and "FINAL test" in checked.stdout
                if checked.returncode == 1:
                    block("The self-test found problems in the website. Fix every one, check with `npm run site:check`, "
                          "then finish your turn:\n" + "\n".join(checked.stdout.strip().splitlines()[-80:]))
            except subprocess.TimeoutExpired:
                block("The self-test (`npm run site:check`) took longer than 15 minutes: a page is probably hanging. "
                      "Run it yourself and look at which page it stops on.")

    if status == "ready":
        not_done = [p["path"] for p in pages if p.get("status") != "done"]
        not_done += [f"API {e.get('method', 'GET')} {e['path']}" for e in api if e.get("status") != "done"]
        if build_setup() != "landing":
            not_done += [f"piece {p.get('id')} ({p.get('title')})" for p in build.get("pieces") or []
                         if isinstance(p, dict) and p.get("passes") is not True]
        if not_done:
            block("Status is 'ready' but these are not done: " + ", ".join(not_done))
        if not (ROOT / "docs" / "04-build.md").exists():
            block("Status is 'ready' but docs/04-build.md (the plain-language summary for the owner) is missing.")
        check_keys_wired()
        if not final_passed:  # the final self-test already built the site; otherwise build it here
            passed, output = npm("site:build", 540)
            if not passed:
                block("Status is 'ready' but the production build fails. Fix it (`npm run site:build`):\n" + output)


USE_CLIENT = re.compile(r"""^\s*(?://[^\n]*\n\s*|/\*.*?\*/\s*)*["']use client["']""", re.DOTALL)

ACTION_DISPATCH = re.compile(r"\[\s*\w+\s*,\s*(\w+)[^\]]*\]\s*=\s*useActionState\b")
FORM_WITH_ACTION = re.compile(r"<form\b[^>]*\baction=\{\s*(\w+)\s*\}[^>]*>(.*?)</form>", re.DOTALL)
FILLABLE = re.compile(r"<(?:textarea|select|Field|TextArea|SelectField)\b|<input\b(?![^>]*type=[\"'](?:hidden|radio|submit)[\"'])"
                      r"|^\s*\{children\}\s*$", re.MULTILINE)


def form_problems() -> list[str]:
    """A form with fields to fill in must not be sent through <form action={dispatch}>: React empties it as
    soon as the server answers, so one mistake wipes everything the person typed."""
    src = ROOT / "site" / "src"
    problems: list[str] = []
    for path in src.rglob("*.tsx") if src.is_dir() else []:
        code = _read(path)
        if not USE_CLIENT.match(code):
            continue
        dispatches = set(ACTION_DISPATCH.findall(code))
        for match in FORM_WITH_ACTION.finditer(code):
            if match.group(1) in dispatches and FILLABLE.search(match.group(2)):
                problems.append(f"{_rel(path)}: a form with fields uses action={{{match.group(1)}}}, so a mistake empties "
                                "it. Send it from onSubmit with the shared useKeptForm hook (see \"Forms people fill in\")")
                break
    return problems


def check_forms() -> None:
    problems = form_problems()[:10]
    if problems:
        block("Some forms lose what people typed when the server finds a mistake. Fix these:\n- " + "\n- ".join(problems))


def check_keys_usage() -> None:
    """Secret keys (docs/keys.json) are read on the server only: never in a "use client" file and
    never under a NEXT_PUBLIC_ name, both of which reach every visitor's browser."""
    try:
        manifest = json.loads((ROOT / "docs" / "keys.json").read_text(encoding="utf-8"))
        keys = [*(manifest.get("keys") or []), *(manifest.get("suggested") or [])]
    except (OSError, json.JSONDecodeError, AttributeError):
        return
    secret = [k["name"] for k in keys if isinstance(k, dict) and k.get("name") and k.get("secret", True) is not False]
    src = ROOT / "site" / "src"
    if not secret or not src.is_dir():
        return
    problems: list[str] = []
    for path in sorted(list(src.rglob("*.tsx")) + list(src.rglob("*.ts"))):
        text = path.read_text(encoding="utf-8", errors="replace")
        relative = path.relative_to(ROOT / "site").as_posix()
        for name in secret:
            if re.search(rf"\bNEXT_PUBLIC_{re.escape(name)}\b", text):
                problems.append(f"{relative} uses NEXT_PUBLIC_{name}: a secret must never be public")
            elif USE_CLIENT.match(text) and re.search(rf"\b{re.escape(name)}\b", text):
                problems.append(f"{relative} is a browser (\"use client\") file but reads {name}: read it on the server")
    if problems:
        block("A secret key would reach visitors' browsers. Fix this:\n- " + "\n- ".join(problems[:20]))


def owner_keys() -> list[str]:
    """The keys the owner added in Keys & settings (docs/keys.json, `source: owner`)."""
    try:
        manifest = json.loads((ROOT / "docs" / "keys.json").read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return []
    return [k["name"] for k in manifest.get("keys") or []
            if isinstance(k, dict) and k.get("name") and k.get("source") == "owner"]


def build_setup() -> str:
    try:
        return json.loads((ROOT / "docs" / "04-setup.json").read_text(encoding="utf-8")).get("setup") or "all_in_one"
    except (OSError, json.JSONDecodeError, AttributeError):
        return "all_in_one"


def check_keys_wired() -> None:
    """Every key the owner added is read by the code it is for: a feature never stays on sample
    answers because nobody connected the owner's service. (A static UI has no server to read them.)"""
    names = owner_keys()
    if not names or build_setup() == "static_external":
        return
    code = ""
    for folder, patterns in ((ROOT / "site" / "src", ("*.ts", "*.tsx")),
                             (ROOT / "service", ("*.ts", "*.py"))):
        if folder.is_dir():
            for pattern in patterns:
                for path in folder.rglob(pattern):
                    if "node_modules" not in path.parts and ".venv" not in path.parts:
                        code += path.read_text(encoding="utf-8", errors="replace") + "\n"
    unused = [n for n in names if not re.search(rf"\b{re.escape(n)}\b", code)]
    if unused:
        block("The owner added these keys in Keys & settings, but no code reads them, so their feature would only "
              "give sample answers: " + ", ".join(unused) + ". Connect each one to its service on the server "
              "(see \"Keys & settings\" in your instructions), keep mock mode for when a value is missing, "
              "and check with `npm run site:typecheck`.")


TASK_ID = re.compile(r"^T\d{2,3}$")
TASK_KINDS = ("setup", "shared", "page", "api", "change", "bug")


def check_advisor() -> None:
    """The Advisor plans: docs/04-build.json plus a task board that covers every page once."""
    build, pages, api, _ = build_file()
    board_path = ROOT / "docs" / "04-tasks.json"
    if not board_path.exists():
        block("docs/04-tasks.json does not exist yet. Write the task board (see your role instructions).")
    try:
        board = json.loads(board_path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        block(f"docs/04-tasks.json is not valid JSON ({exc}).")
    tasks = board.get("tasks")
    if not isinstance(tasks, list) or not tasks:
        block('docs/04-tasks.json needs a "tasks" list with at least one task.')
    seen: list[str] = []
    problems: list[str] = []
    covered: dict[str, list[str]] = {}
    for task in tasks:
        tid = str(task.get("id", "")) if isinstance(task, dict) else ""
        if not TASK_ID.match(tid):
            problems.append(f"A task needs an id like T01 (found {tid or 'none'})")
            continue
        if tid in seen:
            problems.append(f"{tid} is used twice")
        if not str(task.get("title", "")).strip():
            problems.append(f"{tid} has no title")
        if task.get("kind") not in TASK_KINDS:
            problems.append(f"{tid}: kind must be one of {', '.join(TASK_KINDS)}")
        if not isinstance(task.get("pages", []), list):
            problems.append(f"{tid}: pages must be a list")
        deps = task.get("depends_on", [])
        if not isinstance(deps, list) or any(d not in seen for d in deps):
            problems.append(f"{tid}: depends_on may only name tasks listed before it ({deps})")
        acceptance = task.get("acceptance")
        if not isinstance(acceptance, list) or not (1 <= len(acceptance) <= 8) or any(not str(a).strip() for a in acceptance):
            problems.append(f"{tid}: give 1 to 8 concrete acceptance checks")
        if task.get("kind") not in ("change", "bug"):
            for path in task.get("pages", []) if isinstance(task.get("pages", []), list) else []:
                covered.setdefault(str(path), []).append(tid)
        seen.append(tid)
    listed = [p["path"] for p in pages] + [e["path"] for e in api]
    missing = [path for path in listed if path not in covered]
    twice = [f"{path} ({', '.join(ids)})" for path, ids in covered.items() if len(ids) > 1]
    unknown = [path for path in covered if path not in listed]
    if missing:
        problems.append("No task builds: " + ", ".join(missing))
    if twice:
        problems.append("Built by more than one task (each page belongs to exactly one): " + ", ".join(twice))
    if unknown:
        problems.append("Tasks name pages that docs/04-build.json does not list: " + ", ".join(unknown))
    problems += lane_problems(tasks, api)
    if build_setup() != "static_external":
        board_text = json.dumps(tasks, ensure_ascii=False)
        unplanned = [n for n in owner_keys() if n not in board_text]
        if unplanned:
            problems.append("The owner added these keys in Keys & settings, but no task connects them (name each key "
                            "in the task that uses it, with an acceptance check): " + ", ".join(unplanned))
    if problems:
        block("The task board needs fixing:\n- " + "\n- ".join(problems))


def lane_problems(tasks: list, api: list) -> list[str]:
    """UI + dedicated API: two developers work at once, each in a lane, against one contract."""
    try:
        setup = json.loads((ROOT / "docs" / "04-setup.json").read_text(encoding="utf-8")).get("setup")
    except (OSError, json.JSONDecodeError):
        setup = None
    if setup != "api_service":
        return []
    problems: list[str] = []
    try:
        contract = json.loads((ROOT / "docs" / "04-api.json").read_text(encoding="utf-8"))
        endpoints = contract.get("endpoints")
        if not isinstance(endpoints, list) or not endpoints or any(
                not isinstance(e, dict) or not e.get("method") or not str(e.get("path", "")).startswith(("/api/v1/", "/v1/"))
                for e in endpoints):
            problems.append('docs/04-api.json needs "endpoints": [{ "method", "path": "/api/v1/...", "roles", "response", ... }]')
    except (OSError, json.JSONDecodeError):
        problems.append("Write docs/04-api.json, the contract both developers build against (see your instructions)")
    api_paths = {str(e.get("path")) for e in api if isinstance(e, dict)}
    for task in tasks:
        if not isinstance(task, dict):
            continue
        tid, lane = task.get("id", "?"), task.get("lane")
        if lane not in ("api", "ui"):
            problems.append(f'{tid}: give it "lane": "api" or "lane": "ui"')
            continue
        paths = [str(p) for p in task.get("pages", []) if isinstance(task.get("pages", []), list)]
        if lane == "api" and any(p not in api_paths for p in paths):
            problems.append(f"{tid} is an API task but lists pages: " + ", ".join(p for p in paths if p not in api_paths))
        if lane == "ui" and any(p in api_paths for p in paths):
            problems.append(f"{tid} is a UI task but lists API addresses: " + ", ".join(p for p in paths if p in api_paths))
    lanes = {t.get("lane") for t in tasks if isinstance(t, dict)}
    if tasks and not {"api", "ui"} <= lanes:
        problems.append("Plan tasks for BOTH lanes (api and ui) so the two developers can work at the same time")
    return problems


def check_developer() -> None:
    """The Developer finishes with code that type-checks and a report on its one task."""
    task = os.environ.get("GAGESITE_TASK", "")
    _, pages, _, _ = build_file()
    built = {r.rstrip("/") or "/" for r in site_routes()}
    absent = [p["path"] for p in pages if p.get("status") == "done" and (p["path"].rstrip("/") or "/") not in built]
    if absent:
        block("These pages are marked done but have no page.tsx under site/src/app: " + ", ".join(absent))
    config = ROOT / "site" / "next.config.ts"
    if config.exists() and "NEXT_DIST_DIR" not in config.read_text(encoding="utf-8"):
        block('site/next.config.ts must keep `distDir: process.env.NEXT_DIST_DIR || ".next"`. Put it back.')
    if (ROOT / "site" / "node_modules").is_dir():
        passed, output = npm("site:typecheck", 240)
        if not passed:
            block("The website's code has type errors. Fix them, then run `npm run site:typecheck` again:\n" + output)
    elif any(p.get("status") == "done" for p in pages):
        block("Install the packages first: run `npm run site:install`, then `npm run site:typecheck`.")
    check_keys_usage()
    check_security(site=True, service=False)
    report_path = ROOT / "docs" / "04-runs" / f"{task}.json"
    if not report_path.exists():
        block(f"Write your report docs/04-runs/{task}.json before finishing (see your role instructions).")
    try:
        report = json.loads(report_path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        block(f"docs/04-runs/{task}.json is not valid JSON ({exc}).")
    if report.get("task") != task or not str(report.get("summary", "")).strip():
        block(f'docs/04-runs/{task}.json needs "task": "{task}" and a "summary".')
    expected = [b for b in os.environ.get("GAGESITE_BUGS", "").split(",") if b]
    answered = {str(b.get("id")) for b in report.get("bugs", []) if isinstance(b, dict)
                and b.get("result") in ("fixed", "cannot_reproduce")}
    unanswered = [b for b in expected if b not in answered]
    if unanswered:
        block("Your report must answer every bug from QA with fixed or cannot_reproduce. Missing: " + ", ".join(unanswered))
    check_developer_selftest(report)


def task_entry(task_id: str) -> dict:
    """The task's entry on the Build team's board (empty when it isn't there)."""
    try:
        board = json.loads((ROOT / "docs" / "04-tasks.json").read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {}
    return next((t for t in board.get("tasks", []) if isinstance(t, dict) and str(t.get("id")) == task_id), {})


def check_developer_selftest(report: dict) -> None:
    """Hand over only work the self-test has seen: run this turn, after the last code change, and clean
    (or every remaining problem explained). Otherwise QA finds what the Developer could have seen."""
    _, pages, _, _ = build_file()
    if not any(p.get("status") == "done" for p in pages):
        return  # nothing for the self-test to open yet (e.g. a setup task)
    started = float(os.environ.get("GAGESITE_RUN_STARTED") or 0)
    try:
        result = json.loads((ROOT / "docs" / "04-check.json").read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        result = {}
    checked_at = float(result.get("checked_at") or 0)
    # A quick check of this task's pages is enough here; QA's final check runs the full test.
    done_paths = {str(p.get("path")) for p in pages if p.get("status") == "done"}
    mine = [str(x) for x in (task_entry(os.environ.get("GAGESITE_TASK", "")).get("pages") or []) if str(x) in done_paths]
    command = "npm run site:check -- " + " ".join(mine) if mine else "npm run site:check"
    if checked_at < started:
        block(f"Run the self-test before you hand over: `{command}`. Fix what it finds, then write your report.")
    src = ROOT / "site" / "src"
    newest = max((f.stat().st_mtime for f in src.rglob("*") if f.is_file()), default=0) if src.is_dir() else 0
    if newest > checked_at + 1:
        block(f"You changed the code after your last self-test. Run `{command}` again so QA gets tested work.")
    if isinstance(result.get("quick"), list):
        missed = [m for m in mine if m not in result["quick"]]
        if missed:
            block(f"Your quick check left out this task's pages ({', '.join(missed)}). Run `{command}`.")
    if not result.get("ok"):
        left = report.get("check_problems_left")
        if not isinstance(left, list) or not left:
            found = [f"- {p.get('page') or 'site'}: {p.get('problem', '')}" for p in result.get("problems", [])
                     if isinstance(p, dict)][:20]
            block(f"The self-test still reports problems. Fix them and run `{command}` again, or, for one you "
                  "truly cannot fix in this task, list it in your report's check_problems_left with why:\n"
                  + "\n".join(found))


def service_layout_problems() -> list[str]:
    """The layered layout of service/README.md: one module per resource, routers HTTP only, services
    without HTTP, no loose files. Only for services started from the layered starter (it has the README)."""
    service = ROOT / "service"
    if not (service / "README.md").exists():
        return []
    def rel(path: Path) -> str:
        return str(path.relative_to(ROOT)).replace("\\", "/")
    def text(path: Path) -> str:
        return path.read_text(encoding="utf-8", errors="replace")
    problems: list[str] = []
    if (service / "app").is_dir():  # Python
        app = service / "app"
        loose = [rel(f) for f in app.glob("*.py") if f.name not in ("__init__.py", "main.py", "models.py")]
        loose += [rel(d) for d in app.iterdir() if d.is_dir() and d.name not in ("core", "api", "modules", "__pycache__")]
        if loose:
            problems.append("Move these into a module (app/modules/<resource>/) or app/core/: " + ", ".join(loose))
        for router in app.glob("modules/*/router.py"):
            code = text(router)
            if re.search(r"\b(select|insert|update|delete)\(|\.query\(|\.execute\(|\.scalars?\(|\.add\(|\.commit\(", code):
                problems.append(f"{rel(router)} queries the database: move the queries to its repository.py and the rules to its service.py")
            if "APIRouter(" in code and not re.search(r"APIRouter\([^)]*tags\s*=", code):
                problems.append(f"{rel(router)}: give the router its resource's tag, e.g. APIRouter(prefix='/rooms', tags=['Rooms'])")
        for service_file in list(app.glob("modules/*/service.py")) + list(app.glob("modules/*/repository.py")):
            if re.search(r"^\s*(from|import)\s+(fastapi|starlette)", text(service_file), re.MULTILINE):
                problems.append(f"{rel(service_file)} imports FastAPI: services and repositories don't know HTTP "
                                "(raise core.errors instead)")
    if (service / "src").is_dir():  # TypeScript
        src = service / "src"
        loose = [rel(f) for f in src.glob("*.ts") if f.name not in ("app.ts", "server.ts")]
        loose += [rel(d) for d in src.iterdir() if d.is_dir() and d.name not in ("config", "db", "lib", "middlewares", "modules")]
        if loose:
            problems.append("Move these into a module (src/modules/<resource>/) or src/lib/: " + ", ".join(loose))
        for routes in src.glob("modules/*/*.routes.ts"):
            code = text(routes)
            if re.search(r"db/prisma|@prisma/client|\bdb\.", code):
                problems.append(f"{rel(routes)} queries the database: move the queries to its repository and the rules to its service")
            if "createRoute(" in code and code.count("createRoute(") > code.count("tags:"):
                problems.append(f"{rel(routes)}: give every createRoute its resource's tag (tags: [\"Rooms\"])")
        for layer in list(src.glob("modules/*/*.service.ts")) + list(src.glob("modules/*/*.repository.ts")):
            if re.search(r"from ['\"]hono", text(layer)):
                problems.append(f"{rel(layer)} imports Hono: services and repositories don't know HTTP (throw lib/errors instead)")
    return problems


# ---- Security baseline (the "secure by default" skill) ----
# Only for code started from the starters that carry it (new projects), so older projects keep
# building as they were.

# Fields that must be stored encrypted (<field>Enc / <field>_enc), never in plain text.
SENSITIVE_FIELD = re.compile(
    r"^(ssn|social_?security(_?number)?|resident_?(registration|reg)(_?number|_?no)?|rrn|national_?id(_?number)?|"
    r"passport(_?number|_?no)?|tax_?id|driver_?licen[cs]e(_?number)?|bank_?account(_?number)?|iban|"
    r"routing_?number|medical_?(notes?|history|record)|diagnosis|health_?notes?)$", re.IGNORECASE)
# Never stored at all (the payment provider keeps them), and never a plain password.
FORBIDDEN_FIELD = re.compile(r"^(card_?number|credit_?card(_?number)?|cvv|cvc|card_?cvc|password|plain_?password)$",
                             re.IGNORECASE)


def field_problems(names: list[tuple[str, str]]) -> list[str]:
    """(table, field) pairs that break the data rules."""
    problems = []
    for table, field in names:
        if FORBIDDEN_FIELD.match(field):
            problems.append(f"{table}.{field}: never store this (passwords only as passwordHash; card details stay "
                            "with the payment provider, keep its reference id)")
        elif SENSITIVE_FIELD.match(field):
            problems.append(f"{table}.{field}: sensitive, store it encrypted as {field}Enc (and {field}Index for "
                            "lookups), see the \"secure by default\" skill")
    return problems


def schema_fields(text: str) -> list[tuple[str, str]]:
    """(model, field) pairs from a Prisma schema."""
    pairs, model = [], None
    for line in text.splitlines():
        start = re.match(r"\s*model\s+(\w+)\s*\{", line)
        if start:
            model = start.group(1)
            continue
        if model and line.strip().startswith("}"):
            model = None
            continue
        field = re.match(r"\s*(\w+)\s+\w", line)
        if model and field and not line.strip().startswith(("//", "@@")):
            pairs.append((model, field.group(1)))
    return pairs


def database_security_problems(schema: dict) -> list[str]:
    """Stage 2: no plain passwords or card data, sensitive fields encrypted, sign-in safety fields."""
    pairs = [(t.get("name", "?"), c.get("name", "")) for t in schema.get("tables", []) for c in t.get("columns", [])
             if isinstance(c, dict)]
    problems = field_problems(pairs)
    for table in schema.get("tables", []):
        columns = {str(c.get("name", "")) for c in table.get("columns", []) if isinstance(c, dict)}
        if "passwordHash" in columns or "password_hash" in columns:
            missing = [f for f in ("failedLogins", "lockedUntil", "disabledAt", "sessionsValidFrom")
                       if f not in columns and re.sub(r"([A-Z])", r"_\1", f).lower() not in columns]
            if missing:
                problems.append(f"{table.get('name')}: the sign-in table needs {', '.join(missing)} (account lock and "
                                "ending sessions)")
    names = {str(t.get("name", "")).lower() for t in schema.get("tables", [])}
    if any("passwordHash" in {c.get("name") for c in t.get("columns", []) if isinstance(c, dict)}
           for t in schema.get("tables", [])) and not names & {"auditlog", "audit_log", "audit_logs"}:
        problems.append("Add the AuditLog table (at, actorId, action, target, targetId, ip, userAgent, detail): sites "
                        "with sign-in keep an activity log")
    return problems


def _rel(path: Path) -> str:
    return str(path.relative_to(ROOT)).replace("\\", "/")


def _read(path: Path) -> str:
    try:
        return path.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return ""


RAW_SQL_TS = re.compile(r"\$(queryRawUnsafe|executeRawUnsafe)\s*\(|\beval\s*\(|new\s+Function\s*\(")
RAW_SQL_PY = re.compile(r"\btext\(\s*f[\"']|\btext\([^)]*[\"']\s*\+|\.execute\(\s*f[\"']|\bexec\s*\(|\beval\s*\(")
WEAK_BCRYPT = re.compile(r"(?:bcrypt\.hash(?:Sync)?\([^,]+,\s*|genSalt(?:Sync)?\(\s*|gensalt\(\s*(?:rounds\s*=\s*)?)(\d+)")
NORM_PATH = re.compile(r"\{[^}]+\}|:[A-Za-z_]\w*")


def _covers(pattern: str, path: str) -> bool:
    pattern, path = NORM_PATH.sub(":p", pattern), NORM_PATH.sub(":p", path)
    return pattern == "*" or pattern == path or (pattern.endswith("/*") and (path + "/").startswith(pattern[:-1]))


def _ts_unguarded(code: str) -> list[str]:
    """Paths declared with createRoute in a routes file that have no guard and no `// public:` note."""
    guards = [m.group(1) for m in re.finditer(r"\.use\(\s*[\"']([^\"']+)[\"'][^\n]*require(?:User|Permission)\(", code)]
    open_paths = []
    for match in re.finditer(r"\.openapi\(", code):
        before = code[max(0, match.start() - 400):match.start()]
        after = code[match.end():match.end() + 600]
        path = re.search(r"path:\s*[\"']([^\"']+)[\"']", after)
        if not path:
            continue
        last_lines = "\n".join(before.splitlines()[-4:])
        if "// public:" in last_lines or any(_covers(g, path.group(1)) for g in guards):
            continue
        open_paths.append(path.group(1))
    return open_paths


def _py_unguarded(code: str) -> list[str]:
    """Routes in a FastAPI router with no require_user / require_permission and no `# public:` note."""
    if re.search(r"APIRouter\([^)]*dependencies\s*=\s*\[[^\]]*require_(user|permission)", code, re.DOTALL):
        return []
    lines = code.splitlines()
    open_paths = []
    for index, line in enumerate(lines):
        route = re.match(r"\s*@router\.(get|post|put|patch|delete)\(\s*[\"']([^\"']*)[\"']", line)
        if not route:
            continue
        head = "\n".join(lines[index:index + 12])
        signature = head[:head.find("):") + 2] if "):" in head else head
        note = "\n".join(lines[max(0, index - 3):index])
        if "require_user(" in signature or "require_permission(" in signature or "# public:" in note:
            continue
        open_paths.append(f"{route.group(1).upper()} {route.group(2) or '/'}")
    return open_paths


def service_security_problems() -> list[str]:
    service = ROOT / "service"
    ts, py = service / "src", service / "app"
    problems: list[str] = []
    if (ts / "lib" / "crypto.ts").exists():
        app = _read(ts / "app.ts")
        for needle, what in (("secureHeaders(", "the security headers"), ("bodyLimit(", "the request-size limit"),
                             ("rateLimit(", "the request limit")):
            if needle not in app:
                problems.append(f"service/src/app.ts lost {what} ({needle}...): put it back")
        security = _read(ts / "lib" / "security.ts")
        if "readAccessToken" not in security or "audience" not in security:
            problems.append("service/src/lib/security.ts must keep the starter's token checks (issuer, audience, expiry)")
        if not (ts / "middlewares" / "auth.ts").exists() or not (ts / "modules" / "audit").is_dir():
            problems.append("Keep service/src/middlewares/auth.ts and the audit module from the starter")
        for routes in ts.glob("modules/*/*.routes.ts"):
            unguarded = _ts_unguarded(_read(routes))
            if unguarded:
                problems.append(f"{_rel(routes)}: no guard on {', '.join(unguarded[:6])}. Add "
                                "routes.use(path, requirePermission(...)) (or requireUser), or a `// public: <why>` "
                                "line above a route anyone may call")
        files = list(ts.rglob("*.ts")) + list((service / "prisma").glob("*.ts"))
        raw = RAW_SQL_TS
    elif (py / "core" / "crypto.py").exists():
        main = _read(py / "main.py")
        if "SECURITY_HEADERS" not in main or "hit(" not in main:
            problems.append("service/app/main.py lost the security middleware (headers, size and request limits): put it back")
        security = _read(py / "core" / "security.py")
        if "read_access_token" not in security or "audience" not in security:
            problems.append("service/app/core/security.py must keep the starter's token checks (issuer, audience, expiry)")
        if not (py / "modules" / "audit").is_dir():
            problems.append("Keep the audit module (service/app/modules/audit) from the starter")
        for router in py.glob("modules/*/router.py"):
            unguarded = _py_unguarded(_read(router))
            if unguarded:
                problems.append(f"{_rel(router)}: no guard on {', '.join(unguarded[:6])}. Add "
                                "Depends(require_permission(...)) (or require_user), or a `# public: <why>` line above "
                                "a route anyone may call")
        files = list(py.rglob("*.py")) + list((service / "scripts").glob("*.py"))
        raw = RAW_SQL_PY
    else:
        return []
    for path in files:
        if ".venv" in path.parts or "node_modules" in path.parts:
            continue
        code = _read(path)
        if raw.search(code):
            problems.append(f"{_rel(path)}: no raw SQL built from text, eval or exec: use the query API with parameters")
        for cost in WEAK_BCRYPT.findall(code):
            if int(cost) < 12:
                problems.append(f"{_rel(path)}: bcrypt cost {cost} is too low: use hashPassword / hash_password (cost 12)")
        if path.name.endswith(("schemas.ts", "schemas.py")) and re.search(r"password_?[hH]ash|\w+Enc\b|\w+_enc\b", code):
            problems.append(f"{_rel(path)}: an answer must never include password hashes or encrypted values")
    if (service / "prisma" / "schema.prisma").exists():
        problems += field_problems(schema_fields(_read(service / "prisma" / "schema.prisma")))
    return problems


TOKEN_STORAGE = re.compile(r"(localStorage|sessionStorage)\.setItem\([^)]*(token|jwt|session|auth)", re.IGNORECASE)


def site_security_problems() -> list[str]:
    site = ROOT / "site"
    src = site / "src"
    if not (src / "lib" / "security").is_dir():
        return []
    problems: list[str] = []
    config = _read(site / "next.config.ts")
    if "headers()" not in config or "Content-Security-Policy" not in config:
        problems.append("site/next.config.ts lost the security headers (headers() with Content-Security-Policy...): "
                        "put them back")
    with_api = (ROOT / "service").is_dir()
    package = _read(site / "package.json")
    if with_api:
        for needed in ("middleware.ts", "lib/session.ts", "lib/auth-guard.ts", "lib/api.ts"):
            if not (src / needed).exists():
                problems.append(f"site/src/{needed} is missing: keep the starter's session layer")
    elif '"next-auth"' in package:
        auth_files = [p for p in src.rglob("*.ts") if "NextAuth(" in _read(p)]
        auth_code = "\n".join(_read(p) for p in auth_files)
        if auth_files and not re.search(r"strategy:\s*[\"']jwt[\"']", auth_code):
            problems.append(f"{_rel(auth_files[0])}: use session: {{ strategy: \"jwt\", maxAge: 8 * 60 * 60, "
                            "updateAge: 15 * 60 }")
        elif auth_files and "maxAge" not in auth_code:
            problems.append(f"{_rel(auth_files[0])}: give the session a maxAge (8 hours) so sign-ins end")
        if not (src / "middleware.ts").exists():
            problems.append("site/src/middleware.ts is missing: signed-out visitors must be kept off private pages")
    for path in list(src.rglob("*.ts")) + list(src.rglob("*.tsx")):
        code = _read(path)
        if RAW_SQL_TS.search(code):
            problems.append(f"{_rel(path)}: no raw SQL built from text, eval or new Function: use Prisma's query API")
        if TOKEN_STORAGE.search(code):
            problems.append(f"{_rel(path)}: never keep a sign-in token in localStorage/sessionStorage (httpOnly cookies only)")
        for cost in WEAK_BCRYPT.findall(code):
            if int(cost) < 12:
                problems.append(f"{_rel(path)}: bcrypt cost {cost} is too low: use 12")
        for match in re.finditer(r"dangerouslySetInnerHTML\s*=\s*\{\{\s*__html:\s*([^}]*)", code):
            note = "\n".join(code[:match.start()].splitlines()[-3:])
            if "JSON.stringify" not in match.group(1) and "// safe-html:" not in note:
                problems.append(f"{_rel(path)}: dangerouslySetInnerHTML with text that isn't JSON: render it as text "
                                "(or add `// safe-html: <why>` if it is the site's own fixed HTML)")
                break
        if not with_api and re.search(r"^\s*[\"']use server[\"']", code, re.MULTILINE) and re.search(
                r"\bdb\.\w+\.(create|update|upsert|delete)(Many)?\(", code) and not re.search(
                r"require(User|Permission)\(|\bauth\(\)|// public:", code):
            problems.append(f"{_rel(path)}: these server actions change data without checking who is signed in: call "
                            "requireUser()/requirePermission() first (or add `// public: <why>` for a public form)")
    if (site / "prisma" / "schema.prisma").exists() and not with_api:
        problems += field_problems(schema_fields(_read(site / "prisma" / "schema.prisma")))
    return problems


def check_security(site: bool, service: bool) -> None:
    problems = (site_security_problems() if site else []) + (service_security_problems() if service else [])
    unique = list(dict.fromkeys(problems))[:15]
    if unique:
        block("The security baseline (see the \"secure by default\" skill) is not met yet. Fix these:\n- "
              + "\n- ".join(unique))


def check_api_developer() -> None:
    """UI + dedicated API, API lane: the service type-checks, follows the layered layout, and a report
    answers the task and its bugs."""
    task = os.environ.get("GAGESITE_TASK", "")
    check_service()
    layout = service_layout_problems()
    if layout:
        block("The API must follow the layout in service/README.md (router -> service -> repository):\n- "
              + "\n- ".join(layout[:10]))
    report_path = ROOT / "docs" / "04-runs" / f"{task}.json"
    if not report_path.exists():
        block(f"Write your report docs/04-runs/{task}.json before finishing (see your role instructions).")
    try:
        report = json.loads(report_path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        block(f"docs/04-runs/{task}.json is not valid JSON ({exc}).")
    if report.get("task") != task or not str(report.get("summary", "")).strip():
        block(f'docs/04-runs/{task}.json needs "task": "{task}" and a "summary".')
    expected = [b for b in os.environ.get("GAGESITE_BUGS", "").split(",") if b]
    answered = {str(b.get("id")) for b in report.get("bugs", []) if isinstance(b, dict)
                and b.get("result") in ("fixed", "cannot_reproduce")}
    unanswered = [b for b in expected if b not in answered]
    if unanswered:
        block("Your report must answer every bug from QA with fixed or cannot_reproduce. Missing: " + ", ".join(unanswered))


SEVERITIES = ("blocker", "major", "minor")


def check_qa() -> None:
    """QA finishes with a verdict on its one task, after running the self-test in this turn."""
    task = os.environ.get("GAGESITE_TASK", "")
    started = float(os.environ.get("GAGESITE_RUN_STARTED") or 0)
    check = ROOT / "docs" / "04-check.json"
    if task == "FINAL":  # a single task's QA reads the code; the Developer already ran the self-test
        if not check.exists() or check.stat().st_mtime < started:
            block("Run `npm run site:check` first: your verdict must rest on this turn's self-test.")
        try:
            quick = "quick" in json.loads(check.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            quick = False
        if quick:
            block("The final check needs the full self-test: run `npm run site:check` with no pages named.")
    verdict_path = ROOT / "docs" / "04-qa" / f"{task}.json"
    if not verdict_path.exists():
        block(f"Write your verdict docs/04-qa/{task}.json before finishing (see your role instructions).")
    try:
        verdict = json.loads(verdict_path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        block(f"docs/04-qa/{task}.json is not valid JSON ({exc}).")
    if verdict_path.stat().st_mtime < started:
        block(f"docs/04-qa/{task}.json is from an earlier test. Test again and write a new verdict.")
    kind = verdict.get("verdict")
    bugs = verdict.get("bugs", [])
    if kind not in ("passed", "bug_found") or not isinstance(bugs, list):
        block(f'docs/04-qa/{task}.json: "verdict" must be "passed" or "bug_found", and "bugs" a list.')
    if kind == "passed" and bugs:
        block('The verdict is "passed" but bugs are listed. Use "bug_found", or remove them.')
    if kind == "bug_found":
        if not bugs:
            block('The verdict is "bug_found" but no bugs are listed.')
        for bug in bugs:
            if not (isinstance(bug, dict) and str(bug.get("title", "")).strip() and isinstance(bug.get("steps"), list)
                    and bug["steps"] and bug.get("expected") and bug.get("actual") and bug.get("severity") in SEVERITIES):
                block("Every bug needs a title, steps (a list), expected, actual and severity (blocker, major or minor).")


NODE_TYPES = ("start", "step", "decision", "end")
NODE_ID = re.compile(r"^[A-Za-z0-9_]{1,40}$")


def check_flowchart() -> None:
    """Stage 1's flowchart: a well-formed, connected graph the app can draw."""
    path = ROOT / "docs" / "01-flowchart.json"
    started = float(os.environ.get("GAGESITE_RUN_STARTED") or 0)
    if not path.exists() or path.stat().st_mtime < started:
        block("Write docs/01-flowchart.json (see your instructions) before finishing.")
    try:
        chart = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        block(f"docs/01-flowchart.json is not valid JSON ({exc}).")
    nodes, edges = chart.get("nodes"), chart.get("edges")
    if not isinstance(nodes, list) or not isinstance(edges, list) or not nodes:
        block('docs/01-flowchart.json needs "nodes" and "edges" lists.')
    problems: list[str] = []
    ids: dict[str, str] = {}
    for node in nodes:
        nid = str(node.get("id", "")) if isinstance(node, dict) else ""
        if not NODE_ID.match(nid):
            problems.append(f"Node id {nid or '(none)'}: use letters, digits and _ only")
            continue
        if nid in ids:
            problems.append(f"Node id {nid} is used twice")
        if node.get("type") not in NODE_TYPES:
            problems.append(f"{nid}: type must be one of {', '.join(NODE_TYPES)}")
        if not str(node.get("label", "")).strip():
            problems.append(f"{nid} has no label")
        if node.get("type") == "step" and not str(node.get("actor", "")).strip():
            problems.append(f"{nid}: a step needs an actor (a role, or 'The site')")
        ids[nid] = node.get("type", "")
    if len(nodes) > 26:
        problems.append(f"{len(nodes)} nodes: keep it to 24 or fewer (merge routine steps; move details to gaps)")
    decisions = sum(1 for n in nodes if isinstance(n, dict) and n.get("type") == "decision")
    if decisions > 9:
        problems.append(f"{decisions} decisions: keep it to 8 or fewer (draw only the ones that change the path)")
    starts = [n for n, t in ids.items() if t == "start"]
    if len(starts) != 1:
        problems.append(f"There must be exactly one start node (found {len(starts)})")
    if not any(t == "end" for t in ids.values()):
        problems.append("Add at least one end node")
    outgoing: dict[str, list[dict]] = {}
    for edge in edges:
        if not isinstance(edge, dict) or edge.get("from") not in ids or edge.get("to") not in ids:
            problems.append(f"Edge {edge} must join two existing node ids")
            continue
        outgoing.setdefault(edge["from"], []).append(edge)
    for nid, kind in ids.items():
        exits = outgoing.get(nid, [])
        if kind == "decision":
            if len(exits) < 2:
                problems.append(f"Decision {nid} needs at least 2 exits")
            elif any(not str(e.get("label", "")).strip() for e in exits):
                problems.append(f"Every exit of decision {nid} needs a label (Yes / No...)")
        if kind in ("start", "step") and not exits:
            problems.append(f"{nid} leads nowhere: connect it to the next step or an end")
    if len(starts) == 1:
        seen, todo = {starts[0]}, [starts[0]]
        while todo:
            for edge in outgoing.get(todo.pop(), []):
                if edge["to"] not in seen:
                    seen.add(edge["to"])
                    todo.append(edge["to"])
        unreachable = [n for n in ids if n not in seen]
        if unreachable:
            problems.append("These cannot be reached from the start: " + ", ".join(unreachable[:12]))
    gaps = chart.get("gaps", [])
    if not isinstance(gaps, list) or any(not isinstance(g, dict) or not str(g.get("question", "")).strip() for g in gaps):
        problems.append('"gaps" must be a list of { "question": "...", "why": "..." }')
    if problems:
        block("docs/01-flowchart.json needs fixing:\n- " + "\n- ".join(problems[:25]))


def check_blueprint() -> None:
    """The Design Strategist's plan: every page decided, every choice sourced; only the owner approves."""
    path = ROOT / "docs" / "03-design" / "blueprint.json"
    try:
        plan = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        block("docs/03-design/blueprint.json is missing or not valid JSON. Write the design plan there.")
    if not isinstance(plan, dict):
        block("docs/03-design/blueprint.json must be one JSON object.")
    problems = []
    if plan.get("status") == "approved" and not plan.get("approved_at"):
        problems.append('status must stay "draft": only the owner approves the plan')
    elif plan.get("status") not in ("draft", "approved"):
        problems.append('set "status": "draft"')
    for key in ("summary", "candidates", "main_screen", "navigation", "pages", "joins", "decisions"):
        if not plan.get(key):
            problems.append(f'"{key}" is missing or empty')
    candidates = plan.get("candidates") if isinstance(plan.get("candidates"), list) else []
    if any(not isinstance(c, dict) or not c.get("products") for c in candidates):
        problems.append('every entry in "candidates" needs "part" and real "products"')
    try:
        scope = json.loads((ROOT / "docs" / "01-scope.json").read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        scope = {}
    planned = {str(p.get("path") or "").strip() for p in site_pages(scope) if p.get("path")}
    pages = plan.get("pages") if isinstance(plan.get("pages"), list) else []
    decided = {str(p.get("path") or "").strip() for p in pages if isinstance(p, dict)}
    missing = sorted(planned - decided)
    if missing:
        problems.append(f'"pages" has no decision for: {", ".join(missing[:12])}')
    for item in pages + (plan.get("decisions") if isinstance(plan.get("decisions"), list) else []):
        if isinstance(item, dict):
            source = str(item.get("source") or "")
            if source != "guide" and not source.startswith("research:"):
                problems.append(f'"{item.get("path") or item.get("topic")}": "source" must be "guide" or "research: <Product>"')
                break
    if problems:
        block("docs/03-design/blueprint.json: " + "; ".join(problems) + ".")


def check_directions(data: dict) -> None:
    """The Motion Director's first step: 2 or 3 truly different directions for the owner to pick."""
    problems = []
    directions = data.get("directions")
    if not isinstance(directions, list) or not 2 <= len(directions) <= 3:
        block("docs/04-directions.json: give 2 or 3 directions.")
    fields = ("id", "name", "line", "big_idea", "layout", "hero", "signature_motion")
    displays, palettes = [], []
    for i, d in enumerate(directions):
        if not isinstance(d, dict):
            problems.append(f"direction {i + 1} must be an object")
            continue
        label = d.get("name") or f"direction {i + 1}"
        for key in fields:
            if not str(d.get(key, "")).strip():
                problems.append(f"{label}: '{key}' is empty")
        font = (d.get("type") or {}).get("display", "") if isinstance(d.get("type"), dict) else ""
        if not str(font).strip():
            problems.append(f"{label}: type.display is empty")
        palette = d.get("palette")
        if not (isinstance(palette, list) and 2 <= len(palette) <= 6):
            problems.append(f"{label}: 'palette' needs 2 to 6 colours")
            palette = []
        displays.append(str(font).strip().lower())
        palettes.append(tuple(str(c).lower() for c in palette))
    if len(set(displays)) < len(displays):
        problems.append("two directions use the same display font: each direction needs its own type")
    if len(set(palettes)) < len(palettes):
        problems.append("two directions use the same palette")
    if data.get("status") not in ("choose", "chosen"):
        problems.append("status must be 'choose'")
    if problems:
        block("docs/04-directions.json: " + "; ".join(problems[:10]) + ".")


def check_director() -> None:
    """Directions first; once the owner has chosen one, the storyboard."""
    path = ROOT / "docs" / "04-directions.json"
    if not path.exists():
        block("docs/04-directions.json does not exist yet. Offer the directions first (see 'Step 1' in your role "
              "instructions); the storyboard comes after the owner picks one.")
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        block(f"docs/04-directions.json is not valid JSON ({exc}).")
    if not isinstance(data, dict):
        block("docs/04-directions.json must be an object.")
    check_directions(data)
    if data.get("status") == "chosen":
        check_storyboard()


def check_storyboard() -> None:
    """The Motion Director's storyboard: a concept, a big idea, and sections that cover the scroll."""
    path = ROOT / "docs" / "04-storyboard.json"
    if not path.exists():
        block("docs/04-storyboard.json does not exist yet. Write the storyboard there (see your role instructions).")
    try:
        board = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        block(f"docs/04-storyboard.json is not valid JSON ({exc}).")
    problems = []
    for key in ("concept", "big_idea"):
        if not str(board.get(key, "")).strip():
            problems.append(f"'{key}' is empty")
    sections = board.get("sections")
    if not isinstance(sections, list) or not 6 <= len(sections) <= 12:
        problems.append("give 6 to 12 sections")
        sections = sections if isinstance(sections, list) else []
    last = 0
    for i, s in enumerate(sections):
        name = (s.get("name") or s.get("id") or f"section {i + 1}") if isinstance(s, dict) else f"section {i + 1}"
        if not isinstance(s, dict):
            problems.append(f"{name} must be an object")
            continue
        scroll = s.get("scroll")
        if not (isinstance(scroll, list) and len(scroll) == 2 and all(isinstance(v, (int, float)) for v in scroll)
                and 0 <= scroll[0] < scroll[1] <= 100):
            problems.append(f"{name}: 'scroll' must be [start, end] between 0 and 100")
        elif scroll[0] < last:
            problems.append(f"{name}: its scroll range overlaps the section before it")
        else:
            last = scroll[1]
        for key in ("visual", "motion", "phone"):
            if not str(s.get(key, "")).strip():
                problems.append(f"{name}: '{key}' is empty")
    if sections and last < 100:
        problems.append("the last section must end at 100 (the bottom of the page)")
    system = board.get("system")
    if not isinstance(system, dict):
        problems.append("'system' (the page's decisions: motion, layout, components, interaction, responsive) is missing")
    else:
        for key in ("motion", "layout", "components", "interaction", "responsive"):
            if not system.get(key):
                problems.append(f"system.{key} is empty")
    if board.get("status") not in ("draft", "approved"):
        problems.append("status must be 'draft'")
    if not (ROOT / "docs" / "04-storyboard.md").exists():
        problems.append("docs/04-storyboard.md (the owner's version) is missing")
    if problems:
        block("docs/04-storyboard.json: " + "; ".join(problems[:12]) + ".")


ROLE_CHECKS = {"advisor": check_advisor, "dev": check_developer, "api_dev": check_api_developer, "qa": check_qa,
               "flowchart": check_flowchart, "strategist": check_blueprint, "director": check_director}


# Settings the platform gives the live website itself (Stage 5).
PLATFORM_ENV = {"DATABASE_URL", "AUTH_SECRET", "NEXTAUTH_SECRET", "AUTH_TRUST_HOST", "AUTH_URL", "NEXTAUTH_URL",
                "NODE_ENV", "VERCEL", "VERCEL_URL", "VERCEL_ENV", "NEXT_RUNTIME", "NEXT_DIST_DIR", "PORT",
                # "UI + dedicated API": set by the platform on the service and the website.
                "API_URL", "NEXT_PUBLIC_API_URL", "SERVICE_JWT_SECRET", "ALLOWED_ORIGINS",
                # Security: made once per project by the platform, kept encrypted, never by the owner.
                "DATA_ENCRYPTION_KEY", "DATA_ENCRYPTION_KEYS_OLD", "SITE_PROXY_SECRET", "TRUST_PROXY",
                "STACKEE_PREVIEW"}


def check_deploy() -> None:
    plan_path = ROOT / "docs" / "05-deploy.json"
    if not plan_path.exists():
        block("docs/05-deploy.json does not exist yet. Write it (see 'docs/05-deploy.json' in your instructions).")
    try:
        plan = json.loads(plan_path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        block(f"docs/05-deploy.json is not valid JSON ({exc}).")
    status = plan.get("status")
    if status not in ("preparing", "ready"):
        block("docs/05-deploy.json: status must be 'preparing' or 'ready'.")
    env = plan.get("env", [])
    if not isinstance(env, list) or any(not isinstance(e, dict) or not re.fullmatch(r"[A-Z][A-Z0-9_]*", str(e.get("name", "")))
                                        or e.get("source") not in ("owner", "generated") for e in env):
        block('docs/05-deploy.json "env" must look like [{ "name": "RESEND_API_KEY", "label": "...", "purpose": "...", '
              '"help": "...", "source": "owner" | "generated", "required": false }].')
    listed = {e["name"] for e in env}
    platform = sorted(listed & PLATFORM_ENV)
    if platform:
        block("The platform sets these itself; remove them from docs/05-deploy.json env: " + ", ".join(platform))
    unlabelled = [e["name"] for e in env if e["source"] == "owner" and not (e.get("label") and e.get("purpose"))]
    if unlabelled:
        block("Settings the owner fills in need a plain 'label' and 'purpose' (and 'help'): " + ", ".join(unlabelled))

    used: set[str] = set()
    for folder in ("src", "prisma"):
        for path in (ROOT / "site" / folder).rglob("*.ts*") if (ROOT / "site" / folder).is_dir() else []:
            used |= set(re.findall(r"process\.env\.([A-Z][A-Z0-9_]*)", path.read_text(encoding="utf-8", errors="replace")))
    unknown = sorted(name for name in used - listed - PLATFORM_ENV
                     if not name.startswith(("NEXT_PUBLIC_", "OWNER_")))
    if unknown:
        block("The website reads settings that docs/05-deploy.json doesn't list: " + ", ".join(unknown)
              + ". List each one in env (source owner or generated), or give it a safe default in the code.")

    schema = json.loads((ROOT / "docs" / "02-schema.json").read_text(encoding="utf-8")) if (ROOT / "docs" / "02-schema.json").exists() else {}
    script = ROOT / "site" / "prisma" / "production.ts"
    try:
        dedicated = json.loads((ROOT / "docs" / "04-setup.json").read_text(encoding="utf-8")).get("setup") == "api_service"
    except (OSError, json.JSONDecodeError):
        dedicated = False
    if dedicated:  # the service owns the database: its own production script, checked here
        python_service = (ROOT / "service" / "requirements.txt").exists()
        service_script = ROOT / "service" / ("scripts/production.py" if python_service else "prisma/production.ts")
        if status == "ready" and not service_script.exists():
            block(f"{service_script.relative_to(ROOT).as_posix()} is missing: write it (see 'UI + dedicated API').")
        if service_script.exists() and re.search(r"deleteMany|\.delete\(|DELETE FROM|session\.delete", service_script.read_text(encoding="utf-8")):
            block("The service's production script must never delete rows: the live database belongs to the owner.")
        if (ROOT / "service" / "node_modules").is_dir() or (ROOT / "service" / ".venv").is_dir():
            passed, output = npm("service:typecheck", 240)
            if not passed:
                block("The API service has errors. Fix them (`npm run service:typecheck`):\n" + output)
    elif status == "ready" and schema.get("mode") != "none":
        if not script.exists():
            block("site/prisma/production.ts is missing: write it (see 'site/prisma/production.ts' in your instructions).")
        text = script.read_text(encoding="utf-8")
        if (plan.get("first_account") or {}).get("needed") and not ("OWNER_EMAIL" in text and "OWNER_PASSWORD" in text):
            block("site/prisma/production.ts must create the owner's account from OWNER_EMAIL and OWNER_PASSWORD.")
        if re.search(r"""from\s+["']@/""", text):
            block("site/prisma/production.ts must use relative imports only (it runs outside Next.js).")
        if re.search(r"deleteMany|\.delete\(", text):
            block("site/prisma/production.ts must never delete rows: the live database belongs to the owner.")

    config = ROOT / "site" / "next.config.ts"
    if config.exists() and "NEXT_DIST_DIR" not in config.read_text(encoding="utf-8"):
        block('site/next.config.ts must keep `distDir: process.env.NEXT_DIST_DIR || ".next"`. Put it back.')
    if (ROOT / "site" / "node_modules").is_dir():
        passed, output = npm("site:typecheck", 240)
        if not passed:
            block("The website's code has type errors. Fix them, then run `npm run site:typecheck` again:\n" + output)
    if status == "ready":
        if not (ROOT / "docs" / "05-deploy.md").exists():
            block("Status is 'ready' but docs/05-deploy.md (the owner's go-live guide) is missing.")
        passed, output = npm("site:build", 540)
        if not passed:
            block("Status is 'ready' but the production build fails. Fix it (`npm run site:build`):\n" + output)


CHECKS = {
    "01-scope": check_scope,
    "02-database": check_database,
    "03-design": check_design,
    "04-build": check_build,
    "05-deploy": check_deploy,
}


# ---------- Bots the owner made that may change code (any language) ----------
# The code files a bot changed in this run (newer than GAGESITE_RUN_START) are read for the common mistakes
# the secure-coding skill rules out. A line marked `security-ok: <why>` (on it or just above) is a decision.
CODE_EXTENSIONS = {".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".py", ".go", ".java", ".kt", ".rb", ".php", ".cs", ".rs"}
SKIP_DIRS = {"node_modules", ".git", ".next", "dist", "build", "out", ".venv", "venv", "__pycache__", "coverage",
             ".turbo", "vendor", "target", ".pytest_cache", ".mypy_cache", "migrations"}
# Tests, fixtures and demo seed data may hold made-up passwords (real-looking keys are still caught there).
TEST_FILE = re.compile(r"(^|[\\/])(tests?|__tests__|spec|fixtures?|seeds?)[\\/]|\.(test|spec)\.\w+$|(^|[\\/])test_\w+\.py$"
                       r"|(^|[\\/])seed\w*\.\w+$")
_PLACEHOLDER = re.compile(r"example|changeme|change-me|your[-_]|xxx|\*\*\*|<|dummy|placeholder|test|sample|fake", re.I)
LINE_RULES: list[tuple[re.Pattern, str, bool]] = [  # (pattern, what to do, also in test files)
    (re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----|\b(?:sk-(?:live|proj)?[-_A-Za-z0-9]{20,}"
                r"|ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,})"),
     "a real-looking key or token is written in the code: move it to an environment variable", True),
    (re.compile(r"\$(?:queryRawUnsafe|executeRawUnsafe)\s*\(|\b(?:query|execute|raw|exec)\w*\(\s*`[^`]*\b(?:SELECT|INSERT|"
                r"UPDATE|DELETE)\b[^`]*\$\{|\.execute\(\s*f[\"']|\.execute\(\s*[\"'][^\"']*\b(?:SELECT|INSERT|UPDATE|DELETE)\b"
                r"[^\"']*[\"']\s*(?:%|\+|\.format)", re.I),
     "SQL built from text: use query parameters or the ORM", False),
    (re.compile(r"(?<![\w.])eval\s*\(|new\s+Function\s*\(|(?<![\w.])exec\s*\(\s*(?![\"'])\w|shell\s*=\s*True|"
                r"child_process[^\n]*\bexec(?:Sync)?\s*\(\s*`[^`]*\$\{|\bexec(?:Sync)?\s*\(\s*`[^`]*\$\{"),
     "code or a shell command run from text: call the function or program directly with fixed arguments", False),
    (re.compile(r"(?=.*passw)(?:.*\b(?:md5|sha1)\b|.*createHash\(\s*[\"'](?:md5|sha1)[\"'])", re.I),
     "passwords hashed with a fast hash: use bcrypt (cost 12+) or argon2id", False),
    (re.compile(r"(?:bcrypt\.hash(?:Sync)?\([^,]+,\s*|genSalt(?:Sync)?\(\s*|gensalt\(\s*(?:rounds\s*=\s*)?)(?:[0-9]|1[01])\b"),
     "bcrypt cost below 12: use 12", False),
    (re.compile(r"algorithms?\s*[=:]\s*\[?\s*[\"']none[\"']|verify_signature[\"']?\s*:\s*False|ignoreExpiration\s*:\s*true|"
                r"\bjwt\.decode\([^)]*verify\s*=\s*False", re.I),
     "a token is accepted without checking its signature or expiry: verify it, with the algorithm pinned", False),
    (re.compile(r"rejectUnauthorized\s*:\s*false|NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*[\"']?0|\bverify\s*=\s*False\b|"
                r"InsecureSkipVerify\s*:\s*true|CERT_NONE"),
     "certificate checks switched off: keep HTTPS verification on", False),
    (re.compile(r"(?:localStorage|sessionStorage)\.setItem\([^)]*(?:token|jwt|session|auth)", re.I),
     "a sign-in token kept in localStorage/sessionStorage: use httpOnly cookies", False),
    (re.compile(r"(?=.*\b(?:token|secret|password|otp|nonce|reset|code)\w*\s*[=:])(?=.*Math\.random\(\))", re.I),
     "a secret made with Math.random: use crypto.randomBytes / crypto.randomUUID", False),
    (re.compile(r"\b(?:res|reply|ctx|c)\.(?:json|send|body)\([^\n]*\b(?:err|error|e|exc)\.stack|[\"']?(?:stack|trace|traceback)"
                r"[\"']?\s*:\s*(?:err|error|e|exc)\.stack|traceback\.format_exc\(\)[^\n]*(?:return|Response|JSONResponse|jsonify)|"
                r"(?:return|Response|JSONResponse|jsonify)[^\n]*traceback\.format_exc\(\)"),
     "a stack trace sent to the user: log it on the server and send the standard error shape", False),
    (re.compile(r"\byaml\.load\((?![^)]*Loader\s*=\s*yaml\.(?:Safe|CSafe)Loader)|\bpickle\.loads?\("),
     "untrusted data loaded unsafely: use yaml.safe_load / JSON", False),
]
SECRET_ASSIGN = re.compile(r"\w*(?:api[_-]?key|secret|passw(?:or)?d|token|private[_-]?key)[\"']?\s*[:=]\s*"
                           r"[\"']([^\"'\s]{12,})[\"']", re.I)
EMPTY_CATCH = re.compile(r"catch\s*(?:\([^)]*\))?\s*\{\s*\}|except[^:\n]*:\s*\n\s*pass\b")
CORS_ANY = re.compile(r"origin\s*:\s*(?:[\"']\*[\"']|true)\b|allow_origins\s*=\s*\[\s*[\"']\*[\"']|"
                      r"Access-Control-Allow-Origin[\"']?\s*,\s*[\"']\*")
CORS_CREDENTIALS = re.compile(r"credentials\s*:\s*true|allow_credentials\s*=\s*True|Access-Control-Allow-Credentials")


def _changed_code(start: float) -> list[Path]:
    """Code files under repo/, the bots' own copies (repo-work/), site/ and service/ changed since `start`
    (at most 400)."""
    found: list[Path] = []
    for top in ("repo", "repo-work", "site", "service"):
        base = ROOT / top
        if not base.is_dir():
            continue
        for folder, dirs, files in os.walk(base):
            dirs[:] = [d for d in dirs if d not in SKIP_DIRS and not d.startswith(".")]
            for name in files:
                path = Path(folder) / name
                if path.suffix in CODE_EXTENSIONS:
                    try:
                        if path.stat().st_mtime >= start - 1:
                            found.append(path)
                    except OSError:
                        continue
                if len(found) >= 400:
                    return found
    return found


def _decided(lines: list[str], index: int) -> bool:
    return any("security-ok:" in lines[i] for i in (index, index - 1) if 0 <= i < len(lines))


def code_bot_problems(start: float) -> list[str]:
    problems: list[str] = []
    for path in _changed_code(start):
        code = _read(path)
        lines = code.splitlines()
        in_test = bool(TEST_FILE.search(_rel(path)))
        for number, line in enumerate(lines):
            if len(line) > 2000 or _decided(lines, number):
                continue
            for pattern, fix, tests_too in LINE_RULES:
                if (tests_too or not in_test) and pattern.search(line):
                    problems.append(f"{_rel(path)}:{number + 1}: {fix}")
            secret = SECRET_ASSIGN.search(line)
            if secret and not in_test and not _PLACEHOLDER.search(secret.group(1)) and "env" not in line.lower():
                problems.append(f"{_rel(path)}:{number + 1}: a secret is written in the code: read it from an "
                                "environment variable")
        if not in_test:
            for match in EMPTY_CATCH.finditer(code):
                number = code.count("\n", 0, match.start())
                if not _decided(lines, number):
                    problems.append(f"{_rel(path)}:{number + 1}: an error is caught and ignored: handle it, or let it "
                                    "reach the error handler")
            if CORS_ANY.search(code) and CORS_CREDENTIALS.search(code):
                problems.append(f"{_rel(path)}: any site may call this with the user's cookies: list the allowed "
                                "sites instead of *")
    return list(dict.fromkeys(problems))


def check_code_bot() -> None:
    try:
        start = float(os.environ.get("GAGESITE_RUN_START") or 0)
    except ValueError:
        start = 0
    if not start:
        return
    problems = code_bot_problems(start)
    if problems:
        block("The code you changed has security or error-handling mistakes (see your secure-coding skill). Fix "
              "each one. If a line is intended (a public route, test data), add a comment on it or just above it "
              "starting `security-ok:` with the reason, and say so in your report:\n- "
              + "\n- ".join(problems[:15]) + (f"\n- ...and {len(problems) - 15} more" if len(problems) > 15 else ""))


def main() -> None:
    try:
        payload = json.load(sys.stdin)
    except json.JSONDecodeError:
        payload = {}
    if os.environ.get("GAGESITE_READ_ONLY") == "1":
        sys.exit(0)  # the owner set the chat to read only: no files were meant to change, so nothing to check
    # Claude may be continuing because of this hook already. Give it a few rounds to fix
    # everything (fixing one problem often reveals the next), but never loop forever.
    rounds_file = ROOT / ".claude" / "hooks" / ".stop-rounds"
    # Building fixes type and build errors one batch at a time, so it gets more rounds.
    limit = 6 if os.environ.get("PIPELINE_STAGE") in ("04-build", "05-deploy") else MAX_ROUNDS
    rounds = 0
    if payload.get("stop_hook_active"):
        try:
            rounds = int(rounds_file.read_text())
        except (OSError, ValueError):
            rounds = limit
    if rounds >= limit:
        sys.exit(0)
    rounds_file.write_text(str(rounds + 1))

    role = os.environ.get("GAGESITE_ROLE", "")
    check = ROLE_CHECKS.get(role) if role else CHECKS.get(os.environ.get("PIPELINE_STAGE", ""))
    if check:
        check()
    elif os.environ.get("GAGESITE_CODE_BOT") == "1":
        check_code_bot()
    sys.exit(0)


if __name__ == "__main__":
    main()
