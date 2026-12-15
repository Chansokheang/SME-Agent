import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from app import bot_browser, vault


class Sites(unittest.TestCase):
    def test_clean_site(self):
        self.assertEqual(vault.clean_site("https://www.LMS.example.ac.kr/login?x=1"), "lms.example.ac.kr")
        self.assertEqual(vault.clean_site("lms.example.ac.kr"), "lms.example.ac.kr")
        self.assertEqual(vault.clean_site("127.0.0.1:8080"), "127.0.0.1:8080")
        for bad in ("", "not a site", "javascript:alert(1)"):
            with self.subTest(bad=bad), self.assertRaises(vault.VaultError):
                vault.clean_site(bad)

    def test_matches_only_the_site_and_its_subdomains(self):
        site = "example.ac.kr"
        self.assertTrue(vault.site_matches(site, "https://example.ac.kr/login"))
        self.assertTrue(vault.site_matches(site, "https://login.example.ac.kr/"))
        self.assertTrue(vault.site_matches(site, "https://www.example.ac.kr/"))
        for url in ("https://example.ac.kr.evil.com/", "https://notexample.ac.kr/", "file:///example.ac.kr",
                    "https://evil.com/?next=example.ac.kr", ""):
            with self.subTest(url=url):
                self.assertFalse(vault.site_matches(site, url))

    def test_port_must_match_when_saved(self):
        self.assertTrue(vault.site_matches("127.0.0.1:8080", "http://127.0.0.1:8080/"))
        self.assertFalse(vault.site_matches("127.0.0.1:8080", "http://127.0.0.1:9090/"))


@unittest.skipUnless(sys.platform == "win32", "the vault key is locked with Windows' DPAPI")
class Store(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        root = Path(self.dir.name)
        self.patches = [patch.object(vault, "FILE", root / "vault.json"), patch.object(vault, "KEY_FILE", root / "vault.key")]
        for p in self.patches:
            p.start()
        vault._fernet.cache_clear()

    def tearDown(self):
        for p in self.patches:
            p.stop()
        vault._fernet.cache_clear()
        self.dir.cleanup()

    def test_values_are_sealed_and_never_listed(self):
        saved = vault.add("School", "https://lms.example.ac.kr", "someone", "a-long-test-value")
        on_disk = vault.FILE.read_text(encoding="utf-8") + vault.KEY_FILE.read_text(encoding="utf-8")
        self.assertNotIn("someone", on_disk)
        self.assertNotIn("a-long-test-value", on_disk)
        listed = json.dumps(vault.logins())
        self.assertNotIn("someone", listed)
        self.assertNotIn("sealed", listed)
        self.assertEqual(vault.find("school")["site"], "lms.example.ac.kr")
        self.assertEqual(vault.open_login(saved["id"]), ("someone", "a-long-test-value"))
        self.assertIsNotNone(vault.find("School")["last_used"])

    def test_key_file_is_locked_to_windows_not_a_plain_key(self):
        vault.add("A", "a.example.com", "u", "p")
        raw = vault.KEY_FILE.read_bytes()
        self.assertGreater(len(raw), 100)  # a DPAPI blob, much longer than a 44-byte Fernet key
        vault._fernet.cache_clear()
        self.assertEqual(vault.open_login(vault.find("A")["id"]), ("u", "p"))  # unlocks again after a restart

    def test_duplicate_names_and_missing_values_refused(self):
        vault.add("A", "a.example.com", "u", "p")
        with self.assertRaises(vault.VaultError):
            vault.add("a", "b.example.com", "u", "p")
        with self.assertRaises(vault.VaultError):
            vault.add("B", "b.example.com", "u", "")

    def test_remove(self):
        saved = vault.add("A", "a.example.com", "u", "p")
        self.assertTrue(vault.remove(saved["id"]))
        self.assertFalse(vault.remove(saved["id"]))
        with self.assertRaises(vault.VaultError):
            vault.open_login(saved["id"])

    def test_tool_lists_names_and_sites_only(self):
        self.assertIsNone(bot_browser.fill_spec())  # nothing saved: no tool
        vault.add("School", "lms.example.ac.kr", "someone", "a-long-test-value")
        spec = bot_browser.fill_spec()
        self.assertEqual(spec["name"], bot_browser.FILL_TOOL)
        self.assertIn('"School" for lms.example.ac.kr', spec["description"])
        self.assertNotIn("someone", json.dumps(spec))
        self.assertNotIn("a-long-test-value", json.dumps(spec))


class Api(unittest.TestCase):
    def test_bad_site_is_a_400(self):
        from fastapi import HTTPException

        with self.assertRaises(HTTPException) as caught:
            vault.add_login(vault.NewLogin(name="x", site="not a site", username="u", password="p"))
        self.assertEqual(caught.exception.status_code, 400)


if __name__ == "__main__":
    unittest.main()
