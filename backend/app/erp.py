"""A project's ERP: an ERPNext the ERP team's bots set up and keep up to date for a small business.

- Where it runs: Stackee starts an ERPNext for the project in Docker on this PC (`start`, from frappe_docker's
  quick-start compose file, erp_compose.yml), or the owner connects an ERPNext they already have (`connect`).
- Setting it up: Stackee finishes ERPNext's first-run setup from the owner's answers (company, country,
  currency, financial year), then makes a separate ERPNext user for the bots ("Stackee Bot") with its own API key.
  Every key and password is kept encrypted (ErpSystem).
- What bots can do (erp_bot.py, the "ERP" switch): find and read records, run reports, add customers, suppliers
  and items, and make DRAFT invoices and orders. They can't submit, cancel or delete anything: there is no such
  tool, and every create or change forces a draft. To make a draft final they ask the owner (`ask`).
- The owner's OK: each request shows what the draft really says (read from ERPNext, not the bot's words). On
  Approve, Stackee itself submits it with the owner's key (`decide`), but only if the draft hasn't changed since
  the bot asked.
"""

from __future__ import annotations

import json
import re
import secrets
import socket
import subprocess
import threading
import time
from datetime import datetime, timezone
from pathlib import Path

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field as PydanticField
from sqlalchemy import update
from sqlmodel import Session, select

from . import child_env, errors, secrets_store
from .config import settings
from .db import ErpRequest, ErpSystem, Project, engine, utcnow
from .erp_client import Client, ErpError
from .erp_client import Session as ErpSession

router = APIRouter()
_starting = threading.Lock()  # one start at a time: two can't take the same port

COMPOSE = Path(__file__).with_name("erp_compose.yml")
ERP_DIR = settings.data_dir / "erp"
FIRST_PORT = 18300  # local ERPs take the first free port from here (the hub's online Stackees use 18100+)
NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
SITE_WAIT = 25 * 60  # seconds the first start may take (making the site installs ERPNext into the database)
BOT_EMAIL = "stackee-bot@stackee.localhost"
BOT_NAME = "Stackee Bot"
# What the bots' ERPNext user may do. These roles can create and read; Stackee's tools never let a bot submit.
# (v16: suppliers need Purchase Master Manager; customers, prices and price lists Sales/Purchase Master Manager.)
BOT_ROLES = ("Accounts User", "Purchase User", "Sales User", "Stock User", "Item Manager", "Purchase Master Manager",
             "Sales Master Manager")
OVER = ("done", "failed", "declined", "gone")

# ---- what bots may touch ----
# Records a bot may add and change directly (no money moves when they change).
MASTERS = {"Customer", "Supplier", "Item", "Item Group", "Item Price", "Warehouse", "Address", "Contact", "UOM",
           "Customer Group", "Supplier Group", "Price List", "Brand"}
# Entries that count once final: a bot only ever makes or changes them as drafts.
DRAFTS = {"Purchase Invoice", "Sales Invoice", "Sales Order", "Purchase Order", "Quotation", "Supplier Quotation",
          "Delivery Note", "Purchase Receipt", "Payment Entry", "Journal Entry", "Stock Entry", "Material Request"}
# Read only.
LOOKUPS = {"Company", "Account", "Cost Center", "Fiscal Year", "Currency", "Mode of Payment", "Bin",
           "Stock Ledger Entry", "GL Entry", "Payment Terms Template", "Sales Taxes and Charges Template",
           "Purchase Taxes and Charges Template", "Item Tax Template", "Territory"}
READABLE = MASTERS | DRAFTS | LOOKUPS
REPORTS = ("Accounts Receivable", "Accounts Receivable Summary", "Accounts Payable", "Accounts Payable Summary",
           "Stock Balance", "Stock Projected Qty", "General Ledger", "Sales Register", "Purchase Register",
           "Gross Profit", "Profit and Loss Statement", "Balance Sheet", "Trial Balance", "Item-wise Sales History")
# Fields a bot never sets itself.
SYSTEM_FIELDS = {"docstatus", "name", "owner", "creation", "modified", "modified_by", "amended_from", "idx",
                 "__islocal", "__unsaved", "doctype"}
COUNTRIES = {"south korea": "Korea, Republic of", "korea": "Korea, Republic of", "republic of korea": "Korea, Republic of",
             "usa": "United States", "us": "United States", "uk": "United Kingdom"}


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _iso(value: datetime | None) -> str | None:
    if value is None:
        return None
    return (value if value.tzinfo else value.replace(tzinfo=timezone.utc)).isoformat()


def link(url: str, doctype: str, name: str = "") -> str:
    """The page of a record (or list) in ERPNext's desk."""
    slug = doctype.lower().replace(" ", "-")
    return f"{url.rstrip('/')}/app/{slug}" + (f"/{name}" if name else "")


# ---------- the project's ERP row ----------

def get_system(project_id: str) -> ErpSystem | None:
    with Session(engine) as session:
        return session.get(ErpSystem, project_id)


def _save(project_id: str, **values) -> None:
    with Session(engine) as session:
        row = session.get(ErpSystem, project_id)
        if not row:
            return
        for k, v in values.items():
            setattr(row, k, v)
        row.updated_at = utcnow()
        session.add(row)
        session.commit()


