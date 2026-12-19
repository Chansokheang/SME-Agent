"""A project's ERP (erp.py, erp_bot.py, erp_client.py): bots only ever make drafts, the owner's Approve is what
makes an entry final, and a draft that changed after the bot asked is not submitted."""

import io
import json
import tempfile
import unittest
import urllib.error
from unittest import mock

from fastapi import HTTPException
from sqlmodel import Session, SQLModel, create_engine, select

from app import custom_bots, db, erp, erp_bot, owner_inbox, secrets_store
from app.db import ErpSystem, Project
from app.erp_client import ErpError, explain


class FakeErp:
    """Stands in for ERPNext: records what was saved and submitted."""

    def __init__(self):
        self.docs: dict[tuple[str, str], dict] = {}
        self.inserted: list[tuple[str, dict]] = []
        self.updated: list[tuple[str, str, dict]] = []
        self.submitted: list[tuple[str, str]] = []
        self.n = 0

    def find(self, doctype, filters=None, fields=None, limit=20, order_by="", start=0):
        return [{"name": n} for (d, n) in self.docs if d == doctype][:limit]

    def get(self, doctype, name):
        if (doctype, name) not in self.docs:
            raise ErpError(f"{doctype} {name} not found", 404, "DoesNotExistError")
        return dict(self.docs[(doctype, name)])

    def insert(self, doctype, doc):
        self.n += 1
        name = f"{doctype[:3].upper()}-{self.n}"
        saved = {**doc, "name": name, "docstatus": doc.get("docstatus", 0), "modified": f"m{self.n}",
                 "grand_total": sum(i.get("qty", 0) * i.get("rate", 0) for i in doc.get("items", []))}
        self.docs[(doctype, name)] = saved
        self.inserted.append((doctype, doc))
        return saved

    def update(self, doctype, name, values):
        doc = self.docs[(doctype, name)]
        if "modified" in values and values["modified"] != doc["modified"]:  # as Frappe checks on save
            raise ErpError("Document has been modified after you have opened it", 417, "TimestampMismatchError")
        if "docstatus" in values and values["docstatus"] != doc.get("docstatus", 0):
            raise ErpError("Cannot change docstatus", 417, "DocstatusTransitionError")
        self.updated.append((doctype, name, values))
        self.n += 1
        self.docs[(doctype, name)].update({**values, "modified": f"m{self.n}"})
        return self.docs[(doctype, name)]

    def submit(self, doctype, name, doc=None):
        if doc is not None and doc.get("modified") != self.docs[(doctype, name)]["modified"]:
            raise ErpError("Document has been modified after you have opened it", 417, "TimestampMismatchError")
        self.submitted.append((doctype, name))
        self.docs[(doctype, name)]["docstatus"] = 1
        return self.docs[(doctype, name)]

    def report(self, name, filters):
        return {"columns": [{"fieldname": "party"}, {"fieldname": "outstanding"}],
                "result": [["Cafe Mora", 120000], ["Cafe Luna", 0]], "filters": filters}


class Base(unittest.TestCase):
    def setUp(self):
        folder = tempfile.mkdtemp()
        self.engine = create_engine(f"sqlite:///{folder}/t.db", connect_args={"check_same_thread": False})
        SQLModel.metadata.create_all(self.engine)
        self.fake = FakeErp()
        self.patches = [mock.patch.object(m, "engine", self.engine) for m in (erp, owner_inbox, custom_bots, db)]
        self.patches += [mock.patch.object(erp, "bot_client", lambda pid: self.fake),
                         mock.patch.object(erp, "owner_client", lambda pid: self.fake)]
        for p in self.patches:
            p.start()
        with Session(self.engine) as s:
            s.add(Project(id="p1", name="Test Bakery"))
            s.add(ErpSystem(project_id="p1", kind="local", url="http://127.0.0.1:18300", status="ready",
                            company="Test Bakery", currency="KRW",
                            encrypted_bot_key=secrets_store.encrypt("k:s"), encrypted_owner_key=secrets_store.encrypt("o:s")))
            s.commit()

    def tearDown(self):
        for p in reversed(self.patches):
            p.stop()

    def tool(self, tool_name, **args):
        return erp_bot.call_tool("p1", "agent-erp-bookkeeper", tool_name, args)

    def bill(self, **extra):
        text, failed = self.tool("erp_create", doctype="Purchase Invoice", data={
            "supplier": "Flour Co", "bill_no": "F-1", "items": [{"item_code": "FLOUR", "qty": 4, "rate": 32000}], **extra})
        self.assertFalse(failed, text)
        return json.loads(text[text.index("{"):])["name"]


