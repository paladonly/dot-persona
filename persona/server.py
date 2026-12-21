from __future__ import annotations

import asyncio
import contextlib
import hmac
import json
import logging
import re
import sys
import threading
from collections.abc import Awaitable, Callable
from pathlib import Path

import aiohttp
from aiohttp import web

from persona.application import Application
from persona.commands import dispatch
from persona.paths import ROOT
from persona.voice.meeting import PAIR_TIMEOUT_MS, millis

APP_KEY = web.AppKey("persona", Application)


def auth(application: Application, received: object) -> bool:
    return isinstance(received, str) and hmac.compare_digest(
        application.token.encode(), received.encode()
    )


@web.middleware
async def shield(
    request: web.Request, handler: Callable[[web.Request], Awaitable[web.StreamResponse]]
) -> web.StreamResponse:
    application = request.app[APP_KEY]
    origin = request.headers.get("Origin")
    if request.host != application.addr or (origin and origin != "http://" + application.addr):
        raise web.HTTPForbidden()
    if request.path in ("/ws", "/join", "/api") and origin != "http://" + application.addr:
        raise web.HTTPForbidden()
    if request.path == "/api" and not auth(application, request.headers.get("X-Persona")):
        raise web.HTTPForbidden()
    response = await handler(request)
    if not response.prepared:
        response.headers.update(
            {
                "Cache-Control": "private, no-store",
                "X-Content-Type-Options": "nosniff",
                "Referrer-Policy": "no-referrer",
                "X-Frame-Options": "DENY",
                "Permissions-Policy": "camera=(),geolocation=(),microphone=(self)",
                "Content-Security-Policy": "default-src 'self'; connect-src 'self' ws://"
                + application.addr
                + "; script-src 'self'; style-src 'self' 'unsafe-inline'; media-src 'self' blob: data:; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
            }
        )
    return response


async def static(request: web.Request) -> web.Response:
    name = request.match_info.get("name") or "index.html"
    file = ROOT / "static" / name
    if not allowed_asset(name) or not file.is_file():
        raise web.HTTPNotFound()
    mime = {
        ".html": "text/html",
        ".css": "text/css",
        ".js": "application/javascript",
        ".svg": "image/svg+xml",
        ".woff2": "font/woff2",
    }
    return web.Response(body=file.read_bytes(), content_type=mime[file.suffix])


def allowed_asset(name: str) -> bool:
    return re.fullmatch(r"[\w.-]+\.(?:html|css|js|woff2|svg)", name) is not None


async def api(request: web.Request) -> web.Response:
    application = request.app[APP_KEY]
    if request.content_type != "application/json":
        raise web.HTTPBadRequest()
    try:
        payload = await request.json()
        if not isinstance(payload, dict) or not isinstance(payload.get("op"), str):
            raise ValueError("Ожидалась команда приложения.")
        result = await dispatch(application, payload)
        return web.json_response(result)
    except (KeyError, TypeError, AttributeError):
        return web.json_response({"error": "Проверьте параметры команды."}, status=400)
    except (ValueError, RuntimeError) as err:
        return web.json_response({"error": str(err)[:160]}, status=400)
    except FileNotFoundError:
        return web.json_response({"error": "Эта запись уже недоступна."}, status=404)
    except Exception as err:
        logging.warning("Operation %s", type(err).__name__)
        return web.json_response(
            {"error": "Операция недоступна. Проверьте формат файла, звук или подключение."},
            status=500,
        )


