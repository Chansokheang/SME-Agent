"""Image generation for bots the owner made: the "Generate images" switch in a bot's settings.

A bot with the switch on gets one more tool, `generate_images` (prompt, size, count, quality), from a
small MCP server Stackee starts for its run (`backend/image_mcp.py`, this module's `serve`). The
server calls OpenAI's Images API with one of the owner's OpenAI accounts and saves the PNGs in the
bot's folder, `docs/bots/<bot>/images/`, with `images.json` listing each one and the prompt it came
from. The bot's work view shows them, with download.

Two ways, chosen by `choose`:
- A bot that runs on an OpenAI account (Codex) uses Codex's own image tool (`image_gen`), on that
  account: a ChatGPT plan's image allowance, or an API key's billing. Codex saves each image under its
  CODEX_HOME's `generated_images/`; after the run Stackee copies the new ones into the bot's folder
  (`harvest`). With the switch off, custom bots on Codex don't get that tool (codex_runner).
- A bot on Claude with a ChatGPT sign-in available (a saved one, or this computer's Codex login): the
  `generate_images` MCP tool below makes each image with `codex exec` on that ChatGPT plan (its image
  allowance, no API key), up to MAX_PARALLEL at the same time. Claude writes the prompts; Codex only
  draws. An API key picked for images in the bot's settings (view "imageAccounts") or a picked image
  model still goes through the Images API.
- Otherwise the same MCP tool on the Images API, which needs an API key: the one picked, else the bot's
  own account when that's an API key, else the first API key saved in Stackee.

The key never reaches the bot: the server is Stackee's own code and reads the encrypted key itself;
its command line has only the account's id. Errors come back to the bot as plain sentences
(no key, a key OpenAI refused, a prompt it refused, quota, a failed request), for its report.
"""

import base64
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from concurrent.futures import ThreadPoolExecutor
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

SERVER = "gagesite-images"
TOOL = "generate_images"
URL = "https://api.openai.com/v1/images/generations"
# Newest first. gpt-image-1 was shut down on 2026-10-23; OpenAI points to the 2.5 models. An account
# without access to one (not yet verified, or the model gone) falls back to the next.
MODELS = ("gpt-image-2.5-flare", "gpt-image-2", "gpt-image-1.5", "gpt-image-1-mini")
SIZES = ("1024x1024", "1536x1024", "1024x1536", "auto")
QUALITIES = ("low", "medium", "high", "auto")
MAX_COUNT = 4
MAX_PARALLEL = 5  # images made at the same time in one call (different prompts, or one prompt's variations)
PLAN = "plan:"  # an account id with this in front: images on that ChatGPT plan, through `codex exec`
PLAN_TIMEOUT = 600  # seconds for one image on the plan
FILE =re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,150}\.(png|jpe?g|webp)$")
CODEX = "codex"  # choose(): the bot makes images with Codex's own tool, on the account it runs on
# Marks a Codex run whose bot may make images (in Stage.allowed_tools; Claude ignores it).
CODEX_TOOL = "CodexImageGeneration"
_SECRET = re.compile(r"sk-[A-Za-z0-9_*\-]{3,}")
LAUNCHER = Path(__file__).resolve().parents[1] / "image_mcp.py"


def folder(key: str) -> str:
    return f"docs/bots/{key}/images"


def manifest(key: str) -> str:
    return f"{folder(key)}/images.json"


# ---------- which account ----------

def model_for(view: dict, key: str) -> str:
    """The image model picked for the bot (view "imageModels"), or "" for the newest one open to the account.
    A picked model always goes through OpenAI's Images API, so the run engine doesn't decide it."""
    model = str((view.get("imageModels") or {}).get(key) or "")
    return model if model in MODELS else ""