class BotsMakeDraftsOnly(Base):
    def test_a_new_entry_is_always_a_draft(self):
        name = self.bill(docstatus=1)
        doctype, doc = self.fake.inserted[-1]
        self.assertEqual(doc["docstatus"], 0)
        self.assertEqual(doc["company"], "Test Bakery")
        self.assertEqual(self.fake.docs[("Purchase Invoice", name)]["docstatus"], 0)

    def test_system_fields_are_dropped_in_child_rows_too(self):
        self.bill(name="X", owner="someone", items=[{"item_code": "A", "qty": 1, "rate": 1, "docstatus": 1, "name": "r"}])
        _, doc = self.fake.inserted[-1]
        self.assertNotIn("name", doc)
        self.assertNotIn("owner", doc)
        self.assertEqual(doc["items"], [{"item_code": "A", "qty": 1, "rate": 1}])

    def test_update_carries_only_stackees_draft_guard(self):
        """The bot's docstatus is dropped; Stackee sends docstatus 0 and the version it checked."""
        name = self.bill()
        checked = self.fake.docs[("Purchase Invoice", name)]["modified"]
        self.tool("erp_update", doctype="Purchase Invoice", name=name, data={"docstatus": 1, "remarks": "ok"})
        self.assertEqual(self.fake.updated[-1][2], {"remarks": "ok", "docstatus": 0, "modified": checked})
        self.assertEqual(self.fake.docs[("Purchase Invoice", name)]["docstatus"], 0)

    def test_a_submit_between_check_and_change_is_refused(self):
        name = self.bill()
        real_get = self.fake.get

        def get_then_owner_submits(doctype, docname):
            doc = real_get(doctype, docname)
            self.fake.docs[(doctype, docname)].update(docstatus=1, modified="submitted")
            return doc

        with mock.patch.object(self.fake, "get", get_then_owner_submits):
            text, failed = self.tool("erp_update", doctype="Purchase Invoice", name=name, data={"remarks": "late"})
        self.assertTrue(failed)
        self.assertEqual(self.fake.updated, [])

    def test_a_final_entry_cant_be_changed(self):
        name = self.bill()
        self.fake.docs[("Purchase Invoice", name)]["docstatus"] = 1
        text, failed = self.tool("erp_update", doctype="Purchase Invoice", name=name, data={"remarks": "x"})
        self.assertTrue(failed)
        self.assertIn("final", text)
        self.assertEqual(self.fake.updated, [])

    def test_no_tool_submits_cancels_or_deletes(self):
        names = {t["name"] for t in erp_bot.TOOLS}
        self.assertFalse({n for n in names if any(w in n for w in ("submit", "cancel", "delete"))})
        text, failed = self.tool("erp_submit", doctype="Purchase Invoice", name="X")
        self.assertTrue(failed)
        self.assertEqual(self.fake.submitted, [])

    def test_request_words_and_nested_objects_are_refused(self):
        """Frappe reads cmd, data or doc in a request as instructions: a bot can't smuggle a submit through them."""
        name = self.bill()
        for data in ({"cmd": "frappe.client.submit"}, {"data": {"docstatus": 1}}, {"doc": {"doctype": "User"}},
                     {"remarks": {"nested": 1}}, {"items": [{"item_code": "A", "extra": {"x": 1}}]},
                     {"Bad-Field": 1}, {"items": [{"cmd": "x"}]}):
            text, failed = self.tool("erp_update", doctype="Purchase Invoice", name=name, data=data)
            self.assertTrue(failed, data)
            text, failed = self.tool("erp_create", doctype="Supplier", data={"supplier_name": "X", **data})
            self.assertTrue(failed, data)
        self.assertEqual(self.fake.updated, [])
        self.assertEqual(len(self.fake.inserted), 1)

    def test_doctypes_outside_the_lists_are_refused(self):
        for doctype in ("User", "System Settings", "Accounts Settings"):
            text, failed = self.tool("erp_find", doctype=doctype)
            self.assertTrue(failed, doctype)
        text, failed = self.tool("erp_create", doctype="Company", data={"company_name": "X"})
        self.assertTrue(failed)
        self.assertEqual(self.fake.inserted, [])

    def test_reports_only_from_the_list_and_with_the_company(self):
        text, failed = self.tool("erp_report", report="Accounts Receivable", filters={"report_date": "2026-12-18"})
        self.assertFalse(failed, text)
        self.assertIn("Cafe Mora", text)
        self.assertNotIn("Cafe Luna\", \"outstanding", text)
        text, failed = self.tool("erp_report", report="Anything")
        self.assertTrue(failed)


