from __future__ import annotations

import argparse
import json
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from persona.context import rag
from tools import build_bank

type Miss = tuple[int, list[str], str | None]


def evaluate(bank: rag.Bank, body: str) -> tuple[dict[str, int], list[Miss]]:
    mapping = defaultdict(set)
    for card in bank.cards.values():
        for n in card["lines"]:
            mapping[int(n)].add(card["id"])
    original = body.splitlines()
    result = Counter(matched=0, abstained=0, other=0)
    others = []
    for n, targets in sorted(mapping.items()):
        question = (
            re.sub(r"^\*\*\d+\. \[[^]]+\] |^#{2,4}\s+", "", original[n - 1]).strip().strip("*")
        )
        question = question.replace(chr(96), "").replace(chr(92), "")
        item = bank.search(question)
        state = "abstained" if not item else "matched" if item.key in targets else "other"
        result[state] += 1
        if state != "matched":
            others.append((n, sorted(targets), item.key if item else None))
    return dict(result), others


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Audit how often the source headings recover a linked note. Not a held-out test."
    )
    parser.add_argument("--details", action="store_true", help="Show line numbers and IDs only")
    parser.add_argument("--pack", choices=("1c", "python"), default=rag.EDITION.bank or "1c")
    args = parser.parse_args()
    index_path = rag.bank_path(args.pack)
    bank, info = rag.load(index_path)
    if not bank:
        parser.error(f"Cannot load {index_path}")
    config = json.loads((index_path.parent / "manifest.json").read_text("utf8"))
    data = build_bank.obtain(config, config["file"], build_bank.CACHE, False)
    result, unmatched = evaluate(bank, data)
    print(json.dumps(dict(pack=bank.pack, total=info["questions"], **result)))
    if args.details:
        print(json.dumps(unmatched))


if __name__ == "__main__":
    main()
