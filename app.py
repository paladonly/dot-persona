"""Run a local Windows build."""
from pathlib import Path
import os
import subprocess


if __name__ == '__main__':
    root = Path(__file__).resolve().parent
    built = root / 'dist' / 'openai' / 'Dot Persona' / 'Dot Persona.exe'
    if not built.is_file():
        raise SystemExit('Build first with bundle.py. See РАЗРАБОТКА.md.')
    env = {k: v for k, v in os.environ.items() if not k.startswith(('ELECTRON_', 'OPENAI_'))}
    raise SystemExit(subprocess.call([str(built)], cwd=built.parent, env=env, creationflags=subprocess.CREATE_NO_WINDOW))
