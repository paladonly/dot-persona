from __future__ import annotations

import ctypes
import datetime
import io
import json
import os
import re
import secrets
import zipfile
from ctypes import wintypes
from pathlib import Path
from typing import cast
from xml.etree import ElementTree as ET

from persona.models import Document, JsonObject, Payload, Profile
from persona.paths import DATA


class Blob(ctypes.Structure):
    _fields_ = [("size", wintypes.DWORD), ("data", ctypes.c_void_p)]


def crypt(data: bytes, protect: bool = True) -> bytes:
    assert isinstance(data, bytes)
    buffer = ctypes.create_string_buffer(data)
    input_blob = Blob(len(data), ctypes.addressof(buffer))
    output_blob = Blob()
    operation = (
        ctypes.windll.crypt32.CryptProtectData
        if protect
        else ctypes.windll.crypt32.CryptUnprotectData
    )
    if not operation(
        ctypes.byref(input_blob), None, None, None, None, 1, ctypes.byref(output_blob)
    ):
        raise ctypes.WinError()
    try:
        return ctypes.string_at(output_blob.data, output_blob.size)
    finally:
        ctypes.windll.kernel32.LocalFree(ctypes.c_void_p(output_blob.data))


def ident(identifier: str) -> str:
    if not isinstance(identifier, str) or not re.fullmatch(r"[0-9a-f]{24}", identifier):
        raise ValueError("Некорректный идентификатор")
    return identifier


def uid() -> str:
    return secrets.token_hex(12)


def timestamp() -> str:
    return datetime.datetime.now().astimezone().isoformat(timespec="seconds")


def read(path: Path) -> JsonObject:
    return json.loads(crypt(path.read_bytes(), False))


def write(path: Path, payload: object) -> None:
    path.parent.mkdir(exist_ok=True, parents=True)
    encrypted = crypt(json.dumps(payload, ensure_ascii=False).encode())
    temporary_file = path.with_suffix(".partial")
    temporary_file.write_bytes(encrypted)
    os.replace(temporary_file, path)


def extract(name: str, data: bytes) -> str:
    if len(data) > 12 * 1024 * 1024:
        raise ValueError("До 12 МБ на файл")
    extension = Path(name).suffix.lower()
    if extension in (
        ".md",
        ".txt",
        ".bsl",
        ".csv",
        ".py",
        ".pyi",
        ".js",
        ".ts",
        ".sql",
        ".rst",
        ".json",
        ".yaml",
        ".yml",
        ".go",
        ".rs",
        ".java",
        ".cs",
    ):
        try:
            value = data.decode("utf-8-sig")
        except UnicodeDecodeError:
            value = data.decode("cp1251", errors="replace")
    elif extension == ".docx":
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            info = archive.getinfo("word/document.xml")
            if info.file_size > 24_000_000:
                raise ValueError("Слишком большой документ")
            xml = archive.read(info)
            if b"<!DOCTYPE" in xml or b"<!ENTITY" in xml:
                raise ValueError("Этот документ не поддерживается")
            root = ET.fromstring(xml)
            value = "\n".join(
                "".join(
                    member.text or "" for member in paragraph.iter() if member.tag.endswith("}t")
                )
                for paragraph in root.iter()
                if paragraph.tag.endswith("}p")
            )
    elif extension == ".pdf":
        from pypdf import PdfReader

        pdf = PdfReader(io.BytesIO(data))
        if pdf.is_encrypted:
            raise ValueError("PDF защищён паролем")
        if len(pdf.pages) > 120:
            raise ValueError("Выберите PDF до 120 страниц")
        value = "\n".join((paragraph.extract_text() or "") for paragraph in pdf.pages)
    else:
        raise ValueError("Выберите PDF, DOCX, Markdown, текст, таблицу CSV или исходный код")
    value = value.replace("\x00", "").strip()
    if not value:
        raise ValueError("Нет текстового слоя. Для скана нужен OCR.")
    if len(value) > 120000:
        raise ValueError("Файл содержит более 120 000 символов. Выберите нужный фрагмент.")
    return value


def clean_persona(raw_profile: Payload) -> Profile:
    profile = {
        field: str(raw_profile.get(field, "")).strip()
        for field in ("name", "role", "bio", "instructions", "meeting", "style")
    }
    from persona.context.roles import LABELS

    library = raw_profile.get("library", "auto")
    if library not in ("auto", *LABELS):
        raise ValueError("Неизвестный набор материалов")
    profile["library"] = library
    public = " ".join(str(raw_profile.get("publicTopic", "")).split())
    if len(public) > 180 or re.search(
        r"(?i)https?://|@|sk-[a-z\d_-]{12,}|github_pat_|ghp_|[\d]{8,}", public
    ):
        raise ValueError("Укажите общую тему без контактов, ключей и ссылок, до 180 символов")
    profile["publicTopic"] = public
    if not profile["name"]:
        raise ValueError("Введите название персоны")
    if len(profile["name"]) > 100 or len(profile["role"]) > 200:
        raise ValueError("Сократите название или роль")
    if any(len(value) > 60000 for value in profile.values()):
        raise ValueError("Максимум 60 000 символов в одном поле")
    files: list[Document] = [
        {
            "name": Path(str(document["name"])).name[:180],
            "text": str(document["text"]).strip(),
            "bio": bool(document.get("bio")),
        }
        for document in raw_profile.get("files", [])
    ]
    if len(files) > 15 or sum(len(document["text"]) for document in files) > 300000:
        raise ValueError("До 15 файлов и 300 000 символов вместе")
    return Profile(
        id=ident(raw_profile["id"]) if raw_profile.get("id") else uid(),
        updated=timestamp(),
        name=profile["name"],
        role=profile["role"],
        bio=profile["bio"],
        instructions=profile["instructions"],
        style=profile["style"],
        meeting=profile["meeting"],
        library=library,
        publicTopic=public,
        files=files,
    )


