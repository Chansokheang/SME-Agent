"""The bots' computer (app/sandbox.py) and its proxy (pipeline/templates/sandbox/proxy.py), without Docker."""
import importlib.util
import tempfile
import unittest
from pathlib import Path

from app import sandbox

_spec = importlib.util.spec_from_file_location("sandbox_proxy", sandbox.IMAGE_DIR / "proxy.py")
proxy = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(proxy)


class FolderTests(unittest.TestCase):
    def test_inside_the_project(self):
        self.assertEqual(sandbox.folder_in_box(""), "/work")
        self.assertEqual(sandbox.folder_in_box("."), "/work")
        self.assertEqual(sandbox.folder_in_box("site"), "/work/site")
        self.assertEqual(sandbox.folder_in_box("repo\\src"), "/work/repo/src")
        self.assertEqual(sandbox.folder_in_box("/work/service"), "/work/service")

    def test_never_outside(self):
        for bad in ("..", "../x", "site/../../etc", "repo/.."):
            self.assertIsNone(sandbox.folder_in_box(bad), bad)


class OutputTests(unittest.TestCase):
    def test_short_output_kept(self):
        self.assertEqual(sandbox.trim("ok"), "ok")

    def test_long_output_keeps_start_and_end(self):
        text = "A" * 5000 + "B" * 20000 + "C" * 5000
        out = sandbox.trim(text)
        self.assertTrue(out.startswith("A" * 100) and out.endswith("C" * 100))
        self.assertIn("characters left out", out)
        self.assertLess(len(out), sandbox.OUTPUT_HEAD + sandbox.OUTPUT_TAIL + 100)


class BoxTests(unittest.TestCase):
    def test_run_args_lock_the_box_down(self):
        with tempfile.TemporaryDirectory() as tmp:
            ws = Path(tmp)
            (ws / "site").mkdir()
            args = sandbox.run_args("abc123", ws)
        joined = " ".join(args)
        for flag in ("--cap-drop ALL", "--security-opt no-new-privileges", "--read-only", "--user 1000:1000",
                     f"--network {sandbox.NETWORK}", "--pids-limit 512", "--memory 4g"):
            self.assertIn(flag, joined)
        self.assertIn(f"type=bind,source={ws},target=/work", joined)
        self.assertIn("target=/work/site/node_modules", joined)
        self.assertNotIn("/var/run/docker.sock", joined)
        self.assertNotIn("--privileged", joined)
        self.assertNotIn("target=/work/repo", joined)  # no repo folder: no volume for it

    def test_names_need_safe_ids(self):
        with self.assertRaises(ValueError):
            sandbox.name("../evil")
        with self.assertRaises(ValueError):
            sandbox.home("ok", "bad key!")


class ProxyTests(unittest.TestCase):
    def test_only_public_addresses(self):
        for good in ("8.8.8.8", "104.16.0.1", "2606:4700::1111"):
            self.assertTrue(proxy.public(good), good)
        for bad in ("127.0.0.1", "10.0.0.5", "172.17.0.1", "192.168.65.254", "169.254.169.254", "0.0.0.0",
                    "::1", "fe80::1", "fd00::1", "::ffff:127.0.0.1", "224.0.0.1", "100.64.0.1", "not-an-ip"):
            self.assertFalse(proxy.public(bad), bad)

    def test_split_target(self):
        self.assertEqual(proxy.split_target("example.com:443", 443), ("example.com", 443))
        self.assertEqual(proxy.split_target("Example.com", 80), ("example.com", 80))
        self.assertEqual(proxy.split_target("[2606:4700::1111]:443", 443), ("2606:4700::1111", 443))
        self.assertIsNone(proxy.split_target("example.com:abc", 80))

    def test_only_web_ports(self):
        self.assertEqual(proxy.PORTS, {80, 443})


if __name__ == "__main__":
    unittest.main()
