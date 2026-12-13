"""The final self-test's build when a running preview holds Prisma's engine file (Windows EPERM)."""

import importlib.util
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

HOOKS = Path(__file__).resolve().parents[2] / "pipeline" / "templates" / "workspace" / ".claude" / "hooks"
spec = importlib.util.spec_from_file_location("site_check_under_test", HOOKS / "site_check.py")
site_check = importlib.util.module_from_spec(spec)
spec.loader.exec_module(site_check)

SCHEMA = b'datasource db {\n  provider = "sqlite"\n  url = env("DATABASE_URL")\n}\n'


class WithoutGenerate(unittest.TestCase):
    def test_strips_a_leading_or_trailing_generate_step(self):
        self.assertEqual(site_check.without_generate("prisma generate && next build"), "next build")
        self.assertEqual(site_check.without_generate("next build && prisma generate"), "next build")

    def test_leaves_scripts_it_cannot_safely_change(self):
        self.assertIsNone(site_check.without_generate("next build"))
        self.assertIsNone(site_check.without_generate("prisma generate --schema=db/x.prisma && next build"))
        self.assertIsNone(site_check.without_generate("prisma generate"))

    def test_engine_lock_is_recognised(self):
        line = ("EPERM: operation not permitted, rename '...\\.prisma\\client\\query_engine-windows.dll.node.tmp42568'"
                " -> '...\\query_engine-windows.dll.node'")
        self.assertTrue(site_check.ENGINE_LOCK.search(line))
        self.assertFalse(site_check.ENGINE_LOCK.search("EPERM: operation not permitted, open 'next.config.ts'"))


class BuildWithoutGenerate(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.site = Path(self.dir.name) / "site"
        self.client = self.site / "node_modules" / ".prisma" / "client"
        self.client.mkdir(parents=True)
        (self.site / "prisma").mkdir()
        (self.site / "prisma" / "schema.prisma").write_bytes(SCHEMA)
        (self.client / "schema.prisma").write_bytes(SCHEMA)
        (self.client / "query_engine-windows.dll.node.tmp42568").write_bytes(b"half")
        marker = Path(self.dir.name) / "built.txt"
        build = f'"{sys.executable}" -c "open(r\'{marker}\', \'w\').write(\'ok\')"'
        (self.site / "package.json").write_text(json.dumps({"scripts": {"build": f"prisma generate && {build}"}}))
        self.marker = marker
        self.patches = [mock.patch.object(site_check, "SITE", self.site),
                        mock.patch.object(site_check, "PRISMA_CLIENT", self.client)]
        for p in self.patches:
            p.start()
        self.server = site_check.Server(final=True)
        self.server.log = open(Path(self.dir.name) / "build.log", "w", encoding="utf-8")

    def tearDown(self):
        self.server.log.close()
        for p in self.patches:
            p.stop()
        self.dir.cleanup()

    def test_builds_without_regenerating_when_the_client_is_current(self):
        done = self.server.build_without_generate({"PATH": ""})
        self.assertIsInstance(done, subprocess.CompletedProcess)
        self.assertEqual(done.returncode, 0)
        self.assertEqual(self.marker.read_text(), "ok")
        self.assertEqual(list(self.client.glob("*.tmp*")), [])  # the failed rename's leftovers are cleared

    def test_refuses_when_the_schema_changed_since_the_client_was_made(self):
        (self.site / "prisma" / "schema.prisma").write_bytes(SCHEMA + b"model Meal { id Int @id }\n")
        self.assertIsNone(self.server.build_without_generate({"PATH": ""}))
        self.assertFalse(self.marker.exists())


if __name__ == "__main__":
    unittest.main()
