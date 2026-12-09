"""Screenshots of public websites, so UI Design can study real, well-made sites before it draws.

Run by UI Design: npm run design-inspiration -- https://example.com [https://another.site/page ...]
For each address it saves a desktop screenshot (the top of the page and further down) and a phone
screenshot in docs/03-research/inspiration/, and lists them in docs/03-research/inspiration.json.
Public https sites only: addresses on this computer or a private network are refused.
The pictures are for looking at only: never copied into the design or shipped with the website.
"""

import ipaddress
import json
import re
import socket
import sys
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "docs" / "03-research" / "inspiration"
LIST = ROOT / "docs" / "03-research" / "inspiration.json"
MAX_SITES = 8  # per run
MAX_HEIGHT = 5000
MAX_SAVED = 24  # sites kept for one project

# Close the usual cookie and newsletter pop-ups so they don't cover the design.
DISMISS_JS = r"""() => {
  const words = /^(accept|accept all|agree|i agree|got it|ok|okay|allow all|close|no thanks|reject all|decline|동의|확인|닫기|모두 허용)$/i;
  for (const el of document.querySelectorAll('button, [role=button], a')) {
    const t = (el.innerText || el.getAttribute('aria-label') || '').trim();
    if (t.length < 20 && words.test(t)) { try { el.click(); } catch (e) {} }
  }
}"""
SCROLL_JS = """async () => {
  const step = Math.max(400, innerHeight * 0.8);
  for (let y = 0; y < Math.min(document.documentElement.scrollHeight, 6000); y += step) {
    window.scrollTo(0, y); await new Promise(r => setTimeout(r, 150));
  }
  window.scrollTo(0, 0); await new Promise(r => setTimeout(r, 500));
}"""


def public_address(url: str) -> str | None:
    """Why this address can't be opened (None: it can): only public http(s) sites."""
    parts = urlparse(url)
    if parts.scheme not in ("http", "https") or not parts.hostname:
        return "only http(s) addresses"
    if parts.username or parts.password:
        return "no addresses with a user name or password"
    try:
        found = {info[4][0] for info in socket.getaddrinfo(parts.hostname, parts.port or 443)}
    except OSError:
        return "the address doesn't resolve"
    for ip in found:
        address = ipaddress.ip_address(ip.split("%")[0])
        if not address.is_global:
            return "it points to this computer or a private network"
    return None


def slug_for(url: str) -> str:
    parts = urlparse(url)
    text = f"{parts.hostname or ''}{parts.path if parts.path not in ('', '/') else ''}"
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")[:60] or "site"


def main() -> None:
    urls = [a.strip() for a in sys.argv[1:] if a.strip()]
    if not urls:
        print("Usage: npm run design-inspiration -- https://example.com [https://another.site ...]")
        sys.exit(1)
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        print("Screenshots are not available here (no browser).")
        sys.exit(3)
    OUT.mkdir(parents=True, exist_ok=True)
    try:
        saved = json.loads(LIST.read_text(encoding="utf-8"))
        saved = saved if isinstance(saved, list) else []
    except (OSError, ValueError):
        saved = []
    with sync_playwright() as p:
        browser = None
        for channel in ("chrome", "msedge", None):
            try:
                browser = p.chromium.launch(channel=channel, headless=True) if channel else p.chromium.launch(headless=True)
                break
            except Exception:
                continue
        if browser is None:
            print("Screenshots are not available here (no browser).")
            sys.exit(3)
        for url in urls[:MAX_SITES]:
            if len(saved) >= MAX_SAVED:
                print(f"- {url}: skipped ({MAX_SAVED} sites already saved for this project)")
                break
            problem = public_address(url)
            if problem:
                print(f"- {url}: refused ({problem})")
                continue
            slug = slug_for(url)
            files: list[str] = []
            for device, width, height in (("desktop", 1440, 900), ("phone", 390, 844)):
                page = browser.new_page(viewport={"width": width, "height": height}, java_script_enabled=True)
                # Every request the page makes is held to the same rule (no reaching into a private network).
                page.route("**/*", lambda route: route.abort() if public_address(route.request.url) and
                           not route.request.url.startswith(("data:", "blob:")) else route.continue_())
                try:
                    page.goto(url, wait_until="domcontentloaded", timeout=45_000)
                    page.wait_for_timeout(2500)
                    page.evaluate(DISMISS_JS)
                    page.evaluate(SCROLL_JS)
                    page.wait_for_timeout(800)
                    full = min(page.evaluate("document.documentElement.scrollHeight"), MAX_HEIGHT)
                    shot = OUT / f"{slug}-{device}.jpg"
                    page.screenshot(path=str(shot), type="jpeg", quality=70, full_page=True,
                                    clip={"x": 0, "y": 0, "width": width, "height": max(full, height)})
                    files.append(f"docs/03-research/inspiration/{shot.name}")
                except Exception as exc:
                    print(f"- {url} ({device}): couldn't open it ({str(exc).splitlines()[0][:120]})")
                finally:
                    page.close()
            if files:
                saved = [s for s in saved if s.get("url") != url] + [
                    {"url": url, "files": files, "shot_at": datetime.now(timezone.utc).strftime("%Y-%m-%d")}]
                print(f"- {url}: " + " and ".join(files))
        browser.close()
    LIST.write_text(json.dumps(saved, indent=2, ensure_ascii=False), encoding="utf-8")
    print("Now LOOK at every screenshot with Read. Note what makes each one work, in principles you can "
          "reuse; never copy a site's layout, text, photos, logo or look.")


if __name__ == "__main__":
    main()