class OwnerApproves(Base):
    def test_ask_then_approve_submits(self):
        name = self.bill()
        text, failed = self.tool("erp_ask_approval", doctype="Purchase Invoice", name=name, why="From the 18 Dec email")
        self.assertFalse(failed, text)
        waiting = erp.asking()
        self.assertEqual(len(waiting), 1)
        self.assertIn("Flour Co", waiting[0]["summary"])
        self.assertIn("4 x FLOUR at 32,000", waiting[0]["summary"])
        self.assertEqual(self.fake.submitted, [])
        result = erp.decide(waiting[0]["id"], True)
        self.assertEqual(result["status"], "done")
        self.assertEqual(self.fake.submitted, [("Purchase Invoice", name)])
        self.assertEqual(erp.asking(), [])

    def test_decline_leaves_the_draft(self):
        name = self.bill()
        self.tool("erp_ask_approval", doctype="Purchase Invoice", name=name, why="x")
        result = erp.decide(erp.asking()[0]["id"], False)
        self.assertEqual(result["status"], "declined")
        self.assertEqual(self.fake.submitted, [])

    def test_a_draft_changed_after_asking_is_not_submitted(self):
        name = self.bill()
        self.tool("erp_ask_approval", doctype="Purchase Invoice", name=name, why="x")
        self.tool("erp_update", doctype="Purchase Invoice", name=name, data={"items": [{"item_code": "FLOUR", "qty": 9, "rate": 1}]})
        result = erp.decide(erp.asking()[0]["id"], True)
        self.assertEqual(result["status"], "gone")
        self.assertEqual(self.fake.submitted, [])

    def test_asking_again_closes_the_old_request(self):
        """An Approve on a screen still showing the first request can't submit what the draft says now."""
        name = self.bill()
        self.tool("erp_ask_approval", doctype="Purchase Invoice", name=name, why="x")
        first = erp.asking()[0]["id"]
        self.tool("erp_update", doctype="Purchase Invoice", name=name, data={"remarks": "fixed"})
        self.tool("erp_ask_approval", doctype="Purchase Invoice", name=name, why="again")
        self.assertEqual(erp.decide(first, True)["status"], "gone")
        self.assertEqual(self.fake.submitted, [])
        waiting = erp.asking()
        self.assertEqual(len(waiting), 1)
        self.assertEqual(erp.decide(waiting[0]["id"], True)["status"], "done")

    def test_a_save_between_check_and_submit_is_not_submitted(self):
        name = self.bill()
        self.tool("erp_ask_approval", doctype="Purchase Invoice", name=name, why="x")
        real_get = self.fake.get

        def get_then_someone_saves(doctype, docname):
            doc = real_get(doctype, docname)
            self.fake.docs[(doctype, docname)]["modified"] = "someone-else"
            return doc

        with mock.patch.object(self.fake, "get", get_then_someone_saves):
            result = erp.decide(erp.asking()[0]["id"], True)
        self.assertEqual(result["status"], "gone")
        self.assertEqual(self.fake.submitted, [])

    def test_a_submit_cut_off_by_a_restart_is_settled_from_erpnext(self):
        name = self.bill()
        self.tool("erp_ask_approval", doctype="Purchase Invoice", name=name, why="x")
        rid = erp.asking()[0]["id"]
        erp._move(rid, "submitting")
        erp._settle([rid])
        self.assertEqual(erp.asking()[0]["id"], rid)  # still a draft: asked again, never submitted blindly
        erp._move(rid, "submitting")
        self.fake.docs[("Purchase Invoice", name)]["docstatus"] = 1
        erp._settle([rid])
        self.assertEqual(erp.requests("p1")[0]["status"], "done")

    def test_a_second_answer_changes_nothing(self):
        name = self.bill()
        self.tool("erp_ask_approval", doctype="Purchase Invoice", name=name, why="x")
        rid = erp.asking()[0]["id"]
        erp.decide(rid, False)
        self.assertEqual(erp.decide(rid, True)["status"], "declined")
        self.assertEqual(self.fake.submitted, [])

    def test_only_drafts_can_be_asked_about(self):
        name = self.bill()
        self.fake.docs[("Purchase Invoice", name)]["docstatus"] = 1
        text, failed = self.tool("erp_ask_approval", doctype="Purchase Invoice", name=name, why="x")
        self.assertTrue(failed)
        text, failed = self.tool("erp_ask_approval", doctype="Supplier", name="Flour Co", why="x")
        self.assertTrue(failed)

    def test_it_shows_in_the_owners_list(self):
        name = self.bill()
        self.tool("erp_ask_approval", doctype="Purchase Invoice", name=name, why="From email")
        with Session(self.engine) as s:
            items = owner_inbox._erp_asks({"p1": s.get(Project, "p1")})
        self.assertEqual(items[0]["kind"], "erp")
        self.assertTrue(items[0]["link"].endswith(f"/app/purchase-invoice/{name}"))

    def test_unknown_request(self):
        with self.assertRaises(HTTPException):
            erp.decide(999, True)


