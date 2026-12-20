"""Keep third-party Windows wheels isolated from user's Python."""
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
RUNTIME = ROOT / "runtime"
DATA = Path(os.environ.get("PERSONA_DATA", str(Path(os.environ.get("LOCALAPPDATA",ROOT)) / "DotPersona" / "data")))
CACHE = DATA / 'cache'
CACHE.mkdir(parents=True, exist_ok=True)
sys.path.insert(0, str(RUNTIME / "vendor"))
