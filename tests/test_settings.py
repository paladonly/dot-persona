from __future__ import annotations

import unittest
from pathlib import Path

from persona.application import Application
from persona.commands import search_locally, update_library
from persona.context import knowledge, rag
from persona.context.memory import Recall, prepare_index
from persona.edition import Edition, bank_path
from persona.settings import SpeechSettings, preferences
from persona.vault import clean_persona
from persona.voice.meeting import Meeting
from tests.book_fixture import demo_index
from tools.windows_runtime import runtime_path


class Settings(unittest.TestCase):
    def test_ephemeral_data_is_never_persisted(self) -> None:
        saved = preferences(
            {
                "profile": "synthetic",
                "glass": 0.55,
                "volume": 0,
                "mute": True,
                "key": "test",
                "remember": True,
                "transcribe": True,
                "consent": True,
                "billing": True,
                "micBilling": True,
                "expert": True,
                "web": True,
                "audio": "private",
            }
        )
        self.assertEqual(saved, {"profile": "synthetic", "glass": 0.55, "volume": 0, "mute": True})

    def test_invalid_settings_are_isolated(self) -> None:
        self.assertEqual(
            preferences(
                {
                    "provider": "bad",
                    "keys": 0,
                    "glass": True,
                    "overlayOpacity": float("inf"),
                    "minutes": -1,
                    "volume": float("nan"),
                    "source": "windows",
                }
            ),
            {"source": "windows"},
        )
        with self.assertRaises(ValueError):
            preferences([])

    def test_speech_defaults_and_overrides(self) -> None:
        speech = SpeechSettings.from_options(
            {"answerDepth": "deep", "pace": "broken", "sentencePause": "long", "fillers": False}
        )
        self.assertEqual(
            (speech.depth, speech.pace, speech.pause, speech.fillers),
            ("deep", "slow", "long", "casual"),
        )
        original = clean_persona({"name": "Контроль"})
        updated = speech.apply_to(original)
        self.assertNotIn("answerDepth", original)
        self.assertEqual(updated["answerDepth"], "deep")

    def test_corrupt_index_rebuilt_from_current_profile(self) -> None:
        profile = clean_persona(
            {"name": "Тест", "bio": "Проект «Маяк». В команде работал аналитик Иван."}
        )
        expected = prepare_index(profile)
        self.assertTrue(expected)
        for broken in [[{"id": -1}] * len(expected), {"unexpected": 1}, None]:
            memory = Recall(profile, prepared={"fact_index": broken})
            self.assertEqual(memory.index, expected)

    def test_book_cache_belongs_to_its_index_and_has_a_bound(self) -> None:
        first = demo_index()
        second = demo_index()
        before = second.sentences.cache_info()
        for index in range(knowledge.PAGE_CACHE_SIZE + 10):
            first.sentences(f"Синтетический фрагмент на странице номер {index}.")
        self.assertEqual(first.sentences.cache_info().currsize, knowledge.PAGE_CACHE_SIZE)
        self.assertEqual(second.sentences.cache_info(), before)

    def test_all_editions_are_explicit(self) -> None:
        self.assertEqual(Edition.select("api"), Edition("live"))
        self.assertEqual(Edition.select("codex"), Edition("codex"))
        for pack in ("1c", "python"):
            self.assertEqual(Edition.select(pack).bank, pack)
            self.assertEqual(Edition.select(pack).provider, "codex")
        with self.assertRaises(ValueError):
            Edition.select("unknown")

    def test_runtime_accepts_only_shared_dependencies(self) -> None:
        self.assertEqual(
            runtime_path("Dot Persona/resources/app/runtime/python/python.exe"),
            Path("python/python.exe"),
        )
        for ignored in ("ASTRA.md", "config.env", "resources/app/server.py", "licenses/old.txt"):
            self.assertIsNone(runtime_path("Dot Persona/" + ignored))
        for bad in ("outside/other", "Dot Persona/../wrong", "Dot Persona/C:/temp"):
            with self.assertRaises(ValueError):
                runtime_path(bad)


class SessionPermissions(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        self.app = Application(test=True, allow_book=False)
        self.app.initialized = True
        self.profile = clean_persona({"name": "Тест", "library": "1c"})

    async def test_confirmation_must_be_boolean(self) -> None:
        self.app.key = "local-test"
        for value in (1, "yes", "true", ["on"]):
            with self.assertRaises(ValueError):
                await self.app.session(self.profile, {"mode": "check", "consent": value})
            with self.assertRaises(ValueError):
                await self.app.session(
                    self.profile, {"mode": "live", "consent": True, "billing": value}
                )
        self.assertIsNone(self.app.active)

    async def test_hidden_book_cannot_be_queried_or_used(self) -> None:
        self.app.book = demo_index()
        query = {"q": knowledge.CHECK_QUESTION, "book": True, "rag": False}
        self.assertIsNone((await search_locally(self.app, query))["hit"])
        self.assertIsNone(Meeting(self.app, self.profile, {"mode": "live", **query}).bank)
        with self.assertRaises(ValueError):
            await update_library(self.app, forget=True)

    async def test_inactive_bank_is_never_used_for_the_other_role(self) -> None:
        self.app.bank, _ = rag.load(bank_path("python"))
        self.assertIsNotNone(self.app.bank)
        options = {"mode": "codex", "rag": True}
        self.assertIsNone(Meeting(self.app, self.profile, options).bank)
        other = clean_persona({"name": "Тест", "library": "python"})
        self.assertIs(Meeting(self.app, other, options).bank, self.app.bank)
        self.assertIsNone(Meeting(self.app, other, {**options, "rag": False}).bank)