def choose(view: dict, key: str, bot_account: str | None) -> tuple[dict | None, str | None]:
    """(how the bot makes images: an API-key account {id, name, hint}, or {id: "codex", name} for Codex's own
    tool on the account it runs on; or None and why it can't, in plain words)."""
    from sqlmodel import Session, select

    from . import openai_accounts
    from .db import OpenAIAccount, engine

    picked = str((view.get("imageAccounts") or {}).get(key) or "")
    model = model_for(view, key)
    with Session(engine) as session:
        saved = session.exec(select(OpenAIAccount).order_by(OpenAIAccount.created_at)).all()
    keys = [a for a in saved if (a.kind or "api_key") == "api_key"]
    by_id = {openai_accounts.PREFIX + a.id: a for a in saved}

    def public(a) -> dict:
        return {"id": openai_accounts.PREFIX + a.id, "name": a.name, "hint": a.hint}

    if picked:
        account = by_id.get(picked)
        if not account:
            return None, ("The OpenAI account picked for images was removed. Pick another one under "
                          "Generate images in this bot's settings.")
        if (account.kind or "api_key") != "api_key":
            return None, (f'"{account.name}" is a ChatGPT sign-in, and ChatGPT sign-ins can\'t make images through '
                          "OpenAI's API. Pick an OpenAI API key under Generate images in this bot's settings.")
        return public(account), None
    if openai_accounts.problem(bot_account):  # set to ChatGPT, but it can't run now: the run goes on Claude
        bot_account = None
    own = by_id.get(bot_account or "")
    if openai_accounts.is_openai(bot_account) and not model:  # runs on Codex: its own image tool, on that account
        return {"id": CODEX, "name": own.name if own else openai_accounts.COMPUTER, "hint": ""}, None
    if not openai_accounts.is_openai(bot_account):  # runs on Claude: a ChatGPT plan first (no cost per image),
        plan = _plan_account(saved)  # drawn by Codex. (An image model set for the API doesn't apply to it.)
        if plan:
            return plan, None
    if own and (own.kind or "api_key") == "api_key":
        return public(own), None
    if keys:
        return public(keys[0]), None
    if model:
        return None, (f"This bot's image model is set to {model}, which works through OpenAI's API, and no OpenAI "
                      "API key is saved. Add an OpenAI API key (from platform.openai.com) in Stackee's Settings, "
                      "under OpenAI, or set its image model back to Automatic.")
    if bot_account and not openai_accounts.is_openai(bot_account):
        return None, ("This bot is set to run on a Claude account, which can't make images, and no OpenAI API key "
                      "is saved. Set its Account to your ChatGPT sign-in in its settings, or add an OpenAI API key "
                      "in Settings, under AI accounts.")
    return None, ("Making images needs a ChatGPT plan or an OpenAI API key, and neither is set up in Stackee. "
                  "Sign in with ChatGPT in Settings, under AI accounts (it uses your ChatGPT plan's images), or add "
                  "an OpenAI API key there (paid per image, from platform.openai.com).")


def _plan_account(saved: list) -> dict | None:
    """A ChatGPT sign-in that can make images now: a saved one that is signed in, else this computer's
    Codex login. {id: "plan:<account>", name, hint} or None."""
    from . import openai_accounts

    for a in saved:
        if (a.kind or "api_key") != "api_key" and openai_accounts._cached_status(a.id, openai_accounts.home(a.id))["logged_in"]:
            return {"id": PLAN + openai_accounts.PREFIX + a.id, "name": f"{a.name} (ChatGPT plan)", "hint": ""}
    if openai_accounts.codex_login()["logged_in"]:
        return {"id": PLAN + openai_accounts.COMPUTER_ID, "name": f"{openai_accounts.COMPUTER} (ChatGPT plan)", "hint": ""}
    return None


def mcp_entry(workspace: Path, key: str, account_id: str, model: str = "") -> dict:
    """The MCP server for a run (Claude's --mcp-config format). No secret in it: only the account's id (and
    the image model, when one is picked)."""
    args = [str(LAUNCHER), "--workspace", str(workspace), "--bot", key, "--account", account_id]
    return {"command": sys.executable, "args": args + (["--model", model] if model in MODELS else [])}


# ---------- what it made ----------

