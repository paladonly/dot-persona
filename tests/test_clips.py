from __future__ import annotations

import base64
import io
import unittest
import wave

from voice_tests.cases import TRACKS
from voice_tests.fixtures import load_clips


class VoiceFixturesTest(unittest.TestCase):
    def test_synthetic_audio_matches_the_test_plan(self) -> None:
        clips = load_clips()
        self.assertEqual(set(TRACKS), set(clips))
        for suite, (_, _, plan) in TRACKS.items():
            samples = clips[suite]
            self.assertEqual(len(plan), len(samples))
            for clip, (name, _, question) in zip(samples, plan, strict=True):
                with self.subTest(suite=suite, name=name):
                    self.assertEqual(clip["id"], name)
                    self.assertEqual(clip["q"], question)
                    data = base64.b64decode(clip["sound"], validate=True)
                    with wave.open(io.BytesIO(data)) as audio:
                        duration = audio.getnframes() * 1000 / audio.getframerate()
                    self.assertAlmostEqual(clip["duration"], duration, delta=1)
                    self.assertTrue(0 < clip["last"] <= clip["duration"])