def _step(project_id: str, text: str) -> None:
    _save(project_id, step=text)


def bot_client(project_id: str) -> Client:
    """The bots' ERPNext user: what erp_bot.py works with."""
    row = get_system(project_id)
    if not row or row.status != "ready" or not row.encrypted_bot_key:
        raise ErpError(_not_ready_text(row))
    return Client.from_pair(row.url, secrets_store.decrypt(row.encrypted_bot_key))


def owner_client(project_id: str) -> Client:
    """The key Stackee submits with: only in `decide`, after the owner approved."""
    row = get_system(project_id)
    if not row or row.status != "ready" or not row.encrypted_owner_key:
        raise ErpError(_not_ready_text(row))
    return Client.from_pair(row.url, secrets_store.decrypt(row.encrypted_owner_key))


def _not_ready_text(row: ErpSystem | None) -> str:
    if not row:
        if settings.hosted:
            return ("This project has no ERP yet. The owner connects the ERPNext they have on the team page (ERP).")
        return ("This project's ERP hasn't started yet. Stackee starts it by itself when an ERP task comes up, "
                "so don't ask the owner to add or start it: say it's on its way.")
    if row.status == "starting":
        return f"The project's ERP is still being set up ({row.step or 'starting'}). Try again in a few minutes."
    if row.status == "stopped":
        return "The project's ERP is stopped. The owner can start it again on the team page (ERP)."
    return f"The project's ERP isn't working: {row.error or 'its setup failed'}. The owner can try again on the team page."


def company(project_id: str) -> str:
    row = get_system(project_id)
    return row.company if row else ""


# ---------- running an ERPNext on this PC ----------

def _docker_ready() -> bool:
    try:
        return subprocess.run(["docker", "info", "--format", "{{.ServerVersion}}"], capture_output=True, timeout=20,
                              creationflags=NO_WINDOW).returncode == 0
    except (OSError, subprocess.TimeoutExpired):
        return False


def compose_name(project_id: str) -> str:
    return "stackee-erp-" + re.sub(r"[^a-z0-9]", "", project_id.lower())[:16]


def _free_port() -> int:
    with Session(engine) as session:
        taken = {r.port for r in session.exec(select(ErpSystem)).all() if r.port}
    for port in range(FIRST_PORT, FIRST_PORT + 200):
        if port in taken:
            continue
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
            try:
                probe.bind(("127.0.0.1", port))
            except OSError:
                continue
        return port
    raise RuntimeError("No free port for the ERP on this PC.")


def _compose(project_id: str, *args: str, timeout: int = 900) -> tuple[int, str]:
    row = get_system(project_id)
    if not row:
        return 1, "no ERP"
    folder = ERP_DIR / project_id
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "compose.yml").write_text(COMPOSE.read_text(encoding="utf-8"), encoding="utf-8")
    env = child_env.safe_env({"ERP_PORT": str(row.port), "COMPOSE_PROJECT_NAME": compose_name(project_id),
                              "ERP_ADMIN_PASSWORD": secrets_store.decrypt(row.encrypted_admin_password),
                              "ERP_DB_PASSWORD": secrets_store.decrypt(row.encrypted_db_password)})
    done = subprocess.run(["docker", "compose", "-f", "compose.yml", *args], cwd=folder, env=env, capture_output=True,
                          text=True, encoding="utf-8", errors="replace", timeout=timeout, creationflags=NO_WINDOW)
    return done.returncode, (done.stdout + done.stderr)[-2000:]


def _site_made(project_id: str) -> tuple[bool, str]:
    """Waits for the one-off "create-site" container: (True, "") once the site exists."""
    container = f"{compose_name(project_id)}-create-site-1"
    deadline = time.time() + SITE_WAIT
    while time.time() < deadline:
        found = subprocess.run(["docker", "inspect", "-f", "{{.State.Status}} {{.State.ExitCode}}", container],
                               capture_output=True, text=True, timeout=30, creationflags=NO_WINDOW)
        state = found.stdout.strip()
        if state.startswith("exited"):
            if state.endswith(" 0"):
                return True, ""
            tail = subprocess.run(["docker", "logs", "--tail", "15", container], capture_output=True, text=True,
                                  encoding="utf-8", errors="replace", timeout=30, creationflags=NO_WINDOW)
            lines = [l for l in (tail.stdout + tail.stderr).splitlines() if "password" not in l.lower()]
            return False, "Making the ERPNext site failed: " + " ".join(lines[-3:])[:400]
        time.sleep(5)
    return False, "Making the ERPNext site took too long."


def _answering(url: str, seconds: int = 300) -> bool:
    deadline = time.time() + seconds
    while time.time() < deadline:
        if Client(url, timeout=10).ping():
            return True
        time.sleep(3)
    return False


