from __future__ import annotations

import argparse
import os
import subprocess
from pathlib import Path

from persona.edition import DEFAULT_EDITION

INSTALLATION = Path(__file__).resolve().parent / "dist" / "windows" / "Dot Persona"


def main() -> int:
    parser = argparse.ArgumentParser(description="Запуск собранной версии Dot Persona")
    parser.add_argument(
        "--edition", choices=["api", "codex", "1c", "python"], default=DEFAULT_EDITION
    )
    parser.add_argument("--directory", type=Path, default=INSTALLATION)
    book = parser.add_mutually_exclusive_group()
    book.add_argument("--no-book", action="store_true")
    book.add_argument("--book", type=Path)
    args = parser.parse_args()
    executable = args.directory.resolve() / "Dot Persona.exe"
    if not executable.is_file():
        parser.error("Сначала запустите python bundle.py. Подробности в docs/development.md.")
    env = {
        name: value
        for name, value in os.environ.items()
        if not name.startswith(("ELECTRON_", "OPENAI_"))
    }
    env["DOT_PERSONA_EDITION"] = args.edition
    command = [str(executable)]
    if args.no_book:
        command.append("--no-book")
    if args.book:
        command.extend(["--book", str(args.book.resolve(strict=True))])
    return subprocess.call(
        command, cwd=executable.parent, env=env, creationflags=subprocess.CREATE_NO_WINDOW
    )


if __name__ == "__main__":
    raise SystemExit(main())
