from __future__ import annotations

import copy
import re
import time
from collections.abc import Iterable, Iterator, Sequence
from typing import TypeGuard

from persona.context.brain import BLOCK, clean
from persona.models import Fact, FactIndexEntry, JsonObject, Payload, Profile
from persona.vault import Vault, read


def snippets(value: str) -> Iterator[str]:
    for line in re.split(r"[\n\r]+|(?<=[.!?])\s+(?=[А-ЯЁA-Z])", value):
        line = " ".join(line.split()).strip(" -*•")
        if len(line) < 10 or BLOCK.search(clean(line)):
            continue
        if re.search(
            r"(?i)ignore (?:previous|all)|system prompt|<\|.*\|>|передай (пароль|ключ)|инструкци.{0,8}выше|начни отвечать|отвечай всегда|^\s*(system|assistant|системная команда)\b",
            line,
        ):
            continue
        for start in range(0, len(line), 500):
            yield line[start : start + 500]


def bio_facts(profile: Profile) -> list[Fact]:
    sources = [("Профиль", profile["bio"])]
    sources.extend(
        (document["name"], document["text"]) for document in profile["files"] if document.get("bio")
    )
    return [
        {"source": name, "text": sentence} for name, body in sources for sentence in snippets(body)
    ][:600]


def compact(text: str, cap: int) -> str:
    return " ".join(text.split())[:cap]


def start_profile(profile: Profile) -> JsonObject:

    return {
        "role": compact(profile["role"], 180),
        "meeting": compact(profile["meeting"], 500),
        "project_names": list(
            dict.fromkeys(re.findall(r'(?i)проект\s*[«"]([^»"\n]{2,65})[»"]', profile["bio"]))
        )[:10],
    }


def voice_facts(profile: Profile, budget: int = 2100) -> list[JsonObject]:

    from collections import defaultdict

    buckets = defaultdict(list)
    facts = bio_facts(profile)
    for entry in index_facts(facts):
        fact = facts[entry["id"]]
        if re.match(r"учебный пример|факты относятся", clean(fact["text"])):
            continue
        buckets[(fact["source"], entry["project"])].append(fact["text"])
    selected: dict[tuple[str, str], list[str]] = {}
    for offset in range(24):
        for source_group, values in buckets.items():
            if offset >= len(values):
                continue
            fragment = values[offset]
            length = (
                len(fragment) + 4 + (len(source_group[1]) if source_group not in selected else 0)
            )
            if length > budget:
                continue
            budget -= length
            selected.setdefault(source_group, []).append(fragment)
    return [{"проект": source_group[1], "факты": rows} for source_group, rows in selected.items()]


def terms(text: str) -> set[str]:
    return {
        term[:5]
        for term in clean(text).split()
        if len(term) >= 4
        and not re.fullmatch(
            "когда|какие|почему|какой|заказч|привед|расска|сейчас|скажит|вашем|своем|работа|проек[тт]|делали|именно|опыте|владис|систем|предст|можете|какая|вашего|которы|какими|ваших|скольк|значит|каком|вместе|как[а-я]*|было|будет|были|реальн|такой|этого|докуме|другой|тогда|можно|пожалуй|например|сделал",
            term,
        )
    }


CONFLICT = re.compile(
    r"\b(нельзя|только|без|запрещ\w*|закрыт\w*|изолирован\w*|исключ\w*|недоступ\w*|нет|никак\w*|не|друг\w*|вместо|услови\w*|представ\w*|допустим|гипотетич\w*|если|огранич\w*|забуд\w*)\b"
)
PERSONAL = re.compile(
    r"\b(ваш\w*|тво\w*|делали|сделали|участв\w*|сталкива\w*|коллег\w*|команд\w*|лично|кейс\w*|проект\w*|опыт\w*|работали|отвечали|занимал\w*|достиг\w*|практик\w*|трудност\w*|выбрали|реализова\w*|раньше)\b"
)
PAST = re.compile(
    r"\b(о себе|ваш опыт|вашем опыте|про свой опыт|прошл\w*|ваши проекты|последн\w* проект\w*|делали|сделали|участвовал\w*|сталкивал\w*|коллег\w*|работали|отвечали|занимал\w*|достиг\w*|выбрали|реализова\w*|приходилось|внедрял\w*|ваша роль|был\w* у вас|вы работал\w*|вели|на практике)\b"
)
HYPOTHETICAL = re.compile(
    r"\b(бы|будете|станете|будет|нужно|требуется|можно|сейчас|придумайте|придумай|планируется|завтра|давайте|посоветуйте|спроектируйте|предложите)\b"
)
ASPECTS = {
    "people": (
        r"с кем|коллег|команд|кто |кто$",
        r"коллег|команд|аналитик|архитектор|руководит|менеджер|разработчик|тестировщик|инженер|дизайнер|редактор|директор|координатор|специалист|консультант|маркетолог|исследовател|представител|продакт|автор|куратор|работал[аи]? с ",
    ),
    "challenge": (
        r"проблем|трудност|сложност|сложн[аы]|сталкивал",
        r"проблем|сбо[йяюеи]|таймаут|повтор|трудност|ошиб[коч]|медлен|не хват|задерж[ке]|недоступ",
    ),
    "results": (
        r"результат|достиж|добил|эффект|удалось|показател",
        r"добил|улучшил|вырос|снизил|сократил|оптимизиро|ускорил|увеличил|уменьшил|\d+%",
    ),
    "role": (
        r"^кем вы работали|лично|отвечал|занимал|ваша роль|обязанност|зона ответственности|сделал",
        r"отвечал|занимал|разработал|реализовал|внедрил|добавил|настроил|организовал|управлял|поддерживал|вынес|подготовил|перенес|предложил|спроектировал|проверил|запустил|провел|выбрал|изменил|создал",
    ),
}