def demo_profile() -> Profile:
    return clean_persona(
        {
            "name": "Пример · 1С",
            "role": "Архитектор 1С",
            "bio": "Учебный пример. Факты относятся только к вымышленному проекту.\n"
            "Проект «Маяк» — интернет-магазин. Я отвечал за обмен заказами между сайтом и 1С:ERP. "
            "Аналитик Ирина описывала правила резерва. Архитектор Антон отвечал за витрину.\n"
            "После таймаута сайт отправлял заказ повторно. Я добавил внешний ключ и проверку дублей в транзакции. "
            "Мы проверили повтор на стенде. Количественных результатов в резюме нет.",
            "meeting": "Масштабирование магазина. Пиковая нагрузка на каталог, изображения, остатки и обмен заказами.",
            "instructions": "Подсказывай, как объяснить решение и компромиссы. Не придумывай мой опыт. Отвечай на вопросы о 1С и смежных системах.",
            "style": "По-русски, как с коллегой. Сразу к сути, затем объясни механизм на примере.",
        }
    )


class Vault:
    def __init__(self, root: Path | str = DATA) -> None:
        self.root = Path(root)
        self.root.mkdir(parents=True, exist_ok=True)
        if not (self.root / "initialized").exists() and not list(
            (self.root / "profiles").glob("*.dp")
        ):
            from persona.context.roles import sample_profile

            for kind in ("1c", "open", "python"):
                self.save(sample_profile(kind))
            (self.root / "initialized").write_bytes(b"1")

    def path(self, group: str, record_id: str) -> Path:
        if group not in ("profiles", "meetings", "prep"):
            raise ValueError("Неверная коллекция")
        return self.root / group / (ident(record_id) + ".dp")

    def profile(self, profile_id: str) -> Profile:
        profile = read(self.path("profiles", profile_id))
        if profile.get("id") != profile_id or not isinstance(profile.get("files"), list):
            raise ValueError("Повреждён профиль. Откройте другую персону.")
        profile.setdefault("library", "auto")
        profile.setdefault("publicTopic", "")
        return cast(Profile, profile)

    def save(self, profile: Payload) -> Profile:
        profile = clean_persona(profile)
        path = self.path("profiles", profile["id"])
        write(path, profile)
        return profile

    def list_records(self, group: str) -> list[JsonObject]:
        rows = []
        for path in (self.root / group).glob("*.dp"):
            try:
                record = read(path)
            except (OSError, ValueError):
                continue
            if not isinstance(record, dict) or not record.get("updated"):
                continue
            rows.append(
                {
                    field: record.get(field)
                    for field in (
                        "id",
                        "name",
                        "role",
                        "updated",
                        "owner",
                        "duration",
                        "title",
                        "mode",
                    )
                }
            )
        return sorted(rows, key=lambda x: x["updated"], reverse=True)

    def remember(self, profile_id: str, history: list[JsonObject], duration: int, mode: str) -> str:
        if not isinstance(history, list) or not history:
            raise ValueError("Нет сообщений")
        profile = self.profile(profile_id)
        transcript = [
            {
                "who": message["who"],
                "text": str(message["text"])[:5000],
                "time": str(message.get("time", ""))[:8],
            }
            for message in history[-800:]
            if message.get("who") in ("guest", "me", "assistant", "note")
        ]
        meeting: JsonObject = {
            "id": uid(),
            "owner": profile_id,
            "name": profile["name"],
            "title": profile["meeting"][:78] or profile["role"],
            "updated": timestamp(),
            "duration": max(0, int(duration)),
            "mode": mode,
            "history": transcript,
        }
        write(self.path("meetings", meeting["id"]), meeting)
        return meeting["id"]

    def forget(self, group: str, record_id: str) -> None:
        if group == "profiles":
            for meeting in self.list_records("meetings"):
                if meeting["owner"] == record_id:
                    self.path("meetings", meeting["id"]).unlink()
            self.path("prep", record_id).unlink(missing_ok=True)
        self.path(group, record_id).unlink(missing_ok=True)

    def prep(self, profile: Profile) -> JsonObject | None:
        file = self.path("prep", profile["id"])
        if file.exists():
            try:
                prepared = read(file)
            except (OSError, ValueError):
                return None
            if isinstance(prepared, dict) and prepared.get("fingerprint") == fingerprint(profile):
                return prepared
        return None


def fingerprint(profile: Profile) -> str:
    import hashlib

    content = {field: value for field, value in profile.items() if field != "updated"}

    content["prepVersion"] = 3
    return hashlib.sha256(
        json.dumps(content, ensure_ascii=False, sort_keys=True).encode()
    ).hexdigest()
