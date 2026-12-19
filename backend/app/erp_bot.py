"""The ERP tools of a bot with its "ERP" switch on (served by backend/erp_mcp.py for one bot's run).

The bot works as the project's "Stackee Bot" ERPNext user (erp.bot_client) and never sees its key. What it can
do is fixed here, not left to its instructions:
- find, get, report: read records and run reports (READABLE doctypes, REPORTS only);
- create, update: customers, suppliers, items and the like directly; invoices, orders and entries as DRAFTS only
  (docstatus is always forced to 0, and a final entry can't be changed);
- ask_approval: asks the owner to make a draft final; Stackee submits it after their OK (erp.decide);
- requests: how the bot's asks went.
There is no tool to submit, cancel or delete.
"""

from __future__ import annotations

import json
import re
import sys
import threading

from . import erp
from .erp_client import ErpError

MAX_TEXT = 14_000  # characters of a tool's answer
MAX_ROWS = 100
VERSION = "2025-06-18"

_DOCTYPE = {"type": "string", "description": "The ERPNext DocType, e.g. Supplier, Item, Purchase Invoice."}
TOOLS = [
    {"name": "erp_find",
     "description": ("Find records of one DocType. filters: ERPNext filters, e.g. [[\"supplier_name\",\"like\",\"%Flour%\"]] "
                     "or {\"docstatus\": 0}. fields: which fields to return (default name only), e.g. "
                     "[\"name\",\"supplier\",\"grand_total\",\"status\"]."),
     "inputSchema": {"type": "object", "properties": {
         "doctype": _DOCTYPE, "filters": {"description": "List or object of ERPNext filters."},
         "fields": {"type": "array", "items": {"type": "string"}},
         "limit": {"type": "integer", "description": f"At most {MAX_ROWS} (default 20)."},
         "order_by": {"type": "string", "description": "e.g. \"modified desc\"."}}, "required": ["doctype"]}},
    {"name": "erp_get",
     "description": "One record in full, with its child rows (items, taxes).",
     "inputSchema": {"type": "object", "properties": {"doctype": _DOCTYPE, "name": {"type": "string"}},
                     "required": ["doctype", "name"]}},
    {"name": "erp_report",
     "description": ("Run one of ERPNext's reports: " + ", ".join(erp.REPORTS) + ". filters: e.g. {\"report_date\": "
                     "\"2026-12-18\"} or {\"from_date\": \"2026-12-01\", \"to_date\": \"2026-12-31\"}; the company is "
                     "added for you."),
     "inputSchema": {"type": "object", "properties": {
         "report": {"type": "string", "enum": list(erp.REPORTS)}, "filters": {"type": "object"},
         "limit": {"type": "integer", "description": f"Rows to return, at most {MAX_ROWS * 2} (default 50)."}},
         "required": ["report"]}},
    {"name": "erp_create",
     "description": ("Add a record. Customers, suppliers, items, item prices, warehouses, addresses and contacts are "
                     "saved as they are. Invoices, orders, receipts, payments and entries are saved as DRAFTS: to make "
                     "one final, ask the owner with erp_ask_approval. Leave out docstatus and name. Child rows go in "
                     "lists, e.g. {\"supplier\":\"Flour Co\",\"bill_no\":\"F-1021\",\"bill_date\":\"2026-12-18\","
                     "\"items\":[{\"item_code\":\"FLOUR-25KG\",\"qty\":4,\"rate\":32000}]}."),
     "inputSchema": {"type": "object", "properties": {"doctype": _DOCTYPE, "data": {"type": "object"}},
                     "required": ["doctype", "data"]}},
    {"name": "erp_update",
     "description": ("Change fields of a record: a master record, or a DRAFT entry (a final or cancelled entry can't be "
                     "changed). Giving \"items\" replaces all the item rows."),
     "inputSchema": {"type": "object", "properties": {"doctype": _DOCTYPE, "name": {"type": "string"},
                                                      "data": {"type": "object"}},
                     "required": ["doctype", "name", "data"]}},
    {"name": "erp_ask_approval",
     "description": ("Ask the owner to make a draft final (submit it). They see what the draft says, read from ERPNext, "
                     "and approve or decline in Stackee. Returns at once: check later with erp_requests. Ask once per "
                     "draft, after it's complete and checked."),
     "inputSchema": {"type": "object", "properties": {
         "doctype": _DOCTYPE, "name": {"type": "string"},
         "why": {"type": "string", "description": "One plain sentence for the owner: where it came from, what to check."}},
         "required": ["doctype", "name", "why"]}},
    {"name": "erp_requests",
     "description": "The drafts this project asked the owner about, newest first, and how each went.",
     "inputSchema": {"type": "object", "properties": {}}},
]


def _dump(value) -> str:
    text = json.dumps(value, ensure_ascii=False, default=str)
    return text if len(text) <= MAX_TEXT else text[:MAX_TEXT] + " ... (cut: ask for fewer rows or fields)"