def listed(workspace: Path, key: str) -> list[dict]:
    """The images in the bot's folder, newest first, each with the prompt it came from."""
    path = workspace / manifest(key)
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        data = []
    out = []
    for item in data if isinstance(data, list) else []:
        name = str(item.get("file") or "") if isinstance(item, dict) else ""
        if FILE.match(name) and (workspace / folder(key) / name).is_file():
            out.append({"file": name, "path": f"{folder(key)}/{name}", "prompt": str(item.get("prompt") or "")[:4000],
                        "size": str(item.get("size") or ""), "quality": str(item.get("quality") or ""),
                        "model": str(item.get("model") or ""), "created_at": str(item.get("created_at") or ""),
                        # Changes when the file is replaced under the same name: the page asks for it again.
                        "version": int((workspace / folder(key) / name).stat().st_mtime)})
    return list(reversed(out))[:200]


def made_since(workspace: Path, key: str, since: float) -> list[dict]:
    """The images saved in the bot's folder during a run (written since `since`, made or replaced), oldest
    first, as a reply step's files: the chat shows them under the bot's answer."""
    target = workspace / folder(key)
    if not target.is_dir():
        return []
    try:
        found = [p for p in target.iterdir() if p.is_file() and FILE.match(p.name) and p.stat().st_mtime >= since - 2]
    except OSError:
        return []
    found.sort(key=lambda p: p.stat().st_mtime)
    return [{"file": p.name, "version": int(p.stat().st_mtime)} for p in found[-12:]]


def harvest(workspace: Path, key: str, codex_home: Path, since: float, prompts: list[str]) -> list[str]:
    """After a Codex run: copy the images Codex made (in CODEX_HOME/generated_images, since `since`) into
    the bot's folder, unless the bot already copied them there, and list every image in its folder that
    images.json doesn't have yet. `prompts` are the prompts seen in the run, in order. Returns the new files."""
    source = codex_home / "generated_images"
    target = workspace / folder(key)
    pictures = (".png", ".jpg", ".jpeg", ".webp")
    made = sorted((p for p in source.rglob("*") if p.is_file() and p.suffix.lower() in pictures
                   and p.stat().st_mtime >= since - 2), key=lambda p: p.stat().st_mtime) if source.is_dir() else []
    if not made and not target.is_dir():
        return []
    target.mkdir(parents=True, exist_ok=True)

    def digest(path: Path) -> str:
        return hashlib.sha256(path.read_bytes()).hexdigest()

    have = {digest(p): p.name for p in target.iterdir() if p.is_file() and FILE.match(p.name)}
    prompt_of: dict[str, str] = {}  # file name in the folder -> the prompt seen in the run
    for i, picture in enumerate(made):
        prompt = prompts[i] if i < len(prompts) else ""
        found = have.get(digest(picture))
        if found:  # the bot copied it in already
            prompt_of.setdefault(found, prompt)
            continue
        stamp = datetime.fromtimestamp(picture.stat().st_mtime, timezone.utc).strftime("%Y%m%d-%H%M%S")
        slug = re.sub(r"[^a-z0-9]+", "-", prompt.lower()).strip("-")[:40].strip("-") or "codex-image"
        name, n = f"{stamp}-{slug}{picture.suffix.lower()}", 2
        while (target / name).exists():
            name, n = f"{stamp}-{slug}-{n}{picture.suffix.lower()}", n + 1
        shutil.copy2(picture, target / name)
        have[digest(target / name)] = name
        prompt_of[name] = prompt
    try:
        data = json.loads((workspace / manifest(key)).read_text(encoding="utf-8"))
        data = [d for d in data if isinstance(d, dict)] if isinstance(data, list) else []
    except (OSError, ValueError):
        data = []
    known = {str(d.get("file")): d for d in data}
    new = []
    for picture in sorted((p for p in target.iterdir() if p.is_file() and FILE.match(p.name)),
                          key=lambda p: p.stat().st_mtime):
        entry = known.get(picture.name)
        if entry is not None:  # listed by the bot: add the prompt seen in the run if it left it out
            if not entry.get("prompt") and prompt_of.get(picture.name):
                entry["prompt"] = prompt_of[picture.name]
            entry.setdefault("model", "Codex image tool")
            continue
        new.append(picture.name)
        data.append({"file": picture.name, "prompt": prompt_of.get(picture.name, ""), "model": "Codex image tool",
                     "created_at": datetime.fromtimestamp(picture.stat().st_mtime, timezone.utc).isoformat(timespec="seconds")})
    (workspace / manifest(key)).write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")
    return new


