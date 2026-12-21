from __future__ import annotations

import hashlib
import json
import shutil
import zipfile
from pathlib import Path, PurePosixPath

PROJECT = Path(__file__).resolve().parents[1]
RUNTIME = PROJECT / "runtime"
SOURCE_DIGEST = "2e8b6861d214bdd432ca7df792b80d51085dd988f176c8f2f0c407df9a760416"
INDEX_DIGEST = "cfbf099b046162a167ba6969a6e2a8b8329b51228c4d2971c9fc4fb4f14dfa40"
INDEX = RUNTIME / "windows-x64.json"
ELECTRON_FILES = {"version", "Dot Persona.exe", "LICENSES.chromium.html", "LICENSE"}
ELECTRON_SUFFIXES = {".dll", ".pak", ".bin", ".dat", ".json"}


def sha256(path: Path) -> str:
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def runtime_path(name: str) -> Path | None:
    relative = PurePosixPath(name)
    if (
        len(relative.parts) < 2
        or relative.parts[0] != "Dot Persona"
        or relative.is_absolute()
        or ".." in relative.parts
        or "\\" in name
        or ":" in name
    ):
        raise ValueError(f"Недопустимый путь в архиве {name!r}")
    parts = relative.parts[1:]
    if (
        len(parts) > 4
        and parts[:3] == ("resources", "app", "runtime")
        and parts[3] in {"python", "vendor"}
    ):
        return Path(*parts[3:])
    if len(parts) == 1 and (
        relative.suffix in ELECTRON_SUFFIXES or relative.name in ELECTRON_FILES
    ):
        return Path("electron", relative.name)
    if parts[0] == "locales" and relative.suffix == ".pak":
        return Path("electron", *parts)
    return None


def runtime_index(archive: zipfile.ZipFile) -> dict[str, tuple[str, str]]:
    index = {}
    for info in archive.infolist():
        if info.is_dir():
            continue
        path = runtime_path(info.filename)
        if path is None:
            continue
        if path.as_posix() in index:
            raise ValueError(f"Повторный файл {path}")
        with archive.open(info) as content:
            hasher = hashlib.sha256()
            for block in iter(lambda: content.read(1024 * 1024), b""):
                hasher.update(block)
            digest = hasher.hexdigest()
        index[path.as_posix()] = (digest, info.filename)
    return index


def encode_index(index: dict[str, tuple[str, str]]) -> bytes:
    return json.dumps(
        {key: item[0] for key, item in index.items()}, sort_keys=True, ensure_ascii=True, indent=2
    ).encode("ascii")


def restore(source: Path) -> None:
    with source.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != SOURCE_DIGEST:
            raise ValueError(
                "Нужен оригинальный архив Dot-Persona-0.11.0-win-x64.zip. SHA-256 не совпадает."
            )
        stream.seek(0)
        with zipfile.ZipFile(stream) as archive:
            index = runtime_index(archive)
            contents = encode_index(index)
            if hashlib.sha256(contents).hexdigest() != INDEX_DIGEST:
                raise ValueError("Состав среды выполнения изменился.")
            for relative, (expected, name) in index.items():
                target = RUNTIME / relative
                if not target.resolve().is_relative_to(RUNTIME.resolve()) or target.is_symlink():
                    raise ValueError("Недопустимый путь в runtime")
                if target.is_file() and sha256(target) == expected:
                    continue
                target.parent.mkdir(parents=True, exist_ok=True)
                with archive.open(name) as original, target.open("wb") as installed:
                    shutil.copyfileobj(original, installed, length=1024 * 1024)
    INDEX.write_bytes(contents)
    print(f"Среда Windows x64 готова. Файлов {len(index)}")


def copy_runtime(destination: Path) -> None:
    if not INDEX.is_file() or sha256(INDEX) != INDEX_DIGEST:
        raise ValueError(
            "Сначала восстановите среду из проверенного ZIP. Инструкция в docs/development.md."
        )
    index: dict[str, str] = json.loads(INDEX.read_bytes())
    for name, digest in index.items():
        relative = Path(name)
        target = (
            destination / Path(*relative.parts[1:])
            if relative.parts[0] == "electron"
            else destination / "resources" / "app" / "runtime" / relative
        )
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(RUNTIME / relative, target)
        if sha256(target) != digest:
            raise ValueError(f"Изменён файл среды {name}. Повторите восстановление из ZIP.")
