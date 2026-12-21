from __future__ import annotations

import ctypes as C
import os
import sys
import threading
import uuid
from collections.abc import Callable, Iterator
from contextlib import ExitStack, contextmanager
from typing import Any

PTR = C.c_void_p
U32 = C.c_uint32
HR = C.c_int32
GUID = C.c_ubyte * 16
WINFUN = getattr(C, "WINFUNCTYPE", C.CFUNCTYPE)
REF = C.POINTER
out = C.byref


def guid(text: str) -> C.Array[C.c_ubyte]:
    return GUID.from_buffer_copy(uuid.UUID(text).bytes_le)


CLIENT = guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2")
CAPTURE = guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317")
HANDLER = guid("41D949AB-9862-444A-80F6-C261334DA5EB")
UNKNOWN = guid("00000000-0000-0000-c000-000000000046")
AGILE = guid("94EA2B94-E9CC-49E0-C0FF-EE64CA8F5B90")
DEVICE = "VAD\\Process_Loopback"
LOOPBACK = 0x20000
EVENTCALLBACK = 0x40000
AUTOCONVERTPCM = 0x80000000
SILENT = 2


class ProcessActivation(C.Structure):
    _fields_ = [("kind", U32), ("pid", U32), ("exclude_tree", U32)]


class VariantBlob(C.Structure):
    _fields_ = [("vt", C.c_uint16), ("reserved", C.c_uint16 * 3), ("size", U32), ("pointer", PTR)]


class PcmFormat(C.Structure):
    _pack_ = 1
    _fields_ = [
        ("format", C.c_uint16),
        ("channels", C.c_uint16),
        ("rate", U32),
        ("bytes_sec", U32),
        ("align", C.c_uint16),
        ("bits", C.c_uint16),
        ("extra", C.c_uint16),
    ]


def check(code: int) -> None:
    if code < 0:
        raise OSError("WASAPI %08X" % (code & 0xFFFFFFFF))


def method(interface: C.c_void_p, index: int, *types: Any) -> Callable[..., int]:
    address = C.cast(interface, REF(REF(PTR))).contents[index]
    invoke = WINFUN(HR, PTR, *types)(address)
    return lambda *args: invoke(interface, *args)


def release(ptr: C.c_void_p) -> None:
    if ptr:
        method(ptr, 2)()


class Completion:
    def __init__(self) -> None:
        self.event = threading.Event()
        self.refs = 1

        @WINFUN(HR, PTR, PTR, REF(PTR))
        def query(this: int, interface_id: int, target: Any) -> int:
            target[0] = None
            if C.string_at(interface_id, 16) not in (bytes(UNKNOWN), bytes(HANDLER), bytes(AGILE)):
                return -2147467262
            target[0] = this
            self.refs += 1
            return 0

        @WINFUN(U32, PTR)
        def add(this: int) -> int:
            self.refs += 1
            return self.refs

        @WINFUN(U32, PTR)
        def drop(this: int) -> int:
            self.refs -= 1
            return self.refs

        @WINFUN(HR, PTR, PTR)
        def complete(this: int, operation: int) -> int:
            self.event.set()
            return 0

        self.callbacks = query, add, drop, complete
        self.table = (PTR * 4)(*[C.cast(callback, PTR) for callback in self.callbacks])
        self.pointer = C.cast(self.table, PTR)


