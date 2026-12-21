from __future__ import annotations

import html
import io
import os
import re
import sqlite3
import tempfile
import zipfile
from collections.abc import Iterator
from contextlib import closing
from pathlib import Path

from persona.models import JsonObject
from persona.paths import CACHE

DB = CACHE / "syntax.sqlite"
VERSION = "3"
IGNORE = {
    "есть",
    "этот",
    "можно",
    "надо",
    "нужно",
    "нужна",
    "какой",
    "какую",
    "каких",
    "зачем",
    "сделать",
    "подскажите",
    "расскажите",
    "такое",
    "доступен",
    "каком",
    "случае",
    "функция",
    "метод",
    "вызов",
    "возвращает",
    "параметр",
    "сервере",
    "клиента",
    "внешнем",
    "работает",
    "почему",
    "тогда",
    "будет",
    "про",
    "делать",
    "когда",
    "могут",
    "какие",
    "пользоваться",
    "использовать",
    "пример",
    "платформе",
    "контекст",
    "объект",
    "значение",
    "языке",
    "через",
    "который",
    "которая",
    "свойства",
    "описание",
    "применяют",
    "рассмотреть",
    "слово",
    "параметров",
}
TAG = re.compile(r"<[^>]+>")
CAMEL = re.compile(r"(?<=[а-яa-z])(?=[А-ЯA-Z])")


def plain(value: str) -> str:
    return " ".join(html.unescape(TAG.sub(" ", value)).split())


def words(text: str) -> list[str]:
    return re.findall("[а-яa-z0-9]+", CAMEL.sub(" ", text).lower().replace("ё", "е"))


def installed() -> Path | None:
    root = Path(os.environ.get("PROGRAMFILES", "C:/Program Files")) / "1cv8"

    def version(folder: Path) -> tuple[int, ...]:
        return tuple(int(component) for component in re.findall(r"\d+", folder.name))

    for folder in sorted(root.glob("8.*"), key=version, reverse=True):
        if (folder / "bin/shcntx_ru.hbk").is_file():
            return folder
    return None


def content(filename: Path) -> Iterator[tuple[str, str, str, str, str]]:

    raw = filename.read_bytes()
    for header_match in re.finditer(
        rb"\r\n[0-9a-fA-F]{8} [0-9a-fA-F]{8} [0-9a-fA-F]{8} \r\n(?=PK\x03\x04)", raw
    ):
        offset, previous, buffer = header_match.start(), set(), bytearray()
        limit = 0
        try:
            while offset != 0x7FFFFFFF and offset not in previous:
                previous.add(offset)
                size, capacity, next_offset = (
                    int(field, 16) for field in raw[offset : offset + 31].split()
                )
                if size and not buffer:
                    limit = size
                buffer.extend(raw[offset + 31 : offset + 31 + capacity])
                offset = next_offset
            if not limit:
                continue
            with zipfile.ZipFile(io.BytesIO(buffer[:limit])) as archive:
                if len(archive.filelist) < 3:
                    continue
                for file in archive.filelist:
                    if file.file_size > 1_000_000:
                        continue
                    html_text = archive.read(file).decode("utf-8-sig", "replace")
                    heading = re.search(r"<h1[^>]*>(.*?)</h1>", html_text, re.I | re.S)
                    if not heading:
                        continue
                    title = plain(heading.group(1)).split(" (")[0].strip()
                    if not title:
                        continue
                    body = plain(html_text[heading.end() :])
                    description_match = re.search(
                        r"Описание:\s*(.+?)(?=Доступность:|Пример:|См\. также:|Использование в версии:|Методическая информация|$)",
                        body,
                    )
                    if description_match:
                        description = description_match.group(1)
                    else:
                        description = re.sub(r"Доступен, начиная с версии [\d.]+", "", body)[:340]
                    syntax = re.search(r"Синтаксис:\s*(.{2,200}?\))", body)
                    yield (
                        title,
                        "".join(words(title)),
                        " ".join(words(title)),
                        description.strip()[:550],
                        syntax.group(1) if syntax else "",
                    )
        except (ValueError, zipfile.BadZipFile, KeyError):
            continue