class Setup(Base):
    def test_not_ready_says_so(self):
        erp._save("p1", status="starting", step="Making the ERPNext site")
        self.assertIn("still being set up", erp._not_ready_text(erp.get_system("p1")))
        self.assertIn("starts it by itself", erp._not_ready_text(None))  # on a PC: never "go add it"
        with mock.patch.object(erp.settings, "hosted", True):
            self.assertIn("connects the ERPNext they have", erp._not_ready_text(None))

    def test_setup_args_for_korea(self):
        row = ErpSystem(project_id="x", company="Test Bakery", country="Korea, Republic of", currency="KRW")
        args = erp._setup_args(row, "2026-01-01")
        self.assertEqual(args["timezone"], "Asia/Seoul")
        self.assertEqual(args["fy_end_date"], "2026-12-31")
        self.assertEqual(args["company_abbr"], "TB")
        self.assertEqual(erp._country("South Korea"), "Korea, Republic of")

    def test_sales_tax_accounts_and_templates_once(self):
        """Korea's standard chart has no VAT account: setup adds input and output VAT and a template for each."""
        docs = []

        class Admin:
            def call(self, path, form):
                if path.endswith("get_value"):
                    f = form["filters"]
                    if form["doctype"] == "Account" and f.get("is_group") == 1:
                        return {"name": "Duties and Taxes - TB"}
                    for d in docs:
                        if d["doctype"] == form["doctype"] and all(d.get(k) == v for k, v in f.items()):
                            return {"name": d["name"]}
                    return None
                doc = dict(form["doc"], name=f"{form['doc'].get('account_name') or form['doc']['title']} - TB")
                docs.append(doc)
                return doc

        row = ErpSystem(project_id="x", company="Test Bakery", country="Korea, Republic of", currency="KRW")
        erp._sales_tax(Admin(), row)
        erp._sales_tax(Admin(), row)
        self.assertEqual(sorted(d["name"] for d in docs if d["doctype"] == "Account"), ["VAT Input - TB", "VAT Output - TB"])
        templates = {d["doctype"]: d for d in docs if d["doctype"] != "Account"}
        self.assertEqual(len(templates), 2)
        self.assertEqual(templates["Purchase Taxes and Charges Template"]["taxes"][0]["account_head"], "VAT Input - TB")
        self.assertEqual(templates["Sales Taxes and Charges Template"]["taxes"][0]["rate"], 10)
        erp._sales_tax(Admin(), ErpSystem(project_id="y", company="U", country="United States", currency="USD"))
        self.assertEqual(len(docs), 4)  # no national VAT: nothing added

    def test_a_bot_with_the_switch_gets_the_tools(self):
        with Session(self.engine) as s:
            project = s.get(Project, "p1")
            project.team_config = json.dumps({"view": {"custom": [{"id": "agent-erp-bookkeeper", "name": "Bookkeeper"}],
                                                       "tools": {"agent-erp-bookkeeper": {"erp": True}}}})
            s.add(project)
            s.commit()
        with mock.patch.object(custom_bots, "_project", lambda pid: Session(self.engine).get(Project, pid)):
            stage = custom_bots.stage("p1", "agent-erp-bookkeeper")
        self.assertIn('"erp"', stage.mcp_config)
        self.assertIn("mcp__erp", stage.allowed_tools)
        self.assertIn("DRAFTS only", stage.extra_prompt)

    def test_open_signed_in_gives_erpnexts_one_time_link_on_its_own_address(self):
        said = "http://frontend/api/method/frappe.www.login.login_via_key?key=abc123def4567890\n"
        with mock.patch.object(erp, "_compose", return_value=(0, said)) as compose:
            url = erp.open_signed_in("p1")["url"]
        self.assertEqual(url, "http://127.0.0.1:18300/api/method/frappe.www.login.login_via_key?key=abc123def4567890")
        self.assertIn("frappe.www.login._generate_temporary_login_link", compose.call_args.args)
        with mock.patch.object(erp, "_compose", return_value=(1, "error")):
            with self.assertRaises(HTTPException):
                erp.open_signed_in("p1")
        erp._save("p1", kind="own")
        with self.assertRaises(HTTPException) as e:
            erp.open_signed_in("p1")
        self.assertEqual(e.exception.status_code, 404)

    def test_stop_claims_it_first(self):
        """Stop and Start again at the same moment: only one of them runs."""
        erp._save("p1", kind="local", status="ready")
        seen = []

        def compose(project_id, *args, **kw):
            seen.append(erp.get_system("p1").status)
            with self.assertRaises(HTTPException) as e:  # a second stop while this one runs
                erp.stop("p1")
            self.assertEqual(e.exception.status_code, 409)
            self.assertEqual(erp.retry("p1")["status"], "stopping")  # Start again does nothing meanwhile
            return 0, ""

        with mock.patch.object(erp, "_compose", compose), mock.patch.object(erp.threading, "Thread") as thread:
            self.assertEqual(erp.stop("p1")["status"], "stopped")
        self.assertEqual(seen, ["stopping"])
        thread.assert_not_called()

    def test_hosted_cant_start_one(self):
        with mock.patch.object(erp.settings, "hosted", True):
            with self.assertRaises(HTTPException) as e:
                erp.start("p1", erp.StartBody(company="Test Bakery"))
        self.assertEqual(e.exception.status_code, 403)


