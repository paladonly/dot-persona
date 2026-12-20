"""Independent microphone stream for OpenAI transcription. Audio is never written to disk."""
import asyncio
import base64
import collections
import ssl
from array import array

import aiohttp
import certifi

ENDPOINT = 'wss://api.openai.com/v1/realtime?intent=transcription'
CONFIG = {'type':'session.update','session':{'type':'transcription','audio':{'input':{
    'format':{'type':'audio/pcm','rate':24000},
    'transcription':{'model':'gpt-live-transcribe'},'turn_detection':None}}}}
PREFIX='conversation.item.input_audio_transcription.'


def measure(pcm):
    """Meter only, never classify or transcribe a speaker on this machine."""
    samples=memoryview(pcm).cast('h')[::4]
    return (sum(v*v for v in samples)/max(len(samples),1))**.5/32768


def resample(pcm):
    # The browser worklet emits mono signed PCM16 at 48 kHz on Windows.
    x=memoryview(pcm).cast('h')
    return array('h',((a+b)//2 for a,b in zip(x[::2],x[1::2]))).tobytes()


class Turns:
    """Level-based boundaries for client commits. Only ever applied to the microphone."""
    def __init__(self):
        self.lead=collections.deque(maxlen=5)
        self.active=False
        self.quiet=0
        self.samples=0

    def feed(self,pcm,level):
        data=resample(pcm)
        if not self.active:
            self.lead.append(data)
            if level<.012:return b'',False
            data=b''.join(self.lead)
            self.lead.clear()
            self.active=True
        length=len(data)//2
        self.samples+=length
        self.quiet=self.quiet+length if level<.007 else 0
        commit=self.quiet>=9600 or self.samples>=24000*20
        if commit:self.active=False;self.quiet=0;self.samples=0
        return data,commit


async def stream(ws,queue,emit):
    await ws.send_json(CONFIG)
    async def write():
        while True:
            pcm,commit=await queue.get()
            await ws.send_json({'type':'input_audio_buffer.append','audio':base64.b64encode(pcm).decode('ascii')})
            if commit:await ws.send_json({'type':'input_audio_buffer.commit'})
    async def read():
        async for message in ws:
            if message.type!=aiohttp.WSMsgType.TEXT:break
            event=message.json()
            kind=event.get('type')
            if kind in ('error',PREFIX+'failed'):
                raise RuntimeError('Microphone transcription failed')
            if kind==PREFIX+'completed':
                text=str(event.get('transcript') or '').strip()[:2500]
                if text:await emit('line',who='me',text=text)
        raise ConnectionError('Transcription stream ended')
    tasks=[asyncio.create_task(fn()) for fn in (read,write)]
    try:
        done,_=await asyncio.wait(tasks,return_when=asyncio.FIRST_COMPLETED)
        for task in done:task.result()
    finally:
        for task in tasks:task.cancel()
        await asyncio.gather(*tasks,return_exceptions=True)


async def transcribe(key,queue,emit):
    if not key:raise PermissionError('Missing API key')
    context=ssl.create_default_context()
    context.load_verify_locations(certifi.where())
    async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=None,sock_connect=12),trust_env=False) as client:
        async with client.ws_connect(ENDPOINT,headers={'Authorization':'Bearer '+key},
                                     heartbeat=20,ssl=context,max_msg_size=1024*1024) as ws:
            await stream(ws,queue,emit)