def _setup_args(row: ErpSystem, fy_start: str) -> dict:
    year = int(fy_start[:4])
    start = datetime.strptime(fy_start, "%Y-%m-%d")
    end = start.replace(year=year + 1)
    from datetime import timedelta

    abbr = re.sub(r"[^A-Za-z0-9]", "", "".join(w[0] for w in row.company.split() if w))[:5].upper() or "CO"
    return {"language": "English", "country": row.country, "timezone": _timezone(row.country), "currency": row.currency,
            "company_name": row.company, "company_abbr": abbr, "chart_of_accounts": "Standard",
            "fy_start_date": start.strftime("%Y-%m-%d"), "fy_end_date": (end - timedelta(days=1)).strftime("%Y-%m-%d"),
            "setup_demo": 0}


def _timezone(country: str) -> str:
    return {"Korea, Republic of": "Asia/Seoul", "Japan": "Asia/Tokyo", "Cambodia": "Asia/Phnom_Penh",
            "United States": "America/New_York", "United Kingdom": "Europe/London", "Vietnam": "Asia/Ho_Chi_Minh",
            "Thailand": "Asia/Bangkok", "Singapore": "Asia/Singapore"}.get(country, "UTC")


# The standard sales tax by country (ERPNext's standard chart of accounts makes only an empty "Duties and Taxes"
# group): its name and rate. Setup adds one account for tax paid on purchases, one for tax charged on sales, and a
# template for each, so a bill with VAT on it can be entered at its real total.
SALES_TAX = {"Korea, Republic of": ("VAT", 10), "Japan": ("Consumption Tax", 10), "Cambodia": ("VAT", 10),
             "Vietnam": ("VAT", 10), "Thailand": ("VAT", 7), "Singapore": ("GST", 9), "United Kingdom": ("VAT", 20)}


def _sales_tax(admin: ErpSession, row: ErpSystem) -> None:
    """Sales-tax accounts and templates for the company's country. Safe to run again: what exists is left alone."""
    tax = SALES_TAX.get(row.country)
    if not tax:
        return
    label, rate = tax

    def exists(doctype: str, filters: dict) -> bool:
        return bool(admin.call("/api/method/frappe.client.get_value",
                               {"doctype": doctype, "filters": filters, "fieldname": "name"}))

    group = admin.call("/api/method/frappe.client.get_value",
                       {"doctype": "Account", "fieldname": "name",
                        "filters": {"company": row.company, "account_type": "Tax", "is_group": 1}})
    parent = (group or {}).get("name") if isinstance(group, dict) else None
    if not parent:
        return  # an unusual chart of accounts: the Bookkeeper asks instead of guessing
    accounts = {}
    for side in ("Input", "Output"):  # paid on purchases / charged on sales
        account_name = f"{label} {side}"
        found = admin.call("/api/method/frappe.client.get_value",
                           {"doctype": "Account", "fieldname": "name",
                            "filters": {"company": row.company, "account_name": account_name}})
        name = (found or {}).get("name") if isinstance(found, dict) else None
        if not name:
            made = admin.call("/api/method/frappe.client.insert", {"doc": {
                "doctype": "Account", "account_name": account_name, "parent_account": parent,
                "company": row.company, "account_type": "Tax", "tax_rate": rate, "is_group": 0}})
            name = made.get("name") if isinstance(made, dict) else None
        accounts[side] = name
    for doctype, side in (("Purchase Taxes and Charges Template", "Input"), ("Sales Taxes and Charges Template", "Output")):
        title = f"{label} {rate}%"
        if not accounts.get(side) or exists(doctype, {"company": row.company, "title": title}):
            continue
        admin.call("/api/method/frappe.client.insert", {"doc": {
            "doctype": doctype, "title": title, "company": row.company, "is_default": 1,
            "taxes": [{"charge_type": "On Net Total", "account_head": accounts[side], "rate": rate,
                       "description": title}]}})


def _keys_of(admin: ErpSession, user: str) -> str:
    """A fresh API key and secret for `user`, as "key:secret". Only a user's own key changes."""
    made = admin.call("/api/method/frappe.core.doctype.user.user.generate_keys", {"user": user})
    secret = (made or {}).get("api_secret") if isinstance(made, dict) else None
    key = (made or {}).get("api_key") if isinstance(made, dict) else None
    if not key:
        found = admin.call("/api/method/frappe.client.get_value",
                           {"doctype": "User", "filters": {"name": user}, "fieldname": "api_key"})
        key = (found or {}).get("api_key") if isinstance(found, dict) else None
    if not key or not secret:
        raise ErpError("ERPNext didn't give an API key.")
    return f"{key}:{secret}"


def _bot_user(admin: ErpSession) -> None:
    """The bots' own ERPNext user (made once): it can make and read records, never submit through Stackee."""
    roles = [r for r in BOT_ROLES if admin.call("/api/method/frappe.client.get_value",
                                                  {"doctype": "Role", "filters": {"name": r}, "fieldname": "name"})]
    have = admin.call("/api/method/frappe.client.get_value",
                      {"doctype": "User", "filters": {"name": BOT_EMAIL}, "fieldname": "name"})
    if not have:
        admin.call("/api/method/frappe.client.insert", {"doc": {
            "doctype": "User", "email": BOT_EMAIL, "first_name": BOT_NAME, "send_welcome_email": 0,
            "user_type": "System User", "enabled": 1, "roles": [{"role": r} for r in roles]}})
        return
    user = admin.call("/api/method/frappe.client.get", {"doctype": "User", "name": BOT_EMAIL})
    if isinstance(user, dict):  # made by an older Stackee: give it the roles it lacks
        missing = [r for r in roles if r not in {x.get("role") for x in user.get("roles") or []}]
        if missing:
            user["roles"] = (user.get("roles") or []) + [{"role": r} for r in missing]
            admin.call("/api/method/frappe.client.save", {"doc": user})