def _doctype(args: dict, allowed: set[str]) -> str:
    doctype = str(args.get("doctype") or "").strip()
    if doctype not in allowed:
        raise ErpError(f"You can't use {doctype or 'that DocType'} here. You can use: {', '.join(sorted(allowed))}.")
    return doctype


# A field name as ERPNext has them. Anything else (cmd, data, doc, run_method...) would be read by Frappe as an
# instruction rather than a field, so it is refused, not just dropped.
_FIELD = re.compile(r"^[a-z][a-z0-9_]{0,63}$")
RESERVED = {"cmd", "data", "doc", "docs", "doctype", "method", "run_method", "args", "kwargs", "filters", "fields",
            "fieldname", "value", "values", "as_dict", "parent", "parenttype", "parentfield", "action"}
MAX_CHILD_ROWS = 300


def _scalar(value: object) -> bool:
    return value is None or isinstance(value, (str, int, float, bool))


def _fields(data: object, where: str) -> dict:
    if not isinstance(data, dict):
        raise ErpError(f"Give {where} as an object of field names and values.")
    out = {}
    for k, v in data.items():
        k = str(k)
        if k in erp.SYSTEM_FIELDS:
            continue  # docstatus, name, owner...: only ERPNext sets them
        if not _FIELD.match(k) or k in RESERVED:
            raise ErpError(f"\"{k}\" isn't a field you can set. Use the record's own field names only.")
        out[k] = v
    return out


def _clean(data: object) -> dict:
    """The bot's fields: plain values, or lists of child rows of plain values. Nested objects, request words such as
    cmd or data, and the fields only ERPNext sets (docstatus, name, owner...) never reach ERPNext."""
    out = {}
    for k, v in _fields(data, "data").items():
        if isinstance(v, list):
            if len(v) > MAX_CHILD_ROWS:
                raise ErpError(f"Too many rows in {k} (at most {MAX_CHILD_ROWS}).")
            rows = []
            for row in v:
                row = _fields(row, f"each row of {k}")
                if not all(_scalar(x) for x in row.values()):
                    raise ErpError(f"A row of {k} has a value that isn't plain text or a number.")
                rows.append(row)
            out[k] = rows
        elif _scalar(v):
            out[k] = v
        else:
            raise ErpError(f"{k} must be plain text, a number, or a list of rows.")
    return out


def _tidy(doc: dict) -> dict:
    """A record without ERPNext's housekeeping fields, so the bot reads what matters."""
    skip = {"owner", "modified_by", "creation", "idx", "doctype", "parent", "parentfield", "parenttype", "_user_tags",
            "_comments", "_assign", "_liked_by", "_seen"}

    def keep(d: dict) -> dict:
        return {k: (v if not isinstance(v, list) else [keep(r) if isinstance(r, dict) else r for r in v])
                for k, v in d.items() if k not in skip and v not in (None, "", [], 0.0) or k in ("docstatus", "name")}

    return keep(doc)


