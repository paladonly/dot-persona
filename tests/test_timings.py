import unittest

from voice_tests.timings import report


def row(run="A", q="T1", v=100, t=200, track="python", status="ended", silence=False):
    return {
        "track": track,
        "run": run,
        "id": q,
        "playback": status,
        "voice_ms": v,
        "text_ms": t,
        "silence_5s": silence,
    }


def data(*rows):
    return {
        "schema": "dot-persona-qa/2",
        "measurement": "manual_reaction_ms_from_estimated_question_end",
        "attempts": list(rows),
    }


class TimingReport(unittest.TestCase):
    def test_paired_difference_can_be_negative(self):
        s = report(data(row(), row("B", v=70, t=225), row("A", "P1", 900), row("B", "P1", 600)))
        self.assertIn("| T1 | 100 | 70 | -30 |", s)
        self.assertIn("| T1 | 200 | 225 | 25 |", s)
        self.assertIn("| Все | B − A | 2 | -165 | -30 |", s)

    def test_first_complete_only_and_n1(self):
        s = report(
            data(
                row(v=20, status="stopped"),
                row(v=500),
                row(v=10),
                row("B", v=750),
                row("A", "N1", None, None, silence=True),
                row("S0", "S0"),
                row("X", "T1"),
            )
        )
        self.assertIn("| T1 | 500 | 750 | 250 |", s)
        self.assertIn("N1, A — подтверждены 5 секунд тишины", s)
        self.assertIn("S0 и X — 2, незавершённых A/B — 1, повторных полных — 1", s)

    def test_no_pair_across_tracks_or_early_marks(self):
        s = report(
            data(row(v=-55), row("B", v=60), row("B", "P1", v=600), row("A", "P1", track="open"))
        )
        self.assertIn("| T1 | -55 | 60 | — |", s)
        self.assertIn("| Задачи | A | 0 | — | — | 4 | 1 |", s)
        self.assertIn("| P1 | — | 600 | — |", s)
        self.assertIn("| P1 | 100 | — | — |", s)

    def test_invalid_export(self):
        for obj in (
            {},
            data(),
            data(row(v=False)),
            data(row(track="other")),
            data(row(q="X2")),
            data(row(silence=True)),
        ):
            with self.assertRaises(ValueError):
                report(obj)


if __name__ == "__main__":
    unittest.main()
