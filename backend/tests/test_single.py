"""One backend per data folder: a second process can't take the lock while the first holds it."""

import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from app import single

BACKEND = Path(__file__).resolve().parents[1]
TRY = "import sys; from pathlib import Path; from app import single; print(single.take(Path(sys.argv[1])))"


class OneBackend(unittest.TestCase):
    def test_a_second_process_is_refused(self):
        with tempfile.TemporaryDirectory() as folder:
            self.assertTrue(single.take(Path(folder)))
            try:
                other = subprocess.run([sys.executable, "-c", TRY, folder], cwd=BACKEND, capture_output=True, text=True, timeout=60)
                self.assertEqual(other.stdout.strip(), "False", other.stderr)
            finally:
                single._held.close()
                single._held = None

    def test_free_again_once_the_first_lets_go(self):
        with tempfile.TemporaryDirectory() as folder:
            other = subprocess.run([sys.executable, "-c", TRY, folder], cwd=BACKEND, capture_output=True, text=True, timeout=60)
            self.assertEqual(other.stdout.strip(), "True", other.stderr)


if __name__ == "__main__":
    unittest.main()
