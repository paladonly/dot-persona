from __future__ import annotations

import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from persona.context import reference


class ReferenceIndexTest(unittest.TestCase):
    def setUp(self) -> None:
        directory = self.enterContext(tempfile.TemporaryDirectory())
        self.root = Path(directory)
        self.database = self.root / "syntax.sqlite"
        self.platform = self.root / "8.3.test"
        (self.platform / "bin").mkdir(parents=True)
        self.enterContext(patch.object(reference, "DB", self.database))
        self.enterContext(patch.object(reference, "installed", return_value=self.platform))

    def test_readers_release_the_file_immediately(self) -> None:
        self.assertEqual(reference.index(), ("8.3.test", 0))
        with patch.object(
            reference, "build_database", side_effect=AssertionError("unexpected rebuild")
        ):
            self.assertEqual(reference.index(), ("8.3.test", 0))
        self.assertEqual(reference.lookup("ПолучитьИзВременногоХранилища"), [])
        self.database.replace(self.root / "closed.sqlite")

    def test_failed_upgrade_keeps_previous_database(self) -> None:
        reference.index()
        original = self.database.read_bytes()
        (self.platform / "bin" / "shcntx_ru.hbk").touch()
        with (
            patch.object(reference, "VERSION", "next"),
            patch.object(reference, "content", side_effect=sqlite3.DatabaseError("bad input")),
            self.assertRaises(sqlite3.DatabaseError),
        ):
            reference.index()
        self.assertEqual(self.database.read_bytes(), original)
        self.assertEqual(list(self.root.glob("syntax-*")), [])