async def socket_handler(request: web.Request) -> web.WebSocketResponse:
    application = request.app[APP_KEY]
    socket = web.WebSocketResponse(heartbeat=10, max_msg_size=40000, compress=False)
    await socket.prepare(request)
    joined = None
    try:
        hello = await asyncio.wait_for(socket.receive_json(), 5)
        if request.path == "/ws":
            if not auth(application, hello.get("token")):
                raise PermissionError()
            application.channels.add(socket)
            await socket.send_json(dict(type="status", **application.status()))
            async for message in socket:
                if message.type == aiohttp.WSMsgType.TEXT and application.active:
                    await application.active.command(json.loads(message.data))
        else:
            meeting = application.active
            if (
                not meeting
                or meeting.browser
                or not meeting.pair
                or millis() - meeting.paired_at_ms > PAIR_TIMEOUT_MS
                or not hmac.compare_digest(meeting.pair, str(hello.get("token", "")))
            ):
                raise PermissionError()
            joined = meeting
            meeting.pair = ""
            meeting.browser = socket
            await socket.send_json(
                {
                    "type": "paired",
                    "live": meeting.live,
                    "codex": meeting.codex,
                    "transcribe": meeting.want_mic,
                }
            )
            async for message in socket:
                if meeting.closed or meeting.browser is not socket:
                    break
                if message.type == aiohttp.WSMsgType.TEXT:
                    command = json.loads(message.data)
                    if command.get("op") == "attached" and not meeting.attached:
                        meeting.attached = True
                        meeting.has_mic = bool(command.get("mic"))
                        await meeting.send(
                            "attached",
                            mic=bool(command.get("mic")),
                            device=str(command.get("device", ""))[:100],
                        )
                        if command.get("micFailed"):
                            await meeting.detach_mic()
                        if meeting.recall_warning:
                            await meeting.send("warning", text=meeting.recall_warning)
                    if command.get("op") == "micEnded" and meeting.has_mic:
                        await meeting.detach_mic()
                    if command.get("op") == "finish":
                        break
                if message.type == aiohttp.WSMsgType.BINARY and meeting.attached:
                    await meeting.audio(message.data)
    except (TimeoutError, ValueError, TypeError, AttributeError, ConnectionError, PermissionError):
        pass
    finally:
        if socket in application.channels:
            application.channels.discard(socket)
            if not application.channels and application.active:
                await application.active.close()
        if joined and not joined.closed and joined.browser is socket:
            joined.browser = None
            await joined.send("detached")
            await joined.close()
        await socket.close()
    return socket


async def monitor(application: Application) -> None:
    while True:
        await asyncio.sleep(0.5)
        meeting = application.active
        if meeting and (
            (meeting.deadline and millis() >= meeting.deadline)
            or (
                not meeting.attached
                and not meeting.paused
                and millis() - meeting.paired_at_ms > PAIR_TIMEOUT_MS
            )
        ):
            await meeting.send("expired")
            await meeting.close()


async def create(
    test: bool = False, allow_book: bool = True
) -> tuple[Application, Callable[[], Awaitable[None]]]:
    application = Application(test, allow_book=allow_book)
    app = web.Application(middlewares=[shield], client_max_size=18 * 1024 * 1024)
    app[APP_KEY] = application
    app.router.add_post("/api", api)
    for path in ("/ws", "/join"):
        app.router.add_get(path, socket_handler)
    app.router.add_get("/", static)
    app.router.add_get("/{name}", static)
    runner = web.AppRunner(app, access_log=None)
    await runner.setup()
    site = web.TCPSite(runner, "127.0.0.1", 0)
    await site.start()
    application.addr = "127.0.0.1:" + str(runner.addresses[0][1])
    tasks = [
        asyncio.create_task(func)
        for func in (monitor(application), application.init(), application.refresh_cli())
    ]

    async def close() -> None:
        application.book_stop.set()
        if application.book_job:
            tasks.append(application.book_job)
        if application.active:
            await application.active.close()
        for socket in list(application.channels):
            await socket.close()
        if application.job:
            tasks.append(application.job)
        if application.platform_job:
            tasks.append(application.platform_job)
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        application.key = ""
        await runner.cleanup()

    return application, close


async def serve() -> None:
    application, close = await create("--test" in sys.argv, allow_book="--no-book" not in sys.argv)
    loop = asyncio.get_running_loop()

    def watcher() -> None:

        try:
            for line in sys.stdin.buffer:
                if line.strip() == b"q":
                    break
                if len(line) > 65536:
                    continue
                item = json.loads(line)
                files = item.get("books")
                if (
                    isinstance(files, list)
                    and 1 <= len(files) <= 2
                    and all(isinstance(path, str) and Path(path).is_absolute() for path in files)
                ):
                    asyncio.run_coroutine_threadsafe(application.request_book(files), loop)
        except Exception:
            pass
        with contextlib.suppress(RuntimeError):
            loop.call_soon_threadsafe(application.quit.set)

    threading.Thread(target=watcher, daemon=True).start()
    print(json.dumps({"address": application.addr, "token": application.token}), flush=True)
    try:
        await application.quit.wait()
    finally:
        await close()
