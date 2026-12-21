from __future__ import annotations

import gzip
import json
from pathlib import Path
from typing import TypedDict


class Clip(TypedDict):
    id: str
    topic: str
    q: str
    duration: float
    last: float
    sound: str


def load_clips() -> dict[str, list[Clip]]:
    with gzip.open(Path(__file__).with_name("fixtures.json.gz"), "rt", encoding="utf-8") as source:
        clips: dict[str, list[Clip]] = json.load(source)
    return clips