def _finish_setup(project_id: str, fy_start: str) -> None:
    """ERPNext's first-run setup, the bots' user and both keys. Safe to run again after a failure."""
    row = get_system(project_id)
    if not row:
        return
    admin = ErpSession(row.url, "Administrator", secrets_store.decrypt(row.encrypted_admin_password))
    done = admin.call("/api/method/frappe.client.get_value",
                      {"doctype": "System Settings", "fieldname": "setup_complete"})
    if not (isinstance(done, dict) and int(done.get("setup_complete") or 0)):
        _step(project_id, f"Setting up {row.company}")
        admin.call("/api/method/frappe.desk.page.setup_wizard.setup_wizard.setup_complete",
                   {"args": _setup_args(row, fy_start)})
    # ERPNext refuses a supplier's bill number it already has (in the same financial year): a bill read twice
    # from email can't become two invoices.
    admin.call("/api/method/frappe.client.set_value", {"doctype": "Accounts Settings", "name": "Accounts Settings",
                                                       "fieldname": "check_supplier_invoice_uniqueness", "value": 1})
    _step(project_id, "Adding the sales tax accounts")
    _sales_tax(admin, row)
    _step(project_id, "Making the bots' own ERPNext user")
    _bot_user(admin)
    bot_key, owner_key = _keys_of(admin, BOT_EMAIL), _keys_of(admin, "Administrator")
    _save(project_id, bot_user=BOT_EMAIL, encrypted_bot_key=secrets_store.encrypt(bot_key),
          encrypted_owner_key=secrets_store.encrypt(owner_key))


def _own_address(project_id: str) -> None:
    """Tells ERPNext its address on this PC. Without it, ERPNext builds its own links (the page after signing in,
    links in emails and PDFs) without the port, and they lead nowhere."""
    row = get_system(project_id)
    if row and row.url:
        code, said = _compose(project_id, "exec", "-T", "backend", "bench", "--site", "frontend", "set-config",
                              "host_name", row.url, timeout=120)
        if code != 0:
            errors.log.info("ERP %s: couldn't set its address: %s", project_id, said[-200:])


def _bring_up(project_id: str, fy_start: str, first: bool) -> None:
    try:
        if not _docker_ready():
            raise RuntimeError("Docker isn't running on this computer. Start Docker Desktop, then press Try again.")
        _step(project_id, "Starting ERPNext (the first time downloads about 8 GB)" if first else "Starting ERPNext")
        code, said = _compose(project_id, "up", "-d", timeout=3600)
        if code != 0:
            raise RuntimeError("Docker couldn't start ERPNext: " + said.strip().splitlines()[-1][:300] if said.strip()
                               else "Docker couldn't start ERPNext.")
        _step(project_id, "Making the ERPNext site (about 5 minutes the first time)")
        made, problem = _site_made(project_id)
        if not made:
            raise RuntimeError(problem)
        row = get_system(project_id)
        _step(project_id, "Waiting for ERPNext to answer")
        if not row or not _answering(row.url):
            raise RuntimeError("ERPNext started but doesn't answer yet. Press Try again in a minute.")
        _own_address(project_id)
        if not row.encrypted_bot_key or first:
            _finish_setup(project_id, fy_start)
        _save(project_id, status="ready", step="", error="")
    except ErpError as e:
        _save(project_id, status="failed", step="", error=str(e)[:500])
    except Exception as e:  # docker missing, a timeout
        errors.log.info("ERP %s: start failed: %s", project_id, type(e).__name__)
        _save(project_id, status="failed", step="", error=(str(e) or type(e).__name__)[:500])


def _country(value: str) -> str:
    value = (value or "").strip()
    return COUNTRIES.get(value.lower(), value) or "Korea, Republic of"


# ---------- the owner's API ----------

class StartBody(BaseModel):
    company: str = PydanticField(min_length=2, max_length=80)
    country: str = PydanticField(default="Korea, Republic of", max_length=80)
    currency: str = PydanticField(default="KRW", min_length=3, max_length=3)
    fy_start: str = PydanticField(default="", max_length=10)  # YYYY-MM-DD; default: 1 January this year


class ConnectBody(BaseModel):
    url: str = PydanticField(min_length=8, max_length=300)
    api_key: str = PydanticField(min_length=5, max_length=200)
    api_secret: str = PydanticField(min_length=5, max_length=200)


def _project(project_id: str) -> Project:
    with Session(engine) as session:
        project = session.get(Project, project_id)
    if not project:
        raise HTTPException(404, "No such project.")
    return project


def out(row: ErpSystem | None) -> dict:
    if not row:
        return {"exists": False, "can_run_here": not settings.hosted}
    return {"exists": True, "kind": row.kind, "url": row.url, "status": row.status, "step": row.step,
            "error": row.error, "company": row.company, "country": row.country, "currency": row.currency,
            "login_user": "Administrator" if row.kind == "local" else "", "can_run_here": not settings.hosted,
            "waiting": [r for r in requests(row.project_id) if r["status"] == "asking"]}