_NOTE_LOCK = threading.Lock()  # images made at the same time are listed one after another


def _note(workspace: Path, key: str, entries: list[dict]) -> None:
    path = workspace / manifest(key)
    with _NOTE_LOCK:
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            data = data if isinstance(data, list) else []
        except (OSError, ValueError):
            data = []
        path.write_text(json.dumps(data + entries, indent=2, ensure_ascii=False), encoding="utf-8")


# ---------- making them ----------

class ImageError(Exception):
    pass


def _clean(text: str) -> str:
    return _SECRET.sub("sk-...", re.sub(r"\s+", " ", text or "")).strip()[:400]


def _key(account_id: str) -> tuple[str, str]:
    """(the account's API key, its name). Read here, never passed to the bot."""
    from sqlmodel import Session

    from . import openai_accounts, secrets_store
    from .db import OpenAIAccount, engine

    with Session(engine) as session:
        account = session.get(OpenAIAccount, account_id.removeprefix(openai_accounts.PREFIX))
        if not account:
            raise ImageError("The OpenAI account for images was removed from Stackee. Ask the owner to pick "
                             "another one in your settings.")
        if (account.kind or "api_key") != "api_key" or not account.encrypted_key:
            raise ImageError(f'"{account.name}" is a ChatGPT sign-in, which can\'t make images through OpenAI\'s '
                             "API. Ask the owner to pick an OpenAI API key in your settings.")
        try:
            return secrets_store.decrypt(account.encrypted_key), account.name
        except Exception:
            raise ImageError(f'Stackee couldn\'t read the saved key of "{account.name}". Ask the owner to add the '
                             "key again in Settings.") from None