class StartsForTheTeam(Base):
    """An ERP team gets its ERPNext without the owner finding a button: its first ERP task starts it."""

    def test_company_country_and_year_come_from_the_owners_words(self):
        body = erp.guess_start("Sunrise Bakery ERP", "I run a small bakery in Seoul called Sunrise Bakery. "
                               "Our financial year starts in January.")
        self.assertEqual((body.company, body.country, body.currency), ("Sunrise Bakery", "Korea, Republic of", "KRW"))
        self.assertTrue(body.fy_start.endswith("-01-01"))
        body = erp.guess_start("Mekong Cafe", "A cafe in Phnom Penh, Cambodia")
        self.assertEqual((body.company, body.country, body.currency), ("Mekong Cafe", "Cambodia", "USD"))
        self.assertEqual(erp.guess_start("Shop", "").country, "Korea, Republic of")

    def test_starts_once_and_not_online(self):
        with Session(self.engine) as s:
            s.add(Project(id="p2", name="Sunrise Bakery ERP"))
            s.commit()
        with mock.patch.object(erp, "_bring_up") as up, mock.patch.object(erp, "_free_port", return_value=18301), \
                mock.patch.object(erp.threading, "Thread") as thread:
            row = erp.start_for_team("p2", "a bakery in Seoul")
            again = erp.start_for_team("p2", "a bakery in Seoul")
        self.assertEqual((row.status, row.company, row.url), ("starting", "Sunrise Bakery", "http://127.0.0.1:18301"))
        self.assertEqual(again.id if hasattr(again, "id") else again.project_id, row.project_id)
        self.assertEqual(thread.call_count, 1)
        up.assert_not_called()  # it runs in the thread
        with Session(self.engine) as s:
            s.add(Project(id="p3", name="Online ERP"))
            s.commit()
        with mock.patch.object(erp.settings, "hosted", True):
            self.assertIsNone(erp.start_for_team("p3"))

    def test_erp_tasks_wait_while_it_starts(self):
        from app import lead

        with Session(self.engine) as s:
            project = s.get(Project, "p1")
        with mock.patch.object(custom_bots, "tools", return_value={"erp": True}), \
                mock.patch.object(lead, "engine", self.engine):
            self.assertEqual(lead._erp_wait("p1", project, "agent-erp-setup"), "")  # ready: go
            erp._save("p1", status="starting", step="Starting ERPNext")
            self.assertEqual(lead._erp_wait("p1", project, "agent-erp-setup"), lead.ERP_STARTING + " (Starting ERPNext)")
        with mock.patch.object(custom_bots, "tools", return_value={"erp": False}):
            self.assertEqual(lead._erp_wait("p1", project, "designer"), "")


