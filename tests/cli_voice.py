from __future__ import annotations

import argparse
import asyncio
import base64
import contextlib
import hashlib
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import wave
from collections.abc import AsyncIterator
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from voice_tests.cases import TRACKS
from voice_tests.fixtures import Clip, load_clips

INTERVIEW = {
    "R1": "Так, давайте теперь по платформе один эс. Времени осталось немного, просто напомните. Если коротко, чем отличаются регистры накопления от регистров расчёта?",
    "R2": "А теперь про регистр накопления. Где хранятся измерения, где ресурсы, и будет ли одинаковым кластерный индекс у движений и итогов в Майкрософт эс кью эл сервере?",
    "R3": "У сотрудника оклад за месяц и три дня больничного. Что сделает сам регистр расчёта при вытеснении, а что мне надо написать в коде?",
    "R4": "У нас большой интернет-магазин. Как бы вы разгрузили сервер один эс, где хранили бы картинки и как разделили сервисы, если в облако нельзя?",
}


def synthesize(directory: Path, key: str) -> Clip:

    file = directory / (key + "-guest.wav")
    env = dict(os.environ, DP_TEST_QUESTION=INTERVIEW[key], DP_TEST_WAV=str(file))
    command = """$ErrorActionPreference='Stop'
    Add-Type -AssemblyName System.Speech
    $voice=New-Object System.Speech.Synthesis.SpeechSynthesizer
    try {
      $name=$voice.GetInstalledVoices() | Where-Object { $_.VoiceInfo.Culture.Name -eq 'ru-RU' } | Select-Object -First 1
      if (!$name){throw 'Install a Russian SAPI voice for the R1-R4 test fixtures.'}
      $voice.SelectVoice($name.VoiceInfo.Name)
      $voice.Rate=2
      $voice.SetOutputToWaveFile($env:DP_TEST_WAV)
      $voice.Speak($env:DP_TEST_QUESTION)
    } finally { $voice.Dispose() }"""
    shell = (
        Path(os.environ["SYSTEMROOT"])
        / "System32"
        / "WindowsPowerShell"
        / "v1.0"
        / "powershell.exe"
    )
    subprocess.run(
        [str(shell), "-NoProfile", "-NonInteractive", "-Command", command],
        check=True,
        timeout=30,
        env=env,
        creationflags=subprocess.CREATE_NO_WINDOW,
    )
    with wave.open(str(file), "rb") as f:
        assert f.getsampwidth() == 2 and f.getnchannels() == 1
        rate = f.getframerate()
        samples = memoryview(f.readframes(f.getnframes())).cast("h")
        last = max(i for i, s in enumerate(samples) if abs(s) > 180)
    return {
        "id": key,
        "topic": "Интервью 1С",
        "q": INTERVIEW[key],
        "sound": base64.b64encode(file.read_bytes()).decode("ascii"),
        "last": 1000 * last / rate,
        "duration": 1000 * len(samples) / rate,
    }


