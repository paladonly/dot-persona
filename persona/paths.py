from __future__ import annotations

import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RUNTIME = ROOT / "runtime"
DATA = Path(
    os.environ.get(
        "PERSONA_DATA", str(Path(os.environ.get("LOCALAPPDATA", ROOT)) / "DotPersona" / "data")
    )
)
CACHE = DATA / "cache"
