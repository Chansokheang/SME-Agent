"""Before-and-after pictures of a change to the website (Stage 4), taken by Stackee itself.

    python proof_shot.py before <id>   # before the Build team starts: the website as it is
    python proof_shot.py after <id>    # once it is done: the same views, the same steps

docs/proof/<id>/plan.json (written by Stackee) lists the views that show the change:
    {"change": "<what the owner asked for>",
     "views": [{"name": "booking-phone", "path": "/book", "as": "Patient" | "", "device": "phone" | "desktop",
                "look_at": "<what to compare>", "steps": [{"click": "Book now"}, {"fill": "Phone", "value": "010"},
                                                          {"press": "Enter"}, {"wait": 800}, {"scroll_to": "Prices"}]}]}

`before` writes docs/proof/<id>/proof.json with each view and its picture (before/<name>.jpg); `after`
replays exactly the same views and steps into after/<name>.jpg, plus any view added to proof.json since
(a new page has no "before"). Both record a fingerprint of the website's code, so the card can tell when
nothing changed in between. The website runs as site_check runs it: the owner's preview when it is up,
otherwise a private `next dev`. Nothing here changes the code or the self-test's report.
Exit code 0: pictures taken (a view that failed says why in proof.json); 1: it could not run; 3: no browser.
"""

import hashlib
import json
import re
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import site_check  # noqa: E402  (its server and browser, shared with the self-test)

ROOT = site_check.ROOT
SITE = site_check.SITE
PROOF = ROOT / "docs" / "proof"
MAX_VIEWS = 6
DEVICES = {
    "desktop": {"viewport": {"width": 1440, "height": 900}},
    "phone": {"viewport": {"width": 390, "height": 844}, "is_mobile": True, "has_touch": True, "device_scale_factor": 2},
}
MAX_HEIGHT = {"desktop": 2400, "phone": 2600}  # a long page: its first few screens are what the owner compares
# Packages, build output, and what running the website writes by itself (its data, Next's generated files).
CODE_SKIP = re.compile(r"(^|/)(node_modules|\.next[^/]*|\.turbo|\.git|coverage)(/|$)"
                       r"|(^|/)next-env\.d\.ts$|\.tsbuildinfo$|\.(db|sqlite3?)(-journal|-wal|-shm)?$|\.log$")
SAFE_NAME = re.compile(r"[^a-z0-9-]+")


PIN_JS = """([top, height]) => {
  for (const el of document.querySelectorAll('body *')) {
    const position = getComputedStyle(el).position;
    if (position === 'sticky') {  // back in its own place on the page (a header: the page's top)
      el.style.setProperty('position', 'static', 'important');
      continue;
    }
    if (position !== 'fixed') continue;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    const y = r.top < innerHeight / 2 ? top + r.top : top + height - (innerHeight - r.top);
    el.style.setProperty('position', 'absolute', 'important');
    el.style.setProperty('top', y + 'px', 'important');
    el.style.setProperty('bottom', 'auto', 'important');
  }
}"""


class Failed(Exception):
    pass


def _fail(message: str) -> None:
    # site_check's own fail() would write the self-test's report: here it only stops the pictures.
    raise Failed(message)


site_check.fail = _fail
site_check.OWN_LOG = ROOT / ".claude" / "proof-server.log"
site_check.SERVICE_OWN_LOG = ROOT / ".claude" / "proof-service.log"
OWN_DIST = ".next-proof"  # never the self-test's build folder: both may run at once


def code_fingerprint() -> str:
    """A fingerprint of the website's code (not its packages or build output)."""
    digest = hashlib.sha256()
    if not SITE.is_dir():
        return ""
    for path in sorted(SITE.rglob("*")):
        rel = path.relative_to(SITE).as_posix()
        if not path.is_file() or CODE_SKIP.search(rel) or rel.endswith(".env") or "/.env" in rel or rel.startswith(".env"):
            continue
        digest.update(rel.encode("utf-8"))
        try:
            digest.update(hashlib.sha256(path.read_bytes()).digest())
        except OSError:
            continue
    return digest.hexdigest()[:16]


