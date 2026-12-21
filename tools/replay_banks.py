from __future__ import annotations

import hashlib
import json
import os
import sys
from argparse import ArgumentParser
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
os.environ["PERSONA_DATA"] = str(ROOT / "runtime" / "eval-data")
from typing import Any

from persona.context import rag
from persona.models import JsonObject

HERE = ROOT / "benchmarks" / "transfer"
DIGESTS = json.loads((HERE / "inputs.json").read_text("utf8"))


def frozen_input(pack: str, filename: str) -> Any:
    data = (ROOT / filename).read_text("utf8")
    if hashlib.sha256(data.encode()).hexdigest() != DIGESTS[pack][filename]:
        raise ValueError(f"Different retrieval fixture: {filename}")
    return json.loads(data)


def released(pack: str, classic: bool = True) -> tuple[rag.Bank, set[str]]:
    index = frozen_input(pack, f"banks/{pack}/question_bank.json")
    base = frozen_input(pack, f"banks/{pack}/bank_cases.json")
    script = frozen_input(pack, f"benchmarks/rag-{pack}/{pack}/metrics.json")
    bank = rag.Bank(index, replay_v0120=classic)
    if bank.pack != pack:
        raise ValueError("Wrong question bank")
    used = {question for _, question in base} | {case["question"] for case in script["cases"]}
    return bank, used


def label(expected: list[str], got: str | None) -> str:
    if not expected:
        return "extra" if got else "clean"
    if not got:
        return "miss"
    return "matched" if got in expected else "other"


def score(bank: rag.Bank, rows: list[JsonObject], used: set[str]) -> JsonObject:
    if len({r["question"] for r in rows}) != len(rows) or len({r["case"] for r in rows}) != len(
        rows
    ):
        raise ValueError("Duplicate phrasing or ID")
    summary = {
        k: Counter(dict.fromkeys(("matched", "miss", "other", "clean", "extra"), 0))
        for k in ("whole", "first")
    }
    details = []
    for row in rows:
        allowed = row["expected"]
        q = row["question"]
        if q in used or not set(allowed) <= bank.cards.keys():
            raise ValueError("Invalid case " + row["case"])
        words = q.split()
        best = bank.search(q)
        early = None
        for i in range(1, len(words) + 1):
            early = bank.search(" ".join(words[:i]))
            if early and (early.early or i == len(words)):
                break
        record = {"case": row["case"], "firstAfterWords": i if early else None}
        for mode, hit in [("whole", best), ("first", early)]:
            key = hit.key if hit else None
            outcome = label(allowed, key)
            summary[mode][outcome] += 1
            record[mode] = {"key": key, "result": outcome}
        details.append(record)
    return {"count": len(rows), "summary": summary, "details": details}


def run(classic: bool = True) -> dict[str, JsonObject]:
    groups = json.loads((HERE / "cases.json").read_text("utf8"))
    result = {}
    for pack in DIGESTS:
        bank, used = released(pack, classic)
        result[pack] = score(bank, groups[pack], used)
    return result


if __name__ == "__main__":
    parser = ArgumentParser(
        description="Replay a frozen set of unseen phrasings on released banks. No network or call."
    )
    parser.add_argument("--check", action="store_true", help="Compare with the release snapshot")
    parser.add_argument("--details", action="store_true")
    args = parser.parse_args()
    result = {"release": run(True), "guarded": run(False)}
    if args.check and json.loads((HERE / "results.json").read_text("utf8")) != result:
        raise SystemExit("Different retrieval result")
    data = (
        result
        if args.details
        else {mode: {k: v["summary"] for k, v in group.items()} for mode, group in result.items()}
    )
    print(json.dumps(data, ensure_ascii=False, indent=2))