@router.get("/api/projects/{project_id}/erp")
def status(project_id: str):
    _project(project_id)
    return out(get_system(project_id))


@router.post("/api/projects/{project_id}/erp/start")
def start(project_id: str, body: StartBody):
    """A new ERPNext for this project, in Docker on this PC."""
    _project(project_id)
    if settings.hosted:
        raise HTTPException(403, "Your Stackee is online, so it can't run an ERP here. Connect an ERPNext you have.")
    if get_system(project_id):
        raise HTTPException(409, "This project already has an ERP.")
    fy_start = body.fy_start or f"{_now().year}-01-01"
    try:
        datetime.strptime(fy_start, "%Y-%m-%d")
    except ValueError:
        raise HTTPException(400, "Give the financial year's first day as YYYY-MM-DD.") from None
    with _starting:
        if get_system(project_id):
            raise HTTPException(409, "This project already has an ERP.")
        _save_new(project_id, body, fy_start)
    threading.Thread(target=_bring_up, args=(project_id, fy_start, True), daemon=True).start()
    return out(get_system(project_id))


def _save_new(project_id: str, body: StartBody, fy_start: str) -> None:
    port = _free_port()
    row = ErpSystem(project_id=project_id, kind="local", url=f"http://127.0.0.1:{port}", port=port,
                    company=re.sub(r"\s+", " ", body.company).strip(), country=_country(body.country),
                    currency=body.currency.upper(), fy_start=fy_start, status="starting", step="Getting ready",
                    encrypted_admin_password=secrets_store.encrypt(secrets.token_urlsafe(18)),
                    encrypted_db_password=secrets_store.encrypt(secrets.token_urlsafe(18)))
    with Session(engine) as session:
        session.add(row)
        session.commit()


# Where the owner's words say the business is: the ERPNext country and its currency.
PLACES = {"seoul": "Korea, Republic of", "busan": "Korea, Republic of", "incheon": "Korea, Republic of",
          "daegu": "Korea, Republic of", "korea": "Korea, Republic of", "japan": "Japan", "tokyo": "Japan",
          "osaka": "Japan", "cambodia": "Cambodia", "phnom penh": "Cambodia", "siem reap": "Cambodia",
          "vietnam": "Vietnam", "hanoi": "Vietnam", "ho chi minh": "Vietnam", "thailand": "Thailand",
          "bangkok": "Thailand", "singapore": "Singapore", "united kingdom": "United Kingdom",
          "london": "United Kingdom", "united states": "United States", "new york": "United States"}
CURRENCIES = {"Korea, Republic of": "KRW", "Japan": "JPY", "Cambodia": "USD", "Vietnam": "VND",
              "Thailand": "THB", "Singapore": "SGD", "United Kingdom": "GBP", "United States": "USD"}
MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october",
          "november", "december"]


def guess_start(name: str, words: str) -> StartBody:
    """The company, country, currency and financial year from the team's name and the owner's words."""
    company = re.sub(r"\s*\bERP\b\s*$", "", name or "", flags=re.I).strip() or (name or "My business").strip()
    low = (words or "").lower()
    found = sorted((low.find(k), v) for k, v in PLACES.items() if re.search(rf"\b{re.escape(k)}\b", low))
    country = found[0][1] if found else "Korea, Republic of"
    fy = ""
    month = re.search(r"(?:financial|fiscal|accounting) year[^.\n]{0,30}?\b(" + "|".join(MONTHS) + r")\b", low)
    if month:
        m = MONTHS.index(month.group(1)) + 1
        year = _now().year if m <= _now().month else _now().year - 1
        fy = f"{year}-{m:02d}-01"
    return StartBody(company=company[:80].ljust(2, "."), country=country, currency=CURRENCIES.get(country, "KRW"),
                     fy_start=fy)


def start_for_team(project_id: str, words: str = "") -> ErpSystem | None:
    """The ERP team's own ERPNext, started when its first ERP task comes up: the owner asked for an ERP team,
    so they don't have to find a button first. Nothing on an online Stackee, or when the project has one."""
    if settings.hosted or get_system(project_id):
        return get_system(project_id)
    project = _project(project_id)
    body = guess_start(project.name, words)
    fy_start = body.fy_start or f"{_now().year}-01-01"
    with _starting:
        if get_system(project_id):
            return get_system(project_id)
        _save_new(project_id, body, fy_start)
    errors.log.info("ERP %s: starting ERPNext for the team (%s)", project_id, body.country)
    threading.Thread(target=_bring_up, args=(project_id, fy_start, True), daemon=True).start()
    return get_system(project_id)


