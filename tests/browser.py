from __future__ import annotations

import argparse
import asyncio
import base64
import contextlib
import json
import math
import os
import shutil
import struct
import subprocess
import sys
import tempfile
from collections.abc import AsyncIterator
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
SCRIPTS = {
    "bank": "bank-ui",
    "roles": "roles_ui",
    "webrtc": "webrtc",
    "integrated": "integrated",
    "windows": "windows-ui",
    "layout": "layout",
}
TEST_KEY = "synthetic-test-mode-does-not-permit-cloud"


def arguments() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Сценарии интерфейса с тестовым сервером")
    group = parser.add_mutually_exclusive_group()
    for name in SCRIPTS:
        group.add_argument(f"--{name}", dest="scenario", action="store_const", const=name)
    parser.set_defaults(scenario="integrated")
    parser.add_argument("--python", action="store_true", help="Загрузить банк Python")
    parser.add_argument("--receive-only", action="store_true")
    options = parser.parse_args()
    if options.receive_only and options.scenario != "integrated":
        parser.error("--receive-only работает только в сценарии --integrated")
    return options


class SyntheticAudio:
    def __init__(self) -> None:
        self.frame = b"".join(
            struct.pack("<h", int(7300 * math.sin(2 * math.pi * index / 60)))
            for index in range(960)
        )

    async def readexactly(self, count: int) -> bytes:
        assert count == len(self.frame)
        await asyncio.sleep(0.02)
        return self.frame


@contextlib.asynccontextmanager
async def simulated_output() -> AsyncIterator[SyntheticAudio]:
    yield SyntheticAudio()


async def play(script: str, payload: str, receive_only: bool) -> None:
    node = shutil.which("node")
    if not node:
        raise RuntimeError("Установите Node.js")
    env = {
        key: value
        for key, value in os.environ.items()
        if not key.startswith(("OPENAI_", "ELECTRON_"))
    }
    flags = ["--receive-only"] if receive_only else []
    process = await asyncio.create_subprocess_exec(
        node,
        f"tests/{script}.cjs",
        *flags,
        stdin=subprocess.PIPE,
        cwd=ROOT,
        env=env,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    )
    try:
        await asyncio.wait_for(process.communicate(payload.encode()), 90)
    finally:
        if process.returncode is None:
            process.terminate()
            await process.wait()
    if process.returncode:
        raise SystemExit(process.returncode)


async def run(options: argparse.Namespace) -> None:
    from persona import server
    from persona.context import rag, reference
    from persona.vault import write
    from persona.voice import meeting
    from tests.book_fixture import demo_index
    from voice_tests.fixtures import load_clips

    clips = load_clips()
    samples = {"/guest.wav": clips["1c"][2], "/mine.wav": clips["python"][0]}
    static = server.static

    async def conference(request: server.web.Request) -> server.web.StreamResponse:
        if request.path == "/call":
            return server.web.Response(
                content_type="text/html",
                text='<!doctype html><title>DotPersona Synthetic Conference 5H92</title><h1>Test conference</h1><audio id="guest" src="/guest.wav"></audio>',
            )
        if request.path in samples:
            audio = base64.b64decode(samples[request.path]["sound"], validate=True)
            return server.web.Response(body=audio, content_type="audio/wav")
        return await static(request)

    audio = meeting.Meeting.audio
    answered: set[meeting.Meeting] = set()

    async def mock_mic(session: meeting.Meeting, frame: bytes) -> None:
        await audio(session, frame)
        if frame[0] == 2 and session.near and session not in answered:
            answered.add(session)
            await session.send("line", who="me", text="У нас есть внешний идентификатор операции.")

    scenario = options.scenario
    pack = "python" if options.python else "1c"
    with contextlib.ExitStack() as patches:
        patches.enter_context(patch.object(server, "static", conference))
        patches.enter_context(patch.object(reference, "installed", return_value=None))
        patches.enter_context(patch.object(meeting, "windows_output", simulated_output))
        if scenario == "integrated":
            patches.enter_context(patch.object(meeting.Meeting, "audio", mock_mic))
        application, close = await server.create(True)
        try:
            await application.ready.wait()
            assert application.test and not application.key
            if scenario in {"windows", "bank", "layout"}:
                application.bank, application.bank_info = rag.load(rag.bank_path(pack))
                assert application.bank and application.bank.pack == pack
            if scenario in {"bank", "layout"}:
                application.cli_info = {"state": "ready", "version": "test"}
            if scenario in {"integrated", "windows"}:
                application.key = TEST_KEY
            if scenario == "windows":
                write(
                    application.vault.root / "preferences.dp",
                    {"interrupt": True, "provider": "live", "keys": True, "pace": "fast"},
                )
                application.book = demo_index()
                application.book_info = application.book.info
            payload = json.dumps(
                {"base": "http://" + application.addr, "token": application.token, "pack": pack}
            )
            await play(SCRIPTS[scenario], payload, options.receive_only)
        finally:
            await close()


def main() -> None:
    options = arguments()
    (ROOT / "runtime/screens").mkdir(parents=True, exist_ok=True)
    with (
        tempfile.TemporaryDirectory(prefix="dot-ui-", dir=ROOT / "runtime") as data,
        patch.dict(os.environ, {"PERSONA_DATA": data, "DOT_PERSONA_EDITION": "codex"}),
    ):
        asyncio.run(run(options))


if __name__ == "__main__":
    main()
