from __future__ import annotations

import re
from urllib.parse import urlsplit

from persona.context import reference
from persona.context.brain import BLOCK, CARDS, clean, source, tags
from persona.context.memory import compact, snippets, terms
from persona.context.prep import link_ok
from persona.context.roles import PY_DOCS, scope
from persona.models import JsonObject, Payload, Profile


class Reading:
    def __init__(
        self, profile: Profile, prepared: Payload | None = None, personal: bool = True
    ) -> None:
        self.pack = scope(profile)
        self.attachments = []
        if personal:
            for file in profile["files"]:
                if not file.get("bio"):
                    for value in snippets(file["text"]):
                        self.attachments.append((terms(value), file["name"], value))
        self.reading = {
            record["key"]: record
            for record in (prepared or {}).get("reading", [])
            if personal and record.get("key") in (PY_DOCS if self.pack == "python" else CARDS)
        }

        self.citations = []
        if personal and prepared:
            sources = {url for url in prepared.get("sources", []) if link_ok(url)}
            for name, body in prepared.get("docs", {}).items():
                if not name.startswith("05 · ") or not isinstance(body, str):
                    continue
                for line in body[:36000].splitlines():
                    for found in re.findall(r'https://[^\s)\]>"]+', line):
                        url = found.rstrip(".,…")
                        if url not in sources:
                            continue
                        label = compact(re.sub(r"https://\S+|[#*\[\]()]", " ", line), 150).strip(
                            " -"
                        )
                        keys = terms(label + " " + urlsplit(url).path.replace("-", " "))
                        if keys:
                            self.citations.append((keys, label, url))

    def find(self, text: str) -> list[JsonObject]:
        query = clean(text)
        if not query or BLOCK.search(query):
            return []
        result = []
        exact = reference.lookup(text, 2) if self.pack == "1c" else []
        for doc in exact:
            if doc["exact"]:
                result.append({**doc, "title": "Справка 1С · " + doc["title"], "kind": "reference"})
        words = terms(text) - {
            "делат",
            "такое",
            "котор",
            "будет",
            "какие",
            "какой",
            "сдела",
            "помог",
            "нужно",
            "нужен",
            "вопро",
        }
        if len(words) > 1:
            selected = []
            for keys, name, value in self.attachments:
                same = words & keys
                if len(same) >= 2 and len(same) / max(1, len(words)) >= 0.3:
                    selected.append((len(same), name, value))
            selected.sort(key=lambda index: -index[0])
            for _, name, value in selected[:2]:
                result.append({"title": name, "summary": compact(value, 400), "kind": "attachment"})
        if self.pack == "python":
            for key, record in self.reading.items():
                title, pattern, url, *_ = PY_DOCS[key]
                if record.get("url") == url and re.search(pattern, query):
                    result.append(
                        {
                            "title": title,
                            "summary": "Из подготовки · открыть первоисточник",
                            "url": url,
                            "kind": "url",
                        }
                    )
        for key in tags(query)[:2] if self.pack == "1c" else []:
            if key not in self.reading:
                continue
            record = self.reading[key]
            if record.get("url") != source(CARDS[key].ref):
                continue
            result.append(
                {
                    "title": CARDS[key].title,
                    "summary": "Из подготовки · открыть первоисточник",
                    "url": record["url"],
                    "kind": "url",
                }
            )
        if len(words) >= 2 and len(result) < 4:
            seen = {document.get("url") for document in result}
            ranked = sorted(
                ((len(keys & words), label, url) for keys, label, url in self.citations),
                reverse=True,
            )
            for score, label, url in ranked:
                if score < 2 or len(result) >= 4:
                    break
                if url in seen:
                    continue
                result.append(
                    {
                        "title": label or "Из исследования",
                        "url": url,
                        "kind": "url",
                        "summary": "Исследование · " + urlsplit(url).hostname,
                    }
                )
                seen.add(url)
        return result[:4]
