import asyncio
import contextlib
import tempfile
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, patch

ROOT = Path(__file__).resolve().parents[1]
from persona import application
from persona.vault import Vault, demo_profile
from persona.voice import codex_client, meeting, win_audio


class SystemAudio(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        vault = Vault(self.temp.name)
        with patch.object(application, "Vault", lambda: vault):
            self.st = application.Application()
            await self.st.init()
        self.st.broadcast = AsyncMock()
        self.profile = vault.save(demo_profile())
        self.opts = {"mode": "codex", "billing": True, "consent": True, "source": "windows"}
        self.pipes = []
        self.stopped = []

        @contextlib.asynccontextmanager
        async def output():
            stream = asyncio.StreamReader()
            self.pipes.append(stream)
            try:
                yield stream
            finally:
                self.stopped.append(stream)

        gate = patch.object(meeting, "windows_output", output)
        gate.start()
        self.addCleanup(gate.stop)

    async def asyncTearDown(self):
        if self.st.active:
            await self.st.active.close()

    async def command(self, method, **fields):
        await self.cur.command(dict(op=method, id=self.cur.id, **fields))

    async def begin(self, mode="codex"):
        info = await self.st.session(self.profile, {**self.opts, "mode": mode})
        self.assertEqual(info["pair"], "")
        self.cur = self.st.active
        self.assertFalse(self.cur.attached)
        self.assertFalse(self.cur.has_mic or self.cur.want_mic)
        self.assertFalse(self.pipes)
        await self.command("attachWindows")
        await asyncio.sleep(0.01)
        self.assertTrue(self.cur.attached)

    async def test_source_consent_and_no_mic(self):
        for denied in [
            {"consent": False},
            {"billing": False},
            {"transcribe": True},
            {"source": "all"},
        ]:
            with self.assertRaises(ValueError):
                await self.st.session(self.profile, {**self.opts, **denied})
        self.assertFalse(self.pipes)
        await self.st.session(self.profile, {**self.opts, "source": "tab"})
        self.cur = self.st.active
        self.assertTrue(self.cur.pair)
        await self.command("attachWindows")
        self.assertIsNone(self.cur.loop_task)

    async def test_idempotent_shortcuts_drop_pending_audio_and_old_voice(self):
        await self.begin()
        old = AsyncMock()
        self.cur.voice = old
        self.cur.issued = self.cur.connected = True
        self.cur.deadline = meeting.millis() + 80000
        deadline = self.cur.deadline
        client = AsyncMock()
        client.closed = False
        self.st.channels.add(client)
        self.pipes[0].feed_data(b"\1\2" * 960)
        await asyncio.sleep(0.02)
        client.send_bytes.assert_awaited_once_with(b"\1" + b"\1\2" * 960)
        await self.command("pause", pause=True)
        await self.command("pause", pause=True)
        self.assertEqual(self.cur.epoch, 1)
        self.assertEqual(self.stopped, self.pipes)
        old.close.assert_awaited_once()
        self.assertFalse(self.cur.attached or self.cur.issued or self.cur.connected)
        self.pipes[0].feed_data(b"\0" * 1920)
        await self.command("probe", text="stale", turn=6)
        self.assertIsNone(self.cur.next_probe)
        await self.command("pause", pause=False)
        await self.command("pause", pause=False)
        await asyncio.sleep(0.01)
        self.assertEqual(len(self.pipes), 2)
        self.assertEqual(self.cur.deadline, deadline)
        self.assertTrue(self.cur.attached)
        client.send_bytes.assert_awaited_once()
        self.pipes[1].feed_data(b"\0\2" * 960)
        await asyncio.sleep(0.02)
        client.send_bytes.assert_awaited_with(b"\1" + b"\0\2" * 960)
        self.assertEqual(client.send_bytes.await_count, 2)
        await self.cur.close()
        self.assertEqual(self.stopped, self.pipes)
        self.assertIsNone(self.st.active)

    async def test_stop_during_connection_cannot_resurrect_old_call(self):
        await self.begin()
        opened = asyncio.Event()
        resume = asyncio.Event()
        voice = AsyncMock()

        async def answer(*args):
            opened.set()
            await resume.wait()
            return "stale answer"

        voice.connect = answer
        with patch.object(codex_client, "Voice", return_value=voice):
            old = asyncio.create_task(self.cur.negotiate("stale offer"))
            await asyncio.wait_for(opened.wait(), 1)
            await self.command("pause", pause=True)
            await self.command("pause", pause=False)
            resume.set()
            with self.assertRaises(ValueError):
                await old
            self.assertIs(self.st.active, self.cur)
            self.assertFalse(self.cur.closed or self.cur.connected)
            self.assertEqual(self.cur.epoch, 1)
            voice.close.assert_awaited_once()

    async def test_silent_check_no_forwarding_or_transcription(self):
        await self.begin("check")
        client = AsyncMock()
        client.closed = False
        self.st.channels.add(client)
        self.pipes[0].feed_data(b"\0\7" * 960)
        await asyncio.sleep(0.025)
        client.send_bytes.assert_not_awaited()
        self.assertTrue(
            any(
                c.args == ("level",) and c.kwargs["value"] > 0
                for c in self.st.broadcast.await_args_list
            )
        )
        self.assertIsNone(self.cur.voice)
        self.assertFalse(self.cur.want_mic)

    async def test_device_failure_stops_and_does_not_change_source(self):
        await self.begin()
        self.pipes[0].feed_eof()
        await asyncio.sleep(0.05)
        self.assertTrue(self.cur.closed)
        self.assertIsNone(self.st.active)
        self.assertTrue(any(c.args == ("captureError",) for c in self.st.broadcast.await_args_list))

    def test_native_structures_and_exclusion(self):
        self.assertEqual(win_audio.C.sizeof(win_audio.PcmFormat), 18)
        self.assertEqual(win_audio.C.sizeof(win_audio.ProcessActivation), 12)
        self.assertEqual(win_audio.C.sizeof(win_audio.VariantBlob), 24)
        self.assertEqual(win_audio.stream.__wrapped__.__kwdefaults__["exclude"], True)
        self.assertEqual(win_audio.DEVICE, r"VAD\Process_Loopback")
        self.assertEqual(len(win_audio.CLIENT), 16)


if __name__ == "__main__":
    unittest.main()
