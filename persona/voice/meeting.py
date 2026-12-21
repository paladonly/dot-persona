from __future__ import annotations

import asyncio
import contextlib
import logging
import os
import re
import secrets
import subprocess
import sys
import time
from collections.abc import AsyncIterator, Coroutine
from typing import TYPE_CHECKING, Any

from aiohttp import web

from persona.context import knowledge
from persona.context.memory import Recall
from persona.context.reading import Reading
from persona.context.roles import scope
from persona.models import JsonObject, Payload, Profile
from persona.paths import ROOT
from persona.settings import SpeechSettings
from persona.voice import codex_client, live, microphone

if TYPE_CHECKING:
    from persona.application import Application

PAIR_TIMEOUT_MS = 180_000
BANK_LEVEL = 0.008
BANK_QUIET = 0.28
BANK_WAIT = 0.72
SYSTEM_FAILED = (
    "Не удалось захватить звук Windows. Проверьте устройство вывода или выберите «Вкладка»."
)


@contextlib.asynccontextmanager
async def windows_output() -> AsyncIterator[asyncio.StreamReader]:

    if sys.platform != "win32":
        raise OSError("Windows only")

    process = await asyncio.create_subprocess_exec(
        sys.executable,
        "-I",
        "-B",
        "-u",
        str(ROOT / "persona" / "voice" / "win_audio.py"),
        str(os.getppid()),
        stdin=asyncio.subprocess.PIPE,
        stdout=asyncio.subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        creationflags=subprocess.CREATE_NO_WINDOW,
        limit=16384,
    )
    try:
        if process.stdout is None:
            raise OSError("Missing capture stream")
        if await asyncio.wait_for(process.stdout.readline(), 9) != b"DP48\n":
            raise OSError("Loopback unavailable")
        yield process.stdout
    finally:
        if process.stdin:
            process.stdin.close()
        try:
            await asyncio.wait_for(process.communicate(), 0.55)
        except (TimeoutError, OSError):
            with contextlib.suppress(ProcessLookupError):
                process.kill()
            await process.communicate()


def millis() -> int:
    return int(time.monotonic() * 1000)


