from __future__ import annotations

import base64
import html
import json
import random
import re
from argparse import ArgumentParser
from pathlib import Path
from statistics import median
from typing import Any

type Record = dict[str, Any]
type Pairs = list[tuple[Record, Record]]


def load(path: Path) -> tuple[Record, Path]:
    path = Path(path)
    if path.is_dir():
        path /= "metrics.json"
    data = json.loads(path.read_text("utf8"))
    if (
        data.get("protocol") != "cli-voice-1"
        or data.get("ended") is not True
        or data.get("suite") not in ("python", "open", "1c")
        or type(data.get("profile")) is not bool
        or not isinstance(data.get("variant"), str)
        or not data.get("cases")
    ):
        raise ValueError("Нужен законченный прогон tests/cli_voice.py")
    for row in data["cases"]:
        quiet = row.get("quietMs")
        last = row.get("lastAudioMs")
        if last is not None and (
            type(last) is not int
            or ("quietMs" in row and (type(quiet) is not int or quiet < 1860))
            or ("quietMs" not in row and last >= 24_000 - 1860)
        ):
            raise ValueError(
                "Не подтверждён конец ответа, возможен перенос аудио в следующий вопрос"
            )
        if (
            not re.fullmatch("[A-Z][0-9]", row["id"])
            or not re.fullmatch("[0-9a-f]{64}", row["sha256"])
            or row.get("error")
            or not isinstance(row.get("question"), str)
            or not isinstance(row.get("items"), list)
            or not isinstance(row.get("silent"), bool)
            or not all(
                isinstance(m, dict)
                and isinstance(m.get("text"), str)
                and m.get("role") in ("guest", "assistant", "me", "note")
                for m in row["items"]
            )
            or not all(row[f] is None or type(row[f]) is int for f in ("textMs", "firstAudioMs"))
        ):
            raise ValueError("Неверные данные вопроса")
    ids = [row["id"] for row in data["cases"]]
    if ids != data.get("plan") or len(ids) != len(set(ids)):
        raise ValueError("Неполный прогон или повтор вопроса")
    return data, path.parent


def compare(left: Record, right: Record) -> Pairs:
    for key in (
        "suite",
        "profile",
        "plan",
        "source",
        "protocol",
        "instructionsSha256",
        "requested",
        "advisor",
        "scenario",
    ):
        if left.get(key) != right.get(key):
            raise ValueError("Не совпадает параметр " + key)
    if left.get("reportedModel") != right.get("reportedModel"):
        raise ValueError("Разные модели")
    pairs = list(zip(left["cases"], right["cases"], strict=True))
    for a, b in pairs:
        if any(a[k] != b[k] for k in ("id", "sha256", "question", "duration", "last")):
            raise ValueError("Различается исходная запись или порядок")
    return pairs


def brief(pairs: Pairs) -> Record:
    def stats(field: str) -> Record:
        good = [
            (a[field], b[field])
            for a, b in pairs
            if a["id"] != "N1" and None not in (a[field], b[field])
        ]

        def middle(items: list[float]) -> float | None:
            return median(items) if good else None

        return {
            "n": len(good),
            "first": middle([x for x, _ in good]),
            "second": middle([y for _, y in good]),
            "change": middle([y - x for x, y in good]),
        }

    return {
        "audio": stats("firstAudioMs"),
        "text": stats("textMs"),
        "questions": sum(a["id"] != "N1" for a, _ in pairs),
        "silence": [
            sum(a["silent"] and a["id"] == "N1" for a in seq) for seq in zip(*pairs, strict=False)
        ],
        "early": [
            sum(
                a["firstAudioMs"] is not None and a["firstAudioMs"] < 0 and a["id"] != "N1"
                for a in seq
            )
            for seq in zip(*pairs, strict=False)
        ],
    }


def fmt(ms: float | None) -> str:
    return "—" if ms is None else f"{ms:g}"


