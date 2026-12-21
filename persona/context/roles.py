from __future__ import annotations

import re

from persona.models import JsonObject, Payload, Profile

LABELS = {"open": "Свой профиль", "python": "Python", "1c": "1С"}
PYTHON = re.compile(
    r"\b(?:python\d*|питон\w*|пайтон\w*|django|flask|fastapi|asyncio|pytest|pandas|cpython)\b", re.I
)
ONE_C = re.compile(r"(?<!\w)(?:1[сc]|один\s*эс|bsl|бсп|конфигуратор\s+предприятия)(?!\w)", re.I)


def scope(profile: Payload) -> str:

    chosen = profile.get("library", "auto")
    if chosen in LABELS:
        return chosen
    for value in (profile.get("role", ""), profile.get("meeting", "")):
        python_match, platform_match = bool(PYTHON.search(value)), bool(ONE_C.search(value))
        if python_match and platform_match:
            return "open"
        if python_match or platform_match:
            return "python" if python_match else "1c"
    return "open"


PY_DOCS = {
    "py-async": (
        "Асинхронный ввод-вывод и отмена",
        r"\basync|асинхрон|корутин|цикл событий|event loop|блокирующ",
        "https://docs.python.org/3/library/asyncio-task.html",
        "Что произойдёт при вызове блокирующего клиента в корутине?",
        "Тайм-аут сработал, а операция на стороне поставщика уже завершилась.",
        "Отделите ожидание ввода-вывода от вычислений. Проверьте границы отмены, тайм-аут и повтор операции.",
    ),
    "py-parallel": (
        "Потоки и процессы",
        r"поток|процесс|cpu|параллел|вычислен|многоядер|concurrent|исполнител",
        "https://docs.python.org/3/library/concurrent.futures.html",
        "Как проверить, ускорят ли обработку пул потоков или пул процессов?",
        "Объекты большие, а передача данных между процессами дороже вычислений.",
        "Сравните время вычислений, сериализации и ожидания на одинаковых входных данных.",
    ),
    "py-gil": (
        "GIL и сборки CPython",
        r"\bgil\b|глобальн\w* блокиров|cpython|свободн\w* поток|free.thread",
        "https://docs.python.org/3/howto/free-threading-python.html",
        "Почему два одинаковых теста многопоточности дают разные результаты на двух машинах?",
        "Стороннее расширение не поддерживает выбранный режим интерпретатора.",
        "Уточните сборку, загруженные расширения и фактический режим GIL. Разберите гонки при изменении общих данных.",
    ),
    "py-fastapi": (
        "FastAPI и синхронные зависимости",
        r"fastapi|фаст ?апи|эндпоинт|обработчик\w* запр|asgi",
        "https://fastapi.tiangolo.com/async/",
        "Что определяет выбор между def и async def для обработчика FastAPI?",
        "Синхронная вспомогательная функция вызывается напрямую из асинхронного маршрута.",
        "Отличите вызов обработчика фреймворком от прямого вызова функции. Проверьте доступность пула и задержку при нагрузке.",
    ),
    "py-db": (
        "Django ORM и число запросов",
        r"django|джанго|queryset|prefetch|select_related|n\s*(?:плюс\s*)?1\b",
        "https://docs.djangoproject.com/en/5.2/topics/db/optimization/",
        "Как локализовать лишние запросы при выводе списка объектов и их связей?",
        "Число запросов снизилось, но потребление памяти выросло.",
        "Измерьте число запросов, ширину результата, кардинальность связей и время сериализации. Сверьте версию Django.",
    ),
    "py-queue": (
        "Очереди asyncio и обратное давление",
        r"очеред|queue|переполн|backpressure|потребител",
        "https://docs.python.org/3/library/asyncio-queue.html",
        "Как не дать производителю исчерпать память при медленных потребителях?",
        "Потребитель отменён после получения элемента.",
        "Проверьте размер очереди, принятие новых задач, завершение и поведение при отмене.",
    ),
    "py-tests": (
        "Тесты и подмена зависимостей",
        r"pytest|тест|mock|unittest|мокир|фикстур",
        "https://docs.python.org/3/library/unittest.mock.html",
        "Где подменить зависимость, импортированную в тестируемом модуле?",
        "Обработчик стал асинхронным, но старый тест по-прежнему зелёный.",
        "Проверьте пространство имён, сигнатуру и ожидание асинхронного вызова.",
    ),
    "py-typing": (
        "Аннотации типов и проверка входа",
        r"typing|типизац|аннотаци|type hint|протокол",
        "https://docs.python.org/3/library/typing.html",
        "Какие свойства данных проверяются статически и что требуется проверить на входе?",
        "Новые данные поступают от внешнего клиента неизвестной версии.",
        "Разделите обещания аннотаций, проверки анализатора и валидацию при исполнении.",
    ),
    "py-iter": (
        "Итераторы и генераторы",
        r"генератор|итератор|yield|ленив",
        "https://docs.python.org/3/howto/functional.html",
        "Как обработать поток данных, который не помещается в память?",
        "Итератор требуется прочитать повторно, а источник одноразовый.",
        "Проверьте владение ресурсами, повторное чтение и объём буферизации.",
    ),
}


