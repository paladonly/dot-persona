from __future__ import annotations

import argparse
import hashlib
import json
import re
import tempfile
import zipfile
from pathlib import Path, PurePosixPath

from bundle import ARCHIVE, DESTINATION, PRODUCT
from persona.edition import APP_VERSION, DEFAULT_EDITION
from tools.windows_runtime import INDEX_DIGEST, PROJECT, encode_index, runtime_index, sha256

LAUNCHER = PROJECT / "Start-DotPersona.cmd"
STARTER = "Dot-Persona-Start.zip"
CHECKSUMS = "Dot-Persona-SHA256SUMS.txt"
EXCLUDED = {
    ".dp",
    ".log",
    ".key",
    ".sqlite",
    ".zip",
    ".rar",
    ".docx",
    ".pdf",
    ".wav",
    ".gguf",
    ".onnx",
}


def verify_archive(path: Path) -> None:
    with zipfile.ZipFile(path) as archive:
        root = f"{PRODUCT}/resources/app"
        names = archive.namelist()
        if len({name.casefold() for name in names}) != len(names):
            raise ValueError("Повторяющиеся пути в ZIP")
        for name in names:
            relative = PurePosixPath(name)
            if relative.suffix.lower() in EXCLUDED or any(
                part.startswith(".env")
                or part in {"screens", "node_modules", "__pycache__", "data"}
                for part in relative.parts
            ):
                raise ValueError(f"Файл не предназначен для поставки {name}")
        expected = {
            f"{PRODUCT}/Dot Persona.exe",
            f"{PRODUCT}/Как пользоваться.html",
            f"{PRODUCT}/LIVE_TEST.html",
            f"{PRODUCT}/licenses/frontend.txt",
            f"{root}/desktop/main.cjs",
            f"{root}/desktop/preload.cjs",
            f"{root}/persona/__main__.py",
            f"{root}/static/client.js",
            f"{root}/banks/1c/question_bank.json",
            f"{root}/banks/python/question_bank.json",
        }
        if missing := expected.difference(names):
            raise ValueError(f"В ZIP отсутствуют файлы {sorted(missing)}")
        manifest = json.loads(archive.read(f"{root}/package.json"))
        if manifest.get("version") != APP_VERSION:
            raise ValueError("Версия ZIP отличается от package.json")
        if archive.read(f"{root}/edition.txt").decode("ascii").strip() != DEFAULT_EDITION:
            raise ValueError("Режим ZIP отличается от edition.txt")
        if hashlib.sha256(encode_index(runtime_index(archive))).hexdigest() != INDEX_DIGEST:
            raise ValueError("Состав среды выполнения отличается от эталона")
        if damaged := archive.testzip():
            raise ValueError(f"Ошибка CRC в {damaged}")


def pin_launcher(template: str, digest: str, size: int) -> bytes:
    if not re.fullmatch("[0-9a-f]{64}", digest):
        raise ValueError("Неверная контрольная сумма SHA-256")
    replacements = {
        r"\d+\.\d+\.\d+-windows": (f"{APP_VERSION}-windows", 3),
        r"Dot-Persona-\d+\.\d+\.\d+-win-x64\.zip": (ARCHIVE, 1),
        r"\$sha = '[0-9a-f]{64}'": (f"$sha = '{digest}'", 1),
        r"\(\d+ MB\)": (f"({round(size / 1_000_000)} MB)", 1),
    }
    text = template.replace("\r\n", "\n")
    for pattern, (new, expected) in replacements.items():
        text, count = re.subn(pattern, new, text)
        if count != expected:
            raise ValueError(f"Изменилась структура загрузчика {pattern}")
    return text.replace("\n", "\r\n").encode("ascii")


def prepare(directory: Path, *, include_examples: bool = False) -> None:
    archive = directory / ARCHIVE
    verify_archive(archive)
    digest = sha256(archive)
    contents = pin_launcher(LAUNCHER.read_text("ascii"), digest, archive.stat().st_size)
    with tempfile.TemporaryDirectory(dir=directory, prefix="release-") as work:
        staging = Path(work)
        starter = staging / STARTER
        with zipfile.ZipFile(starter, "w", compression=zipfile.ZIP_DEFLATED) as output:
            for name, data in {
                LAUNCHER.name: contents,
                "edition.txt": (PROJECT / "edition.txt").read_bytes(),
                "START.md": (PROJECT / "START.md").read_bytes(),
            }.items():
                entry = zipfile.ZipInfo(name)
                entry.create_system = 0
                entry.external_attr = 0x20
                output.writestr(entry, data, compress_type=zipfile.ZIP_DEFLATED)
        checksums = f"{digest}  {ARCHIVE}\n{sha256(starter)}  {STARTER}\n"
        if include_examples:
            examples = directory / "Dot-Persona-Examples.html"
            checksums += f"{sha256(examples)}  {examples.name}\n"
        (staging / CHECKSUMS).write_text(checksums, encoding="ascii", newline="\n")
        starter.replace(directory / STARTER)
        (staging / CHECKSUMS).replace(directory / CHECKSUMS)
    LAUNCHER.write_bytes(contents)
    print(checksums, end="")


def main() -> None:
    parser = argparse.ArgumentParser(description="Проверить сборку и обновить загрузчик Windows")
    parser.add_argument("--directory", type=Path, default=DESTINATION)
    parser.add_argument(
        "--examples", action="store_true", help="Добавить сумму готовой страницы с примерами"
    )
    options = parser.parse_args()
    try:
        prepare(options.directory.resolve(), include_examples=options.examples)
    except (OSError, ValueError, KeyError, zipfile.BadZipFile) as error:
        parser.error(str(error))


if __name__ == "__main__":
    main()
