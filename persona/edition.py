from __future__ import annotations

import json
import os
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

from persona.paths import ROOT

type BankName = Literal["1c", "python"]
type Provider = Literal["codex", "live"]


@dataclass(frozen=True, slots=True)
class Edition:
    provider: Provider
    bank: BankName | None = None

    @classmethod
    def select(cls, name: str) -> Edition:
        match name.strip():
            case "api":
                return cls("live")
            case "codex":
                return cls("codex")
            case "1c":
                return cls("codex", "1c")
            case "python":
                return cls("codex", "python")
            case _:
                raise ValueError("Unknown edition. Expected api, codex, 1c or python.")


def bank_path(pack: str) -> Path:
    if pack not in ("1c", "python"):
        raise ValueError("Unknown question bank")
    return ROOT / "banks" / pack / "question_bank.json"


DEFAULT_EDITION = (ROOT / "edition.txt").read_text(encoding="ascii").strip()
EDITION = Edition.select(os.environ.get("DOT_PERSONA_EDITION") or DEFAULT_EDITION)
APP_VERSION: str = json.loads((ROOT / "package.json").read_text("utf8"))["version"]
