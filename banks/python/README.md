# Банк вопросов · Python

В этой сборке 166 вопросов из открытого источника связаны с 96 короткими справками. У 21 из них есть только ссылка на документацию. Одну справку могут использовать несколько вопросов. У вопроса могут быть разные аспекты.

Исходный материал взят из [yakimka/python_interview_questions](https://github.com/yakimka/python_interview_questions/blob/d4e0aed6ee8a20e92375d53f11aeac0ace78d2e9/questions.md) в ревизии d4e0aed6ee8a20e92375d53f11aeac0ace78d2e9. Условия [MIT](https://github.com/yakimka/python_interview_questions/blob/d4e0aed6ee8a20e92375d53f11aeac0ace78d2e9/LICENSE) приведены целиком в UPSTREAM-LICENSE.txt в исходниках и в licenses/questions-python.txt в сборке. Правообладатель исходного банка не участвовал в составлении справок и измерениях.

В исходных заметках указан номер строки заголовка в questions.md. Выбраны вопросы по семантике Python, модели данных, функциям, итераторам, классам, исключениям, тестированию, многопоточности, асинхронности, веб-разработке и базам данных. Дополнительные справки охватывают FastAPI, диагностику задержек, ограничение очередей, отмену операций, повторную доставку и согласованность изменений.

Особенности CPython и стандартной сборки с GIL нужно отличать от общих свойств языка. Там, где это меняет выбор решения, важны версия, настройки интерпретатора и используемые расширения. Ссылки по Django относятся к линии 5.2. В справках нет персонального опыта и шаблонов биографии.

## Как проверить происхождение

- В настройках можно проверить любой пример до звонка и открыть конкретную строку источника при наличии связи. Текст ответа из внешней подборки не передаётся модели. Результат с низкой уверенностью пропускается.
- В manifest.json указаны точная версия и контрольные суммы. В notes.psv перечислены тема, связь с источниками, маркеры, исключения, факт и границы. В pages.json собраны ссылки. Адреса могут измениться после выпуска.
- При исходной сборке банка проверили доступность всех 71 адресов документации. Справки сформулированы для проекта. Источник описывает механизм, а предлагаемый способ применения зависит от требований и нуждается в проверке. Ссылки на облачные паттерны иллюстрируют архитектурные решения и не означают подключение к облаку.
- Сборка индекса и локальная проверка описаны в [руководстве по поиску](https://github.com/paladonly/dot-persona/blob/main/docs/search.md). Сборщик не читает голосовые сценарии или контрольные формулировки.

## Документация по темам

- [Блокирующая операция в event loop](https://docs.python.org/3/library/asyncio-dev.html)
- [Ограничение очереди запросов](https://docs.python.org/3/library/asyncio-queue.html)
- [Лимиты конкурентных вызовов](https://docs.python.org/3/library/asyncio-sync.html)
- [Корутины и цикл событий, Сбой одной из конкурентных задач, Отмена корутины и таймаут ожидания](https://docs.python.org/3/library/asyncio-task.html)
- [Фоновые задачи веб-обработчика](https://fastapi.tiangolo.com/tutorial/background-tasks/)
- [Двоичный поиск и вставка](https://docs.python.org/3/library/bisect.html)
- [Подтверждения и повторы доставки](https://www.rabbitmq.com/docs/confirms)
- [Связь имён с объектами, Порядок поиска методов и super, Подчёркивания в именах](https://docs.python.org/3/tutorial/classes.html)
- [Замыкания и позднее связывание](https://docs.python.org/3/faq/programming.html)
- [Очередь, стек и обход в ширину](https://docs.python.org/3/library/collections.html)
- [Освобождение ресурсов в with, Применение декоратора](https://docs.python.org/3/reference/compound_stmts.html)
- [Границы пула исполнителей, Отмена работы за пределами цикла событий](https://docs.python.org/3/library/concurrent.futures.html)
- [Контекст запроса в конкурентных задачах](https://docs.python.org/3/library/contextvars.html)
- [Позиционные и именованные аргументы, Изменяемый аргумент по умолчанию](https://docs.python.org/3/tutorial/controlflow.html)
- [Поверхностная и глубокая копия](https://docs.python.org/3/library/copy.html)
- [Загрузка связей без N+1](https://docs.djangoproject.com/en/5.2/topics/db/optimization/)
- [Асинхронный код и ORM Django](https://docs.djangoproject.com/en/5.2/topics/async/)
- [Инициализация полей dataclass](https://docs.python.org/3/library/dataclasses.html)
- [Условия хешируемости ключа, Специальные методы объекта, Атрибуты и память экземпляров, Создание экземпляра класса, Метакласс и создание класса](https://docs.python.org/3/reference/datamodel.html)
- [Стоимость поиска по ключу](https://docs.python.org/3/tutorial/datastructures.html)
- [Пользователь и права в Django](https://docs.djangoproject.com/en/5.2/topics/auth/default/)
- [Оценки и измерения в плане запроса](https://www.postgresql.org/docs/current/using-explain.html)
- [Время жизни зависимости FastAPI](https://fastapi.tiangolo.com/tutorial/dependencies/dependencies-with-yield/)
- [Приоритет дескрипторов](https://docs.python.org/3/howto/descriptor.html)
- [Цепочка middleware Django](https://docs.djangoproject.com/en/5.2/topics/http/middleware/)
- [Связь многие ко многим](https://docs.djangoproject.com/en/5.2/topics/db/examples/many_to_many/)
- [Параметры модели Django](https://docs.djangoproject.com/en/5.2/ref/models/options/)
- [Момент исполнения QuerySet](https://docs.djangoproject.com/en/5.2/ref/models/querysets/)
- [Сигналы Django и явные вызовы](https://docs.djangoproject.com/en/5.2/topics/signals/)
- [Блок транзакции и on_commit в Django](https://docs.djangoproject.com/en/5.2/topics/db/transactions/)
- [Структура обработки исключений](https://docs.python.org/3/tutorial/errors.html)
- [Причина и контекст исключения](https://docs.python.org/3/library/exceptions.html)
- [Состояние и делегирование генератора, Генераторное выражение и включение](https://docs.python.org/3/reference/expressions.html)
- [Синхронный вызов в FastAPI](https://fastapi.tiangolo.com/async/)
- [Жизненный цикл фикстуры pytest](https://docs.pytest.org/en/stable/how-to/fixtures.html)
- [Сборка CPython без GIL](https://docs.python.org/3/howto/free-threading-python.html)
- [Функция как значение, Потоковые преобразования](https://docs.python.org/3/howto/functional.html)
- [Распаковка и сопоставление пар](https://docs.python.org/3/library/functions.html)
- [Метаданные обёртки функции, Частичное применение и диспетчеризация, Кэш результатов функции](https://docs.python.org/3/library/functools.html)
- [Управление памятью в CPython](https://docs.python.org/3/library/gc.html)
- [Итерируемый объект и его итератор](https://docs.python.org/3/glossary.html)
- [Смысл методов HTTP, Коды ответа и перенаправления](https://www.rfc-editor.org/rfc/rfc9110.html)
- [Проверка актуальности представления](https://www.rfc-editor.org/rfc/rfc9111.html)
- [Ключ повторной операции и параметры](https://docs.aws.amazon.com/ec2/latest/devguide/ec2-api-idempotency.html)
- [Загрузка модулей и пакетов](https://docs.python.org/3/reference/import.html)
- [Интроспекция объектов](https://docs.python.org/3/library/inspect.html)
- [Текстовые и двоичные потоки](https://docs.python.org/3/library/io.html)
- [Композиция итераторов, Повторное чтение неповторяемого потока](https://docs.python.org/3/library/itertools.html)
- [Сопоставление строк при соединении](https://www.postgresql.org/docs/current/queries-table-expressions.html)
- [Сериализация в JSON](https://docs.python.org/3/library/json.html)
- [Функции доступа к объекту](https://docs.python.org/3/library/operator.html)
- [Изменение данных и публикация события](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/transactional-outbox.html)
- [Параметризация тестов pytest](https://docs.pytest.org/en/stable/how-to/parametrize.html)
- [Порционное чтение с сервера](https://www.postgresql.org/docs/current/sql-declare.html)
- [Изоляция транзакций PostgreSQL](https://www.postgresql.org/docs/current/transaction-iso.html)
- [Порядок получения блокировок](https://www.postgresql.org/docs/current/explicit-locking.html)
- [Частичный откат изменений](https://www.postgresql.org/docs/current/sql-savepoint.html)
- [Границы транзакции SQL](https://www.postgresql.org/docs/current/tutorial-transactions.html)
- [Сериализация графа объектов](https://docs.python.org/3/library/pickle.html)
- [Очередь сообщений и потребители](https://www.rabbitmq.com/docs/queues)
- [Неизвестный результат у поставщика](https://learn.microsoft.com/en-us/azure/architecture/patterns/retry)
- [Стабильная сортировка по ключу](https://docs.python.org/3/howto/sorting.html)
- [Протоколы последовательностей, Текст, байты и кодировка, Разделение и сборка строк, Изменяемость списка и кортежа, Представление диапазона, Уникальные элементы в исходном порядке, Множества и операции над ними, Представления словаря](https://docs.python.org/3/library/stdtypes.html)
- [Стек и глубина рекурсии](https://docs.python.org/3/library/sys.html)
- [GIL и параллельность байткода, Потоки и согласованность состояния](https://docs.python.org/3/library/threading.html)
- [Утиная типизация и Protocol](https://docs.python.org/3/library/typing.html)
- [Границы автоматических тестов](https://docs.python.org/3/library/unittest.html)
- [Подмена зависимости в тесте](https://docs.python.org/3/library/unittest.mock.html)
- [Очистка старых версий строк](https://www.postgresql.org/docs/current/routine-vacuuming.html)
- [Предупреждения и фильтры](https://docs.python.org/3/library/warnings.html)
- [Несколько процессов веб-приложения](https://fastapi.tiangolo.com/deployment/server-workers/)
