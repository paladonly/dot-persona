import os
import sys
import tempfile
from pathlib import Path

_ROOT = Path(__file__).resolve().parents[1]
_VENDOR = _ROOT / "runtime" / "vendor"
if _VENDOR.is_dir():
    sys.path.insert(0, str(_VENDOR))

if "PERSONA_DATA" not in os.environ or not Path(os.environ["PERSONA_DATA"]).is_relative_to(
    _ROOT / "runtime"
):
    _TEST_DATA = tempfile.TemporaryDirectory(prefix="dot-persona-test-")
    os.environ["PERSONA_DATA"] = _TEST_DATA.name
