"""Offline synthesis and recognition, 16 kHz mono. No storage of call audio."""
import base64
import io
import json
import os
import re
import subprocess
import threading
import wave

from paths import MODELS, ROOT
import numpy as np
import sherpa_onnx as sh

RATE = 16000
FRAME = 512

def vocalize(text):
    replacements = {
        "Python":"пайтон", "FastAPI":"фаст эй пи ай", "asyncio":"эйсинк ай о", "Django":"джанго",
        "GIL":"гил", "CPython":"си пайтон", "SDK":"эс ди кей", "ORM":"о эр эм",
        "1С": "один эс", "1C": "один эс", "СУБД": "эс у бэ дэ", "СКД": "эс ка дэ",
        "CDN": "си ди эн", "HTTP": "эйч ти ти пи", "API": "эй пи ай",
        "SQL": "эс кью эль", "PostgreSQL": "Постгрес", "ТО": "тэ о",
        "ERP": "и ар пи", "УТФ": "у тэ эф", "УТ": "у тэ", "JSON": "джейсон",
        "TTL": "ти ти эл", "БСП": "бэ эс пэ", "ГСМ": "гэ эс эм",
        "UUID": "ю ю ай ди", "S3": "эс три", "RPO": "ар пи о", "RTO": "ар ти о",
        "RLS": "эр эл эс", "p95": "девяносто пятый перцентиль", "БД": "бэ дэ",
        "Redis": "Редис", "OData": "О дата", "REST": "рест", "outbox": "аутбокс",
        "CPU": "процессор",
    }
    for key, value in replacements.items():
        text = re.sub(r"(?<!\w)"+re.escape(key)+r"(?!\w)", value, text)
    return text.replace("*","").replace("→",", ").replace("•","").replace(chr(96),"").strip()

class Speaker:
    def __init__(self):
        self.lock = threading.Lock()
        self.process = None

    def _start(self):
        env = os.environ.copy()
        env.pop("OPENAI_API_KEY", None)
        exe = os.path.join(os.environ.get("SystemRoot", "C:\\Windows"), "System32",
                           "WindowsPowerShell", "v1.0", "powershell.exe")
        self.process = subprocess.Popen(
            [exe, "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", str(ROOT/"speech.ps1")],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
            creationflags=subprocess.CREATE_NO_WINDOW, env=env)

    def wave(self, text, voice=0, rate=1):
        with self.lock:
            if not self.process or self.process.poll() is not None:
                self._start()
            data = base64.b64encode(vocalize(text[:700]).encode())
            self.process.stdin.write(f"{int(voice)}|{int(rate)}|".encode()+data+b"\n")
            self.process.stdin.flush()
            msg = self.process.stdout.readline().strip()
            if not msg or msg == b"ERROR":
                raise RuntimeError("Русский голос Windows недоступен")
            data = io.BytesIO()
            with wave.open(data, 'wb') as w:
                w.setparams((1, 2, RATE, 0, 'NONE','none'))
                w.writeframes(base64.b64decode(msg, validate=True))
            return data.getvalue()

    def close(self):
        if self.process and self.process.poll() is None:
            self.process.terminate()
            self.process.wait(timeout=3)

def from_wav(data):
    with wave.open(io.BytesIO(data)) as w:
        assert (w.getframerate(), w.getnchannels(), w.getsampwidth()) == (RATE,1,2)
        return w.readframes(w.getnframes())

class Recognizer:
    def __init__(self, mode="auto"):
        self.lock = threading.Lock()
        self.giga = self.vosk = None
        if mode != 'vosk' and (MODELS/'model.int8.onnx').is_file() and (MODELS/'model.int8.onnx').stat().st_size == 242080937:
            self.giga = sh.OfflineRecognizer.from_nemo_ctc(
                model=str(MODELS/'model.int8.onnx'), tokens=str(MODELS/'tokens.txt'),
                num_threads=3, sample_rate=RATE, feature_dim=64)
            self.name = "GigaAM v4"
        else:
            import vosk
            vosk.SetLogLevel(-1)
            self.vosk = vosk.Model(str(MODELS/'vosk-model-small-ru-0.22'))
            self.name = 'Vosk RU'

    def decode(self, samples):
        with self.lock:
            if self.giga:
                stream = self.giga.create_stream()
                stream.accept_waveform(RATE, samples)
                self.giga.decode_stream(stream)
                return stream.result.text.strip()
            from vosk import KaldiRecognizer
            rec = KaldiRecognizer(self.vosk, RATE)
            rec.AcceptWaveform((samples * 32767).astype('<i2').tobytes())
            return json.loads(rec.FinalResult()).get('text','')

def make_vad(pause=.38):
    config = sh.VadModelConfig()
    config.silero_vad.model = str(MODELS/'silero_vad.onnx')
    config.silero_vad.min_speech_duration = .16
    config.silero_vad.threshold = .48
    config.silero_vad.min_silence_duration = pause
    config.silero_vad.max_speech_duration = 16
    config.silero_vad.window_size = FRAME
    return sh.VoiceActivityDetector(config, buffer_size_in_seconds=35)