def index() -> tuple[str, int]:
    platform = installed()
    if not platform:
        return "", 0
    key = VERSION + "/" + platform.name
    if DB.is_file():
        try:
            with closing(sqlite3.connect(DB)) as connection:
                cached = connection.execute("select version,n from info").fetchone()
                if cached and cached[0] == key:
                    return platform.name, cached[1]
        except sqlite3.Error:
            pass
    DB.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="syntax-", dir=DB.parent) as stage:
        temporary = Path(stage) / DB.name
        document_count = build_database(platform, key, temporary)
        temporary.replace(DB)
    return platform.name, document_count


def build_database(platform: Path, key: str, target: Path) -> int:
    with closing(sqlite3.connect(target)) as database, database:
        database.executescript("""
            CREATE TABLE info(version text,n int);
            CREATE TABLE docs(id integer primary key,title text,compact text,terms text,details text,syntax text);
            CREATE VIRTUAL TABLE terms USING fts5(title,compact,parts,tokenize='unicode61');
        """)
        for part in ("shcntx", "shquery", "shlang"):
            source = platform / "bin" / f"{part}_ru.hbk"
            if source.is_file():
                database.executemany(
                    "insert into docs(title,compact,terms,details,syntax) values(?,?,?,?,?)",
                    content(source),
                )
        database.execute(
            "insert into terms(rowid,title,compact,parts) select id,title,compact,terms from docs"
        )
        document_count = database.execute("select count(*) from docs").fetchone()[0]
        database.execute("insert into info values(?,?)", (key, document_count))
    return document_count


def lookup(text: str, max_items: int = 3) -> list[JsonObject]:
    if not DB.exists():
        return []
    tokens = [token for token in words(text) if len(token) >= 3 and token not in IGNORE][-22:]
    if not tokens:
        return []
    search = " OR ".join(
        '"' + (token[:-2] if len(token) >= 6 else token) + '"*' for token in dict.fromkeys(tokens)
    )
    terms = words(text)
    sequences = {
        "".join(terms[position : position + length])
        for position in range(len(terms))
        for length in range(1, 8)
    }
    with closing(sqlite3.connect(DB)) as connection:
        rows = connection.execute(
            """
           select d.title,d.details,d.syntax,d.terms,d.compact
           from docs d where d.id in
           (select rowid from terms where terms match ? order by rank limit 75)""",
            (search,),
        ).fetchall()
    scored = []
    for title, details, syntax, title_terms, compact in rows:
        method = "".join(words(title.split(".")[-1]))
        match = (len(compact) >= 6 and compact in sequences) or (
            len(method) >= 9
            and method in sequences
            and (
                method in terms
                or "Глобальный контекст." in title
                or "метод" in terms
                or "срез" in terms
                or "объект" in terms
            )
        )
        hits = [
            term
            for term in set(title_terms.split())
            if len(term) >= 3
            and any(
                term == token
                or (len(token) > 5 and term.startswith(token[:-2]))
                or (len(term) > 5 and token.startswith(term[:-2]))
                for token in tokens
            )
        ]
        if not match and len(hits) < 2:
            continue
        score = (
            (20 + min(len(method), 50) / 10 if match else 0)
            + len(hits) * 2
            - len(title_terms.split()) * 0.45
        )
        if "Методическая информация" in details or "В разделе" in details:
            score -= 10
        if "Глобальный контекст." in title and match:
            score += 3
        scored.append(
            (score, {"title": title, "summary": details, "syntax": syntax, "exact": match})
        )
    scored.sort(key=lambda position: -position[0])
    return [document for _, document in scored[:max_items]]


if __name__ == "__main__":
    print(index())
    for q in [
        "как работает МенеджерВременныхТаблиц?",
        "Как работает БлокировкаДанных?",
        "что делает метод получить из временного хранилища?",
        "что такое срез последних",
        "Для чего нужен набор записей регистра сведений?",
    ]:
        print(q, [(item["title"], item["summary"][:100]) for item in lookup(q, 2)])
