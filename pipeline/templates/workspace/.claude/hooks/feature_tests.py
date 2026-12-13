"""Feature tests: does each feature of the plan do what its "done when" lines say?

The Build team writes one small Python file per feature in tests/features/ (outside site/, so it is never
deployed). Each one drives the website in a real browser the way a person would and checks the result:

    \"\"\"F2 Split a bill evenly.\"\"\"
    FEATURE = "F2"                     # the feature's id in docs/01-scope.json
    PROVES = ["4 friends, 40,000 won: each owes 10,000 won"]   # the done_when lines this test proves
    ACCOUNT = "owner"                  # a test account's role or email (docs/04-build.json); None: logged out

    def run(t):
        t.go("/bills/new")
        t.page.get_by_label("Total").fill("40000")
        ...
        t.page.get_by_role("button", name="Save").click()
        t.see("10,000")                                   # the text shows on the page
        t.check(t.page.get_by_text("Paid").count() == 0, "Nobody is marked paid yet")

A feature a browser can't prove here (it sends a real email, needs the owner's own AI key) may set
SKIP = "<why, in one plain sentence>" instead of run(); the report shows it to the owner as not tested.

The self-test runs every feature test in its FINAL test (on the production build) and fails when one fails
or when a "must" feature has no test. `npm run site:features` (optionally with ids: `-- F2 F5`) runs just
these tests on the preview, for working on them. Results: docs/04-features.json.
"""

import importlib.util
import json
import re
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
TESTS = ROOT / "tests" / "features"
DOCS = ROOT / "docs"
REPORT = DOCS / "04-features.json"
SHOTS = DOCS / "04-screens"
STEP_TIMEOUT = 20_000  # ms for one click or wait
TEST_TIMEOUT = 180  # seconds for one feature test


class Failed(AssertionError):
    pass


class T:
    """What a feature test gets: the page, and small helpers that read as plain checks."""

    def __init__(self, page, base: str, accounts: list[dict], login_path: str) -> None:
        self.page = page
        self.base = base
        self.accounts = accounts
        self.login_path = login_path
        self.checked: list[str] = []

    def url(self, path: str) -> str:
        return self.base + (path if path.startswith("/") else "/" + path)

    def go(self, path: str) -> None:
        self.page.goto(self.url(path), wait_until="load", timeout=150_000)
        try:
            self.page.wait_for_load_state("networkidle", timeout=10_000)
        except Exception:
            pass

    def account(self, who: str) -> dict:
        found = next((a for a in self.accounts if who in (a.get("email"), a.get("role"))), None)
        if not found:
            raise Failed(f'No test account "{who}" in docs/04-build.json (use a role or email listed there).')
        return found

    def login(self, who: str) -> None:
        """Log in with a test account (its role or email), through the login page like a person."""
        account = self.account(who)
        self.go(self.login_path)
        self.page.locator('input[type="email"], input[name="email"]').first.fill(account["email"])
        self.page.locator('input[type="password"]').first.fill(account["password"])
        self.page.locator('input[type="password"]').first.press("Enter")
        try:
            self.page.wait_for_url(lambda u: self.login_path not in u, timeout=60_000)
        except Exception:
            raise Failed(f"Logging in as {who} did not work: the login page stayed open.")

    def see(self, text: str, what: str = "") -> None:
        """The text shows on the page (waits for it a little)."""
        try:
            self.page.get_by_text(text, exact=False).first.wait_for(state="visible", timeout=STEP_TIMEOUT)
        except Exception:
            raise Failed(what or f'Expected to see "{text}" on {self.page.url.replace(self.base, "") or "/"}, '
                                 "but it isn't there.")
        self.checked.append(what or f'Shows "{text}"')

    def not_see(self, text: str, what: str = "") -> None:
        self.page.wait_for_timeout(500)
        if self.page.get_by_text(text, exact=False).count():
            raise Failed(what or f'"{text}" should not show on {self.page.url.replace(self.base, "") or "/"}, but it does.')
        self.checked.append(what or f'Doesn\'t show "{text}"')

    def check(self, condition, what: str) -> None:
        """A plain check: `what` says, in the owner's words, what should be true."""
        if not condition:
            raise Failed(f"Not true: {what}")
        self.checked.append(what)


