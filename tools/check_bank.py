from __future__ import annotations

import argparse
import json
import math
import statistics
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from persona.context import rag
from persona.models import JsonObject

type Case = tuple[str | None, str]


def dataset(pack: str) -> list[Case]:
    path = rag.bank_path(pack).with_name("bank_cases.json")
    rows = json.loads(path.read_text("utf8"))
    if len(rows) < 24 or len({q for _, q in rows}) != len(rows):
        raise ValueError("Provide at least 24 distinct evaluation questions")
    return rows


def evaluate(bank: rag.Bank, rows: list[Case], loops: int = 1) -> JsonObject:
    hits = misses = wrong = abstain = leaks = 0
    failed = []
    latency = []
    for repeat in range(loops):
        for expected, q in rows:
            start = time.perf_counter_ns()
            item = bank.search(q)
            latency.append((time.perf_counter_ns() - start) / 1e6)
            if repeat:
                continue
            key = item.key if item else None
            if expected is None:
                if key is None:
                    abstain += 1
                else:
                    leaks += 1
            elif not key:
                misses += 1
            elif key in expected.split("|"):
                hits += 1
            else:
                wrong += 1
            if key != expected and (not key or not expected or key not in expected.split("|")):
                failed.append([q, expected, key])
    latency.sort()
    return {
        "correct": hits,
        "misses": misses,
        "wrong": wrong,
        "clean": abstain,
        "irrelevant": leaks,
        "p50": round(statistics.median(latency), 3),
        "p95": round(latency[math.ceil(0.95 * len(latency)) - 1], 3),
        "failed": failed,
    }


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Local holdout evaluation. This script never sends requests or changes the bank."
    )
    parser.add_argument("--loops", type=int, default=10)
    parser.add_argument("--strict", action="store_true")
    parser.add_argument("--pack", choices=("1c", "python"), default=rag.EDITION.bank or "1c")
    args = parser.parse_args()
    index_path = rag.bank_path(args.pack)
    bank, meta = rag.load(index_path)
    if not bank:
        parser.error("No index found for the selected pack.")
    rows = dataset(args.pack)
    result = evaluate(bank, rows, max(1, min(250, args.loops)))
    print(json.dumps({"index": meta, "checks": result}, ensure_ascii=False, indent=2))
    if args.strict and (
        result["irrelevant"]
        or result["wrong"]
        or result["correct"] < 0.85 * (len(rows) - result["clean"])
    ):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
