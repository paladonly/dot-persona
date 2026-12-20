"""Profile-scoped preparation and examples. No generated answers are sent to the voice model."""
import re

LABELS = {'open': 'Свой профиль', 'python': 'Python', '1c': '1С'}
PYTHON = re.compile(r'\b(?:python\d*|питон\w*|пайтон\w*|django|flask|fastapi|asyncio|pytest|pandas|cpython)\b',re.I)
ONE_C = re.compile(r'(?<!\w)(?:1[сc]|один\s*эс|bsl|бсп|конфигуратор\s+предприятия)(?!\w)',re.I)


def scope(p):
    """Use the declared role first. A previous employer's stack never selects a pack."""
    chosen = p.get('library', 'auto')
    if chosen in LABELS:
        return chosen
    for value in (p.get('role',''),p.get('meeting','')):
        py,one = bool(PYTHON.search(value)), bool(ONE_C.search(value))
        if py and one:
            return 'open'
        if py or one:
            return 'python' if py else '1c'
    return 'open'


# Reference pointers and self-checks, never preferred voice responses.
# The same set of safe URLs is used by offline notes and the optional public reader.
PY_DOCS = {
    'py-async': (
        'Асинхронный ввод-вывод и отмена', r'\basync|асинхрон|корутин|цикл событий|event loop|блокирующ',
        'https://docs.python.org/3/library/asyncio-task.html',
        'Что произойдёт при вызове блокирующего клиента в корутине?',
        'Тайм-аут сработал, а операция на стороне поставщика уже завершилась.',
        'Отделите ожидание ввода-вывода от вычислений. Проверьте границы отмены, тайм-аут и повтор операции.'),
    'py-parallel': (
        'Потоки и процессы',r'поток|процесс|cpu|параллел|вычислен|многоядер|concurrent|исполнител',
        'https://docs.python.org/3/library/concurrent.futures.html',
        'Как проверить, ускорят ли обработку пул потоков или пул процессов?',
        'Объекты большие, а передача данных между процессами дороже вычислений.',
        'Сравните время вычислений, сериализации и ожидания на одинаковых входных данных.'),
    'py-gil': (
        'GIL и сборки CPython',r'\bgil\b|глобальн\w* блокиров|cpython|свободн\w* поток|free.thread',
        'https://docs.python.org/3/howto/free-threading-python.html',
        'Почему два одинаковых теста многопоточности дают разные результаты на двух машинах?',
        'Стороннее расширение не поддерживает выбранный режим интерпретатора.',
        'Уточните сборку, загруженные расширения и фактический режим GIL. Разберите гонки при изменении общих данных.'),
    'py-fastapi': (
        'FastAPI и синхронные зависимости',r'fastapi|фаст ?апи|эндпоинт|обработчик\w* запр|asgi',
        'https://fastapi.tiangolo.com/async/',
        'Что определяет выбор между def и async def для обработчика FastAPI?',
        'Синхронная вспомогательная функция вызывается напрямую из асинхронного маршрута.',
        'Отличите вызов обработчика фреймворком от прямого вызова функции. Проверьте доступность пула и задержку при нагрузке.'),
    'py-db': (
        'Django ORM и число запросов',r'django|джанго|queryset|prefetch|select_related|n\s*(?:плюс\s*)?1\b',
        'https://docs.djangoproject.com/en/5.2/topics/db/optimization/',
        'Как локализовать лишние запросы при выводе списка объектов и их связей?',
        'Число запросов снизилось, но потребление памяти выросло.',
        'Измерьте число запросов, ширину результата, кардинальность связей и время сериализации. Сверьте версию Django.'),
    'py-queue': (
        'Очереди asyncio и обратное давление',r'очеред|queue|переполн|backpressure|потребител',
        'https://docs.python.org/3/library/asyncio-queue.html',
        'Как не дать производителю исчерпать память при медленных потребителях?',
        'Потребитель отменён после получения элемента.',
        'Проверьте размер очереди, принятие новых задач, завершение и поведение при отмене.'),
    'py-tests': (
        'Тесты и подмена зависимостей',r'pytest|тест|mock|unittest|мокир|фикстур',
        'https://docs.python.org/3/library/unittest.mock.html',
        'Где подменить зависимость, импортированную в тестируемом модуле?',
        'Обработчик стал асинхронным, но старый тест по-прежнему зелёный.',
        'Проверьте пространство имён, сигнатуру и ожидание асинхронного вызова.'),
    'py-typing': (
        'Аннотации типов и проверка входа',r'typing|типизац|аннотаци|type hint|протокол',
        'https://docs.python.org/3/library/typing.html',
        'Какие свойства данных проверяются статически и что требуется проверить на входе?',
        'Новые данные поступают от внешнего клиента неизвестной версии.',
        'Разделите обещания аннотаций, проверки анализатора и валидацию при исполнении.'),
    'py-iter': (
        'Итераторы и генераторы',r'генератор|итератор|yield|ленив',
        'https://docs.python.org/3/howto/functional.html',
        'Как обработать поток данных, который не помещается в память?',
        'Итератор требуется прочитать повторно, а источник одноразовый.',
        'Проверьте владение ресурсами, повторное чтение и объём буферизации.')
}