def must_features() -> list[dict]:
    """The plan's "must" features (each needs a feature test). A landing page has none to test."""
    try:
        setup = json.loads((DOCS / "04-setup.json").read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        setup = {}
    if setup.get("setup") == "landing":
        return []
    try:
        plan = json.loads((DOCS / "01-scope.json").read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return []
    return [f for f in plan.get("features") or [] if isinstance(f, dict) and f.get("id")
            and (f.get("priority") or "must") == "must"]


def load(path: Path):
    safe = re.sub(r"\W", "_", path.stem)
    spec = importlib.util.spec_from_file_location("feature_" + safe, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def run_all(browser, base: str, accounts: list[dict], login_path: str, only: set[str] | None = None,
            coverage: bool = True) -> dict:
    """Run the feature tests; returns {results, missing, problems} and writes docs/04-features.json.
    `problems` are in the self-test's shape ({page, as, problem})."""
    results, problems = [], []
    files = sorted(TESTS.glob("*.py")) if TESTS.exists() else []
    SHOTS.mkdir(parents=True, exist_ok=True)
    covered: set[str] = set()
    for path in files:
        if path.name.startswith("_"):
            continue
        name = path.stem
        try:
            module = load(path)
        except Exception as exc:
            results.append({"file": path.name, "feature": "", "status": "failed",
                            "problem": f"The test file doesn't load: {str(exc).splitlines()[0][:300]}"})
            continue
        feature = str(getattr(module, "FEATURE", "") or "").strip()
        proves = [str(p) for p in getattr(module, "PROVES", []) or []]
        covered.add(feature)
        if only and feature not in only and name not in only:
            continue
        entry = {"file": path.name, "feature": feature, "proves": proves}
        skip = str(getattr(module, "SKIP", "") or "").strip()
        if skip:
            results.append({**entry, "status": "skipped", "problem": skip})
            continue
        if not callable(getattr(module, "run", None)):
            results.append({**entry, "status": "failed", "problem": "The test file has no run(t) function."})
            continue
        context = browser.new_context(viewport={"width": 1280, "height": 900}, reduced_motion="reduce")
        context.set_default_timeout(STEP_TIMEOUT)
        page = context.new_page()
        seen_errors: list[str] = []
        page.on("pageerror", lambda exc: seen_errors.append(f"Browser error: {exc}"))
        t = T(page, base, accounts, login_path)
        begun = time.time()
        try:
            who = getattr(module, "ACCOUNT", None)
            if who:
                t.login(str(who))
            module.run(t)
            if time.time() - begun > TEST_TIMEOUT:
                raise Failed(f"The test took over {TEST_TIMEOUT} seconds.")
            results.append({**entry, "status": "passed", "checked": t.checked[:20],
                            "seconds": round(time.time() - begun, 1)})
        except Exception as exc:
            text = str(exc).strip().splitlines()[0][:600] if str(exc).strip() else type(exc).__name__
            if not isinstance(exc, Failed):
                text = f"{type(exc).__name__}: {text}"
            shot = f"feature-{re.sub(r'[^A-Za-z0-9_-]', '-', name)}.jpg"
            try:
                page.screenshot(path=str(SHOTS / shot), type="jpeg", quality=75)
            except Exception:
                shot = ""
            at = page.url.replace(base, "") or "/"
            detail = text + (f"\nOn {at}." if at else "") + ("\n" + "\n".join(seen_errors[:4]) if seen_errors else "")
            results.append({**entry, "status": "failed", "problem": detail, "shot": shot,
                            "checked": t.checked[:20]})
        finally:
            context.close()
    missing = []
    if coverage and not only:
        missing = [{"feature": f["id"], "name": f.get("name", ""), "done_when": f.get("done_when") or []}
                   for f in must_features() if f["id"] not in covered]
    for r in results:
        if r["status"] == "failed":
            problems.append({"page": f"Feature {r['feature'] or r['file']}", "as": "feature test",
                             "problem": f"{r['file']}: {r['problem']}"
                                        + (f" Screenshot: docs/04-screens/{r['shot']}." if r.get("shot") else "")})
    for m in missing:
        problems.append({"page": f"Feature {m['feature']}", "as": "feature test",
                         "problem": f'The must-have feature {m["feature"]} "{m["name"]}" has no feature test. Write '
                                    f"tests/features/{m['feature']}.py that proves its done-when lines."})
    report = {"checked_at": time.time(), "passed": sum(r["status"] == "passed" for r in results),
              "failed": sum(r["status"] == "failed" for r in results),
              "skipped": sum(r["status"] == "skipped" for r in results),
              "missing": missing, "results": results, "partial": bool(only)}
    REPORT.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
    return {"results": results, "missing": missing, "problems": problems}


def summary(found: dict) -> str:
    r = found["results"]
    line = (f"Feature tests: {sum(x['status'] == 'passed' for x in r)} passed, "
            f"{sum(x['status'] == 'failed' for x in r)} failed, {sum(x['status'] == 'skipped' for x in r)} not testable here")
    if found["missing"]:
        line += f", {len(found['missing'])} must-have feature(s) with no test"
    return line + "."
