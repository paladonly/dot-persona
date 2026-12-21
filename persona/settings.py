from __future__ import annotations

import math
from dataclasses import dataclass
from pathlib import Path

from persona.models import JsonObject, Payload, Profile
from persona.vault import read, write

CHOICES: dict[str, tuple[str, ...]] = {
    "source": ("windows", "tab"),
    "answerDepth": ("interview", "brief", "deep"),
    "pace": ("slow", "natural", "fast"),
    "sentencePause": ("medium", "short", "long"),
    "fillers": ("casual", "light", "off"),
    "eagerness": ("medium", "low", "high"),
    "provider": ("codex", "live"),
    "codexVoice": ("gpt-live-1.2", "auto"),
}
TOGGLES = frozenset(
    {"book", "mute", "keys", "recall", "rag", "fastAdvisor", "compact", "quietOverlay"}
)
RANGES = {
    "glass": (0, 1),
    "volume": (0, 1),
    "minutes": (1, 120),
    "overlayScale": (13, 25),
    "overlayOpacity": (0.45, 1),
}
TEXT_LIMITS = {"device": 239, "profile": 34}


def choice(name: str, value: object) -> str:
    allowed = CHOICES[name]
    return value if isinstance(value, str) and value in allowed else allowed[0]


def preferences(raw: object) -> JsonObject:
    if not isinstance(raw, dict):
        raise ValueError("Ожидался набор настроек")
    result: JsonObject = {}
    for key, value in raw.items():
        if (
            key in TOGGLES
            and isinstance(value, bool)
            or key in CHOICES
            and isinstance(value, str)
            and value in CHOICES[key]
            or key in TEXT_LIMITS
            and isinstance(value, str)
            and len(value) <= TEXT_LIMITS[key]
        ):
            result[key] = value
        elif key in RANGES and type(value) in (int, float):
            lower, upper = RANGES[key]
            if lower <= value <= upper and math.isfinite(value):
                result[key] = value
    return result


def load_preferences(folder: Path) -> JsonObject:
    try:
        return preferences(read(folder / "preferences.dp"))
    except (OSError, ValueError):
        return {}


def save_preferences(folder: Path, raw: object) -> None:
    write(folder / "preferences.dp", preferences(raw))


@dataclass(frozen=True, slots=True)
class SpeechSettings:
    depth: str
    pace: str
    pause: str
    fillers: str
    eagerness: str

    @classmethod
    def from_options(cls, options: Payload) -> SpeechSettings:
        return cls(
            depth=choice("answerDepth", options.get("answerDepth")),
            pace=choice("pace", options.get("pace")),
            pause=choice("sentencePause", options.get("sentencePause")),
            fillers=choice("fillers", options.get("fillers")),
            eagerness=choice("eagerness", options.get("eagerness")),
        )

    def apply_to(self, profile: Profile) -> Profile:
        return {
            **profile,
            "answerDepth": self.depth,
            "sentencePause": self.pause,
            "fillers": self.fillers,
        }
