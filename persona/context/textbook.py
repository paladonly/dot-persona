from __future__ import annotations

import hashlib
import io
import os
import re
import subprocess
import zipfile
from collections.abc import Callable, Iterator, Sequence
from pathlib import Path
from typing import IO

from persona.models import JsonObject
from persona.vault import read, write

SCHEMA = "dot-persona-1c-library/1"
MAX_PDF = 190 * 1024 * 1024
MAX_PAGES = 1000
MAX_CHARS = 10000000
NAME = "1c-library.dp"


class BookError(ValueError):
    pass


def archive_pdf(source: Path, volume: int) -> io.BytesIO:

    tool = Path(os.environ["SYSTEMROOT"]) / "System32" / "tar.exe"
    if not tool.is_file():
        raise BookError("Распакуйте RAR и выберите файлы Vol_01.pdf и Vol_02.pdf вместе.")
    name = f"Vol_{volume:02}.pdf"
    with subprocess.Popen(
        [str(tool), "-xOf", str(source), name, "*/" + name],
        stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    ) as proc:
        try:
            if proc.stdout is None:
                raise BookError("Нет доступа к потоку архива.")
            data = proc.stdout.read(MAX_PDF + 1)
            if len(data) > MAX_PDF:
                raise BookError("Том PDF больше 190 МБ.")

            proc.wait(timeout=10)
        finally:
            if proc.poll() is None:
                proc.kill()
    if not data.startswith(b"%PDF-") or b"%%EOF" not in data[-2048:]:
        raise BookError("Не найден полный том в RAR. Распакуйте архив и выберите оба PDF.")
    return io.BytesIO(data)


def checked_files(selected: Sequence[str | Path]) -> list[Path]:
    if not 1 <= len(selected) <= 2:
        raise BookError("Выберите один архив или один–два PDF одновременно.")
    files = [Path(path) for path in selected]
    if not (
        (len(files) == 1 and files[0].suffix.lower() in (".rar", ".zip"))
        or all(path.suffix.lower() == ".pdf" for path in files)
    ):
        raise BookError("Выберите один RAR, ZIP или один–два PDF.")
    if any(not path.is_file() for path in files):
        raise BookError("Файл недоступен. Проверьте путь или выберите книгу заново.")
    if any(
        path.stat().st_size > (MAX_PDF if path.suffix.lower() == ".pdf" else 2 * MAX_PDF)
        for path in files
    ):
        raise BookError("Допустимо до 190 МБ на PDF или 380 МБ на архив.")
    return sorted(files, key=lambda path: path.name.lower())


def volume_two(file: Path) -> bool:
    return bool(re.search(r"(?:vol|том)[ _.-]*0?2\b", file.stem, re.I))


def source_id(selected: Sequence[str | Path], stopped: Callable[[], bool]) -> str:

    files = checked_files(selected)
    digest = hashlib.sha256(SCHEMA.encode())
    for file in files:
        digest.update(file.suffix.lower().encode())
        if len(files) == 1 and file.suffix.lower() == ".pdf" and volume_two(file):
            digest.update(b"2")
        part = hashlib.sha256()
        with file.open("rb") as stream:
            while chunk := stream.read(1024 * 1024):
                if stopped():
                    raise InterruptedError
                part.update(chunk)
        digest.update(part.digest())
    return digest.hexdigest()


def volumes(selected: Sequence[str | Path]) -> Iterator[tuple[int, int, IO[bytes]]]:
    files = checked_files(selected)
    if len(files) == 1 and files[0].suffix.lower() == ".zip":
        with zipfile.ZipFile(files[0]) as archive:
            members = sorted(
                (
                    member
                    for member in archive.infolist()
                    if member.filename.lower().endswith(".pdf")
                    and not Path(member.filename).name.startswith("._")
                ),
                key=lambda member: member.filename,
            )
            if not 1 <= len(members) <= 2:
                raise BookError("В ZIP должно быть один или два PDF.")
            for volume, info in enumerate(members, 1):
                if info.file_size > MAX_PDF:
                    raise BookError("Том PDF больше 190 МБ.")
                with io.BytesIO(archive.read(info)) as stream:
                    yield volume, len(members), stream
        return
    if len(files) == 1 and files[0].suffix.lower() == ".rar":
        for volume in (1, 2):
            with archive_pdf(files[0], volume) as stream:
                yield volume, 2, stream
        return
    for volume, path in enumerate(files, 1):
        if len(files) == 1 and volume_two(path):
            volume = 2
        with path.open("rb") as stream:
            yield volume, len(files), stream


def page_text(raw: str) -> str:
    text = raw.replace("\u00ad", "").replace("\ufffe", "").replace("\x00", "").replace("\r", "")
    text = re.sub(r"([а-яА-ЯёЁ])-\s*\n\s*([а-яё])", r"\1\2", text)
    text = re.sub(
        r'(?im)^\s*(?:\d{1,4}\s*)?Профессиональная разработка в системе [«"]?1С:Предприятие 8[»"]?\s*$',
        "\n",
        text,
    )
    text = re.sub(r"(?im)^\s*(?:Том [12]|\d{1,4})\s*$", "\n", text)
    text = re.sub(r"(?im)^.{0,220}\.{5,}.*$", " ", text)
    return "\n".join(" ".join(line.split()) for line in text.split("\n") if line.strip())[:24000]


def extract_volumes(
    selected: Sequence[str | Path],
    progress: Callable[[int, int, int, int], None],
    stopped: Callable[[], bool],
) -> JsonObject:
    from pypdf import PdfReader

    pages = []
    total = 0
    for volume, count, handle in volumes(selected):
        if stopped():
            raise InterruptedError
        reader = PdfReader(handle, strict=False)
        if reader.is_encrypted:
            raise BookError("Выберите PDF без пароля.")
        page_count = len(reader.pages)
        if page_count > MAX_PAGES:
            raise BookError("В одном томе допускается до 1 000 страниц.")
        for page_index, page in enumerate(reader.pages):
            if stopped():
                raise InterruptedError
            if page_index % 8 == 0:
                progress(volume, page_index + 1, page_count, count)
            text = page_text(page.extract_text() or "")
            total += len(text)
            if total > MAX_CHARS:
                raise BookError("В книге слишком много текста. Выберите отдельный том.")
            pages.append((volume, page_index + 1, text))
        progress(volume, page_count, page_count, count)
        reader.close()
    if total < 300:
        raise BookError("Нет текстового слоя. Нужен PDF с распознанным текстом.")
    return {"schema": SCHEMA, "pages": pages}


def save(path: Path, data: JsonObject) -> None:
    write(path, data)


def load(path: Path) -> JsonObject | None:
    if not path.is_file():
        return None
    book = read(path)
    if book.get("schema") != SCHEMA:
        raise BookError("Добавьте тома повторно.")
    return book
