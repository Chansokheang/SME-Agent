"""The before-copy of site/ and service/ (app/checkpoints.py): what a bot changed, and undoing it."""
import tempfile
import unittest
from pathlib import Path

from app import checkpoints, workspace


class CheckpointTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        base = Path(self.tmp.name)
        self.ws = base / "ws"
        (self.ws / "site" / "src").mkdir(parents=True)
        (self.ws / "site" / "node_modules" / "x").mkdir(parents=True)
        (self.ws / "site" / "package.json").write_bytes(b'{"next": "15.5.28"}\r\n')
        (self.ws / "site" / "src" / "page.tsx").write_text("old page\n", encoding="utf-8")
        (self.ws / "site" / ".env").write_text("SECRET=1\n", encoding="utf-8")
        (self.ws / "site" / "node_modules" / "x" / "index.js").write_text("v1\n", encoding="utf-8")
        self.pid = "ckpttest"
        workspace._folders[self.pid] = self.ws
        self.root = checkpoints.ROOT
        checkpoints.ROOT = base / "checkpoints"

    def tearDown(self):
        workspace._folders.pop(self.pid, None)
        checkpoints.ROOT = self.root
        self.tmp.cleanup()

    def test_changes_then_undo(self):
        checkpoints.take(self.pid, "agent-fixer")
        self.assertEqual(checkpoints.waiting(self.pid)["bot"], "agent-fixer")
        site = self.ws / "site"
        (site / "package.json").write_bytes(b'{"next": "15.5.29"}\r\n')
        (site / "src" / "page.tsx").unlink()
        (site / "src" / "new.tsx").write_text("new\n", encoding="utf-8")
        (site / ".env").write_text("SECRET=2\n", encoding="utf-8")
        (site / "node_modules" / "x" / "index.js").write_text("v2\n", encoding="utf-8")

        files = {f["name"]: f["status"] for f in checkpoints.changes(self.pid, "agent-fixer")}
        self.assertEqual(files, {"site/package.json": "modified", "site/src/page.tsx": "removed",
                                 "site/src/new.tsx": "added"})
        self.assertEqual(checkpoints.changes(self.pid, "someone-else"), [])

        self.assertEqual(checkpoints.undo(self.pid), 3)
        self.assertEqual((site / "package.json").read_bytes(), b'{"next": "15.5.28"}\r\n')  # exact bytes
        self.assertEqual((site / "src" / "page.tsx").read_text(encoding="utf-8"), "old page\n")
        self.assertFalse((site / "src" / "new.tsx").exists())
        self.assertEqual((site / ".env").read_text(encoding="utf-8"), "SECRET=2\n")  # never copied or undone
        self.assertEqual((site / "node_modules" / "x" / "index.js").read_text(encoding="utf-8"), "v2\n")
        self.assertIsNone(checkpoints.waiting(self.pid))

    def test_kept_through_rounds_and_dropped_on_approval(self):
        checkpoints.take(self.pid, "agent-fixer")
        first = checkpoints.waiting(self.pid)["commit"]
        (self.ws / "site" / "src" / "page.tsx").write_text("round one\n", encoding="utf-8")
        checkpoints.take(self.pid, "agent-fixer")  # "Ask for changes": the same before-copy
        self.assertEqual(checkpoints.waiting(self.pid)["commit"], first)
        self.assertEqual(len(checkpoints.changes(self.pid, "agent-fixer")), 1)
        checkpoints.drop(self.pid)
        self.assertIsNone(checkpoints.waiting(self.pid))
        self.assertEqual((self.ws / "site" / "src" / "page.tsx").read_text(encoding="utf-8"), "round one\n")
        checkpoints.take(self.pid, "agent-fixer")  # the next piece of work starts from the approved state
        self.assertEqual(checkpoints.changes(self.pid, "agent-fixer"), [])

    def test_secrets_never_stored(self):
        checkpoints.take(self.pid, "agent-fixer")
        listed = checkpoints._git(self.pid, "ls-tree", "-r", "--name-only", "HEAD").stdout.split()
        self.assertIn("site/package.json", listed)
        self.assertFalse([p for p in listed if p.endswith(".env") or "node_modules" in p])


if __name__ == "__main__":
    unittest.main()