@router.post("/api/projects/{project_id}/erp/retry")
def retry(project_id: str):
    """Start a stopped or failed local ERP again (setup picks up where it stopped)."""
    row = get_system(project_id)
    if not row:
        raise HTTPException(404, "This project has no ERP.")
    if row.kind != "local":
        raise HTTPException(400, "Stackee doesn't run this ERP; check it where it runs.")
    with Session(engine) as session:  # only from failed, stopped or ready: two presses start it once
        moved = session.exec(update(ErpSystem).where(ErpSystem.project_id == project_id,
                                                     ErpSystem.status.in_(("failed", "stopped", "ready")))
                             .values(status="starting", error="", step="Starting again", updated_at=utcnow()))
        session.commit()
    if not moved.rowcount:
        return out(get_system(project_id))
    fy_start = row.fy_start or f"{_now().year}-01-01"
    threading.Thread(target=_bring_up, args=(project_id, fy_start, False), daemon=True).start()
    return out(get_system(project_id))


@router.post("/api/projects/{project_id}/erp/stop")
def stop(project_id: str):
    """Stops a local ERP's containers. Its data stays; Start again brings it back."""
    row = get_system(project_id)
    if not row or row.kind != "local":
        raise HTTPException(400, "Only an ERP Stackee runs on this PC can be stopped here.")
    with Session(engine) as session:  # claimed first: a Start again can't run while it stops, nor two stops
        claimed = session.exec(update(ErpSystem).where(ErpSystem.project_id == project_id,
                                                       ErpSystem.status.in_(("ready", "failed")))
                               .values(status="stopping", step="Stopping", updated_at=utcnow()))
        session.commit()
    if not claimed.rowcount:
        raise HTTPException(409, "It's being set up or stopped right now. Try again in a moment.")
    code, said = _compose(project_id, "stop", timeout=300)
    if code != 0:
        _save(project_id, status="ready", step="")
        raise HTTPException(502, "Docker couldn't stop it: " + said.strip()[-200:])
    _save(project_id, status="stopped", step="")
    return out(get_system(project_id))


@router.post("/api/projects/{project_id}/erp/connect")
def connect(project_id: str, body: ConnectBody):
    """The owner's own ERPNext. Bots work with this key through Stackee's tools (drafts only)."""
    _project(project_id)
    if get_system(project_id):
        raise HTTPException(409, "This project already has an ERP.")
    url = body.url.strip().rstrip("/")
    if not re.match(r"^https?://[^\s/@?#]+(/[^\s@?#]*)?$", url):
        raise HTTPException(400, "Give just the ERPNext address, like https://mycompany.erpnext.com (no login or "
                                 "key in it: those go in the API key fields).")
    pair = f"{body.api_key.strip()}:{body.api_secret.strip()}"
    client = Client.from_pair(url, pair, timeout=20)
    try:
        client.whoami()
        companies = client.find("Company", fields=["name", "default_currency", "country"], limit=1)
    except ErpError as e:
        raise HTTPException(400, f"Couldn't use that ERPNext: {e}") from None
    first = companies[0] if companies else {}
    row = ErpSystem(project_id=project_id, kind="own", url=url, status="ready", company=first.get("name", ""),
                    country=first.get("country", ""), currency=first.get("default_currency", ""),
                    encrypted_bot_key=secrets_store.encrypt(pair), encrypted_owner_key=secrets_store.encrypt(pair))
    with Session(engine) as session:
        session.add(row)
        session.commit()
    return out(get_system(project_id))


@router.delete("/api/projects/{project_id}/erp")
def forget(project_id: str):
    """Forgets a connected ERPNext (nothing in it changes). A local ERP is stopped instead, never deleted here."""
    row = get_system(project_id)
    if not row:
        return out(None)
    if row.kind == "local":
        raise HTTPException(400, "Stackee runs this ERP on your PC: stop it instead. Its data is never deleted from here.")
    with Session(engine) as session:
        session.delete(session.get(ErpSystem, project_id))
        session.commit()
    return out(None)


@router.get("/api/projects/{project_id}/erp/login")
def login(project_id: str):
    """The Administrator's password of a local ERP, so the owner can sign in to it."""
    row = get_system(project_id)
    if not row or row.kind != "local":
        raise HTTPException(404, "Stackee keeps no password for this ERP.")
    return {"user": "Administrator", "password": secrets_store.decrypt(row.encrypted_admin_password), "url": row.url}


@router.post("/api/projects/{project_id}/erp/open")
def open_signed_in(project_id: str):
    """A one-time address that opens a local ERP signed in as its Administrator: ERPNext's own email sign-in
    link (used once, gone after a minute), made by Stackee because the ERP on this PC can't send email."""
    row = get_system(project_id)
    if not row or row.kind != "local":
        raise HTTPException(404, "Stackee can only sign you in to an ERP it runs on this PC.")
    if row.status != "ready":
        raise HTTPException(409, _not_ready_text(row))
    code, said = _compose(project_id, "exec", "-T", "backend", "bench", "--site", "frontend", "execute",
                          "frappe.www.login._generate_temporary_login_link",
                          "--kwargs", json.dumps({"email": "Administrator", "expiry": 1}), timeout=120)
    found = re.search(r"login_via_key\?key=([0-9a-f]{10,})", said)
    if code != 0 or not found:
        raise HTTPException(502, "ERPNext didn't make a sign-in link. Use Show sign-in instead.")
    return {"url": f"{row.url}/api/method/frappe.www.login.login_via_key?key={found.group(1)}"}


