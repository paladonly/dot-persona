import copy
import json
import tempfile
import unittest
from pathlib import Path

from voice_tests import compare_voice as compare


def trial(variant, delays):
    ids = ["S0", "T1", "T2", "N1"]
    return {
        "suite": "1c",
        "profile": True,
        "plan": ids,
        "variant": variant,
        "protocol": "cli-voice-1",
        "ended": True,
        "instructionsSha256": "same",
        "source": "voice_tests/LIVE_TEST.html",
        "reportedModel": None,
        "cases": [
            {
                "id": q,
                "sha256": "a" * 64,
                "question": q + " </script><script>bad</script>",
                "last": 200,
                "duration": 300,
                "silent": t is None,
                "firstAudioMs": t,
                "textMs": None if t is None else t - 70,
                "items": [] if t is None else [{"role": "assistant", "text": "<b>unsafe</b>"}],
            }
            for q, t in zip(ids, delays, strict=True)
        ],
    }


class Compare(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.a = trial("one", [-200, 1300, 500, None])
        self.b = trial("two", [100, 1000, None, 1000])

    def test_require_matched_input(self):
        for key in ("suite", "profile", "instructionsSha256", "plan", "reportedModel"):
            b = copy.deepcopy(self.b)
            b[key] = "mismatch"
            with self.assertRaises(ValueError):
                compare.compare(self.a, b)
        self.b["cases"][1]["sha256"] = "b" * 64
        with self.assertRaises(ValueError):
            compare.compare(self.a, self.b)

    def test_pairing_missing_and_overlap(self):
        rows = compare.compare(self.a, self.b)
        summary = compare.brief(rows)
        self.assertEqual(summary["questions"], 3)
        self.assertEqual(summary["audio"], {"n": 2, "first": 550, "second": 550, "change": 0})
        self.assertEqual(summary["early"], [1, 0])
        self.assertEqual(summary["silence"], [1, 0])
        self.assertIn("2 из 3", compare.report(self.a, self.b, rows))

    def test_safe_ballot(self):
        rows = compare.compare(self.a, self.b)
        result = compare.make_html(self.a, self.b, rows, [self.root] * 2, True, seed=8)
        self.assertNotIn("<script>bad", result)
        self.assertNotIn("<b>unsafe", result)
        self.assertIn("default-src", result)
        self.assertEqual(result.count("<article data-order="), 4)
        self.assertIn('data-order="1"', result)
        self.assertIn('data-order="0"', result)

    def test_prevent_carryover_without_filtering_backchannels(self):
        file = self.root / "metrics.json"
        row = self.a["cases"][0]
        row.update(lastAudioMs=24166)
        for interval in ("old", None, 1830, True):
            if interval != "old":
                row["quietMs"] = interval
            file.write_text(json.dumps(self.a), "utf8")
            with self.assertRaisesRegex(ValueError, "перенос аудио"):
                compare.load(file)
        row["quietMs"] = 1900
        file.write_text(json.dumps(self.a), "utf8")
        self.assertEqual(compare.load(file)[0]["cases"][0]["firstAudioMs"], -200)

    def test_incomplete_bad_input(self):
        file = self.root / "metrics.json"
        file.write_text(json.dumps(self.a), "utf8")
        self.assertEqual(compare.load(self.root)[0], self.a)
        for key, value in [("ended", False), ("plan", ["S0"])]:
            file.write_text(json.dumps({**self.a, key: value}), "utf8")
            with self.assertRaises(ValueError):
                compare.load(file)
        self.a["cases"][0]["id"] = "../../outside"
        file.write_text(json.dumps(self.a), "utf8")
        with self.assertRaises(ValueError):
            compare.load(file)
