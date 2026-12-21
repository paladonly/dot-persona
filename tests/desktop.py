from __future__ import annotations

import argparse
import os
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_APP = ROOT / "dist" / "windows" / "Dot Persona" / "Dot Persona.exe"


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Скрытая проверка собранного приложения в Electron"
    )
    parser.add_argument("executable", type=Path, nargs="?", default=DEFAULT_APP)
    parser.add_argument("book", type=Path, nargs="?")
    parser.add_argument("--no-book", action="store_true")
    args = parser.parse_args()
    if args.book and args.no_book:
        parser.error("Нельзя одновременно передать книгу и --no-book")
    if not args.executable.is_file():
        parser.error(f"Нет приложения {args.executable}. Сначала выполните python bundle.py.")
    command = [str(args.executable.resolve()), "--persona-smoke"]
    expected = ["OK: desktop"]
    if args.book:
        command.extend(["--book", str(args.book.resolve(strict=True))])
        expected.append("OK: startup book")
    elif args.no_book:
        command.append("--no-book")
        expected.append("OK: no book")
    env = {
        key: value
        for key, value in os.environ.items()
        if not key.startswith(("ELECTRON_", "OPENAI_"))
    }
    result = subprocess.run(
        command,
        timeout=290 if args.book else 125,
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        creationflags=subprocess.CREATE_NO_WINDOW,
    )
    output = result.stdout.decode("utf-8", "replace")
    print(output, flush=True)
    return int(bool(result.returncode) or any(marker not in output for marker in expected))


if __name__ == "__main__":
    raise SystemExit(main())