def python_topics(p,limit):
    found=[]
    for value in [p.get('meeting',''),p.get('role',''),p.get('instructions','')[:1200],
                  p.get('bio','')[:3500]]+[f['text'][:2500] for f in p.get('files',[])]:
        for key,(_,pattern,*_) in PY_DOCS.items():
            if key not in found and re.search(pattern,value,re.I):
                found.append(key)
    if not found:
        found=['py-async','py-parallel','py-tests','py-typing']
    return found[:limit]


def open_topics(p,limit):
    """Private, profile-derived headings. Never reuse these as public web queries."""
    from memory import compact
    focus=[]
    for s in [p.get('meeting',''),p.get('role',''),p.get('bio','')]:
        for part in re.split(r'[\n.!?]+',s[:2500]):
            if len(part.strip())>5:
                focus.append(compact(part,128))
            if len(focus)>=limit:
                break
    return list(dict.fromkeys(focus or ['Цель встречи и критерии результата']))[:limit]


def sample_questions(p,one_c):
    if scope(p)=='1c':
        return list(one_c)
    project=re.search(r'(?i)проект\s*[«"]([^»"\n]{2,45})[»"]',p.get('bio',''))
    first='Кто был в вашей команде на проекте '+project.group(1)+'?' if project else 'За что вы лично отвечали на прошлом проекте?'
    if scope(p)=='python':
        return [first,'В сервисе на Пайтон одна медленная библиотека блокирует цикл событий. Как это проверить?',
                'Уточню, всё время уходит на вычисления в чистом Пайтоне. Что изменится?',
                'Что вы сделаете, если во время отмены задача уже отправила платёж?',
                'Как вы проверите, что исправление помогло?', 'Спасибо, давайте дальше.']
    return [first,'Как вы определите критерий успеха до начала работы?',
            'Сроки сократили вдвое. Как измените свой план?',
            'А если первоначальная гипотеза не подтвердится, что вы будете делать?',
            'Какие результаты подтверждены данными?', 'Спасибо, давайте дальше.']


def sample_profile(kind):
    if kind=='1c':
        from vault import demo_profile
        return demo_profile()
    if kind=='python':
        return dict(name='Пример · Python',role='Python-разработчик',
            bio='Учебный пример. Факты относятся только к вымышленному проекту.\n'
                'Проект «Линия» — сервис бронирования на Python. Я отвечал за API и обработку платежей. '
                'Инженер Мария проверяла отказоустойчивость. Аналитик Олег описывал возвраты. '
                'Из-за медленного внешнего клиента задерживались запросы. Я вынес синхронный ввод-вывод в ограниченный пул потоков.',
            meeting='Python, FastAPI и asyncio. Перегрузка очередей, тайм-ауты и тесты.',
            instructions='Объясняй механизм и компромиссы. Отделяй подтверждённый опыт от предлагаемого решения. При изменении условий пересмотри вывод.',
            style='На русском, от первого лица, одна полезная мысль за раз.')
    if kind=='open':
        return dict(name='Пример · Продукт',role='Менеджер продукта',
            bio='Учебный пример. Факты относятся только к вымышленному проекту.\n'
                'Проект «Горизонт» — сервис подбора курсов. Я отвечал за первый опыт пользователя. '
                'Дизайнер Светлана проводила интервью с учениками. Аналитик Тимур собирал статистику. '
                'После жалоб на длинную анкету я предложил короткую версию и организовал пилот.',
            meeting='Выбор метрики успеха. Исследование причин отказа. Ограничения эксперимента.',
            instructions='Помоги обосновать выбор и назвать способ его проверки. Не придумывай цифры.',
            style='На русском, от первого лица, сразу с основной мысли.')
    raise ValueError('Неизвестный пример')