@contextmanager
def activated(process_id: int, *, exclude: bool = True) -> Iterator[C.c_void_p]:

    if sys.platform != "win32" or not 0 < process_id < (1 << 32):
        raise OSError("Windows loopback unavailable")
    com = C.WinDLL("ole32")
    api = C.WinDLL("Mmdevapi")
    activate = api.ActivateAudioInterfaceAsync
    activate.argtypes = [C.c_wchar_p, PTR, PTR, PTR, REF(PTR)]
    activate.restype = HR
    check(com.CoInitializeEx(None, 0))
    with ExitStack() as cleanup:
        cleanup.callback(com.CoUninitialize)
        handler = Completion()

        _pins.append(handler)
        params = ProcessActivation(1, process_id, int(exclude))
        variant = VariantBlob(vt=65, size=C.sizeof(params), pointer=C.addressof(params))
        operation = PTR()
        check(activate(DEVICE, out(CLIENT), out(variant), out(handler.pointer), out(operation)))
        cleanup.callback(release, operation)
        if not handler.event.wait(6):
            raise TimeoutError("Activation timeout")
        status, unknown = HR(), PTR()
        check(method(operation, 3, REF(HR), REF(PTR))(out(status), out(unknown)))
        check(status.value)
        if not unknown:
            raise OSError("No audio interface")
        cleanup.callback(release, unknown)
        client = PTR()
        check(method(unknown, 0, PTR, REF(PTR))(out(CLIENT), out(client)))
        cleanup.callback(release, client)
        yield client


_pins: list[Completion] = []


@contextmanager
def stream(process_id: int, *, exclude: bool = True) -> Iterator[Callable[[], bytes]]:

    with activated(process_id, exclude=exclude) as client, ExitStack() as cleanup:
        kernel = C.WinDLL("kernel32", use_last_error=True)
        create = kernel.CreateEventW
        create.argtypes = [PTR, C.c_int, C.c_int, C.c_wchar_p]
        create.restype = PTR
        handle = PTR(create(None, 0, 0, None))
        if not handle:
            raise C.WinError(C.get_last_error())
        cleanup.callback(kernel.CloseHandle, handle)
        audio_format = PcmFormat(1, 1, 48000, 96000, 2, 16, 0)
        initialize = method(client, 3, U32, U32, C.c_int64, C.c_int64, PTR, PTR)
        check(
            initialize(0, LOOPBACK | EVENTCALLBACK | AUTOCONVERTPCM, 0, 0, out(audio_format), None)
        )
        capture = PTR()
        check(method(client, 14, PTR, REF(PTR))(out(CAPTURE), out(capture)))
        cleanup.callback(release, capture)
        check(method(client, 13, PTR)(handle))
        get_buffer = method(capture, 3, REF(PTR), REF(U32), REF(U32), PTR, PTR)
        release_buffer = method(capture, 4, U32)
        available = method(capture, 5, REF(U32))
        check(method(client, 10)())
        cleanup.callback(method(client, 11))

        def next_block() -> bytes:
            signaled = kernel.WaitForSingleObject(handle, 150)
            if signaled == 258:
                return b""
            if signaled != 0:
                raise OSError("Audio wait failed")
            count, flags, buffer = U32(), U32(), PTR()
            blocks = []
            for _ in range(32):
                check(available(out(count)))
                if not count.value:
                    break
                check(get_buffer(out(buffer), out(count), out(flags), None, None))
                try:
                    size = count.value * 2
                    if size > 192000:
                        raise OSError("Invalid buffer")
                    blocks.append(
                        bytes(size)
                        if flags.value & SILENT or not buffer
                        else C.string_at(buffer, size)
                    )
                finally:
                    check(release_buffer(count))
            return b"".join(blocks)

        yield next_block


def main() -> int:
    if len(sys.argv) != 2 or not sys.argv[1].isdigit():
        return 2
    try:
        ended = threading.Event()

        def watch() -> None:
            try:
                os.read(sys.stdin.fileno(), 1)
            finally:
                ended.set()

        threading.Thread(target=watch, daemon=True).start()
        with stream(int(sys.argv[1])) as read:
            if ended.is_set():
                return 0
            output = sys.stdout.buffer
            output.write(b"DP48\n")
            output.flush()
            pending = bytearray()
            while not ended.is_set():
                pending.extend(read())
                while len(pending) >= 1920 and not ended.is_set():
                    output.write(pending[:1920])
                    output.flush()
                    del pending[:1920]
        return 0
    except (OSError, ValueError):
        return 1


if __name__ == "__main__":
    sys.exit(main())
