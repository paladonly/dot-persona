from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import tempfile
import zipfile
from collections.abc import Iterator
from pathlib import Path

from persona.edition import APP_VERSION, bank_path
from tools.windows_runtime import PROJECT, copy_runtime, restore, sha256

PRODUCT = "Dot Persona"
DESTINATION = PROJECT / "dist" / "windows"
ASSETS = PROJECT / "static"
ARCHIVE = f"Dot-Persona-{APP_VERSION}-win-x64.zip"
PUBLIC_FILES = {
    "START.md": "Быстрый старт.md",
    "THIRD_PARTY.md": "Компоненты.md",
    "guide.html": "Как пользоваться.html",
    "voice_tests/LIVE_TEST.html": "LIVE_TEST.html",
    "voice_tests/timings.py": "timings.py",
    "voice_tests/compare_voice.py": "compare_voice.py",
    "static/third-party.txt": "licenses/frontend.txt",
}


def copy(source: Path, destination: Path) -> None:
    if source.is_symlink() or not source.resolve().is_relative_to(PROJECT):
        raise ValueError(f"Недопустимый путь {source}")
    destination.parent.mkdir(exist_ok=True, parents=True)
    shutil.copyfile(source, destination)


def build_frontend() -> None:
    node = shutil.which("node")
    if not node:
        raise RuntimeError("Установите Node.js и выполните pnpm install --frozen-lockfile")
    subprocess.run([node, "build.cjs"], cwd=PROJECT, check=True)


def assets() -> Iterator[Path]:
    for filename in json.loads((ASSETS / "manifest.json").read_text("utf8")):
        if Path(filename).name != filename or filename.startswith("."):
            raise ValueError("Недопустимое имя файла в манифесте интерфейса.")
        if filename != "third-party.txt":
            yield ASSETS / filename


def include_question_banks(destination: Path) -> None:
    from persona.context.rag import load

    for pack in ("1c", "python"):
        dataset = bank_path(pack)
        bank, _ = load(dataset)
        if not bank or bank.pack != pack:
            raise ValueError(f"Не прошёл проверку банк {pack}")
        copy(dataset, destination / "resources" / "app" / dataset.relative_to(PROJECT))
        copy(
            dataset.with_name("UPSTREAM-LICENSE.txt"),
            destination / "licenses" / f"questions-{pack}.txt",
        )
        copy(dataset.with_name("README.md"), destination / "licenses" / f"sources-{pack}.md")


def assemble(destination: Path) -> None:
    copy_runtime(destination)
    application = destination / "resources" / "app"
    for filename in ("package.json", "edition.txt", "architecture.txt", "platform.txt"):
        copy(PROJECT / filename, application / filename)
    for path in (PROJECT / "persona").rglob("*.py"):
        if not any(
            item.startswith(".") or item == "__pycache__"
            for item in path.relative_to(PROJECT).parts
        ):
            copy(path, application / path.relative_to(PROJECT))
    for name in ("main.cjs", "preload.cjs"):
        copy(PROJECT / "runtime" / "shell" / name, application / "desktop" / name)
    copy(PROJECT / "desktop" / "smoke.cjs", application / "desktop" / "smoke.cjs")
    for path in assets():
        copy(path, application / "static" / path.name)
    for source, relative in PUBLIC_FILES.items():
        copy(PROJECT / source, destination / relative)
    for image in (PROJECT / "guide").iterdir():
        if image.suffix in {".svg", ".png"}:
            copy(image, destination / "guide" / image.name)
    include_question_banks(destination)


def compress(directory: Path, output: Path) -> None:
    with zipfile.ZipFile(output, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        for source in sorted(directory.rglob("*")):
            if source.is_file():
                relative = source.relative_to(directory.parent).as_posix()
                entry = zipfile.ZipInfo(relative)
                entry.compress_type = zipfile.ZIP_DEFLATED
                entry.create_system = 0
                entry.external_attr = 0x20
                with source.open("rb") as stream, archive.open(entry, "w") as target:
                    shutil.copyfileobj(stream, target, length=1024 * 1024)
    print(f"{output.name}  {output.stat().st_size / 1_000_000:.1f} MB")
    print(f"SHA-256  {sha256(output)}")


def install(staged: Path, target: Path) -> None:
    if not target.exists():
        staged.rename(target)
        return
    if (
        target.is_symlink()
        or target.is_junction()
        or not (target / ("resources/app/persona/__main__.py")).is_file()
    ):
        raise ValueError(
            "В папке назначения уже есть файлы. Укажите свободный каталог через --output."
        )
    for path in staged.rglob("*"):
        if not path.is_file():
            continue
        installed = target / path.relative_to(staged)
        if not installed.resolve().is_relative_to(target.resolve()):
            raise ValueError(f"Путь за пределами сборки {installed}")
        if installed.exists() and sha256(installed) == sha256(path):
            continue
        installed.parent.mkdir(exist_ok=True, parents=True)
        path.replace(installed)


def build(output: Path, *, archive: bool) -> Path:
    build_frontend()
    output.mkdir(parents=True, exist_ok=True)
    destination = output / PRODUCT
    with tempfile.TemporaryDirectory(dir=output, prefix="staging-") as temporary:
        stage = Path(temporary) / PRODUCT
        assemble(stage)
        if archive:
            package = stage.parent / ARCHIVE
            compress(stage, package)
            package.replace(output / ARCHIVE)
        install(stage, destination)
    return destination / f"{PRODUCT}.exe"


def main() -> None:
    parser = argparse.ArgumentParser(description="Сборка Dot Persona для Windows x64")
    parser.add_argument("runtime", nargs="?", type=Path, help="Исходный архив Dot Persona 0.11.0")
    parser.add_argument(
        "--restore-only", action="store_true", help="Только проверить и развернуть среду"
    )
    parser.add_argument("--zip", action="store_true", help="Также создать переносимый ZIP")
    parser.add_argument(
        "--output",
        type=Path,
        default=DESTINATION,
        help="Родительский каталог для папки Dot Persona",
    )
    options = parser.parse_args()
    if options.restore_only and not options.runtime:
        parser.error("--restore-only требует исходный ZIP.")
    try:
        if options.runtime:
            restore(options.runtime)
        if not options.restore_only:
            print(build(options.output.resolve(), archive=options.zip))
    except (OSError, ValueError, RuntimeError, zipfile.BadZipFile) as error:
        parser.error(str(error))


if __name__ == "__main__":
    main()
