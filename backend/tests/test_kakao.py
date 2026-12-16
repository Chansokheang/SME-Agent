"""KakaoTalk (kakao_mcp.py, kakao_app.py): messages to friends, the sign-in with the owner's Kakao app,
and a friend's invite. No real Kakao: stand-ins."""

import json
import unittest
import urllib.parse
from unittest import mock

from sqlalchemy.pool import StaticPool
from sqlmodel import Session, SQLModel, create_engine

from app import connectors, kakao_app, kakao_mcp, secrets_store, service_signin
from app.db import Connector

FRIENDS = {"elements": [{"uuid": "u-mina", "profile_nickname": "Mina"}, {"uuid": "u-joon", "profile_nickname": "Joon"}],
           "after_url": None}


class Messages(unittest.TestCase):
    def setUp(self):
        self.sent: list[tuple[str, dict]] = []

        def call(path, form=None, query=None):
            if path == "/v1/api/talk/friends":
                return FRIENDS
            self.sent.append((path, form))
            return {"successful_receiver_uuids": json.loads(form["receiver_uuids"])} if "receiver_uuids" in form else {"result_code": 0}

        self.patch = mock.patch.object(kakao_mcp, "_call", side_effect=call)
        self.patch.start()

    def tearDown(self):
        self.patch.stop()

    def test_sends_to_a_friend_by_name_with_a_link(self):
        said = kakao_mcp._run("send_to_friends", {"friends": ["mina"], "text": "Invoice for May", "link": "https://drive.google.com/x",
                                                  "button": "Open invoice"})
        self.assertIn("Sent to 1 of 1", said)
        path, form = self.sent[0]
        self.assertEqual(json.loads(form["receiver_uuids"]), ["u-mina"])
        template = json.loads(form["template_object"])
        self.assertEqual(template["link"]["web_url"], "https://drive.google.com/x")
        self.assertEqual(template["button_title"], "Open invoice")

    def test_someone_who_never_allowed_it_is_named_not_guessed(self):
        with self.assertRaises(kakao_mcp.Trouble) as told:
            kakao_mcp._run("send_to_friends", {"friends": ["Sora"], "text": "hi"})
        self.assertIn("Mina, Joon", str(told.exception))
        self.assertEqual(self.sent, [])

    def test_long_text_goes_in_pieces_and_no_file_links_that_arent_web(self):
        kakao_mcp._run("send_to_me", {"text": "word " * 120})
        self.assertGreater(len(self.sent), 1)
        self.assertTrue(all(len(json.loads(f["template_object"])["text"]) <= 200 for _, f in self.sent))
        with self.assertRaises(kakao_mcp.Trouble):
            kakao_mcp._run("send_to_me", {"text": "x", "link": "file:///C:/invoice.pdf"})


class SignIn(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        SQLModel.metadata.create_all(self.engine)
        self.patches = [mock.patch.object(service_signin, "engine", self.engine), mock.patch.object(connectors, "engine", self.engine),
                        mock.patch.object(kakao_app, "engine", self.engine)]
        for p in self.patches:
            p.start()
        with Session(self.engine) as s:
            s.add(Connector(id="k1", name="KakaoTalk", transport="stdio", command="stackee-kakao",
                            keys=json.dumps(["KAKAO_REST_API_KEY", "KAKAO_CLIENT_SECRET"]),
                            encrypted_values=secrets_store.encrypt(json.dumps({"KAKAO_REST_API_KEY": "rest-key", "KAKAO_CLIENT_SECRET": "sec"}))))
            s.commit()
        self.request = mock.Mock(headers={"host": "localhost:8001"}, url=mock.Mock(scheme="http", netloc="localhost:8001"))

    def tearDown(self):
        for p in self.patches:
            p.stop()

    def row(self):
        with Session(self.engine) as s:
            return s.get(Connector, "k1")

    def test_signs_in_with_the_owners_kakao_app_and_keeps_the_name(self):
        c = self.row()
        self.assertTrue(service_signin.can_sign_in(c))
        url = service_signin.start(c, self.request)
        query = urllib.parse.parse_qs(urllib.parse.urlsplit(url).query)
        self.assertTrue(url.startswith(kakao_app.AUTHORIZE))
        self.assertEqual(query["client_id"], ["rest-key"])
        self.assertEqual(query["scope"], ["talk_message,friends,profile_nickname"])
        traded = {}

        def call(url, data=None, form=False, headers=None):
            traded.update(data)
            return 200, {}, {"access_token": "at", "refresh_token": "rt", "expires_in": 21599}

        with mock.patch.object(service_signin, "_call", side_effect=call), mock.patch.object(kakao_app, "nickname", return_value="Sok"):
            name = service_signin.finish(query["state"][0], "code-1")
        self.assertEqual(name, "KakaoTalk (Sok)")
        self.assertEqual(traded["client_secret"], "sec")
        self.assertNotIn("code_verifier", traded)
        self.assertEqual(service_signin.token(self.row()), "at")

    def test_stackees_own_kakao_app_when_the_owner_has_none(self):
        with Session(self.engine) as s:
            s.add(Connector(id="k2", name="KakaoTalk", transport="stdio", command="stackee-kakao", keys="[]"))
            s.commit()
            c = s.get(Connector, "k2")
        with mock.patch.object(kakao_app, "builtin", return_value={"id": "stackee-key", "secret": "s2"}):
            url = service_signin.start(c, self.request)
            self.assertEqual(urllib.parse.parse_qs(urllib.parse.urlsplit(url).query)["client_id"], ["stackee-key"])
            self.assertEqual(kakao_app.client(self.row())[0]["id"], "rest-key")  # the owner's own wins
            phone = mock.Mock(headers={"host": "abc.trycloudflare.com", "x-forwarded-proto": "https"},
                              url=mock.Mock(scheme="https", netloc="abc.trycloudflare.com"))
            with self.assertRaises(service_signin.SignInError):
                service_signin.start(c, phone)
        with mock.patch.object(kakao_app, "builtin", return_value=None), self.assertRaises(service_signin.SignInError):
            service_signin.start(c, self.request)

    def test_a_friends_invite_keeps_nothing(self):
        page = service_signin.callback(state=kakao_app.INVITE, code="their-code")
        self.assertIn(b"all set", page.body)
        self.assertFalse(service_signin.status(self.row())["signed_in"])


if __name__ == "__main__":
    unittest.main()
