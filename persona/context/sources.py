from __future__ import annotations

import asyncio
import re
import ssl
from collections.abc import Sequence
from html.parser import HTMLParser

import aiohttp
import certifi

from persona.context.brain import SOURCES, source
from persona.context.memory import compact, terms
from persona.context.roles import PY_DOCS
from persona.models import JsonObject
from persona.vault import timestamp

ALLOWED = frozenset(source(k) for k in SOURCES) | frozenset(doc[2] for doc in PY_DOCS.values())


class Article(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.title = ""
        self.parts: list[str] = []
        self.buff: list[str] = []
        self.skip = 0
        self.section = ""

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag in ("script", "style", "nav", "footer", "header", "noscript", "svg"):
            self.skip += 1
        if not self.skip and tag in ("title", "p", "li", "h2"):
            self.section = tag
            self.buff.clear()

    def handle_data(self, data: str) -> None:
        if self.section and not self.skip:
            self.buff.append(data)

    def handle_endtag(self, tag: str) -> None:
        if tag in ("script", "style", "nav", "footer", "header", "noscript", "svg"):
            self.skip = max(0, self.skip - 1)
        if self.section == tag:
            text = compact(" ".join(self.buff), 820)
            if tag == "title":
                self.title = text
            elif len(text) > 65 and not re.search(
                r"cookie|браузер|подпи[сш]|навигац|этот сайт|обратная связь|политик[аи] конфид|©|accept all|sign in|authorization",
                text,
                re.I,
            ):
                self.parts.append(text)
            self.section = ""
            self.buff.clear()

    def digest(self, title: str) -> str:
        target = terms(title + " " + self.title.split("|")[0])
        matches = [
            (len(target & terms(paragraph)), -position, paragraph)
            for position, paragraph in enumerate(self.parts)
        ]
        if not matches:
            return ""
        text = max(matches)[-1]
        chunk = " ".join(text.split()[:20])
        return chunk + ("…" if len(text) > len(chunk) else "")


async def read_public(pairs: Sequence[tuple[str, str]]) -> list[JsonObject]:
    limit = asyncio.Semaphore(3)

    def trusted_roots() -> ssl.SSLContext:
        context = ssl.create_default_context()
        context.load_verify_locations(cafile=certifi.where())
        return context

    tls = await asyncio.to_thread(trusted_roots)
    async with aiohttp.ClientSession(
        timeout=aiohttp.ClientTimeout(total=13, connect=6),
        trust_env=False,
        cookie_jar=aiohttp.DummyCookieJar(),
        headers={"User-Agent": "DotPersona/0.10 source review"},
    ) as client:

        async def fetch(title: str, url: str) -> JsonObject:
            if url not in ALLOWED:
                raise ValueError("Неизвестный адрес")
            row = {
                "topic": title,
                "url": url,
                "title": "",
                "excerpt": "",
                "time": timestamp(),
                "ok": False,
            }
            try:
                async with limit, client.get(url, allow_redirects=False, ssl=tls) as response:
                    if response.status != 200 or response.content_type != "text/html":
                        return row
                    data = bytearray()
                    async for block in response.content.iter_chunked(16384):
                        data.extend(block)
                        if len(data) > 900000:
                            return row
                    article = Article()
                    article.feed(data.decode(response.charset or "utf-8", "replace"))
                    article.close()
                    if article.title:
                        row.update(
                            title=compact(article.title, 160),
                            excerpt=article.digest(title),
                            ok=True,
                        )
            except (TimeoutError, aiohttp.ClientError, ValueError, LookupError):
                pass
            return row

        return await asyncio.gather(*(fetch(title, url) for title, url in pairs))
