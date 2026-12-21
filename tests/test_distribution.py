from __future__ import annotations

import re
import tempfile
import unittest
import zipfile
from pathlib import Path
from urllib.parse import unquote

from bundle import ARCHIVE
from persona.edition import APP_VERSION
from tools.release import LAUNCHER, pin_launcher, verify_archive

ROOT = Path(__file__).resolve().parents[1]


class ReleaseTest(unittest.TestCase):
    def test_launcher_pins_exactly_one_digest_and_preserves_line_endings(self) -> None:
        template = LAUNCHER.read_text("ascii")
        digest = "f" * 64
        result = pin_launcher(template, digest, 171_234_567)
        text = result.decode("ascii")
        self.assertNotRegex(text, r"(?<!\r)\n")
        self.assertEqual(text.count(digest), 1)
        self.assertEqual(text.count(f"{APP_VERSION}-windows"), 3)
        self.assertIn(f"releases/download/v{APP_VERSION}-windows/{ARCHIVE}", text)
        self.assertEqual(result, pin_launcher(text, digest, 171_234_567))

    def test_incomplete_launcher_is_not_silently_patched(self) -> None:
        with self.assertRaises(ValueError):
            pin_launcher("@echo off", "a" * 64, 1)
        with self.assertRaises(ValueError):
            pin_launcher(LAUNCHER.read_text("ascii"), "invalid", 1)

    def test_archive_rejects_personal_files_and_duplicate_paths(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            archive = Path(directory) / "build.zip"
            for forbidden in ("profile.dp", ".env.local", "demo.pdf", "model.onnx", "secret.wav"):
                with self.subTest(filename=forbidden):
                    with zipfile.ZipFile(archive, "w") as output:
                        output.writestr(f"Dot Persona/{forbidden}", "")
                    with self.assertRaisesRegex(ValueError, "не предназначен"):
                        verify_archive(archive)
            with zipfile.ZipFile(archive, "w") as output:
                output.writestr("Dot Persona/guide.png", "")
                output.writestr("Dot Persona/GUIDE.png", "")
            with self.assertRaisesRegex(ValueError, "Повторяющиеся"):
                verify_archive(archive)

    def test_relative_documentation_links_resolve(self) -> None:
        documents = [*ROOT.glob("*.md"), *(ROOT / "docs").glob("*.md")]
        for source in documents:
            text = source.read_text(encoding="utf-8")
            for url in re.findall(r"\]\(([^) ]+)\)", text) + re.findall('src="([^"]+)"', text):
                relative = unquote(url.split("#", 1)[0])
                if not relative or relative.startswith(("https://", "http://")):
                    continue
                with self.subTest(source=source.name, url=url):
                    target = (source.parent / relative).resolve()
                    self.assertTrue(target.is_relative_to(ROOT))
                    self.assertTrue(target.exists())
