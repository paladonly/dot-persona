from __future__ import annotations

import argparse
import json
from pathlib import Path
from statistics import median
from typing import Any

type Attempt = dict[str, Any]


TRACKS = {"python": "Python · Пульс", "1c": "1С · Вектор", "open": "Продукт · Волна"}
QUESTIONS = ("T1", "P1", "P2", "T2", "T3", "T4", "T5", "P3")
RUNS = {
    "S0": ("S0",),
    "A": QUESTIONS + ("N1",),
    "B": QUESTIONS + ("N1",),
    "X": ("T1", "D1", "S0", "T5", "X1", "X2"),
}
FIELDS = {"id", "run", "track", "playback", "voice_ms", "text_ms", "silence_5s"}
SIGNALS = {"voice_ms": "Голос", "text_ms": "Текст"}


def validate(data: object) -> list[Attempt]:
    if (
        not isinstance(data, dict)
        or data.get("schema") != "dot-persona-qa/2"
        or data.get("measurement") != "manual_reaction_ms_from_estimated_question_end"
        or not isinstance(data.get("attempts"), list)
        or not data["attempts"]
    ):
        raise ValueError("Ожидается непустой журнал LIVE_TEST.html версии 2.")
    for i, r in enumerate(data["attempts"], 1):
        if (
            not isinstance(r, dict)
            or set(r) != FIELDS
            or not all(isinstance(r[k], str) for k in ("track", "run", "id", "playback"))
            or r["track"] not in TRACKS
            or r["run"] not in RUNS
            or r["id"] not in RUNS[r["run"]]
            or r["playback"] not in ("ended", "stopped", "playing", "error")
            or type(r["silence_5s"]) is not bool
            or any(r[k] is not None and type(r[k]) is not int for k in SIGNALS)
            or (r["silence_5s"] and (r["id"] != "N1" or any(r[k] is not None for k in SIGNALS)))
        ):
            raise ValueError(f"Некорректная попытка под номером {i}.")
    return data["attempts"]


def fmt(value: float | None) -> str:
    return "—" if value is None else f"{value:g}"


def report(data: dict[str, Any]) -> str:
    rows = validate(data)
    lines = [
        "# Ручные замеры Dot Persona",
        "",
        "Время в миллисекундах от оценочного конца вопроса. Включена реакция человека. "
        "Для каждой пары выбрана первая полностью проигранная запись. "
        "Отрицательные отметки показаны отдельно и исключены из времени ожидания. "
        "Прочерк означает отсутствие замера. Разница рассчитана как B минус A.",
        "",
    ]
    for track, label in TRACKS.items():
        subset = [r for r in rows if r["track"] == track]
        if not subset:
            continue
        ended = {}
        extras = unfinished = repeats = 0
        for r in subset:
            if r["run"] not in ("A", "B"):
                extras += 1
                continue
            if r["playback"] != "ended":
                unfinished += 1
                continue
            key = (r["run"], r["id"])
            if key in ended:
                repeats += 1
            else:
                ended[key] = r
        lines.extend(
            [
                f"## {label}",
                "",
                f"Вне сравнения S0 и X — {extras}, незавершённых A/B — {unfinished}, повторных полных — {repeats}.",
                "",
            ]
        )
        for run in ("A", "B"):
            n = ended.get((run, "N1"))
            status = (
                "нет полной записи"
                if n is None
                else "подтверждены 5 секунд тишины"
                if n["silence_5s"]
                else "есть отметка ответа"
                if any(n[k] is not None for k in SIGNALS)
                else "нет отметки"
            )
            lines.append(f"- N1, {run} — {status}.")
        for field, title in SIGNALS.items():
            lines.extend(
                [
                    "",
                    f"### {title}",
                    "",
                    "| Вопрос | A | B | B − A |",
                    "| --- | ---: | ---: | ---: |",
                ]
            )
            samples = {}
            for q in QUESTIONS:
                a, b = (ended.get((run, q), {}).get(field) for run in ("A", "B"))
                diff = b - a if a is not None and b is not None and min(a, b) >= 0 else None
                samples[q] = (a, b, diff)
                lines.append(f"| {q} | {fmt(a)} | {fmt(b)} | {fmt(diff)} |")
            lines.extend(
                [
                    "",
                    "| Группа | Режим | N | Медиана | Максимум | Без отметки | Раньше конца |",
                    "| --- | --- | ---: | ---: | ---: | ---: | ---: |",
                ]
            )
            for prefix, kind in (("T", "Задачи"), ("P", "Опыт"), ("", "Все")):
                for i, run in enumerate(("A", "B", "B − A")):
                    vals = [v[i] for k, v in samples.items() if k.startswith(prefix)]
                    missing = sum(x is None for x in vals)
                    early = sum(x is not None and x < 0 for x in vals) if i < 2 else 0
                    valid = [x for x in vals if x is not None and (i == 2 or x >= 0)]
                    center = median(valid) if valid else None
                    last = f"{missing} | {early}" if i < 2 else "— | —"
                    lines.append(
                        f"| {kind} | {run} | {len(valid)} | {fmt(center)} | {fmt(max(valid, default=None))} | {last} |"
                    )
            lines.append("")
    lines.append(
        "Проверьте полезность и корректность ответов отдельно. Журнал не подтверждает подключение к API или расходы."
    )
    return "\n".join(lines)


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Print a local Markdown comparison for the manual marks exported by LIVE_TEST.html."
    )
    parser.add_argument("journal", type=Path)
    args = parser.parse_args()
    try:
        if args.journal.stat().st_size > 8 * 1024 * 1024:
            raise ValueError("Журнал больше 8 МБ.")
        print(report(json.loads(args.journal.read_text(encoding="utf-8-sig"))))
    except (OSError, ValueError, RecursionError) as e:
        parser.error(str(e))


if __name__ == "__main__":
    main()