class FixturePipe:
    def __init__(self) -> None:
        self.payload = b""
        self.finished: asyncio.Future[float] | None = None
        self.tick = 0.0

    @contextlib.asynccontextmanager
    async def open(self) -> AsyncIterator[FixturePipe]:
        self.tick = time.monotonic()
        try:
            yield self
        finally:
            self.payload = b""
            if self.finished and not self.finished.done():
                self.finished.cancel()

    async def readexactly(self, n: int) -> bytes:
        assert n == 1920
        self.tick = max(self.tick + 0.020, time.monotonic() - 0.010)
        await asyncio.sleep(max(0, self.tick - time.monotonic()))
        audio, self.payload = self.payload[:n], self.payload[n:]
        if audio and not self.payload and self.finished and not self.finished.done():
            self.finished.set_result(time.time() * 1000 - (n - len(audio)) / 96)
        return audio.ljust(n, b"\0")

    async def play(self, raw: bytes) -> float:
        assert not self.payload
        with wave.open(io.BytesIO(raw), "rb") as f:
            assert f.getnchannels() == 1 and f.getsampwidth() == 2
            samples = memoryview(f.readframes(f.getnframes())).cast("h")
            rate = f.getframerate()

        def resample() -> bytes:
            from array import array

            out = array("h")
            for i in range(len(samples) * 48000 // rate):
                j, r = divmod(i * rate, 48000)
                out.append(
                    (samples[j] * (48000 - r) + samples[min(len(samples) - 1, j + 1)] * r) // 48000
                )
            return out.tobytes()

        self.payload = await asyncio.to_thread(resample)
        self.finished = asyncio.get_running_loop().create_future()
        return await asyncio.wait_for(self.finished, 63)


def parse() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Opt-in live test. Only built-in synthetic questions can be used."
    )
    parser.add_argument("--use-codex-limits", action="store_true", required=True)
    parser.add_argument("--suite", choices=tuple(TRACKS), required=True)
    parser.add_argument(
        "--cases", default="S0", help="Ordered comma-separated IDs from voice_tests/cases.py"
    )
    parser.add_argument(
        "--save-wav", action="store_true", help="Save the synthetic replies locally for listening"
    )
    parser.add_argument(
        "--without-bank",
        action="store_true",
        help="Disable the technical bank, independently of profile memory",
    )
    parser.add_argument(
        "--demo-book",
        action="store_true",
        help="Exercise book retrieval with two synthetic pages (1c only)",
    )
    parser.add_argument("--without-profile", action="store_true", help="Hide resume from the model")
    parser.add_argument("--depth", choices=("interview", "deep", "brief"), default="interview")
    parser.add_argument("--pace", choices=("slow", "natural", "fast"), default="slow")
    parser.add_argument("--sentence-pause", choices=("short", "medium", "long"), default="medium")
    parser.add_argument("--fillers", choices=("off", "light", "casual"), default="casual")
    parser.add_argument(
        "--windows-fixture",
        action="store_true",
        help="Use 48 kHz synthetic Windows packets only. Never opens WASAPI.",
    )
    args = parser.parse_args()
    if args.demo_book and args.suite != "1c":
        parser.error("Use --demo-book with --suite 1c.")
    args.ids = args.cases.split(",")
    available = {x[0] for x in TRACKS[args.suite][2]}
    if args.suite == "1c":
        available.update(INTERVIEW)
    if not set(args.ids) <= available or len(set(args.ids)) != len(args.ids):
        parser.error("Choose distinct IDs from " + ", ".join(sorted(available)))
    return args