class NewTeamFollowed(Base):
    def test_a_new_teams_card_follows_its_work_in_the_chiefs_chat(self):
        from app import chief
        from app.db import ChiefMessage, Message

        with Session(self.engine) as s:
            s.add(Message(project_id="p1", stage_key="00-lead", role="user", content="- a bakery in Seoul"))
            s.add(ChiefMessage(role="chief", content="Made it", cards=json.dumps([
                {"type": "handover", "status": "done", "handover": "pending", "name": "Test Bakery", "project": "p1",
                 "brief": "- a bakery", "bots": [], "choice": "ready"}])))
            s.commit()
            brief = s.exec(select(Message)).first().id
            row = s.exec(select(ChiefMessage)).first().id
        with mock.patch.object(chief, "engine", self.engine):
            chief.handed(row, 0, True)
            with Session(self.engine) as s:
                card = chief._cards_of(s.get(ChiefMessage, row))[0]
        self.assertEqual(card["thread"], brief)
        self.assertTrue(chief.follows(card))
        self.assertFalse(chief.follows({"type": "handover", "project": "p1"}))


class Connect(Base):
    def test_no_login_in_the_address(self):
        with Session(self.engine) as s:
            s.add(Project(id="p2", name="Other"))
            s.commit()
        for url in ("https://user:pass@erp.example.com", "https://erp.example.com/?key=abc"):
            with self.assertRaises(HTTPException) as e:
                erp.connect("p2", erp.ConnectBody(url=url, api_key="kkkkk", api_secret="sssss"))
            self.assertEqual(e.exception.status_code, 400)


class ClientErrors(unittest.TestCase):
    def test_no_piece_of_a_secret_survives(self):
        """Not when the message is cut short, nor when one secret starts with another."""
        from app import erp_client

        for key, secret, message in (("akey12345", "secret67890", "x" * 595 + "secret67890"),
                                     ("abcde", "abcdeXYZ12", "echo abcdeXYZ12 and abcde")):
            client = erp_client.Client("http://127.0.0.1:1", key, secret)
            body = json.dumps({"message": message}).encode()
            error = urllib.error.HTTPError("http://x", 401, "no", {}, io.BytesIO(body))
            with mock.patch.object(erp_client.urllib.request, "urlopen", side_effect=error):
                with self.assertRaises(ErpError) as e:
                    client.whoami()
            self.assertNotIn("secre", str(e.exception))
            self.assertNotIn("XYZ12", str(e.exception))

    def test_keys_never_appear_in_an_error(self):
        from app import erp_client

        client = erp_client.Client("http://127.0.0.1:1", "akey12345", "secret67890")
        body = json.dumps({"message": "Rejected Authorization: token akey12345:secret67890"}).encode()
        error = urllib.error.HTTPError("http://x", 401, "no", {}, io.BytesIO(body))
        with mock.patch.object(erp_client.urllib.request, "urlopen", side_effect=error):
            with self.assertRaises(ErpError) as e:
                client.whoami()
        self.assertNotIn("secret67890", str(e.exception))
        self.assertNotIn("akey12345", str(e.exception))

    def test_server_messages_become_plain_text(self):
        body = json.dumps({"exc_type": "ValidationError", "_server_messages": json.dumps(
            [json.dumps({"message": "Supplier Invoice No exists in Purchase Invoice <a href='/x'>ACC-PINV-1</a>"})])})
        e = explain(417, body.encode())
        self.assertEqual(str(e), "Supplier Invoice No exists in Purchase Invoice ACC-PINV-1")
        self.assertEqual(e.kind, "ValidationError")

    def test_no_body_gives_a_status_message(self):
        self.assertIn("API key", str(explain(401, b"")))


if __name__ == "__main__":
    unittest.main()
