from __future__ import annotations

import asyncio
import contextlib
import logging
import secrets
import threading

from aiohttp import web

from persona.context import knowledge, rag, reference, textbook
from persona.context.brain import CARDS
from persona.context.prep import prepare
from persona.edition import EDITION
from persona.models import JsonObject, Payload, Profile
from persona.vault import Vault
from persona.voice import codex_client, live
from persona.voice.meeting import Meeting


class Application:
    def __init__(self, test: bool = False, allow_book: bool = True) -> None:
        self.addr = ""
        self.token = secrets.token_urlsafe(32)
        self.test = test
        self.bank: rag.Bank | None = None
        self.bank_info: JsonObject = {"state": "loading"}
        self.allow_book = allow_book
        self.book: knowledge.Index | None = None
        self.book_info: JsonObject = {"state": "empty"}
        self.book_job: asyncio.Task[None] | None = None
        self.book_stop = threading.Event()
        self.opening_saved = False
        self.cli_info: JsonObject = {"state": "test" if test else "checking"}
        self.cli_lock = asyncio.Lock()
        self.key = ""
        self.vault = Vault()
        self.platform = ""
        self.docs = 0
        self.initialized = False
        self.platform_job: asyncio.Task[None] | None = None
        self.lock = asyncio.Lock()
        self.channels: set[web.WebSocketResponse] = set()
        self.job: asyncio.Task[None] | None = None
        self.progress: JsonObject | None = None
        self.active: Meeting | None = None
        self.ready = asyncio.Event()
        self.quit = asyncio.Event()

    async def init(self) -> None:
        try:
            self.bank, self.bank_info = await asyncio.to_thread(rag.installed)
        except Exception:
            self.bank, self.bank_info = None, {"state": "error"}
        self.initialized = True
        self.ready.set()
        if (
            self.allow_book
            and (self.vault.root / textbook.NAME).is_file()
            and self.book_job is None
        ):
            self.open_book()
        await self.publish_status()

    async def request_book(self, files: list[str]) -> None:
        if not self.allow_book:
            return

        await self.ready.wait()
        if self.opening_saved and self.book_job:
            await asyncio.shield(self.book_job)
        if self.active or self.book_job and not self.book_job.done():
            await self.broadcast("bookBusy")
            return
        self.open_book(files)

    def open_book(self, selected: list[str] | None = None) -> None:
        if not self.allow_book or self.active or self.book_job and not self.book_job.done():
            return
        self.book_stop.clear()
        self.opening_saved = not selected
        self.book_info = {
            "state": "loading",
            "page": 0,
            "step": "checking" if selected else "opening",
        }
        path = self.vault.root / textbook.NAME
        loop = asyncio.get_running_loop()

        async def run() -> None:
            def progress(
                volume: int = 0,
                page: int = 0,
                page_count: int = 0,
                volume_count: int = 0,
                step: str = "reading",
            ) -> None:
                def update() -> None:
                    if self.book_info.get("state") != "loading":
                        return
                    self.book_info = {
                        "state": "loading",
                        "page": page,
                        "volume": volume,
                        "total": page_count,
                        "volumes": volume_count,
                        "step": step,
                    }
                    asyncio.create_task(self.publish_status())

                loop.call_soon_threadsafe(update)

            def build() -> knowledge.Index:
                if selected:
                    fingerprint = textbook.source_id(selected, self.book_stop.is_set)
                    if self.book and self.book.source_id == fingerprint:
                        return self.book
                    progress(step="unpacking")
                    data = textbook.extract_volumes(selected, progress, self.book_stop.is_set)
                    data["source_id"] = fingerprint
                    progress(step="indexing")
                else:
                    saved = textbook.load(path)
                    if saved is None:
                        raise textbook.BookError("Сохранённая книга не найдена.")
                    data = saved
                index = knowledge.Index(data)
                if not index.pages:
                    raise textbook.BookError("Подходящего текста не найдено. Проверьте PDF.")
                if self.book_stop.is_set():
                    raise InterruptedError
                if selected:
                    textbook.save(path, data)
                return index

            await self.publish_status()
            error = ""
            previous = self.book
            try:
                self.book = await asyncio.to_thread(build)
            except InterruptedError:
                error = "Импорт остановлен."
            except textbook.BookError as e:
                error = str(e)
            except Exception as e:
                logging.warning("Book index %s", type(e).__name__)
                error = "Книга не загружена. Проверьте файлы и выберите PDF с текстовым слоем."
            self.opening_saved = False
            self.book_info = {
                **(self.book.info if self.book else {"state": "empty"}),
                "error": error,
                "reused": bool(
                    self.book and (not selected or (previous is self.book and not error))
                ),
            }
            await self.publish_status()

        self.book_job = asyncio.create_task(run())

    async def refresh_cli(self) -> JsonObject:
        if not self.test:
            async with self.cli_lock:
                self.cli_info = await codex_client.inspect_login()
                await self.publish_status()
        return self.cli_info

    def platform_library(self) -> asyncio.Task[None]:

        async def initialize() -> None:
            try:
                self.platform, self.docs = await asyncio.to_thread(reference.index)
            except Exception as e:
                logging.warning("1C index %s", type(e).__name__)
            await self.publish_status()

        if self.platform_job is None:
            self.platform_job = asyncio.create_task(initialize())
        return self.platform_job

    def status(self) -> JsonObject:
        return {
            "ready": self.initialized,
            "defaultProvider": EDITION.provider,
            "platform": self.platform,
            "docs": self.docs,
            "book": self.book_info if self.allow_book else None,
            "cloud": bool(self.key),
            "bank": self.bank_info,
            "policy": live.VOICE_POLICY,
            "codex": self.cli_info,
            "topics": len(CARDS),
            "job": self.progress,
        }

    async def publish_status(self) -> None:
        await self.broadcast("status", **self.status())

    @property
    def preparing(self) -> bool:
        return bool(self.job and not self.job.done())

    async def broadcast(self, kind: str, **props: object) -> None:
        for socket in list(self.channels):
            if socket.closed:
                continue
            with contextlib.suppress(ConnectionError):
                await socket.send_json(dict(type=kind, **props))

    async def run_prep(self, profile: Profile, depth: str, mode: str) -> None:
        async def change(stage: str, percent: int, error: bool = False) -> None:
            self.progress = {
                "id": profile["id"],
                "stage": stage,
                "percent": percent,
                "error": error,
            }
            await self.broadcast("job", job=self.progress)

        try:
            await prepare(profile, self, depth, mode, change)
        except asyncio.CancelledError:
            await change("Подготовка остановлена. Готовые части сохранены.", -1, True)
        except Exception as err:
            logging.warning("Preparation %s", type(err).__name__)
            message = (
                str(err)
                if isinstance(err, RuntimeError)
                else "Подготовка прервана. Проверьте подключение и доступность модели."
            )
            await change(message, -1, True)

    async def session(self, profile: Profile, options: Payload) -> dict[str, str]:
        if not self.initialized:
            raise ValueError("Приложение запускается")
        if options.get("mode") not in ("check", "live", "codex"):
            raise ValueError("Нет такого режима")
        if options.get("consent") is not True:
            raise ValueError("Требуется согласие участников")
        if options.get("source", "tab") not in ("tab", "windows"):
            raise ValueError("Неизвестный источник звука.")
        if options.get("source") == "windows" and options.get("transcribe"):
            raise ValueError("Для отдельной расшифровки микрофона выберите «Вкладка».")
        if options["mode"] == "live" and (not self.key or options.get("billing") is not True):
            raise ValueError("Для GPT-Live нужны ключ и разрешение сеанса")
        if options["mode"] == "codex":
            if self.test or options.get("billing") is not True:
                raise ValueError("Требуется разрешение на использование подписки ChatGPT.")
            if options.get("transcribe") and not (self.key and options.get("micBilling") is True):
                raise ValueError("Для расшифровки микрофона нужно отдельно подтвердить OpenAI API.")
        if self.active:
            await self.active.close()
        self.active = Meeting(self, profile, options)
        return {"id": self.active.id, "pair": self.active.pair}