def resume_after_restart() -> None:
    """At Stackee's start: a setup that was cut off by the restart says so (Try again picks it up), and an approved
    draft whose submit was cut off is settled from what ERPNext says (in the background: ERPNext may be slow)."""
    with Session(engine) as session:
        for row in session.exec(select(ErpSystem).where(ErpSystem.status == "starting")).all():
            row.status, row.step = "failed", ""
            row.error = "Stackee restarted while setting it up. Press Try again."
            session.add(row)
        for row in session.exec(select(ErpSystem).where(ErpSystem.status == "stopping")).all():
            row.status, row.step = "failed", ""
            row.error = "Stackee restarted while stopping it. Press Try again to start it."
            session.add(row)
        session.commit()
        cut = [r.id for r in session.exec(select(ErpRequest).where(ErpRequest.status == "submitting")).all()]
    if cut:
        threading.Thread(target=_settle, args=(cut,), daemon=True).start()


def _settle(request_ids: list[int]) -> None:
    """Approved drafts whose submit a restart cut off: final in ERPNext -> done; still a draft -> asked again (never
    submitted blindly); can't tell -> failed, with where to look."""
    for request_id in request_ids:
        with Session(engine) as session:
            row = session.get(ErpRequest, request_id)
        if not row or row.status != "submitting":
            continue
        try:
            docstatus = int(owner_client(row.project_id).get(row.doctype, row.docname).get("docstatus") or 0)
        except Exception:
            _finish(request_id, "failed", "Stackee restarted while submitting it. Check it in ERPNext.")
            continue
        if docstatus == 1:
            _finish(request_id, "done", f"Submitted {row.doctype} {row.docname}.")
        elif docstatus == 0:
            _finish(request_id, "asking", "")
        else:
            _finish(request_id, "gone", "It was cancelled in ERPNext.")


# ---------- drafts waiting for the owner ----------

def _summary(doctype: str, doc: dict) -> tuple[str, str, float | None, str]:
    """(summary, party, amount, currency) read from the draft itself."""
    party = str(doc.get("supplier_name") or doc.get("supplier") or doc.get("customer_name") or doc.get("customer")
                or doc.get("party_name") or doc.get("party") or "")
    amount = doc.get("grand_total", doc.get("paid_amount", doc.get("total_debit")))
    try:
        amount = float(amount) if amount is not None else None
    except (TypeError, ValueError):
        amount = None
    currency = str(doc.get("currency") or doc.get("paid_from_account_currency") or "")
    parts = [doctype]
    if party:
        parts.append(f"{'from' if doctype.startswith(('Purchase', 'Supplier')) else 'for'} {party}")
    if amount is not None:
        parts.append(f"{currency} {amount:,.0f}".strip())
    if doc.get("bill_no"):
        parts.append(f"bill {doc['bill_no']}")
    if doc.get("due_date"):
        parts.append(f"due {doc['due_date']}")
    lines = []
    for item in (doc.get("items") or [])[:4]:
        name = item.get("item_name") or item.get("item_code") or "item"
        try:
            qty = f"{float(item.get('qty') or 0):g}"
        except (TypeError, ValueError):
            qty = str(item.get("qty") or "")
        lines.append(f"{qty} x {name} at {float(item.get('rate') or 0):,.0f}")
    more = len(doc.get("items") or []) - 4
    text = ", ".join(parts) + (": " + "; ".join(lines) if lines else "") + (f"; and {more} more" if more > 0 else "")
    return text[:600], party[:140], amount, currency[:8]


def ask(project_id: str, bot: str, doctype: str, name: str, why: str) -> ErpRequest:
    """A bot asks the owner to make a draft final. The draft must exist and still be a draft."""
    if doctype not in DRAFTS:
        raise ErpError(f"Only drafts of these can be approved: {', '.join(sorted(DRAFTS))}.")
    doc = bot_client(project_id).get(doctype, name)
    if int(doc.get("docstatus") or 0) != 0:
        raise ErpError(f"{doctype} {name} isn't a draft any more (it's {'final' if doc.get('docstatus') == 1 else 'cancelled'}).")
    summary, party, amount, currency = _summary(doctype, doc)
    with Session(engine) as session:
        # Asked again (maybe after a change): the old request closes, so an Approve on a screen that still shows
        # it can't submit what the draft says now. The owner answers the new one.
        session.exec(update(ErpRequest).where(ErpRequest.project_id == project_id, ErpRequest.doctype == doctype,
                                              ErpRequest.docname == name, ErpRequest.status == "asking")
                     .values(status="gone", result="Replaced by a newer request for the same draft.",
                             answered_at=utcnow()))
        row = ErpRequest(project_id=project_id, bot=bot, doctype=doctype, docname=name, summary=summary,
                         why=_short(why), party=party, amount=amount, currency=currency,
                         modified=str(doc.get("modified") or ""))
        session.add(row)
        session.commit()
        session.refresh(row)
        return row


def _short(text: str, limit: int = 400) -> str:
    return re.sub(r"\s+", " ", text or "").strip()[:limit]


def _move(request_id: int, to: str, **values) -> bool:
    with Session(engine) as session:
        done = session.exec(update(ErpRequest).where(ErpRequest.id == request_id, ErpRequest.status == "asking")
                            .values(status=to, **values))
        session.commit()
        return bool(done.rowcount)