async def run(args: argparse.Namespace) -> None:
    node = shutil.which("node")
    if not node:
        raise RuntimeError("Установите Node.js")
    (ROOT / "runtime").mkdir(exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix="qa-" + args.suite + "-", dir=ROOT / "runtime"))
    print("Output", out.relative_to(ROOT), flush=True)
    os.environ["PERSONA_DATA"] = str(out / "isolated")
    from persona import server
    from persona.paths import DATA
    from persona.vault import write
    from persona.voice import live, meeting
    from persona.voice.codex_client import environment

    assert DATA.resolve() == (out / "isolated").resolve()
    clips = load_clips()
    selected = {clip["id"]: clip for clip in clips[args.suite] if clip["id"] in args.ids}
    role, bio, cases = TRACKS[args.suite]
    questions = {i: q for i, _, q in cases}
    if args.suite == "1c":
        for key in args.ids:
            if key in INTERVIEW:
                selected[key] = synthesize(out, key)
                questions[key] = INTERVIEW[key]
    audio = {}
    manifest = []
    for key in args.ids:
        clip = selected[key]
        assert clip["q"] == questions[key]
        audio["/" + key + ".wav"] = raw = base64.b64decode(clip["sound"], validate=True)
        assert raw.startswith(b"RIFF") and 0 < clip["last"] <= clip["duration"] < 60000
        manifest.append(
            {
                "id": key,
                "question": clip["q"],
                "duration": clip["duration"],
                "last": clip["last"],
                "sha256": hashlib.sha256(raw).hexdigest(),
            }
        )
    original = server.static
    pipe = FixturePipe()

    async def conference(req: server.web.Request) -> server.web.Response:
        if args.windows_fixture and req.path == "/fixture":
            if not server.auth(application, req.headers.get("X-Persona")):
                raise server.web.HTTPForbidden()
            name = "/" + req.query["case"] + ".wav"
            if name not in audio:
                raise server.web.HTTPNotFound()
            return server.web.json_response({"when": await pipe.play(audio[name])})
        if req.path == "/call":
            return server.web.Response(
                content_type="text/html",
                text=(
                    "<!doctype html><title>DotPersona QA conference 9AZ2</title>"
                    '<audio id="guest" preload="auto"></audio>'
                ),
            )
        if req.path in audio:
            return server.web.Response(body=audio[req.path], content_type="audio/wav")
        return await original(req)

    with contextlib.ExitStack() as patches:
        patches.enter_context(patch.object(server, "static", conference))
        if args.windows_fixture:
            patches.enter_context(patch.object(meeting, "windows_output", pipe.open))
        application, close = await server.create(False, allow_book=args.demo_book)
        try:
            await application.ready.wait()
            profile = application.vault.save(
                {
                    "name": "Демо · " + role,
                    "role": role,
                    "bio": bio,
                    "meeting": "Техническое обсуждение",
                    "style": "Коротко, от первого лица, на русском языке.",
                    "library": args.suite,
                    "files": [],
                }
            )
            enabled = bool(
                application.bank and application.bank.pack == args.suite and not args.without_bank
            )
            if args.demo_book:
                from tests.book_fixture import demo_index

                assert application.book is None
                application.book = demo_index()
                application.book_info = application.book.info
            speech = {
                "pace": args.pace,
                "sentencePause": args.sentence_pause,
                "fillers": args.fillers,
            }
            prefs = dict(
                **speech,
                profile=profile["id"],
                provider="codex",
                source="windows" if args.windows_fixture else "tab",
                book=args.demo_book,
                answerDepth=args.depth,
                rag=enabled,
                recall=not args.without_profile,
                minutes=min(15, 2 + len(args.ids)),
                keys=False,
            )
            write(application.vault.root / "preferences.dp", prefs)
            meta = {
                "suite": args.suite,
                "profile": not args.without_profile,
                "windowsFixture": args.windows_fixture,
                "demoBook": args.demo_book,
                "plan": args.ids,
                "scenario": bio if prefs["recall"] else "",
                "variant": ("rag-" + args.suite + "-v0140" if enabled else "rag-off"),
                "bank": application.bank_info if enabled else None,
                "protocol": "cli-voice-1",
                "depth": args.depth,
                "source": "synthetic SAPI / LIVE_TEST.html",
            }
            meta["speech"] = speech
            voice = live.voice_instructions(
                {
                    **profile,
                    "sentencePause": args.sentence_pause,
                    "fillers": args.fillers,
                    "answerDepth": args.depth,
                    "technical1c": enabled or args.demo_book,
                },
                prefs["recall"],
                args.pace,
            )
            meta["instructionsSha256"] = hashlib.sha256(
                json.dumps(voice, sort_keys=True).encode()
            ).hexdigest()
            assert not application.key
            env = environment()
            payload = {
                "base": "http://" + application.addr,
                "token": application.token,
                "out": str(out),
                "cases": manifest,
                "meta": meta,
                "wav": args.save_wav,
                "role": role,
            }
            proc = await asyncio.create_subprocess_exec(
                node,
                "tests/cli_voice.cjs",
                stdin=subprocess.PIPE,
                env=env,
                cwd=ROOT,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
            try:
                await asyncio.wait_for(
                    proc.communicate(json.dumps(payload).encode()), 125 + 80 * len(manifest)
                )
            finally:
                if proc.returncode is None:
                    proc.terminate()
                    await proc.wait()
            if proc.returncode:
                raise SystemExit(proc.returncode)
            assert not application.key
            assert not application.vault.list_records("meetings")
            for _ in range(120):
                if application.active is None:
                    break
                await asyncio.sleep(0.1)
            assert application.active is None, "Session not closed"
            print("OK · session closed, no saved meeting, no API key", flush=True)
        finally:
            await close()


if __name__ == "__main__":
    asyncio.run(run(parse()))
