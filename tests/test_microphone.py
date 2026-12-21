import asyncio
import base64
import tempfile
import unittest
from array import array
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

ROOT = Path(__file__).resolve().parents[1]
import aiohttp

from persona import application
from persona.vault import Vault
from persona.voice import meeting, microphone

VOICE = array("h", [6100, -900, 5500, -100] * 384).tobytes()
SILENT = bytes(len(VOICE))


class FakeWS:
    def __init__(self):
        self.sent = []
        self.inbound = asyncio.Queue()

    def __aiter__(self):
        return self

    async def __anext__(self):
        evt = await self.inbound.get()
        return SimpleNamespace(type=aiohttp.WSMsgType.TEXT, json=lambda: evt)

    async def send_json(self, d):
        self.sent.append(d)


class Mic(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        vault = Vault(folder.name)
        with patch.object(application, "Vault", lambda: vault):
            self.st = application.Application(True)
        self.st.key = "TEST-ONLY"
        self.st.initialized = True
        self.p = vault.save({"name": "QA", "role": "Python"})
        self.st.broadcast = AsyncMock()

    def test_downsample_and_commits(self):
        turns = microphone.Turns()
        for _i in range(20):
            self.assertEqual(turns.feed(SILENT, 0), (b"", False))
        block, end = turns.feed(VOICE, microphone.measure(VOICE))
        self.assertEqual(len(block), 5 * len(VOICE) // 2)
        self.assertFalse(end)
        self.assertEqual(list(memoryview(block).cast("h")[-2:]), [2600, 2700])
        self.assertEqual(sum(turns.feed(SILENT, 0)[1] for i in range(22)), 1)

    async def test_no_old_modes(self):
        for mode in ("local", "demo"):
            with self.assertRaises(ValueError):
                await self.st.session(self.p, {"mode": mode, "consent": True})

    async def test_no_mic_or_unpaid_connection(self):
        with patch.object(microphone, "transcribe", new_callable=AsyncMock) as send:
            for mode, want, ready, mic in [
                ("check", True, True, True),
                ("live", False, True, True),
                ("live", True, False, True),
                ("live", True, True, False),
                ("live", True, True, True),
            ]:
                m = meeting.Meeting(self.st, self.p, {"mode": mode, "transcribe": want})
                m.has_mic = mic
                m.connected = ready
                await m.audio(b"\x02" + VOICE)
                await asyncio.sleep(0)
                await m.close()
            send.assert_not_awaited()

    async def test_stream_and_completion(self):
        ws = FakeWS()
        q = asyncio.Queue()
        emit = AsyncMock()
        task = asyncio.create_task(microphone.stream(ws, q, emit))
        pcm = microphone.resample(VOICE)
        await q.put((pcm, True))
        for _ in range(8):
            await asyncio.sleep(0)
        self.assertEqual(
            ws.sent[0]["session"]["audio"]["input"]["transcription"]["model"], "gpt-live-transcribe"
        )
        self.assertEqual(ws.sent[0]["session"]["audio"]["input"]["format"]["rate"], 24000)
        self.assertIsNone(ws.sent[0]["session"]["audio"]["input"]["turn_detection"])
        self.assertEqual(base64.b64decode(ws.sent[1]["audio"]), pcm)
        self.assertEqual(ws.sent[2], {"type": "input_audio_buffer.commit"})
        await ws.inbound.put({"type": microphone.PREFIX + "delta", "delta": "Я"})
        await ws.inbound.put(
            {"type": microphone.PREFIX + "completed", "transcript": "Я начну с замеров."}
        )
        await asyncio.sleep(0)
        emit.assert_awaited_once_with("line", who="me", text="Я начну с замеров.")
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)

    async def test_separate_routing_and_pause(self):
        started = asyncio.Event()

        async def fake(key, queue, emit):
            block, end = await queue.get()
            self.assertEqual(block, microphone.resample(VOICE))
            started.set()
            await asyncio.Event().wait()

        SimpleNamespace(closed=False, send_bytes=AsyncMock())
        router = AsyncMock()
        router.closed = False
        self.st.channels.add(router)
        with patch.object(microphone, "transcribe", side_effect=fake):
            self.st.test = False
            m = meeting.Meeting(self.st, self.p, {"mode": "live", "transcribe": True})
            m.has_mic = m.connected = True
            await m.audio(b"\x01" + VOICE)
            self.assertIsNone(m.mic_task)
            await m.audio(b"\x02" + VOICE)
            await asyncio.wait_for(started.wait(), 1)
            router.send_bytes.assert_awaited_once_with(b"\x01" + VOICE)
            pending = m.mic_task
            await m.command({"op": "pause", "id": m.id, "pause": True})
            await asyncio.sleep(0)
            self.assertTrue(pending.cancelled())
            await m.audio(b"\x02" + VOICE)
            self.assertIsNone(m.mic_task)
            await m.close()


if __name__ == "__main__":
    unittest.main()