def python_topics(profile: Profile, limit: int) -> list[str]:
    found = []
    for value in [
        profile.get("meeting", ""),
        profile.get("role", ""),
        profile.get("instructions", "")[:1200],
        profile.get("bio", "")[:3500],
    ] + [document["text"][:2500] for document in profile.get("files", [])]:
        for key, (_, pattern, *_) in PY_DOCS.items():
            if key not in found and re.search(pattern, value, re.I):
                found.append(key)
    if not found:
        found = ["py-async", "py-parallel", "py-tests", "py-typing"]
    return found[:limit]


def open_topics(profile: Profile, limit: int) -> list[str]:

    from persona.context.memory import compact

    focus = []
    for sentence in [profile.get("meeting", ""), profile.get("role", ""), profile.get("bio", "")]:
        for part in re.split(r"[\n.!?]+", sentence[:2500]):
            if len(part.strip()) > 5:
                focus.append(compact(part, 128))
            if len(focus) >= limit:
                break
    return list(dict.fromkeys(focus or ["Цель встречи и критерии результата"]))[:limit]


def sample_profile(kind: str) -> Payload:
    if kind == "1c":
        from persona.vault import demo_profile

        return demo_profile()
    if kind == "python":
        return {
            "name": "Пример · Python",
            "role": "Python-разработчик",
            "bio": "Учебный пример. Факты относятся только к вымышленному проекту.\n"
            "Проект «Линия» — сервис бронирования на Python. Я отвечал за API и обработку платежей. "
            "Инженер Мария проверяла отказоустойчивость. Аналитик Олег описывал возвраты. "
            "Из-за медленного внешнего клиента задерживались запросы. Я вынес синхронный ввод-вывод в ограниченный пул потоков.",
            "meeting": "Python, FastAPI и asyncio. Перегрузка очередей, тайм-ауты и тесты.",
            "instructions": "Объясняй механизм и компромиссы. Отделяй подтверждённый опыт от предлагаемого решения. При изменении условий пересмотри вывод.",
            "style": "На русском, от первого лица, одна полезная мысль за раз.",
        }
    if kind == "open":
        return {
            "name": "Пример · Продукт",
            "role": "Менеджер продукта",
            "bio": "Учебный пример. Факты относятся только к вымышленному проекту.\n"
            "Проект «Горизонт» — сервис подбора курсов. Я отвечал за первый опыт пользователя. "
            "Дизайнер Светлана проводила интервью с учениками. Аналитик Тимур собирал статистику. "
            "После жалоб на длинную анкету я предложил короткую версию и организовал пилот.",
            "meeting": "Выбор метрики успеха. Исследование причин отказа. Ограничения эксперимента.",
            "instructions": "Помоги обосновать выбор и назвать способ его проверки. Не придумывай цифры.",
            "style": "На русском, от первого лица, сразу с основной мысли.",
        }
    raise ValueError("Неизвестный пример")