class Meeting:
    def __init__(self, application: Application, profile: Profile, options: Payload) -> None:
        self.application = application
        speech = SpeechSettings.from_options(options)
        self.profile = speech.apply_to(profile)
        self.id = secrets.token_hex(12)
        self.windows = options.get("source") == "windows"
        self.pair = "" if self.windows else secrets.token_urlsafe(28)
        self.loop_task: asyncio.Task[None] | None = None
        self.epoch = 0
        self.browser: web.WebSocketResponse | None = None
        self.paired_at_ms = millis()
        self.paused = False
        self.closed = False
        self.attached = False
        self.live = options["mode"] in ("live", "codex")
        self.codex = options["mode"] == "codex"
        self.fast_advisor = options.get("fastAdvisor", True) is not False
        self.voice_model = (
            "auto" if options.get("codexVoice") == "auto" else codex_client.LIVE_MODEL
        )
        self.voice: codex_client.Voice | None = None
        self.closing: asyncio.Task[None] | None = None
        self.probe_epoch = 0
        self.probe_job: asyncio.Task[None] | None = None
        self.next_probe: tuple[int, str, int | None] | None = None
        self.delivered: set[tuple[str, frozenset[str]]] = set()
        pack = scope(profile)
        use_bank = self.live and options.get("rag") is True
        use_book = (
            self.live
            and options.get("book") is True
            and pack == "1c"
            and getattr(application, "allow_book", True)
        )
        self.bank = knowledge.select_sources(
            application.bank
            if use_bank and application.bank and application.bank.pack == pack
            else None,
            getattr(application, "book", None) if use_book else None,
        )
        if isinstance(self.bank, knowledge.Sources):
            self.profile["technical1c"] = True
        self.last_topic = ""
        self.topic_time: float = 0
        self.bank_job: asyncio.Task[None] | None = None
        self.bank_sent_turn: int | None = None
        self.bank_refined = False
        self.last_guest_sound = 0.0
        self.recall = options.get("recall", True) is True
        self.expert = not self.codex and options.get("expert") is True
        self.web = self.expert and options.get("web") is True
        self.eager = speech.eagerness
        self.pace = speech.pace
        self.memory: Recall | None = None
        self.library: Reading | None = None
        self.prepared: JsonObject | None = None
        self.recall_warning = ""
        if self.recall:
            try:
                self.prepared = application.vault.prep(profile)
                self.memory = Recall(profile, prepared=self.prepared)
            except Exception:
                self.prepared = None
                self.recall_warning = "Часть памяти недоступна. Продолжаю без этих материалов."
                with contextlib.suppress(Exception):
                    self.memory = Recall(profile)
        try:
            self.library = Reading(profile, self.prepared, self.recall)
        except Exception:
            self.library = None
        self.notes_task: asyncio.Task[None] | None = None
        self.jobs: set[asyncio.Task[None]] = set()
        self.want_mic = (
            self.live
            and options.get("transcribe") is True
            and (not self.codex or options.get("micBilling") is True)
        )
        self.has_mic = False
        self.connected = False
        self.mic_task: asyncio.Task[None] | None = None
        self.mic_queue: microphone.AudioQueue | None = None
        self.turns = microphone.Turns()
        self.near = False
        self.quiet = 0
        self.issued = False
        self.deadline = 0
        self.limit = min(120, max(1, int(options.get("minutes", 15))))
        self.rate = [0, 0]

    def start_job(self, coroutine: Coroutine[Any, Any, object]) -> asyncio.Task[None]:
        started = False

        async def safe() -> None:
            nonlocal started
            started = True
            try:
                await coroutine
            except asyncio.CancelledError:
                raise
            except Exception as err:
                logging.warning("Meeting worker %s", type(err).__name__)
                await self.send("warning", text="Этот фрагмент не обработан. Слушаю дальше.")

        task = asyncio.create_task(safe())
        self.jobs.add(task)

        def finished(completed: asyncio.Task[None]) -> None:
            self.jobs.discard(completed)
            if not started:
                coroutine.close()

        task.add_done_callback(finished)
        return task

    async def send(self, kind: str, **data: object) -> None:
        if not self.closed:
            await self.application.broadcast(kind, id=self.id, **data)

    def cancel(self) -> None:
        self.probe_epoch += 1
        self.last_topic = ""
        self.topic_time = 0
        self.next_probe = None
        self.probe_job = None
        for job in list(self.jobs):
            if job is not asyncio.current_task():
                job.cancel()
        self.jobs.clear()
        self.mic_task = None
        self.mic_queue = None
        self.turns = microphone.Turns()
        self.near = False
        self.quiet = 0

    def start_capture(self) -> None:
        if not self.windows or self.closed or self.paused or self.loop_task or self.attached:
            return
        self.loop_task = asyncio.create_task(self.capture(self.epoch))

    async def capture(self, epoch: int) -> None:
        try:
            async with windows_output() as audio:
                if self.closed or self.paused or epoch != self.epoch:
                    return
                self.attached = True
                await self.send("attached", mic=False, device="", source="windows", epoch=epoch)
                if self.recall_warning:
                    await self.send("warning", text=self.recall_warning)
                while not self.closed and epoch == self.epoch and not self.paused:
                    pcm = await audio.readexactly(1920)
                    if epoch == self.epoch and not self.paused and not self.closed:
                        await self.audio(b"\x01" + pcm)
        except asyncio.CancelledError:
            return
        except Exception as err:
            if self.closed or self.paused or epoch != self.epoch:
                return
            logging.warning("Loopback %s", type(err).__name__)
            self.loop_task = None
            await self.send("captureError", text=SYSTEM_FAILED, epoch=epoch)
            await self.close()

    async def stop_capture(self) -> None:
        task = self.loop_task
        if task:
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)
            self.loop_task = None

    async def close(self) -> None:
        if not self.closing:
            self.closing = asyncio.create_task(self._close())
        await asyncio.shield(self.closing)

    async def _close(self) -> None:
        self.closed = True
        self.cancel()
        await self.stop_capture()
        if self.browser and not self.browser.closed:
            with contextlib.suppress(ConnectionError):
                await self.browser.send_json({"type": "finish"})
                await self.browser.close()
        if self.voice:
            await self.voice.close()
        if self.application.active is self:
            self.application.active = None

    async def cli_emit(self, kind: str, **props: Any) -> None:
        if self.closed:
            return
        if kind == "cliError":
            await self.send(kind, **props)
            await self.close()
        elif kind in ("cliCaption", "cliAnalysis") and not self.paused:
            await self.send(kind, **props)

    async def negotiate(self, sdp: str) -> str:
        epoch = self.epoch
        try:
            if self.codex:

                async def emit(kind: str, **props: Any) -> None:
                    if epoch == self.epoch:
                        await self.cli_emit(kind, **props)

                self.voice = codex_client.Voice(emit, self.fast_advisor)
                answer = await self.voice.connect(
                    sdp, self.profile, self.recall, self.pace, self.eager, self.voice_model
                )
            else:
                answer = await live.connect(
                    self.application.key,
                    sdp,
                    self.profile,
                    self.expert,
                    self.recall,
                    self.web,
                    self.eager,
                    self.pace,
                )
            if self.closed or self.application.active is not self or epoch != self.epoch:
                raise ValueError("Сеанс уже завершён")
            self.connected = True
            if self.codex and self.voice:
                await self.send("cliReady", requested=self.voice_model, advisor=self.voice.model)
            return answer
        except BaseException:
            if epoch == self.epoch:
                await self.close()
            raise

    async def mic_sender(self, queue: microphone.AudioQueue) -> None:
        try:
            if self.application.test:
                return
            await microphone.transcribe(self.application.key, queue, self.microphone_event)
        except Exception:
            self.want_mic = False
            await self.send(
                "warning",
                text="OpenAI не удалось расшифровать микрофон. Подсказки по звуку вкладки продолжаются.",
            )

    async def microphone_event(self, kind: str, **payload: Any) -> None:
        if self.closed or self.paused or not self.has_mic:
            return
        await self.send(kind, **payload)
        if self.voice and self.recall and kind == "line" and payload.get("who") == "me":
            self.start_job(
                self.append_context(live.evidence("me", str(payload.get("text", ""))[:380]))
            )

    async def detach_mic(self) -> None:
        self.has_mic = self.want_mic = self.near = False
        if self.mic_task:
            self.mic_task.cancel()
        self.mic_task = None
        self.mic_queue = None
        self.turns = microphone.Turns()
        await self.send("micDetached", text="Микрофон недоступен. Слушаю вкладку без ваших реплик.")

    async def audio(self, frame: bytes) -> None:
        if self.paused or self.closed or len(frame) < 5 or len(frame) > 16385:
            return
        channel = frame[0]
        if channel not in (1, 2) or (len(frame) - 1) % 4:
            return
        if channel == 2 and not self.has_mic:
            return
        if channel == 1 and self.live:
            for client in tuple(self.application.channels):
                if not client.closed:
                    await client.send_bytes(frame)
        pcm = frame[1:]
        level = microphone.measure(pcm)
        if channel == 1 and self.bank and level >= BANK_LEVEL:
            self.last_guest_sound = time.monotonic()
        if millis() - self.rate[channel - 1] > 75:
            self.rate[channel - 1] = millis()
            await self.send("level", ch=channel, value=min(1, level * 7))
        if channel != 2 or not self.has_mic:
            return
        self.quiet = self.quiet + len(pcm) // 2 if level < 0.007 else 0
        near = level >= 0.012 or self.near and self.quiet < 9600
        if near != self.near:
            self.near = near
            await self.send("edge", ch=2, talking=near)
        if not (
            self.live
            and self.want_mic
            and self.connected
            and self.application.key
            and not self.application.test
        ):
            return
        block, commit = self.turns.feed(pcm, level)
        if not block:
            return
        if self.mic_task is None or self.mic_queue is None:
            self.mic_queue = asyncio.Queue(125)
            self.mic_task = self.start_job(self.mic_sender(self.mic_queue))
        try:
            self.mic_queue.put_nowait((block, commit))
        except asyncio.QueueFull:
            self.want_mic = False
            self.mic_task.cancel()
            await self.send(
                "warning",
                text="Микрофон отключён от расшифровки из-за задержки сети. Звук вкладки не прерывался.",
            )

    def background_notes(self, text: str, sequence: int | None = None) -> None:
        if self.notes_task:
            self.notes_task.cancel()

        async def lookup() -> None:
            try:
                docs = await asyncio.to_thread(self.library.find, text) if self.library else []
            except Exception:
                docs = []
            await self.send("manual", docs=docs, seq=sequence)

        self.notes_task = self.start_job(lookup())

    async def command(self, command: Payload) -> None:
        if self.closed or command.get("id") != self.id:
            return
        cmd = command.get("op")
        if cmd == "end":
            await self.close()
            return
        if cmd == "attachWindows":
            if self.windows and not self.epoch:
                self.start_capture()
            return
        if cmd == "pause":
            if type(command.get("pause")) is not bool or self.paused == command["pause"]:
                return
            self.paused = command["pause"]
            self.cancel()
            if self.windows:
                if self.paused:
                    self.epoch += 1
                    self.attached = False
                    self.connected = False
                    self.issued = False
                    self.delivered.clear()
                    self.bank_sent_turn = None
                    self.last_guest_sound = 0
                    old, self.voice = self.voice, None
                    await self.stop_capture()
                    if old:
                        await old.close()
                else:
                    self.paired_at_ms = millis()
                    self.start_capture()
                return
            if self.browser:
                await self.browser.send_json({"type": "pause", "paused": self.paused})
        if self.paused:
            return
        if cmd == "probe" and self.live:
            text = str(command.get("text", ""))[:700]
            self.background_notes(text, command.get("seq"))
            self.probe_epoch += 1
            turn = command.get("turn")
            if type(turn) is int and turn >= 0:
                self.search_bank(text, command.get("seq"), turn)
            self.next_probe = (self.probe_epoch, text, command.get("seq"))
            if not self.probe_job or self.probe_job.done():
                self.probe_job = self.start_job(self.dispatch_probes())

    def search_bank(self, text: str, sequence: int | None, turn: int) -> None:

        bank = self.bank
        if not bank:
            return
        if isinstance(self.bank, knowledge.Sources) and time.monotonic() - self.topic_time < 32:
            text = knowledge.followup(text, self.last_topic)
        refine = turn == self.bank_sent_turn
        if refine and (
            self.bank_refined
            or not isinstance(self.bank, knowledge.Sources)
            or not self.bank.bank
            or not knowledge.refinement(text)
        ):
            return
        if self.bank_job and not self.bank_job.done():
            self.bank_job.cancel()
        epoch = self.probe_epoch

        async def retrieve() -> None:

            await asyncio.sleep(0.115)
            started = time.perf_counter()

            def stale() -> bool:
                return (
                    self.paused
                    or self.closed
                    or self.probe_epoch != epoch
                    or self.application.active is not self
                    or (self.bank_sent_turn == turn and not refine)
                )

            if stale():
                return
            try:
                result = await asyncio.wait_for(asyncio.to_thread(bank.search, text), 0.12)
                elapsed = round((time.perf_counter() - started) * 1000, 2)
                if stale():
                    return
                if elapsed > 120:
                    raise TimeoutError
                if result is None:
                    await self.send("bankUpdate", state="miss", turn=turn, seq=sequence, ms=elapsed)
                    return
            except Exception:
                if not stale():
                    await self.send(
                        "bankUpdate",
                        state="skipped",
                        turn=turn,
                        seq=sequence,
                        ms=round((time.perf_counter() - started) * 1000, 2),
                    )
                return

            gate_start = time.monotonic()
            if not result.early:
                deadline = gate_start + BANK_WAIT
                while not stale():
                    now = time.monotonic()
                    remaining = self.last_guest_sound + BANK_QUIET - now
                    if remaining <= 0:
                        break
                    if now >= deadline:
                        await self.send(
                            "bankUpdate",
                            state="skipped",
                            turn=turn,
                            seq=sequence,
                            ms=elapsed,
                            holdMs=round((now - gate_start) * 1000, 1),
                        )
                        return
                    await asyncio.sleep(min(remaining, deadline - now))
            if stale():
                return
            self.bank_sent_turn = turn
            self.bank_refined = refine or result.display().get("key") in (
                "physical-accum",
                "register-pair",
            )
            if isinstance(self.bank, knowledge.Sources):
                self.last_topic = text if knowledge.families(text) else ""
                self.topic_time = time.monotonic()
            hold = round((time.monotonic() - gate_start) * 1000, 1)
            evidence = result.context()

            state = "local"
            if self.codex and self.voice:
                try:
                    if await self.voice.append(evidence):
                        state = "accepted"
                except codex_client.CodexError:
                    pass
            if self.closed or self.paused:
                return
            await self.send(
                "bankUpdate",
                state=state,
                turn=turn,
                seq=sequence,
                ms=elapsed,
                holdMs=hold,
                early=result.early,
                note=result.display(),
                context="" if self.codex else evidence,
            )

        self.bank_job = self.start_job(retrieve())

    async def append_context(self, text: str) -> bool:
        if self.closed or self.paused or not self.voice or not self.recall:
            return False
        try:
            return await self.voice.append(text)
        except codex_client.CodexError:
            if not self.closed:
                await self.send(
                    "warning", text="Codex не принял фоновую заметку. Голос продолжает работать."
                )
            return False

    async def dispatch_probes(self) -> None:

        while self.next_probe and not self.closed and not self.paused:
            epoch, text, sequence = self.next_probe
            self.next_probe = None
            if not self.memory:
                continue
            candidate = self.memory.fork()
            try:
                item = await asyncio.to_thread(candidate.lookup, text, live=True)
            except Exception:
                continue
            if self.closed or self.paused or epoch != self.probe_epoch:
                continue
            if item:
                if self.codex:
                    signature = (
                        item["source"],
                        frozenset(re.split(r"(?<=[.!?])\s+", item["text"])),
                    )
                    if signature not in self.delivered:
                        if not await self.append_context(live.evidence("bio", item)):
                            continue
                        self.delivered.add(signature)
                        await self.send("evidence", seq=sequence, source=item["source"])
                else:
                    await self.send("fact", item=item, seq=sequence)
            if epoch == self.probe_epoch:
                self.memory = candidate