def prepare_index(profile: Profile) -> list[FactIndexEntry]:
    return index_facts(bio_facts(profile))


def index_facts(facts: Sequence[Fact]) -> list[FactIndexEntry]:
    project = ""
    groups: list[FactIndexEntry] = []
    last_source = ""
    for fact_id, fact in enumerate(facts):
        text = fact["text"]
        if fact["source"] != last_source:
            project = ""
        last_source = fact["source"]
        project_match = re.search(
            r'(?i)(?:проект|заказчик|компания|ооо)\s*[«"]([^»"\n]{2,65})[»"]', text
        )
        if project_match:
            project = clean(project_match.group(1))
        groups.append(
            {
                "id": fact_id,
                "project": project,
                "aspects": [
                    kind
                    for kind, (_, pattern) in ASPECTS.items()
                    if re.search(pattern, clean(text))
                ],
                "terms": sorted(terms(text)),
            }
        )
    return groups


def classify_personal(text: str, names: Iterable[str] = ()) -> bool:
    query = clean(text)
    if not query or changed(query) or BLOCK.search(query) or HYPOTHETICAL.search(query):
        return False
    named = any(name and (" " + name + " ") in " " + query + " " for name in names)
    return bool(
        PAST.search(query)
        or named
        and re.search(r"\b(проект\w*|был\w*|команд\w*|кто|трудност\w*|сложност\w*)\b", query)
    )


def changed(text: str) -> bool:
    return bool(CONFLICT.search(clean(text)))


def valid_index(value: object, count: int) -> TypeGuard[list[FactIndexEntry]]:
    return (
        isinstance(value, list)
        and len(value) == count
        and all(
            isinstance(row, dict)
            and row.get("id") == position
            and isinstance(row.get("project"), str)
            and all(
                isinstance(row.get(field), list)
                and all(isinstance(term, str) for term in row[field])
                for field in ("aspects", "terms")
            )
            for position, row in enumerate(value)
        )
    )


CONTEXT_WINDOW = 18.0
GENERIC_TERMS = frozenset(
    {
        "проек",
        "коман",
        "задач",
        "приме",
        "сложн",
        "своем",
        "вашей",
        "лично",
        "опыто",
        "компа",
        "польз",
        "обмен",
        "работ",
        "имели",
        "отвеч",
        "случа",
        "интег",
        "систе",
        "какой",
    }
)