def clean_views(raw: list) -> list[dict]:
    views, names = [], set()
    for item in raw if isinstance(raw, list) else []:
        if not isinstance(item, dict):
            continue
        path = str(item.get("path") or "").strip()
        if not path.startswith("/") or path.startswith("//") or "[" in path:
            continue
        device = item.get("device") if item.get("device") in DEVICES else "desktop"
        name = SAFE_NAME.sub("-", str(item.get("name") or f"{path.strip('/') or 'home'}-{device}").lower()).strip("-")[:48] or "view"
        while name in names:
            name += "-2"
        names.add(name)
        steps = [s for s in item.get("steps") or [] if isinstance(s, dict)][:8]
        views.append({"name": name, "path": path, "as": str(item.get("as") or "").strip(), "device": device,
                      "look_at": str(item.get("look_at") or "").strip()[:300], "steps": steps,
                      **({"new": True} if item.get("new") else {}),
                      **({"before": item["before"]} if isinstance(item.get("before"), dict) else {})})
    return views[:MAX_VIEWS]


def login_page(view_path: str, pages: list[dict]) -> str:
    """The sign-in page for a view: the one sharing most of its address (/staff/login for /staff/...)."""
    logins = [str(p.get("path")) for p in pages if re.search(r"log-?in|sign-?in", str(p.get("path", "")))]
    if not logins:
        return "/login"

    def shared(candidate: str) -> int:
        head = candidate.rsplit("/", 1)[0]
        return len(head) if head and view_path.startswith(head + "/") else 0

    return max(logins, key=lambda c: (shared(c), -len(c)))


def sign_in(page, base: str, account: dict, login_path: str) -> str | None:
    """Signs in with a test account; returns a problem, or None."""
    try:
        page.goto(base + login_path, wait_until="load", timeout=120_000)
        page.locator('input[type="email"], input[name="email"]').first.fill(account["email"], timeout=10_000)
        page.locator('input[type="password"]').first.fill(account["password"], timeout=10_000)
        page.locator('input[type="password"]').first.press("Enter")
        page.wait_for_url(lambda url: not site_check.same_path(url, login_path), timeout=60_000)
        return None
    except Exception:
        return f"Signing in as {account.get('role') or 'the test account'} didn't work."


def find(page, text: str):
    """What a step points at, by the words a visitor sees: a button or link first, then any text."""
    for locator in (page.get_by_role("button", name=text), page.get_by_role("link", name=text),
                    page.get_by_label(text), page.get_by_text(text)):
        try:
            if locator.count():
                return locator.first
        except Exception:
            continue
    return None


def run_steps(page, steps: list[dict]) -> tuple[str | None, float | None]:
    """Does the view's steps. Returns a problem (or None) and where on the page the picture should start:
    the last "scroll_to" target, so a change far down a long page is in the picture."""
    focus: float | None = None
    for n, step in enumerate(steps, 1):
        try:
            if "wait" in step:
                page.wait_for_timeout(min(int(step["wait"]), 5000))
                continue
            if "press" in step:
                page.keyboard.press(str(step["press"]))
            elif "click" in step or "scroll_to" in step:
                target = find(page, str(step.get("click") or step.get("scroll_to")))
                if target is None:
                    return f"Step {n}: couldn't find \"{step.get('click') or step.get('scroll_to')}\" on the page.", focus
                if "click" in step:
                    target.click(timeout=10_000)
                    focus = None  # the page may have changed: start from its top
                else:
                    target.scroll_into_view_if_needed(timeout=10_000)
                    focus = target.evaluate("e => e.getBoundingClientRect().top + window.scrollY")
            elif "fill" in step:
                target = find(page, str(step["fill"]))
                if target is None:
                    return f"Step {n}: couldn't find the field \"{step['fill']}\".", focus
                target.fill(str(step.get("value", "")), timeout=10_000)
            else:
                continue
            try:
                page.wait_for_load_state("networkidle", timeout=8_000)
            except Exception:
                pass
            page.wait_for_timeout(500)
        except Exception as exc:
            return f"Step {n} didn't work: {str(exc).splitlines()[0][:200]}", focus
    return None, focus