def call_tool(project_id: str, key: str, name: str, args: dict) -> tuple[str, bool]:
    try:
        if name == "erp_requests":
            asks = [{k: r[k] for k in ("id", "doctype", "docname", "summary", "status", "result", "link")}
                    for r in erp.requests(project_id, limit=30)]
            return (_dump(asks) if asks else "You haven't asked the owner about any draft yet."), False
        client = erp.bot_client(project_id)
        row = erp.get_system(project_id)
        url = row.url if row else ""
        if name == "erp_find":
            doctype = _doctype(args, erp.READABLE)
            fields = [str(f) for f in (args.get("fields") or ["name"])][:30]
            limit = max(1, min(int(args.get("limit") or 20), MAX_ROWS))
            found = client.find(doctype, args.get("filters") or None, fields, limit, str(args.get("order_by") or ""))
            return (_dump(found) if found else f"No {doctype} matches."), False
        if name == "erp_get":
            doctype = _doctype(args, erp.READABLE)
            doc = client.get(doctype, str(args.get("name") or ""))
            return _dump({**_tidy(doc), "link": erp.link(url, doctype, doc.get("name", ""))}), False
        if name == "erp_report":
            report = str(args.get("report") or "")
            if report not in erp.REPORTS:
                return f"There's no report called {report}. Reports: {', '.join(erp.REPORTS)}.", True
            filters = dict(args.get("filters") or {})
            filters.setdefault("company", row.company if row else "")
            found = client.report(report, filters)
            columns = [c.get("fieldname") or c.get("label") for c in found.get("columns") or [] if isinstance(c, dict)]
            limit = max(1, min(int(args.get("limit") or 50), MAX_ROWS * 2))
            rows = []
            for r in (found.get("result") or [])[:limit]:
                if isinstance(r, dict):
                    rows.append({k: v for k, v in r.items() if v not in (None, "", 0, 0.0)})
                elif isinstance(r, list):
                    rows.append({c: v for c, v in zip(columns, r) if v not in (None, "", 0, 0.0)})
            return _dump({"report": report, "rows": rows, "total_rows": len(found.get("result") or [])}), False
        if name == "erp_create":
            doctype = _doctype(args, erp.MASTERS | erp.DRAFTS)
            data = _clean(args.get("data"))
            if doctype in erp.DRAFTS:
                data["docstatus"] = 0
                if row and row.company:
                    data.setdefault("company", row.company)
            doc = client.insert(doctype, {"doctype": doctype, **data})
            made = {"name": doc.get("name"), "docstatus": doc.get("docstatus"),
                    "link": erp.link(url, doctype, doc.get("name", ""))}
            for field in ("grand_total", "currency", "outstanding_amount", "status"):
                if doc.get(field) not in (None, ""):
                    made[field] = doc[field]
            note = " It's a draft: ask the owner with erp_ask_approval when it's ready." if doctype in erp.DRAFTS else ""
            return f"Saved {doctype} {doc.get('name')}.{note} " + _dump(made), False
        if name == "erp_update":
            doctype = _doctype(args, erp.MASTERS | erp.DRAFTS)
            docname = str(args.get("name") or "")
            data = _clean(args.get("data"))
            if doctype in erp.DRAFTS:
                now = client.get(doctype, docname)
                if int(now.get("docstatus") or 0) != 0:
                    return (f"{doctype} {docname} is final or cancelled, so it can't be changed. Tell the owner what "
                            "should change: they can cancel and amend it in ERPNext."), True
                # Stackee's own guard, sent with the change: still a draft, and still the version just checked.
                # If it was submitted or saved in between, ERPNext refuses the change instead of applying it.
                data = {**data, "docstatus": 0, "modified": now.get("modified")}
            doc = client.update(doctype, docname, data)
            return f"Changed {doctype} {docname}. " + _dump({"name": doc.get("name"), "docstatus": doc.get("docstatus"),
                                                             "grand_total": doc.get("grand_total")}), False
        if name == "erp_ask_approval":
            doctype = _doctype(args, erp.DRAFTS)
            request = erp.ask(project_id, key, doctype, str(args.get("name") or ""), str(args.get("why") or ""))
            return (f"Asked the owner (request {request.id}): \"{request.summary}\". Stackee submits it when they "
                    "approve; nothing else to do now. Say in your report that it waits for their OK."), False
        return f"There's no tool called {name}.", True
    except ErpError as e:
        return f"ERPNext said: {e}", True
    except (TypeError, ValueError) as e:
        return f"That didn't work: {e}", True


def _answer(request: dict, project_id: str, key: str) -> dict | None:
    method, rid = request.get("method"), request.get("id")
    if rid is None:
        return None
    if method == "initialize":
        asked = (request.get("params") or {}).get("protocolVersion")
        result = {"protocolVersion": asked or VERSION, "capabilities": {"tools": {}},
                  "serverInfo": {"name": "stackee-erp", "version": "1.0.0"}}
    elif method == "ping":
        result = {}
    elif method == "tools/list":
        result = {"tools": TOOLS}
    elif method == "tools/call":
        params = request.get("params") or {}
        args = params.get("arguments") if isinstance(params.get("arguments"), dict) else {}
        try:
            text, failed = call_tool(project_id, key, str(params.get("name") or ""), args)
        except Exception as e:
            text, failed = f"Stackee couldn't do that: {type(e).__name__}.", True
        result = {"content": [{"type": "text", "text": text}], "isError": failed}
    else:
        return {"jsonrpc": "2.0", "id": rid, "error": {"code": -32601, "message": f"Unknown method {method}"}}
    return {"jsonrpc": "2.0", "id": rid, "result": result}


def serve(argv: list[str]) -> None:
    """stdio MCP server for one bot's run: --project <id> --bot <key>."""
    opts = dict(zip(argv[::2], argv[1::2]))
    project_id, key = opts.get("--project", ""), opts.get("--bot", "")
    sys.stdin.reconfigure(encoding="utf-8")  # type: ignore[union-attr]
    sys.stdout.reconfigure(encoding="utf-8")  # type: ignore[union-attr]
    out = threading.Lock()
    calls: list[threading.Thread] = []

    def reply(request: dict) -> None:
        answer_ = _answer(request, project_id, key)
        if answer_ is not None:
            with out:
                sys.stdout.write(json.dumps(answer_, ensure_ascii=False, default=str) + "\n")
                sys.stdout.flush()

    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            request = json.loads(line)
        except ValueError:
            continue
        if request.get("method") == "tools/call":
            worker = threading.Thread(target=reply, args=(request,), daemon=True)
            worker.start()
            calls.append(worker)
        else:
            reply(request)
    for worker in calls:
        worker.join(120)