def research_subject(p):
    """Only public labels or the separately declared research field, never raw biography."""
    if p.get('publicTopic'):
        return p['publicTopic']
    if scope(p)=='1c':
        return '1С:Предприятие, архитектура и эксплуатация'
    if scope(p)=='python':
        return 'Python · '+', '.join(PY_DOCS[k][0] for k in python_topics(p,4))
    signals=p.get('role','')+' '+p.get('meeting','')
    areas=[
        (r'продукт|продакт|product manager','Управление продуктом, пользовательские исследования и проверка гипотез'),
        (r'дизайн|ux\b|ui\b|фигма|figma','Проектирование интерфейсов, доступность и тестирование с пользователями'),
        (r'аналитик|анализ данных|data analyst','Анализ данных, контроль качества и интерпретация метрик'),
        (r'архитектур|архитектор|бэкенд|backend|разработчик','Проектирование программных систем и эксплуатация под нагрузкой'),
        (r'руководител|менеджер проект|project manager','Управление проектами, сроками и рисками'),
        (r'продаж|маркетолог|маркетинг','Исследование спроса, маркетинг и оценка эффективности'),
        (r'преподав|педагог|учител','Методика обучения и оценка результатов'),
        (r'редактор|журналист|копирайтер','Проверка источников, редактура и работа с аудиторией'),
    ]
    return next((t for rx,t in areas if re.search(rx,signals,re.I)),'')


def material_plan(p,limit):
    """Local source pointers and prompts for any role, kept outside the Live context."""
    from memory import compact, snippets, terms
    topics=[];reading=[];notes=[];exercises=[]
    if scope(p)=='python':
        for key in python_topics(p,limit):
            topic,_,url,question,challenge,test=PY_DOCS[key]
            topics.append(topic)
            reading.append({'key':key,'url':url,'titles':[topic]})
            notes.append(f'## {topic}\n\n{test}\n\n{url}')
            exercises.append(dict(topic=topic,question=question,challenge=challenge,
                                  answer='Сформулируйте решение с учётом версии и нагрузки.',review=test,ref=url))
    else:
        focus=open_topics(p,limit)
        scenarios=[
            ('Как узнаете, что основная задача решена?', 'Доступ к исходным данным оказался неполным.'),
            ('Как вы сравните два разумных варианта?', 'Бюджет сократили вдвое.'),
            ('Какая часть решения зависела лично от вас?', 'Срок остался прежним, а команда стала меньше.'),
            ('Какое наблюдение заставит вас изменить вывод?', 'Первоначальная гипотеза не подтвердилась.')
        ]
        for i,topic in enumerate(focus):
            question,challenge=scenarios[i%len(scenarios)]
            topics.append(topic)
            exercises.append(dict(topic=topic,question=question,challenge=challenge,
                 answer='Назовите действие, основание для выбора и ожидаемый результат.',
                 review='Отделите факты из документов от предположений. В новом сценарии проверьте, что изменилось.'))
        notes.append('## Задача и критерии\n\n'+'\n\n'.join(focus))
    # Keep private attachments local even if public documentation is requested.
    keys=terms(p['meeting']+' '+p['role']+' '+p['instructions'][:500])
    for f in p['files']:
        if f['bio']:continue
        paragraphs=list(snippets(f['text']))[:350]
        excerpts=sorted(paragraphs,key=lambda s:len(keys & terms(s)),reverse=True)[:3]
        if excerpts:
            notes.append('## Из файла «'+f['name']+'»\n\n'+'\n\n'.join(compact(s,360) for s in excerpts))
    return topics,reading,notes,exercises