def report(left: Record, right: Record, pairs: Pairs) -> str:
    stats = brief(pairs)
    rows = [
        "# Dot Persona · " + left["suite"],
        "",
        "1 — " + left["variant"],
        "2 — " + right["variant"],
        "",
        "Первая реакция в миллисекундах от конца звуковой реплики. Отрицательная отметка означает "
        "перекрытие с речью. Учитываются все естественные реакции. Это не время до полного решения.",
        "Медианы посчитаны по одним и тем же вопросам. Δ — медиана парных разниц «2 минус 1». "
        "Пропуск уменьшает число пар. Нейтральная реплика N1 оценивается по тишине.",
        "",
        "| Метрика | 1 | 2 | Δ | Пар |",
        "|---|---:|---:|---:|---:|",
    ]
    for k, label in [("audio", "Звук"), ("text", "Текст")]:
        t = stats[k]
        rows.append(
            f"| {label} | {fmt(t['first'])} | {fmt(t['second'])} | {fmt(t['change'])} | {t['n']} из {stats['questions']} |"
        )
    rows += [
        "",
        f"Реакций до конца вопроса — {stats['early'][0]} и {stats['early'][1]}.",
        "",
        "| ID | Звук 1 | Звук 2 | Текст 1 | Текст 2 |",
        "|---|---:|---:|---:|---:|",
    ]
    for a, b in pairs:

        def mark(row: Record, k: str) -> str:
            return "тишина" if row["id"] == "N1" and row["silent"] else fmt(row[k])

        rows.append(
            "| "
            + a["id"]
            + " | "
            + " | ".join(mark(x, k) for k in ("firstAudioMs", "textMs") for x in (a, b))
            + " |"
        )
    if any(entry.get("bank") for entry in (left, right)):
        rows.extend(
            [
                "",
                "## Поиск по банку",
                "",
                "Время поиска не включает передачу подсказки и работу модели. "
                "Отметка accepted означает приём запроса Codex. Она не доказывает использование материала.",
                "",
            ]
        )
        for index, entry in enumerate((left, right), 1):
            if not entry.get("bank"):
                continue
            for row in entry["cases"]:
                events = [v for v in row.get("events", []) if v.get("kind") == "bank"]
                hits = [v for v in events if v.get("key")]
                if hits:
                    label = ", ".join(
                        f"{e['key']} ({e['status']}, поиск {e['lookupMs']} мс, "
                        + (f"ожидание паузы {e['holdMs']} мс, " if "holdMs" in e else "")
                        + f"отметка {e['time']} мс)"
                        for e in hits
                    )
                else:
                    label = "без справки"
                rows.append(f"- Вариант {index}, {row['id']} — {label}.")
    return "\n".join(rows) + "\n"


def make_html(
    left: Record,
    right: Record,
    pairs: Pairs,
    roots: list[Path],
    with_wav: bool = False,
    seed: int | None = None,
) -> str:
    rng = random.Random(seed)
    cards = []
    esc = html.escape
    for i, (a, b) in enumerate(pairs):
        q = a["id"]
        parts = []
        order = [0, 1]
        rng.shuffle(order)
        for tag, j in zip(("А", "Б"), order, strict=False):
            row = (a, b)[j]
            text = "\n".join(m["text"] for m in row["items"] if m["role"] == "assistant")
            voice = ""
            if with_wav:
                file = roots[j] / (q + ".wav")
                if file.exists() and not file.is_symlink() and file.stat().st_size <= 12000000:
                    raw = file.read_bytes()
                    if raw.startswith(b"RIFF") and raw[8:12] == b"WAVE":
                        voice = (
                            '<audio controls preload="metadata" src="data:audio/wav;base64,'
                            + base64.b64encode(raw).decode()
                            + '"></audio>'
                        )
            label = esc((left, right)[j]["variant"])
            parts.append(
                f"<section><b>{tag}</b><small hidden>{j + 1} · {label}</small>"
                f"<p>{esc(text or ('Тишина' if row['silent'] else 'Текст не получен'))}</p>{voice}"
                f"<small hidden>Звук {fmt(row['firstAudioMs'])} мс · текст {fmt(row['textMs'])} мс</small></section>"
            )
        answers = [("0", "Лучше А"), ("1", "Лучше Б"), ("2", "Равны"), ("3", "Оба подвели")]
        controls = "".join(
            f'<label><input type="radio" name="q{i}" value="{value}">{t}</label>'
            for value, t in answers
        )
        cards.append(
            f'<article data-order="{order[0]}" data-case="{q}"><span>{i + 1:02} · {q}</span>'
            f"<h2>{esc(a['question'])}</h2><div>{''.join(parts)}</div><footer>{controls}</footer></article>"
        )
    return (
        TEMPLATE.replace("@@TITLE@@", esc(left["suite"]))
        .replace("@@REPORT@@", esc(report(left, right, pairs)))
        .replace("@@BIO@@", esc(left.get("scenario") or "Без передачи резюме"))
        .replace("@@CARDS@@", "\n".join(cards))
    )