def _finish(request_id: int, status_: str, result: str) -> None:
    with Session(engine) as session:
        row = session.get(ErpRequest, request_id)
        if row:
            row.status, row.result = status_, result[:600]
            session.add(row)
            session.commit()


def submit_now(request_id: int) -> None:
    """Submits an approved draft with the owner's key, unless it changed since the bot asked."""
    with Session(engine) as session:
        row = session.get(ErpRequest, request_id)
    if not row or row.status != "submitting":
        return
    try:
        client = owner_client(row.project_id)
        doc = client.get(row.doctype, row.docname)
        if int(doc.get("docstatus") or 0) != 0:
            _finish(request_id, "gone", "It's no longer a draft: someone submitted or cancelled it in ERPNext.")
            return
        if row.modified and str(doc.get("modified") or "") != row.modified:
            _finish(request_id, "gone", "The draft changed after the bot asked, so it wasn't submitted. Ask again.")
            return
        client.submit(row.doctype, row.docname, doc)  # this very version: a save in between fails in ERPNext
        _finish(request_id, "done", f"Submitted {row.doctype} {row.docname}.")
    except ErpError as e:
        if e.kind == "TimestampMismatchError":
            _finish(request_id, "gone", "The draft changed while it was being approved, so it wasn't submitted. Ask again.")
        else:
            _finish(request_id, "gone" if e.status == 404 else "failed", str(e))
    except Exception as e:
        errors.log.info("ERP request %s: submit failed: %s", request_id, type(e).__name__)
        _finish(request_id, "failed", f"Stackee couldn't submit it ({type(e).__name__}).")


def decide(request_id: int, approve: bool) -> dict:
    with Session(engine) as session:
        row = session.get(ErpRequest, request_id)
    if not row:
        raise HTTPException(404, "No such request.")
    if row.status == "asking":
        if _move(request_id, "submitting" if approve else "declined", answered_at=utcnow(),
                 result="" if approve else "The owner said no."):
            if approve:
                submit_now(request_id)  # quick: one read and one submit
    with Session(engine) as session:
        return _request_out(session.get(ErpRequest, request_id))


def _request_out(row: ErpRequest, session: Session | None = None) -> dict:
    system = session.get(ErpSystem, row.project_id) if session is not None else get_system(row.project_id)
    url = system.url if system else ""
    return {"id": row.id, "project_id": row.project_id, "bot": row.bot, "doctype": row.doctype, "docname": row.docname,
            "summary": row.summary, "why": row.why, "party": row.party, "amount": row.amount, "currency": row.currency,
            "status": row.status, "result": row.result, "link": link(url, row.doctype, row.docname) if url else "",
            "asked_at": _iso(row.asked_at), "answered_at": _iso(row.answered_at)}


def requests(project_id: str = "", status_: str = "", limit: int = 30, session: Session | None = None) -> list[dict]:
    """A project's requests, newest first. `session`: read with the caller's database session (the owner's list)."""
    if session is None:
        with Session(engine) as own:
            return requests(project_id, status_, limit, own)
    query = select(ErpRequest)
    if project_id:
        query = query.where(ErpRequest.project_id == project_id)
    if status_:
        query = query.where(ErpRequest.status == status_)
    rows = session.exec(query.order_by(ErpRequest.id.desc()).limit(max(1, min(limit, 200)))).all()
    return [_request_out(r, session) for r in rows]


def asking(session: Session | None = None) -> list[dict]:
    """Every draft waiting for the owner (the "What needs your OK" list)."""
    return requests(status_="asking", limit=50, session=session)


class AnswerBody(BaseModel):
    approve: bool


@router.get("/api/erp-requests")
def list_requests(project_id: str = "", status: str = "", limit: int = 30):
    return requests(project_id, status, limit)


@router.post("/api/erp-requests/{request_id}/answer")
def answer(request_id: int, body: AnswerBody):
    return decide(request_id, body.approve)


# ---------- for the bots' prompt and MCP config ----------

SERVER = "erp"  # the bots' tools are mcp__erp__*


def mcp_entry(project_id: str, key: str) -> dict:
    import sys

    launcher = Path(__file__).resolve().parents[1] / "erp_mcp.py"
    return {"command": sys.executable, "args": [str(launcher), "--project", project_id, "--bot", key]}


def prompt_part(project_id: str) -> str:
    row = get_system(project_id)
    if not row or row.status != "ready":
        return ("- ERP: on, but " + _not_ready_text(row)[0].lower() + _not_ready_text(row)[1:].rstrip(".")
                + ". Say so in your reply; don't try to reach it another way")
    return (f"- ERP: on. The project's ERP is ERPNext at {row.url} for the company \"{row.company}\" "
            f"(currency {row.currency or 'its default'}). Work in it only with your erp tools (mcp__erp__*): find, "
            "get, report, create, update, ask_approval, requests. You can add customers, suppliers and items, and "
            "make invoices, orders and entries as DRAFTS only. You can't submit, cancel or delete anything: to make a "
            "draft final, ask the owner with erp_ask_approval (they see what the draft says and approve or decline). "
            "Never ask the owner for ERPNext passwords or keys")
