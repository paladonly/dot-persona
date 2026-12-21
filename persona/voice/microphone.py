from __future__ import annotations

import asyncio
import base64
import collections
import ssl
from array import array

import aiohttp
import certifi

from persona.models import EventSink

ENDPOINT = "wss://api.openai.com/v1/realtime?intent=transcription"
CONFIG = {
    "type": "session.update",
    "session": {
        "type": "transcription",
        "audio": {
            "input": {
                "format": {"type": "audio/pcm", "rate": 24000},
                "transcription": {"model": "gpt-live-transcribe"},
                "turn_detection": None,
            }
        },
    },
}
PREFIX = "conversation.item.input_audio_transcription."


def measure(pcm: bytes) -> float:

    samples = memoryview(pcm).cast("h")[::4]
    return (sum(sample * sample for sample in samples) / max(len(samples), 1)) ** 0.5 / 32768


def resample(pcm: bytes) -> bytes:

    samples = memoryview(pcm).cast("h")
    return array(
        "h",
        ((first + second) // 2 for first, second in zip(samples[::2], samples[1::2], strict=False)),
    ).tobytes()


type AudioQueue = asyncio.Queue[tuple[bytes, bool]]


class Turns:
    def __init__(self) -> None:
        self.lead: collections.deque[bytes] = collections.deque(maxlen=5)
        self.active = False
        self.quiet = 0
        self.samples = 0

    def feed(self, pcm: bytes, level: float) -> tuple[bytes, bool]:
        data = resample(pcm)
        if not self.active:
            self.lead.append(data)
            if level < 0.012:
                return b"", False
            data = b"".join(self.lead)
            self.lead.clear()
            self.active = True
        length = len(data) // 2
        self.samples += length
        self.quiet = self.quiet + length if level < 0.007 else 0
        commit = self.quiet >= 9600 or self.samples >= 24000 * 20
        if commit:
            self.active = False
            self.quiet = 0
            self.samples = 0
        return data, commit


async def stream(
    socket: aiohttp.ClientWebSocketResponse, queue: AudioQueue, emit: EventSink
) -> None:
    await socket.send_json(CONFIG)

    async def write() -> None:
        while True:
            pcm, commit = await queue.get()
            await socket.send_json(
                {
                    "type": "input_audio_buffer.append",
                    "audio": base64.b64encode(pcm).decode("ascii"),
                }
            )
            if commit:
                await socket.send_json({"type": "input_audio_buffer.commit"})

    async def read() -> None:
        async for message in socket:
            if message.type != aiohttp.WSMsgType.TEXT:
                break
            event = message.json()
            kind = event.get("type")
            if kind in ("error", PREFIX + "failed"):
                raise RuntimeError("Microphone transcription failed")
            if kind == PREFIX + "completed":
                text = str(event.get("transcript") or "").strip()[:2500]
                if text:
                    await emit("line", who="me", text=text)
        raise ConnectionError("Transcription stream ended")

    tasks = [asyncio.create_task(worker()) for worker in (read, write)]
    try:
        done, _ = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
        for task in done:
            task.result()
    finally:
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)


async def transcribe(key: str, queue: AudioQueue, emit: EventSink) -> None:
    if not key:
        raise PermissionError("Missing API key")
    context = ssl.create_default_context()
    context.load_verify_locations(certifi.where())
    async with (
        aiohttp.ClientSession(
            timeout=aiohttp.ClientTimeout(total=None, sock_connect=12), trust_env=False
        ) as client,
        client.ws_connect(
            ENDPOINT,
            headers={"Authorization": "Bearer " + key},
            heartbeat=20,
            ssl=context,
            max_msg_size=1024 * 1024,
        ) as socket,
    ):
        await stream(socket, queue, emit)