TEMPLATE = """<!doctype html><html lang="ru"><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; media-src data:; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Dot Persona · Сравнение</title>
<style>
*{box-sizing:border-box}body{max-width:980px;margin:auto;padding:28px 20px 70px;background:linear-gradient(130deg,#d8eeff,#f6fcff 54%,#d1ebff) fixed;color:#102a46;font:16px/1.5 system-ui,sans-serif}
article,header,aside{background:#ffffffa8;backdrop-filter:blur(20px);border:1px solid #ffffffce;box-shadow:0 6px 24px #20588b0e;border-radius:20px;margin:14px 0;padding:24px}
h1,h2,p{margin:8px 0 16px}h1{font-size:28px}h2{font-size:18px}b,span{font-weight:680;color:#0074d4}small{margin-left:10px;color:#425e77}
section{padding:16px;border:1px solid #e1e3ee;border-radius:13px;overflow-wrap:anywhere;min-width:0}section p,pre{white-space:pre-wrap;overflow-wrap:anywhere}
div{display:grid;grid-template-columns:1fr 1fr;gap:12px}footer{display:flex;flex-wrap:wrap;gap:10px;margin-top:16px}
label,button{padding:10px 15px;border-radius:12px;font:inherit;cursor:pointer;background:#e4f2ff}
label:has(:checked),button{background:#0067c0;color:white}button{border:none}button:disabled{opacity:.55;cursor:default}
input{margin:0 6px 0 0;accent-color:#004f98}audio{width:100%;margin-bottom:10px}
@media(max-width:620px){div{grid-template-columns:1fr}body{padding:10px}article,header{padding:16px}label{padding:8px}}
</style><header><span>DOT PERSONA · @@TITLE@@</span><h1>Какой ответ лучше?</h1>
Оцените точность, полноту, учёт ограничений и удобство для устного ответа. Порядок А и Б меняется от вопроса к вопросу.
Нейтральная реплика допускает тишину. Замеры и названия откроются после оценки. Страница работает локально.<details><summary>Посмотреть учебное резюме</summary><p>@@BIO@@</p></details></header>
@@CARDS@@
<button id="show" disabled>Открыть результаты</button>
<aside hidden><h2 id="score"></h2><pre>@@REPORT@@</pre><button id="save">Сохранить оценки</button></aside>
<script>
const cards=[...document.querySelectorAll('article')],button=document.querySelector('#show');
const results=[];
function progress(){
 const left=cards.filter(el=>!el.querySelector(':checked')).length;
 button.disabled=left>0;
 button.textContent=left?'Осталось оценить · '+left:'Открыть результаты';
}
document.addEventListener('change',progress);progress();
button.onclick=()=>{
 const totals=[0,0,0,0];
 for(const el of cards){
   const value=Number(el.querySelector(':checked').value);
   const answer=value>=2?value:(value+Number(el.dataset.order))%2;
   totals[answer]++;
   results.push({id:el.dataset.case,vote:['1','2','tie','neither'][answer]});
 }
 document.querySelectorAll('input').forEach(x=>x.disabled=true);
 document.querySelectorAll('[hidden]').forEach(x=>x.hidden=false);
 button.hidden=true;
 document.querySelector('#score').textContent='Победы 1 и 2 — '+totals[0]+' и '+totals[1]+'. Равны — '+totals[2]+'. Оба подвели — '+totals[3]+'.';
};
document.querySelector('#save').onclick=()=>{
 const a=document.createElement('a');
 a.href=URL.createObjectURL(new Blob([JSON.stringify({results,report:document.querySelector('pre').textContent},null,2)],{type:'application/json'}));
 a.download='Dot-Persona-votes.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1200);
};
</script></html>"""


def main() -> None:
    parser = ArgumentParser(
        description="Create an offline, blinded comparison of matching synthetic voice runs."
    )
    parser.add_argument("first", type=Path)
    parser.add_argument("second", type=Path)
    parser.add_argument(
        "--html", type=Path, help="Write an offline blind ballot instead of printing the results"
    )
    parser.add_argument(
        "--with-wav", action="store_true", help="Embed the local synthetic replies in the ballot"
    )
    args = parser.parse_args()
    left, a = load(args.first)
    right, b = load(args.second)
    pairs = compare(left, right)
    if args.html:
        if args.html.suffix.lower() != ".html":
            parser.error("Выберите файл .html")
        with args.html.open("x", encoding="utf8") as out:
            out.write(make_html(left, right, pairs, [a, b], args.with_wav))
        print("Сохранено", args.html)
    else:
        print(report(left, right, pairs))


if __name__ == "__main__":
    main()