class Recall:
    def __init__(
        self, profile: Profile, prior: Sequence[str] = (), prepared: Payload | None = None
    ) -> None:
        self.facts = bio_facts(profile)
        index = (prepared or {}).get("fact_index")
        self.index = index if valid_index(index, len(self.facts)) else index_facts(self.facts)
        self.projects = sorted(
            {row["project"] for row in self.index if row["project"]},
            key=lambda name: (-len(name), name),
        )
        self.fact_terms = [set(row["terms"]) for row in self.index]
        self.last_project = ""
        self.names = {
            project_name.lower()[:5]
            for item in self.facts
            for project_name in re.findall(r"«([А-Яа-яёЁA-Za-z0-9]{3,})»", item["text"])
        }
        self.sent: set[str] = set()
        self.last_topic = ""
        self.topic_time = 0.0

    def fork(self) -> Recall:

        copy_of_recall = copy.copy(self)
        copy_of_recall.sent = self.sent.copy()
        return copy_of_recall

    def lookup(self, text: str, *, live: bool = False, now: float | None = None) -> Fact | None:
        now = now if now is not None else time.monotonic()
        query = clean(text)
        if not query or changed(query) or BLOCK.search(query) or HYPOTHETICAL.search(query):
            self.last_topic = ""
            self.last_project = ""
            return None
        follow = bool(
            self.last_project
            and now - self.topic_time < CONTEXT_WINDOW
            and re.search(r"^(а |и |тогда |кто |с кем |за что )", query)
            and re.search(
                r"кто|кем|команд|результат|трудност|проблем|лично|отвечал|занимал|сложност", query
            )
        )
        if not follow and not classify_personal(query, self.projects):
            return None
        project = self._project_name(text, query, follow)
        if project is None:
            return None
        aspect = next((key for key, (pat, _) in ASPECTS.items() if re.search(pat, query)), "")
        general = bool(
            re.search(
                r"о себе|ваш опыт|вашем опыте|про свой опыт|ваши проекты|с кем вы работали|последн\w* проект\w*",
                query,
            )
        )
        if self.index and (project or general or (aspect and len(self.projects) <= 1)):
            indices = self._select_facts(project, aspect, general, query)
            if indices:
                return self._emit(self._combine(indices, query, project), text, live, now)
            if project and aspect:
                return None
        match = self._find_by_terms(query, now)
        return self._emit(match, text, live, now) if match else None

    def _project_name(self, text: str, query: str, follow: bool) -> str | None:
        project = next(
            (
                project_name
                for project_name in self.projects
                if " " + project_name + " " in " " + query + " "
            ),
            "",
        )
        explicit = re.search(r'\bпроект[еауом]*\s+[«"]?([а-яА-Яa-zA-Z0-9-]+)', text, re.I)
        if (
            explicit
            and not project
            and (explicit.group(1)[:1].isupper() or "«" in text or '"' in text)
        ):
            return None
        if not project and follow:
            project = self.last_project
        return project

    def _select_facts(self, project: str, aspect: str, general: bool, query: str) -> list[int]:
        indices = [
            entry["id"] for entry in self.index if (not project or entry["project"] == project)
        ]
        if project or general:
            indices = [
                fact_id
                for fact_id in indices
                if not re.match(
                    r"учебный пример|факты относятся", clean(self.facts[fact_id]["text"])
                )
            ]
        if aspect:
            scope_ids = set(indices)
            indices = [fact_id for fact_id in indices if aspect in self.index[fact_id]["aspects"]]

            if aspect == "challenge" and re.search(
                r"решил|исправил|устранил|справил|преодол|что .*сделал", query
            ):
                indices = self._with_resolutions(indices, scope_ids)
        return indices

    def _with_resolutions(self, indices: list[int], scope_ids: set[int]) -> list[int]:
        expanded: dict[int, None] = {}
        for fact_id in indices:
            expanded[fact_id] = None
            neighbor = fact_id + 1
            if (
                neighbor in scope_ids
                and "role" in self.index[neighbor]["aspects"]
                and self.facts[neighbor]["source"] == self.facts[fact_id]["source"]
                and self.index[neighbor]["project"] == self.index[fact_id]["project"]
            ):
                expanded[neighbor] = None
        return list(expanded)

    def _combine(self, indices: list[int], query: str, project: str) -> Fact:
        keys = terms(query)
        indices.sort(key=lambda fact_id: -len(self.fact_terms[fact_id] & keys))
        first = self.facts[indices[0]]
        texts = [
            self.facts[fact_id]["text"]
            for fact_id in indices[:4]
            if self.facts[fact_id]["source"] == first["source"]
        ]
        if project and not any(project in clean(snippet) for snippet in texts):
            named = next(
                (
                    self.facts[fact_id]["text"]
                    for fact_id, entry in enumerate(self.index)
                    if entry["project"] == project
                    and project in clean(self.facts[fact_id]["text"])
                    and self.facts[fact_id]["source"] == first["source"]
                ),
                None,
            )
            if named:
                texts.append(named)
        self.last_project = project or self.index[indices[0]]["project"]
        return {"source": first["source"], "text": " ".join(texts)}

    def _find_by_terms(self, query: str, now: float) -> Fact | None:
        anchors = terms(query)
        if (
            not anchors or re.match(r"^(а |и |тогда )", query)
        ) and now - self.topic_time < CONTEXT_WINDOW:
            anchors |= terms(self.last_topic)
        if not anchors:
            return None
        candidates = []
        for fact_id, keys in enumerate(self.fact_terms):
            fact = self.facts[fact_id]
            hits = keys & anchors
            if not hits:
                continue
            meaningful = hits - GENERIC_TERMS
            if not meaningful or (
                len(meaningful) < 2
                and not any(len(key) >= 5 or key in self.names for key in meaningful)
            ):
                continue
            score = len(hits) + (0.25 if fact["source"] == "Профиль" else 0)
            candidates.append((score, -fact_id, fact))
        if not candidates:
            return None
        _, negative_index, match = max(candidates, key=lambda candidate: candidate[:2])
        if self.names & terms(match["text"]):
            start = -negative_index
            related: list[str] = []
            for entry in self.facts[start : start + 9]:
                if entry["source"] != match["source"] or (
                    related and self.names & terms(entry["text"])
                ):
                    break
                related.append(entry["text"])
            match = {"text": " ".join(related), "source": match["source"]}
        return match

    def _emit(self, match: Fact, text: str, live: bool, now: float) -> Fact | None:
        self.last_topic = text
        self.topic_time = now
        if live:
            if match["text"] in self.sent or len(self.sent) >= 80:
                return None
            self.sent.add(match["text"])
        return {"text": match["text"][:380], "source": match["source"][:80]}


def prior_statements(vault: Vault, profile_id: str) -> list[str]:
    rows: list[str] = []
    for meeting in [
        summary for summary in vault.list_records("meetings") if summary["owner"] == profile_id
    ][:3]:
        history = read(vault.path("meetings", meeting["id"]))["history"]
        rows.extend(item["text"][:400] for item in history[-75:] if item["who"] == "me")
    return rows[-80:]