def _call(key: str, name: str, body: dict) -> tuple[dict | None, str | None]:
    """One request. (the answer, None) or (None, "model") when this model isn't open to the account."""
    request = urllib.request.Request(URL, data=json.dumps(body).encode(), method="POST",
                                     headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(request, timeout=300) as response:
            return json.load(response), None
    except urllib.error.HTTPError as exc:
        try:
            error = json.loads(exc.read().decode("utf-8", errors="replace")).get("error") or {}
        except (ValueError, AttributeError, OSError):
            error = {}
        code, message = str(error.get("code") or ""), _clean(str(error.get("message") or ""))
        lowered = message.lower()
        if exc.code == 401:
            raise ImageError(f'OpenAI didn\'t accept the key of "{name}" (wrong, revoked or expired). Ask the owner to '
                             "add a working key in Stackee's Settings, under OpenAI.") from None
        if code in ("moderation_blocked", "content_policy_violation") or "safety system" in lowered:
            raise ImageError("OpenAI refused this prompt (its safety system blocked it). Nothing was made "
                             "from it. Rewrite the prompt without what it objected to"
                             + (f" ({message})" if message else "") + ", or tell the owner.") from None
        if code == "model_not_found" or (exc.code in (400, 403, 404) and ("model" in lowered or "verif" in lowered)):
            return None, message or "model"
        if exc.code == 429:
            if code == "insufficient_quota" or "quota" in lowered or "billing" in lowered:
                raise ImageError(f'The OpenAI account "{name}" is out of credit or over its spending limit. The owner '
                                 "can add credit at platform.openai.com.") from None
            raise ImageError("OpenAI is rate-limiting this account right now. Wait a minute, then try once more.") from None
        if exc.code == 400:
            raise ImageError(f"OpenAI turned the request down: {message or 'bad request'}.") from None
        if exc.code >= 500:
            raise ImageError(f"OpenAI had a problem making the image ({exc.code}). Try once more in a minute.") from None
        raise ImageError(f"OpenAI answered with an error ({exc.code}){': ' + message if message else ''}.") from None
    except (urllib.error.URLError, TimeoutError, OSError):
        raise ImageError("Stackee couldn't reach OpenAI (no connection, or it took over 5 minutes). Try once more "
                         "later.") from None


def generate(workspace: Path, key: str, account_id: str, prompt: str, size: str = "1024x1024", count: int = 1,
             quality: str = "medium", model: str = "") -> list[dict]:
    """Make the images and save them in the bot's folder. Returns what was saved; raises ImageError."""
    prompt = (prompt or "").strip()
    if not prompt:
        raise ImageError("Give a prompt: what the image should show.")
    if len(prompt) > 30000:
        raise ImageError("The prompt is too long: keep it under 30,000 characters.")
    if size not in SIZES:
        raise ImageError(f"Size must be one of {', '.join(SIZES)}.")
    if quality not in QUALITIES:
        raise ImageError(f"Quality must be one of {', '.join(QUALITIES)}.")
    try:
        count = int(count)
    except (TypeError, ValueError):
        raise ImageError("Count must be a whole number.") from None
    if not 1 <= count <= MAX_COUNT:
        raise ImageError(f"Count must be 1 to {MAX_COUNT}.")
    secret, name = _key(account_id)
    answer, problems = None, []
    models = (model,) if model in MODELS else MODELS  # a picked model only; else the newest open to the account
    for model in models:
        body = {"model": model, "prompt": prompt, "n": count, "size": size, "quality": quality,
                "output_format": "png"}
        answer, problem = _call(secret, name, body)
        if answer is not None:
            break
        problems.append(problem)
    if answer is None:
        said = "; ".join(dict.fromkeys(p.rstrip(".") for p in problems))[:500]  # each reason once
        raise ImageError(f'The OpenAI account "{name}" can\'t use any of OpenAI\'s image models '
                         f"({', '.join(models)}): {said}. Image models may need the organization verified at "
                         "platform.openai.com (Settings > Organization > General).")
    pictures = [d.get("b64_json") for d in answer.get("data") or [] if isinstance(d, dict) and d.get("b64_json")]
    if not pictures:
        raise ImageError("OpenAI answered without an image. Try once more, or change the prompt.")
    target = workspace / folder(key)
    target.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
    slug = re.sub(r"[^a-z0-9]+", "-", prompt.lower()).strip("-")[:40].strip("-") or "image"
    saved = []
    for i, data in enumerate(pictures, 1):
        file = f"{stamp}-{slug}{f'-{i}' if len(pictures) > 1 else ''}.png"
        n = 2
        while (target / file).exists():  # another image made in the same second
            file = f"{stamp}-{slug}-{i}-{n}.png"
            n += 1
        (target / file).write_bytes(base64.b64decode(data))
        saved.append({"file": file, "prompt": prompt, "size": answer.get("size") or size,
                      "quality": answer.get("quality") or quality, "model": model,
                      "created_at": datetime.now(timezone.utc).isoformat(timespec="seconds")})
    _note(workspace, key, saved)
    return saved


# ---------- on a ChatGPT plan: Codex draws, one `codex exec` per image, several at once ----------

SHAPES = {"1536x1024": "a wide landscape image (3:2, 1536x1024)", "1024x1536": "a tall portrait image (2:3, 1024x1536)",
          "1024x1024": "a square image (1:1, 1024x1024)", "auto": "an image"}
PICTURES = (".png", ".jpg", ".jpeg", ".webp")


def _codex_image(account_key: str, prompt: str, size: str, folder: Path) -> Path:
    """One image on the ChatGPT plan: Codex makes it with its image tool (read-only, in an empty folder) and
    keeps it in its CODEX_HOME's generated_images/<conversation>/, where Stackee takes it. (Codex copying it
    out itself fails on Windows: its sandbox locks the folder against Stackee.) Raises ImageError."""
    from . import codex_runner, openai_accounts

    env = {k: v for k, v in os.environ.items()}
    openai_accounts.run_env(env, account_key)
    env["NO_COLOR"] = "1"
    home = Path(env.get("CODEX_HOME") or Path.home() / ".codex")
    ask = ("Make exactly one image with your image generation tool, and nothing else: no files, no commands. "
           f"Make {SHAPES.get(size, SHAPES['auto'])} of this:\n\n{prompt}\n\n"
           "Then answer in one short sentence. If the image tool refuses the prompt, say why.")
    command = [openai_accounts.codex_binary(), "exec", "--json", "--skip-git-repo-check", "--ignore-user-config", *codex_runner.CLOSED,
               "--sandbox", "read-only", "-C", str(folder), *codex_runner.sandbox_options(), "-"]
    started = time.time()
    try:
        out = subprocess.run(command, input=ask, env=env, cwd=folder, capture_output=True, text=True,
                             encoding="utf-8", errors="replace", timeout=PLAN_TIMEOUT)
    except subprocess.TimeoutExpired:
        raise ImageError(f"Codex took over {PLAN_TIMEOUT // 60} minutes on this image and was stopped.") from None
    except (OSError, RuntimeError) as exc:
        raise ImageError(f"Stackee couldn't start Codex to draw ({_clean(str(exc))}).") from None
    thread, failure, said = None, None, ""
    for line in out.stdout.splitlines():
        try:
            raw = json.loads(line)
        except ValueError:
            continue
        if raw.get("type") == "thread.started":
            thread = raw.get("thread_id")
        elif raw.get("type") == "turn.failed":
            failure = _clean(str((raw.get("error") or {}).get("message") or ""))
        elif raw.get("type") == "item.completed" and (raw.get("item") or {}).get("type") == "agent_message":
            said = _clean(str((raw.get("item") or {}).get("text") or ""))
    found = []
    if thread and (home / "generated_images" / thread).is_dir():
        found = [p for p in (home / "generated_images" / thread).iterdir()
                 if p.is_file() and p.suffix.lower() in PICTURES and p.stat().st_mtime >= started - 2]
    if found:
        return max(found, key=lambda p: p.stat().st_mtime)
    lowered = f"{failure} {said}".lower()
    if "usage limit" in lowered or "rate limit" in lowered or "quota" in lowered:
        raise ImageError("The ChatGPT plan has reached its image limit for now. Wait, or ask the owner to add an "
                         f"OpenAI API key for images. ({failure or said})")
    if "log in" in lowered or "login" in lowered or "unauthor" in lowered:
        raise ImageError("The ChatGPT sign-in for images has signed out. Ask the owner to sign in again in Settings, "
                         "under AI accounts.")
    raise ImageError(f"Codex made no image. {failure or said or 'It gave no reason.'}")


def _generate_plan(workspace: Path, key: str, account_key: str, prompts: list[str], size: str) -> tuple[list[dict], list[str]]:
    """Every prompt drawn on the ChatGPT plan, MAX_PARALLEL at a time, saved in the bot's folder.
    (what was saved, in the prompts' order; a plain sentence for each prompt that failed)."""
    target = workspace / folder(key)
    target.mkdir(parents=True, exist_ok=True)

    def one(prompt: str) -> Path:
        scratch = Path(tempfile.mkdtemp(prefix="stackee-image-"))
        try:
            made = _codex_image(account_key, prompt, size, scratch)
            keep = scratch / f"kept{made.suffix.lower()}"
            shutil.copy2(made, keep)  # out of Codex's own folder before the scratch one goes
            return keep
        except Exception:
            shutil.rmtree(scratch, ignore_errors=True)
            raise

    saved, failed = [], []
    with ThreadPoolExecutor(max_workers=MAX_PARALLEL) as pool:
        jobs = [(p, pool.submit(one, p)) for p in prompts]
        for i, (prompt, job) in enumerate(jobs, 1):
            try:
                made = job.result()
            except ImageError as exc:
                failed.append(f"Image {i} ({gist_prompt(prompt)}): {exc}")
                continue
            except Exception as exc:
                failed.append(f"Image {i} ({gist_prompt(prompt)}): Stackee's image tool failed ({type(exc).__name__}).")
                continue
            stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
            slug = re.sub(r"[^a-z0-9]+", "-", prompt.lower()).strip("-")[:40].strip("-") or "image"
            file, n = f"{stamp}-{slug}{made.suffix}", 2
            while (target / file).exists():
                file, n = f"{stamp}-{slug}-{n}{made.suffix}", n + 1
            shutil.move(str(made), target / file)
            shutil.rmtree(made.parent, ignore_errors=True)
            saved.append({"file": file, "prompt": prompt, "size": size, "quality": "",
                          "model": "ChatGPT plan (Codex image tool)",
                          "created_at": datetime.now(timezone.utc).isoformat(timespec="seconds")})
    if saved:
        _note(workspace, key, saved)
    return saved, failed


def gist_prompt(prompt: str) -> str:
    return (prompt[:60] + "...") if len(prompt) > 60 else prompt


def make(workspace: Path, key: str, account_id: str, prompts: list[str], size: str = "1024x1024",
         quality: str = "medium", model: str = "") -> tuple[list[dict], list[str]]:
    """Every prompt made (one image each), up to MAX_PARALLEL at the same time, on the plan or the API.
    (what was saved; a plain sentence for each prompt that failed). Raises ImageError for a bad request."""
    prompts = [str(p or "").strip() for p in prompts]
    if not prompts or not all(prompts):
        raise ImageError("Give a prompt for every image: what it should show.")
    if len(prompts) > MAX_PARALLEL:
        raise ImageError(f"At most {MAX_PARALLEL} images in one call. Make the rest in the next call.")
    if any(len(p) > 30000 for p in prompts):
        raise ImageError("A prompt is too long: keep each under 30,000 characters.")
    if size not in SIZES:
        raise ImageError(f"Size must be one of {', '.join(SIZES)}.")
    if account_id.startswith(PLAN):
        return _generate_plan(workspace, key, account_id[len(PLAN):], prompts, size)
    saved, failed = [], []
    with ThreadPoolExecutor(max_workers=MAX_PARALLEL) as pool:
        jobs = [(p, pool.submit(generate, workspace, key, account_id, p, size, 1, quality, model)) for p in prompts]
        for i, (prompt, job) in enumerate(jobs, 1):
            try:
                saved += job.result()
            except ImageError as exc:
                failed.append(f"Image {i} ({gist_prompt(prompt)}): {exc}")
    return saved, failed


# ---------- the MCP server (stdio, one JSON-RPC message per line) ----------

def tool_spec(account_id: str = "") -> dict:
    """The tool as the bot sees it: on a ChatGPT plan the images come from the plan's allowance; on an API key
    each one is billed."""
    plan = account_id.startswith(PLAN)
    return {
        "name": TOOL,
        "description": (
            "Make images and save them in your folder (docs/bots/<you>/images/). Give `prompts` (up to "
            f"{MAX_PARALLEL} different images) to have them all made AT THE SAME TIME: much faster than one call "
            "per image. Returns the saved paths, and a reason for any image that wasn't made. "
            + ("They are drawn by OpenAI's image model on the owner's ChatGPT plan (its image allowance, no cost per "
               "image), each taking a minute or two: make what the task needs, not more."
               if plan else "Each image costs the owner money: make only what your task needs.")
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "prompts": {"type": "array", "items": {"type": "string"}, "minItems": 1, "maxItems": MAX_PARALLEL,
                            "description": "One full prompt per image, all made at once: subject, setting, style, "
                            "composition, light, mood, colours, any text to render in quotes."},
                "prompt": {"type": "string", "description": "A single image's prompt (instead of `prompts`)."},
                "size": {"type": "string", "enum": list(SIZES), "default": "1024x1024",
                         "description": "For every image in this call: 1024x1024 square, 1536x1024 landscape, "
                         "1024x1536 portrait, or auto."},
                "count": {"type": "integer", "minimum": 1, "maximum": MAX_COUNT, "default": 1,
                          "description": "With `prompt`: how many variations of it."},
                **({} if plan else {"quality": {"type": "string", "enum": list(QUALITIES), "default": "medium",
                                                "description": "low is quickest and cheapest; high for final images."}}),
            },
        },
    }


