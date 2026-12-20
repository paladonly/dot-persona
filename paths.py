"""Keep third-party Windows wheels and models isolated from user's Python."""
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
RUNTIME = ROOT / "runtime"
MODELS = RUNTIME / "models"
DATA = Path(os.environ.get("PERSONA_DATA", str(Path(os.environ.get("LOCALAPPDATA",ROOT)) / "DotPersona" / "data")))
CACHE = DATA / 'cache'
CACHE.mkdir(parents=True, exist_ok=True)
sys.path.insert(0, str(RUNTIME / "vendor"))
os.environ.setdefault("OMP_NUM_THREADS", "1")
os.environ["OPENBLAS_NUM_THREADS"] = "1"
