import json
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
from persona.context import rag
from tools import check_bank


class PackTests:
    @classmethod
    def setUpClass(cls):
        cls.source = rag.bank_path(cls.pack).parent
        cls.raw = rag.bank_path(cls.pack).read_bytes()
        cls.dataset = json.loads(cls.raw)
        cls.bank = rag.Bank(cls.dataset)

    def test_pinned_input_and_licence(self):
        manifest = json.loads((self.source / "manifest.json").read_text("utf8"))
        for field in ("pack", "repo", "commit", "file"):
            self.assertEqual(self.dataset[field], manifest[field])
        self.assertEqual(self.dataset["sha256"], manifest[manifest["file"]])
        self.assertEqual(self.bank.pack, self.pack)
        self.assertEqual(len(self.dataset["questions"]), self.questions)
        self.assertEqual(len(self.dataset["cards"]), self.cards)
        self.assertIn("MIT License", (self.source / "UPSTREAM-LICENSE.txt").read_text("utf8"))
        self.assertLess(len(self.raw), 300_000)

    def test_index_only_contains_selected_terms_and_sources(self):
        pages = json.loads((self.source / "pages.json").read_text("utf8"))
        self.assertEqual({c["url"] for c in self.dataset["cards"]}, set(pages.values()))
        self.assertEqual(
            set(self.dataset["questions"]),
            {line for c in self.dataset["cards"] for line in c["lines"]},
        )
        for row in self.dataset["questions"].values():
            self.assertEqual(row, sorted(set(row)))
        for c in self.dataset["cards"]:
            self.assertEqual(
                set(c),
                {"id", "title", "lines", "url", "tokens", "strong", "veto", "fact", "boundary"},
            )
            self.assertTrue(rag.doc_allowed(c["url"]))
            self.assertTrue(rag.tokens(c["title"] + " " + c["tokens"]))

    def test_cases_never_escape_the_selected_domain(self):
        rows = check_bank.dataset(self.pack)
        self.assertGreaterEqual(sum(expected is None for expected, _ in rows), 15)
        self.assertGreaterEqual(sum(expected is not None for expected, _ in rows), 40)
        for expected, q in rows:
            if expected:
                self.assertTrue(set(expected.split("|")) <= self.bank.cards.keys())
            hit = self.bank.search(q)
            if hit is None:
                continue
            self.assertLessEqual(len(hit.context()), 480)
            self.assertNotIn(q, hit.context())
            self.assertNotRegex(hit.context(), r"https?://|github\.com")
            if hit.question:
                self.assertTrue(hit.question.startswith(self.bank.url + "#L"))
        results = check_bank.evaluate(self.bank, rows)
        self.assertEqual(results["wrong"] + results["irrelevant"], 0, results["failed"])
        self.assertGreaterEqual(
            results["correct"], 0.85 * (len(rows) - results["clean"]), results["failed"]
        )
        self.assertEqual(rag.bank_path(self.pack).read_bytes(), self.raw)


class PlatformBankTests(PackTests, unittest.TestCase):
    pack = "1c"
    questions = 87
    cards = 88


class PythonBankTests(PackTests, unittest.TestCase):
    pack = "python"
    questions = 166
    cards = 96
