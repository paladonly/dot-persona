from __future__ import annotations

import asyncio
import base64
import secrets
from time import perf_counter

from persona.application import Application
from persona.context import knowledge, roles, textbook
from persona.models import JsonObject, Payload
from persona.settings import load_preferences, save_preferences
from persona.vault import extract, read
from persona.voice.meeting import millis


async def dispatch(app: Application, request: Payload) -> Payload:
    match request["op"]:
        case "status":
            return app.status()
        case "cliStatus":
            return await app.refresh_cli()
        case "bankProbe":
            return await search_locally(app, request)
        case "bookCancel" | "bookForget":
            await update_library(app, forget=request["op"] == "bookForget")
        case "prefs":
            if "values" not in request:
                return load_preferences(app.vault.root)
            save_preferences(app.vault.root, request["values"])
        case "list":
            return {
                "profiles": app.vault.list_records("profiles"),
                "meetings": app.vault.list_records("meetings"),
            }
        case "profile":
            return open_profile(app, request["id"])
        case "sample":
            sample = roles.sample_profile(request["kind"])
            return {
                "profile": {
                    key: value for key, value in sample.items() if key not in {"id", "updated"}
                }
            }
        case "save":
            profile = request["p"]
            if app.preparing and app.progress and profile.get("id") == app.progress["id"]:
                raise ValueError("Завершите подготовку перед сохранением")
            return app.vault.save(profile)
        case "forget":
            forget_record(app, request["group"], request["id"])
        case "history":
            return read(app.vault.path("meetings", request["id"]))
        case "remember":
            record_id = app.vault.remember(
                request["id"], request["history"], request.get("duration", 0), request["mode"]
            )
            return {"id": record_id}
        case "import":
            content = base64.b64decode(request["content"], validate=True)
            return {"text": await asyncio.to_thread(extract, request["name"], content)}
        case "key":
            await change_key(app, str(request.get("key", "")).strip())
        case "prepare":
            start_preparation(app, request)
        case "cancelPrep":
            if app.job and not app.job.done():
                app.job.cancel()
        case "begin":
            async with app.lock:
                return await app.session(app.vault.profile(request["id"]), request)
        case "newPair":
            return {"pair": renew_pair(app, request["id"])}
        case "live":
            return await start_voice(app, request)
        case "exit":
            app.quit.set()
        case _:
            raise ValueError("Неизвестная команда")
    return {"ok": True}


async def search_locally(app: Application, request: Payload) -> JsonObject:
    selected = knowledge.select_sources(
        app.bank if request.get("rag", True) is True else None,
        app.book if app.allow_book and request.get("book") is True else None,
    )
    if selected is None:
        return {"hit": None, "ms": 0}
    started = perf_counter()
    note = await asyncio.to_thread(selected.search, str(request.get("q", ""))[:700])
    return {
        "hit": note.display() if note else None,
        "ms": round((perf_counter() - started) * 1000, 2),
    }


async def update_library(app: Application, *, forget: bool) -> None:
    if not app.allow_book:
        raise ValueError("Книга отключена для этого запуска.")
    if not forget:
        app.book_stop.set()
        return
    if app.active or app.book_info.get("state") == "loading":
        raise ValueError("Сначала завершите разговор и импорт.")
    (app.vault.root / textbook.NAME).unlink(missing_ok=True)
    app.book = None
    app.book_info = {"state": "empty"}
    await app.publish_status()


def open_profile(app: Application, profile_id: str) -> JsonObject:
    profile = app.vault.profile(profile_id)
    pack = roles.scope(profile)
    if pack == "1c":
        app.platform_library()
    return {
        "profile": profile,
        "prep": app.vault.prep(profile),
        "pack": pack,
        "research": roles.research_subject(profile),
    }


def forget_record(app: Application, collection: str, record_id: str) -> None:
    if collection not in ("meetings", "profiles", "prep"):
        raise ValueError("Неизвестный тип")
    if collection != "meetings" and (app.active or app.preparing):
        raise ValueError("Сначала завершите встречу и подготовку.")
    app.vault.forget(collection, record_id)


async def change_key(app: Application, key: str) -> None:
    if app.test:
        raise ValueError("Тестовый запуск. Внешние вызовы отключены.")
    if app.active:
        raise ValueError("Завершите сеанс перед заменой ключа")
    if key and (
        not key.startswith("sk-")
        or len(key) < 20
        or not key.isascii()
        or any(char.isspace() for char in key)
    ):
        raise ValueError("Ключ должен начинаться с sk-")
    app.key = key
    await app.publish_status()


def start_preparation(app: Application, request: Payload) -> None:
    if not app.initialized:
        raise ValueError("Подождите загрузки поиска")
    if app.preparing:
        raise ValueError("Подготовка уже идёт")
    mode = request["mode"]
    if mode not in ("codex", "astra", "public", "offline"):
        raise ValueError("Нет такого режима подготовки")
    authorized = request.get("agreed") is True and not app.test
    if mode == "astra" and (not app.key or not authorized):
        raise ValueError("Требуется ключ и разрешение расходовать API-кредиты")
    if mode == "codex" and not authorized:
        raise ValueError("Нужно разрешение на подготовку через ChatGPT.")
    if request["depth"] not in ("brief", "standard", "deep"):
        raise ValueError("Неизвестная глубина подготовки.")
    profile = app.vault.profile(request["id"])
    app.progress = {"id": profile["id"], "stage": "Запуск", "percent": 1}
    app.job = asyncio.create_task(app.run_prep(profile, request["depth"], mode))


def renew_pair(app: Application, meeting_id: str) -> str:
    meeting = app.active
    if (
        not meeting
        or meeting.windows
        or meeting.closed
        or meeting.attached
        or meeting.id != meeting_id
    ):
        raise ValueError("Подключение уже завершено или используется.")
    previous = meeting.browser
    meeting.browser = None
    meeting.pair = secrets.token_urlsafe(28)
    meeting.paired_at_ms = millis()
    if previous is not None and not previous.closed:
        meeting.start_job(previous.close())
    return meeting.pair


async def start_voice(app: Application, request: Payload) -> JsonObject:
    meeting = app.active
    if app.test or not meeting or not meeting.live or meeting.id != request["id"]:
        raise ValueError("Голосовая сессия недоступна")
    if (
        (not meeting.codex and not app.key)
        or meeting.issued
        or not meeting.attached
        or meeting.closed
    ):
        raise ValueError("Голосовая сессия недоступна")
    if meeting.windows and (meeting.paused or request.get("epoch") != meeting.epoch):
        raise ValueError("Захват Windows остановлен")
    offer = request["sdp"]
    meeting.issued = True
    if not meeting.deadline:
        meeting.deadline = millis() + meeting.limit * 60_000
    answer = await meeting.negotiate(offer)
    return {"sdp": answer, "mode": "codex" if meeting.codex else "live"}