def research_subject(profile: Profile) -> str:

    if profile.get("publicTopic"):
        return profile["publicTopic"]
    if scope(profile) == "1c":
        return "1С:Предприятие, архитектура и эксплуатация"
    if scope(profile) == "python":
        return "Python · " + ", ".join(PY_DOCS[key][0] for key in python_topics(profile, 4))
    signals = profile.get("role", "") + " " + profile.get("meeting", "")
    areas = [
        (
            r"продукт|продакт|product manager",
            "Управление продуктом, пользовательские исследования и проверка гипотез",
        ),
        (
            r"дизайн|ux\b|ui\b|фигма|figma",
            "Проектирование интерфейсов, доступность и тестирование с пользователями",
        ),
        (
            r"аналитик|анализ данных|data analyst",
            "Анализ данных, контроль качества и интерпретация метрик",
        ),
        (
            r"архитектур|архитектор|бэкенд|backend|разработчик",
            "Проектирование программных систем и эксплуатация под нагрузкой",
        ),
        (r"руководител|менеджер проект|project manager", "Управление проектами, сроками и рисками"),
        (r"продаж|маркетолог|маркетинг", "Исследование спроса, маркетинг и оценка эффективности"),
        (r"преподав|педагог|учител", "Методика обучения и оценка результатов"),
        (r"редактор|журналист|копирайтер", "Проверка источников, редактура и работа с аудиторией"),
    ]
    return next((topic for pattern, topic in areas if re.search(pattern, signals, re.I)), "")


def material_plan(
    profile: Profile, limit: int
) -> tuple[list[str], list[JsonObject], list[str], list[JsonObject]]:

    from persona.context.memory import compact, snippets, terms

    topics = []
    reading = []
    notes = []
    exercises = []
    if scope(profile) == "python":
        for key in python_topics(profile, limit):
            topic, _, url, question, challenge, test = PY_DOCS[key]
            topics.append(topic)
            reading.append({"key": key, "url": url, "titles": [topic]})
            notes.append(f"## {topic}\n\n{test}\n\n{url}")
            exercises.append(
                {
                    "topic": topic,
                    "question": question,
                    "challenge": challenge,
                    "answer": "Сформулируйте решение с учётом версии и нагрузки.",
                    "review": test,
                    "ref": url,
                }
            )
    else:
        focus = open_topics(profile, limit)
        scenarios = [
            (
                "Как узнаете, что основная задача решена?",
                "Доступ к исходным данным оказался неполным.",
            ),
            ("Как вы сравните два разумных варианта?", "Бюджет сократили вдвое."),
            (
                "Какая часть решения зависела лично от вас?",
                "Срок остался прежним, а команда стала меньше.",
            ),
            (
                "Какое наблюдение заставит вас изменить вывод?",
                "Первоначальная гипотеза не подтвердилась.",
            ),
        ]
        for position, topic in enumerate(focus):
            question, challenge = scenarios[position % len(scenarios)]
            topics.append(topic)
            exercises.append(
                {
                    "topic": topic,
                    "question": question,
                    "challenge": challenge,
                    "answer": "Назовите действие, основание для выбора и ожидаемый результат.",
                    "review": "Отделите факты из документов от предположений. В новом сценарии проверьте, что изменилось.",
                }
            )
        notes.append("## Задача и критерии\n\n" + "\n\n".join(focus))

    keys = terms(profile["meeting"] + " " + profile["role"] + " " + profile["instructions"][:500])
    for document in profile["files"]:
        if document["bio"]:
            continue
        paragraphs = list(snippets(document["text"]))[:350]
        excerpts = sorted(paragraphs, key=lambda snippet: len(keys & terms(snippet)), reverse=True)[
            :3
        ]
        if excerpts:
            notes.append(
                "## Из файла «"
                + document["name"]
                + "»\n\n"
                + "\n\n".join(compact(snippet, 360) for snippet in excerpts)
            )
    return topics, reading, notes, exercises
