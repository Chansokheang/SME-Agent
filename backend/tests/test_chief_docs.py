"""The Chief's attached files (PDF, Word) and its Stop and model settings."""

import tempfile
import unittest
from pathlib import Path

from app import chief, chief_docs

BODY = """## Under budget
| Hotel | Per night |
|---|---|
| [Il Sung](https://www.agoda.com/a) | **117,360** |
- one
- [two](https://example.com/two)
1. first
Plain words with **bold**."""


class Documents(unittest.TestCase):
    def test_markdown_is_read_into_blocks(self):
        kinds = [b[0] for b in chief_docs.blocks(BODY)]
        self.assertEqual(kinds, ["h", "table", "ul", "ol", "p"])
        table = chief_docs.blocks(BODY)[1][1]
        self.assertEqual(len(table), 2)  # the |---| line is not a row

    def test_html_keeps_links_and_escapes_the_rest(self):
        page = chief_docs.to_html("T", BODY + "\n<script>x</script>")
        self.assertIn('<a href="https://www.agoda.com/a">Il Sung</a>', page)
        self.assertIn("<strong>117,360</strong>", page)
        self.assertNotIn("<script>x", page)

    def test_word_file_is_made_and_saved(self):
        with tempfile.TemporaryDirectory() as folder:
            entry = chief_docs.make({"title": "Gyeongju stays", "format": "docx", "body": BODY}, Path(folder))
            self.assertEqual(entry["name"], "Gyeongju stays.docx")
            self.assertGreater(entry["size"], 1000)

    def test_an_empty_document_is_refused(self):
        with tempfile.TemporaryDirectory() as folder, self.assertRaises(ValueError):
            chief_docs.make({"title": "x", "format": "pdf", "body": "  "}, Path(folder))


class StopAndModel(unittest.TestCase):
    def test_stop_with_nothing_running(self):
        self.assertFalse(chief.stop())

    def test_only_known_models_and_efforts(self):
        with self.assertRaises(ValueError):
            chief.save_settings(model="gpt-9")
        with self.assertRaises(ValueError):
            chief.save_settings(effort="extreme")


if __name__ == "__main__":
    unittest.main()