def shoot(browser, base: str, view: dict, accounts: list[dict], pages: list[dict], out: Path) -> dict:
    """One view: signed in when it says so, its steps, then its picture. Returns what happened."""
    device = view["device"]
    context = browser.new_context(**DEVICES[device])
    page = context.new_page()
    result: dict = {"file": None, "status": None, "problem": None}
    try:
        if view["as"]:
            account = next((a for a in accounts if str(a.get("role", "")).lower() == view["as"].lower()), None)
            if not account:
                result["problem"] = f"There's no test account for \"{view['as']}\"."
                return result
            problem = sign_in(page, base, account, login_page(view["path"], pages))
            if problem:
                result["problem"] = problem
                return result
        try:
            response = page.goto(base + view["path"], wait_until="load", timeout=150_000)
        except Exception as exc:
            result["problem"] = f"The page didn't load: {str(exc).splitlines()[0][:200]}"
            return result
        result["status"] = response.status if response is not None else None
        try:
            page.wait_for_load_state("networkidle", timeout=15_000)
        except Exception:
            pass
        page.wait_for_timeout(700)
        if result["status"] == 404:
            result["problem"] = "This page isn't there."
        elif not site_check.same_path(page.url, view["path"]):
            result["problem"] = "The page sent the visitor elsewhere (" + page.url.replace(base, "") + ")."
        step_problem, focus = run_steps(page, view["steps"]) if not result["problem"] else (None, None)
        result["problem"] = result["problem"] or step_problem
        total = page.evaluate("document.documentElement.scrollHeight")
        screen = DEVICES[device]["viewport"]["height"]
        # From the top of the page, or a little above what the steps scrolled to.
        top = max(0, min(int(focus) - 160, total - screen)) if focus is not None else 0
        height = max(min(total - top, MAX_HEIGHT[device]), screen)
        # A fixed bar (a header, a booking bar) is drawn where the window is, not where the picture is:
        # pin it to the picture's top or bottom, where a visitor sees it; a sticky one goes back to its own place.
        page.evaluate(f"window.scrollTo({{top: {top}, behavior: 'instant'}})")
        page.wait_for_timeout(400)
        page.evaluate(PIN_JS, [top, height])
        width = DEVICES[device]["viewport"]["width"]
        out.parent.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=str(out), type="jpeg", quality=72, full_page=True,
                        clip={"x": 0, "y": top, "width": width, "height": height})
        result["file"] = out.relative_to(PROOF.parent.parent).as_posix()
        result["hash"] = hashlib.sha256(out.read_bytes()).hexdigest()[:16]
        return result
    finally:
        context.close()


def main() -> None:
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")
        except (AttributeError, ValueError):
            pass
    if len(sys.argv) != 3 or sys.argv[1] not in ("before", "after") or not re.fullmatch(r"[a-z0-9-]{4,40}", sys.argv[2]):
        print("Usage: proof_shot.py before|after <id>")
        sys.exit(1)
    side, proof_id = sys.argv[1], sys.argv[2]
    folder = PROOF / proof_id
    record_path = folder / "proof.json"
    if side == "before":
        try:
            plan = json.loads((folder / "plan.json").read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            print(f"docs/proof/{proof_id}/plan.json is missing or not valid JSON.")
            sys.exit(1)
        record = {"id": proof_id, "change": str(plan.get("change") or "")[:600], "views": clean_views(plan.get("views"))}
    else:
        try:
            record = json.loads(record_path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            print(f"docs/proof/{proof_id}/proof.json is missing: take the before pictures first.")
            sys.exit(1)
        record["views"] = clean_views(record.get("views"))
    if not record["views"]:
        print("No views to photograph.")
        sys.exit(1)
    try:
        build = json.loads((ROOT / "docs" / "04-build.json").read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        build = {}
    pages = [p for p in build.get("pages", []) if isinstance(p, dict)]
    accounts = [a for a in build.get("test_accounts", []) if isinstance(a, dict) and a.get("email") and a.get("password")]
    if not (SITE / "node_modules").is_dir():
        print("The website's packages aren't installed, so it can't run here.")
        sys.exit(1)
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        print("Pictures can't be taken here (no browser).")
        sys.exit(3)

    record[f"{side}_code"] = code_fingerprint()
    record[f"{side}_at"] = time.time()
    try:
        server = site_check.Server()
        server.dist = OWN_DIST
        with server, sync_playwright() as playwright:
            browser = site_check.launch(playwright)
            if browser is None:
                print("Pictures can't be taken here (no browser).")
                sys.exit(3)
            try:
                for view in record["views"]:
                    if side == "before" and view.get("new"):
                        continue
                    view[side] = shoot(browser, server.url, view, accounts, pages, folder / side / f"{view['name']}.jpg")
                    print(f"{side} {view['name']}: " + (view[side]["problem"] or "ok"), flush=True)
            finally:
                browser.close()
    except Failed as exc:
        print(f"The website didn't start, so no pictures were taken: {exc}")
        sys.exit(1)
    folder.mkdir(parents=True, exist_ok=True)
    record_path.write_text(json.dumps(record, ensure_ascii=False, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