def _answer(message_id, result=None, error=None) -> None:
    reply = {"jsonrpc": "2.0", "id": message_id}
    reply.update({"error": error} if error else {"result": result})
    sys.stdout.write(json.dumps(reply) + "\n")
    sys.stdout.flush()


def _text(text: str, is_error: bool = False) -> dict:
    return {"content": [{"type": "text", "text": text}], "isError": is_error}


def run_tool(workspace: Path, key: str, account_id: str, arguments: dict, model: str = "") -> dict:
    started = time.time()
    many = arguments.get("prompts")
    if isinstance(many, list) and many:
        prompts = [str(p or "") for p in many]
    else:
        try:
            count = max(1, min(MAX_COUNT, int(arguments.get("count") or 1)))
        except (TypeError, ValueError):
            count = 1
        prompts = [str(arguments.get("prompt") or "")] * count
    try:
        saved, failed = make(workspace, key, account_id, prompts, str(arguments.get("size") or "1024x1024"),
                             str(arguments.get("quality") or "medium"), model)
    except ImageError as exc:
        return _text(f"No image was made. {exc}", True)
    except Exception as exc:  # anything unexpected: say so plainly, never a traceback with paths
        return _text(f"No image was made: Stackee's image tool failed ({type(exc).__name__}). Tell the owner.", True)
    if not saved:
        return _text("No image was made.\n" + "\n".join(f"- {f}" for f in failed), True)
    lines = [f"Saved {len(saved)} image{'s' if len(saved) > 1 else ''} ({saved[0]['model']}, {saved[0]['size']}, "
             f"{time.time() - started:.0f}s):"]
    lines += [f"- {folder(key)}/{s['file']} (prompt: {gist_prompt(s['prompt'])})" for s in saved]
    if failed:
        lines += ["Not made:"] + [f"- {f}" for f in failed]
    lines.append("They show in your work view for the owner. Look at each with Read before you use it, and list "
                 "each in report.md with the prompt you used.")
    return _text("\n".join(lines))


