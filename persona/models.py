from __future__ import annotations

from collections.abc import Awaitable, Callable, Mapping
from typing import Any, NotRequired, Protocol, TypedDict

type JsonObject = dict[str, Any]
type Payload = Mapping[str, Any]
type Fact = dict[str, str]
type Progress = Callable[[str, int], Awaitable[None]]


class EventSink(Protocol):
    async def __call__(self, kind: str, **data: object) -> None: ...


class Document(TypedDict):
    name: str
    text: str
    bio: bool


class Profile(TypedDict):
    id: str
    updated: str
    name: str
    role: str
    bio: str
    instructions: str
    meeting: str
    style: str
    library: str
    publicTopic: str
    files: list[Document]
    answerDepth: NotRequired[str]
    sentencePause: NotRequired[str]
    fillers: NotRequired[str]
    technical1c: NotRequired[bool]


class FactIndexEntry(TypedDict):
    id: int
    project: str
    aspects: list[str]
    terms: list[str]


class ReadingLink(TypedDict):
    title: str
    url: str
