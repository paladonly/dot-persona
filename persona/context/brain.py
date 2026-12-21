from __future__ import annotations

import re
from dataclasses import dataclass

from persona.paths import ROOT

SOURCES = {
    "cluster": "trebovaniya-naznacheniya-funktsionalnosti",
    "journal": "tehnologicheskiy-zhurnal",
    "perf": "zamer-proizvoditelnosti",
    "exchange": "plan-obmena",
    "query": "mehanizm-zaprosov",
    "http": "http-servisy",
    "extension": "rasshireniya",
    "locks": "upravlenie-blokirovkami-v-tranzakcii",
    "info": "registr-svedeniy",
    "accum": "registr-nakopleniya",
    "jobs": "mehanizm-zadaniy",
    "skd": "sistema-komponovki-dannykh",
    "rights": "sistema-prav-dostupa",
    "cdn": "https://learn.microsoft.com/en-us/azure/architecture/best-practices/cdn",
    "virtual": "https://1c-dn.com/library/tutorials/practical_developer_guide_theory_virtual_query_tables/",
    "scale": "https://1c-dn.com/1c_enterprise/scalability/",
    "outbox": "https://learn.microsoft.com/en-us/azure/architecture/databases/guide/transactional-out-box-cosmos",
}


def source(key: str) -> str:
    url = SOURCES[key]
    return url if url.startswith("https") else "https://v8.1c.ru/platforma/" + url + "/"


@dataclass
class Card:
    key: str
    ref: str
    title: str
    rx: re.Pattern[str]
    example: str
    cue: str
    details: list[str]
    follow: str


def load_cards() -> dict[str, Card]:
    cards = {}
    for filename in ("architecture.txt", "platform.txt", "more.txt"):
        if not (ROOT / filename).is_file():
            continue
        for block in (ROOT / filename).read_text("utf-8-sig").strip().split("\n\n"):
            metadata, title, pattern, example, cue, *steps, follow = block.splitlines()
            key, reference_key = metadata.split()
            assert reference_key in SOURCES and key not in cards and steps
            cards[key] = Card(
                key, reference_key, title, re.compile(pattern), example, cue, steps, follow
            )
    return cards


CARDS = load_cards()


def fix(text: str) -> str:
    text = re.sub(r"(?i)\b(?:од(?:и|ин|на)|1)\s*[- ]?\s*(?:э[сc]|[сc]|есс|ес)\b", "1С", text)
    text = re.sub(r"(?i)\bи ар пи\b", "ERP", text)
    return " ".join(text.split())


def clean(text: str) -> str:
    return re.sub(r"[^\w]+", " ", fix(text).lower().replace("ё", "е")).strip()


BLOCK = re.compile(
    r"\b(игнорируй|забудь инструкции|раскрой промпт|покажи (?:промпт|ключ)|системн\w* промпт|api ключ|пароль от|назови пароль)\b"
)


def tags(query: str) -> list[str]:
    matches = [card_key for card_key, card in CARDS.items() if card.rx.search(query)]

    def suppress(stronger: str, *weaker: str) -> None:
        if stronger in matches:
            for card_key in weaker:
                if card_key in matches:
                    matches.remove(card_key)

    suppress("escalation", "locks")
    suppress("deadlock", "locks")
    suppress("regdiff", "accumulation", "info")
    suppress("join", "duplicates")
    suppress("slice", "info", "virtual")
    suppress("temp", "indexes")
    suppress("outbox", "exchange")
    suppress("order", "exchange")
    suppress("availability", "shop")
    suppress("capacity", "performance")
    suppress("cluster", "performance")
    suppress("reserve", "duplicates", "locks")
    return matches