def serve(argv: list[str]) -> None:
    args = dict(zip(argv[::2], argv[1::2]))
    sys.stdout.reconfigure(encoding="utf-8", newline="\n")
    sys.stdin.reconfigure(encoding="utf-8")
    workspace, key, account_id = Path(args.get("--workspace", ".")), args.get("--bot", ""), args.get("--account", "")
    model = args.get("--model", "")
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            message = json.loads(line)
        except ValueError:
            continue
        method, message_id = message.get("method"), message.get("id")
        if message_id is None:
            continue  # a notification (initialized, cancelled): nothing to answer
        if method == "initialize":
            version = (message.get("params") or {}).get("protocolVersion") or "2025-03-26"
            _answer(message_id, {"protocolVersion": version, "capabilities": {"tools": {}},
                                 "serverInfo": {"name": SERVER, "version": "1.0"}})
        elif method == "tools/list":
            _answer(message_id, {"tools": [tool_spec(account_id)]})
        elif method == "tools/call":
            params = message.get("params") or {}
            if params.get("name") != TOOL:
                _answer(message_id, error={"code": -32602, "message": f"Unknown tool {params.get('name')}"})
            else:
                _answer(message_id, run_tool(workspace, key, account_id, params.get("arguments") or {}, model))
        elif method == "ping":
            _answer(message_id, {})
        else:
            _answer(message_id, error={"code": -32601, "message": f"Method not found: {method}"})
