# Банк вопросов · 1С

В этой сборке 87 вопросов из открытого источника связаны с 88 короткими справками. У 13 из них есть только ссылка на документацию. Одну справку могут использовать несколько вопросов. У вопроса могут быть разные аспекты.

Исходный материал взят из [Kelll31/1C-Roadmap](https://github.com/Kelll31/1C-Roadmap/blob/577fe85867e8f056de97e19e3e0f26536abab1dd/08_Interview.md) в ревизии 577fe85867e8f056de97e19e3e0f26536abab1dd. Условия [MIT](https://github.com/Kelll31/1C-Roadmap/blob/577fe85867e8f056de97e19e3e0f26536abab1dd/LICENSE) приведены целиком в UPSTREAM-LICENSE.txt в исходниках и в licenses/questions-1c.txt в сборке. Правообладатель исходного банка не участвовал в составлении справок и измерениях.

В notes.psv указаны номера вопросов из раздела интервью. В индексе они переведены в номера строк конкретной версии Markdown. В отбор вошли вопросы по платформе, управляемым формам, запросам, учёту, блокировкам, интеграции, эксплуатации и разработке. Отдельно разобраны архитектура витрины, согласованность остатков, защита закрытых файлов, повторы платежей и доставка событий. Устное название «один эс» и написания с латинской и русской буквой нормализуются.

Банк не предназначен для консультаций по законодательству, актуальной стоимости лицензий или для пересказа личной истории. Требования к поставке, режимам совместимости и конкретной редакции БСП нужно уточнять для используемой версии.

## Как проверить происхождение

- В настройках можно проверить любой пример до звонка и открыть конкретную строку источника при наличии связи. Текст ответа из внешней подборки не передаётся модели. Результат с низкой уверенностью пропускается.
- В manifest.json указаны точная версия и контрольные суммы. В notes.psv перечислены тема, связь с источниками, маркеры, исключения, факт и границы. В pages.json собраны ссылки. Адреса могут измениться после выпуска.
- При исходной сборке банка проверили доступность всех 67 адресов документации. Справки сформулированы для проекта. Источник описывает механизм, а предлагаемый способ применения зависит от требований и нуждается в проверке. Ссылки на облачные паттерны иллюстрируют архитектурные решения и не означают подключение к облаку.
- Сборка индекса и локальная проверка описаны в [руководстве по поиску](https://github.com/paladonly/dot-persona/blob/main/docs/search.md). Сборщик не читает голосовые сценарии или контрольные формулировки.

## Документация по темам

- [Вид регистра накопления, Измерения и ресурсы регистра, Регистратор и набор записей](https://v8.1c.ru/platforma/registr-nakopleniya/)
- [План счетов и аналитика](https://v8.1c.ru/platforma/registr-buhgalterii/)
- [Ограничения доступа к записям, Неполная выборка по правам](https://1c-dn.com/library/data_access_restrictions_operating_concepts_overview/)
- [Назначение нагрузки рабочим серверам](https://v8.1c.ru/platforma/trebovaniya-naznacheniya-funktsionalnosti/)
- [Фоновые и регламентные задания](https://v8.1c.ru/platforma/mehanizm-zadaniy/)
- [Подтверждения и повторная доставка](https://www.rabbitmq.com/docs/confirms)
- [Согласованность кэша](https://learn.microsoft.com/en-us/azure/architecture/patterns/cache-aside)
- [Периоды в регистре расчёта](https://v8.1c.ru/platforma/registr-rascheta/)
- [Пакетный запуск проверок](https://v8.1c.ru/platforma/zapusk-konfiguratora-v-paketnom-rezhime/)
- [Граница клиента и сервера](https://v8.1c.ru/platforma/klient-servernyy-variant-raboty/)
- [Процессы серверного кластера](https://v8.1c.ru/platforma/arkhitektura-klastera/)
- [Раздача публичных изображений](https://learn.microsoft.com/en-us/azure/architecture/patterns/static-content-hosting)
- [Копия базы для чтения](https://v8.1c.ru/platforma/kopii-baz-dannykh/)
- [План запроса PostgreSQL](https://www.postgresql.org/docs/current/using-explain.html)
- [Циклическое ожидание блокировок](https://1c-dn.com/library/avoiding_deadlocks/)
- [Совместная разработка и версии](https://v8.1c.ru/platforma/1c-enterprise-development-tools/)
- [События записи объекта](https://v8.1c.ru/platforma/podpiska-na-sobytie/)
- [Регистрация изменений для узлов](https://v8.1c.ru/platforma/plan-obmena/)
- [Расширение типовой конфигурации](https://v8.1c.ru/platforma/rasshireniya/)
- [Передача файла на сервер](https://v8.1c.ru/platforma/rabota-s-faylami/)
- [Контекст серверного вызова, Преобразование данных формы, Ввод и оповещения в форме](https://1c-dn.com/library/tutorials/practical_developer_guide_form_module_context/)
- [Свойства общего модуля, Ошибка внутри транзакции](https://1c-dn.com/library/tutorials/1c_enterprise_developer_guide_8_3_27/)
- [Входящий HTTP-сервис](https://v8.1c.ru/platforma/http-servisy/)
- [Идемпотентность бизнес-операции](https://docs.aws.amazon.com/ec2/latest/devguide/ec2-api-idempotency.html)
- [История значений по периодам](https://v8.1c.ru/platforma/registr-svedeniy/)
- [Чтение и запись JSON](https://v8.1c.ru/platforma/json/)
- [Коллекции значений, Удаление элементов массива, Обработка исключений, Сборка длинной строки](https://v8.1c.ru/platforma/vstroennyy-yazyk/)
- [Печатная форма по макету](https://v8.1c.ru/platforma/tablichnyy-dokument/)
- [Управляемые блокировки, Совместимость режимов блокировки, Редактирование и целостность данных](https://v8.1c.ru/platforma/upravlenie-blokirovkami-v-tranzakcii/)
- [События технологического журнала](https://v8.1c.ru/platforma/tehnologicheskiy-zhurnal/)
- [Границы сервисов и владельцы данных](https://learn.microsoft.com/en-us/azure/architecture/microservices/model/domain-analysis)
- [Файловый и клиент-серверный варианты](https://v8.1c.ru/platforma/varianty-raboty-sistemy/)
- [Шина и брокер сообщений](https://v8.1c.ru/platforma/1s-shina/)
- [Роли и функциональные опции](https://v8.1c.ru/platforma/funktsionalnaya-opciya/)
- [Фиксация события вместе с изменением](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/transactional-outbox.html)
- [Выбор вида регистра](https://v8.1c.ru/platforma/prikladnye-mehanizmy/)
- [Передача параметров процедур](https://1c-dn.com/library/passing_parameters_to_procedures_and_functions_by_reference_and_by_value/)
- [Проверка прав на сервере, Привилегированное выполнение](https://v8.1c.ru/platforma/sistema-prav-dostupa/)
- [Совместимость СУБД с платформой](https://v8.1c.ru/platforma/krossplatformennost-rabota-s-razlichnymi-subd/)
- [Проведение документа](https://1c-dn.com/library/using_the_posted_field_and_the_posting_process/)
- [Доступ к закрытым файлам](https://learn.microsoft.com/en-us/azure/architecture/patterns/gatekeeper)
- [Модель данных конфигурации](https://v8.1c.ru/platforma/plan-vidov-harakteristik/)
- [Пакет запросов и временные таблицы, Обращения к базе в цикле, Обработка большой выборки](https://v8.1c.ru/platforma/mehanizm-zaprosov/)
- [Объединение и соединение выборок, Разыменование составной ссылки, Параметры запроса](https://1c-dn.com/library/query_language/)
- [Ссылка и объект данных](https://v8.1c.ru/platforma/spravochniki/)
- [Журнал регистрации и аудит](https://v8.1c.ru/platforma/zhurnal-registracii/)
- [Стандартный интерфейс OData](https://v8.1c.ru/platforma/rest-interfeys/)
- [Повтор сетевой операции](https://learn.microsoft.com/en-us/azure/architecture/patterns/retry)
- [Распределённая информационная база](https://v8.1c.ru/platforma/raspredelennaya-informatsionnaya-baza/)
- [Размещение кода в модулях](https://1c-dn.com/library/1C_Enterprise_script_execution_process/)
- [Профиль безопасности кластера](https://v8.1c.ru/platforma/profili-bezopasnosti/)
- [Внешний HTTP-вызов](https://v8.1c.ru/platforma/rabota-s-http-i-ftp/)
- [Параметры сеанса](https://v8.1c.ru/platforma/parametr-seansa/)
- [Состав отчёта на СКД, Доступный пользователю отбор СКД, Внешние данные для СКД](https://v8.1c.ru/platforma/sistema-komponovki-dannykh/)
- [Индекс и выражение в предикате](https://www.postgresql.org/docs/current/indexes-expressional.html)
- [Подсистемы БСП и точки изменения, Дополнительная обработка в БСП](https://1c-dn.com/library/tutorials/1c_standard_subsystems_library_3_1_11/)
- [Диагностика замедления](https://v8.1c.ru/platforma/zamer-proizvoditelnosti/)
- [Сравнение с конфигурацией поставщика](https://v8.1c.ru/platforma/postavka-i-podderzhka/)
- [Автоматизированные сценарии](https://v8.1c.ru/platforma/avtomatizirovannoe-testirovanie/)
- [Граница остатков при перепроведении](https://1c-dn.com/library/using_time_periods_and_points_in_time/)
- [Контроль остатков при конкуренции, Расчёт себестоимости и закрытие периода](https://v8.1c.ru/platforma/operativnyy-uchet/)
- [Обновление на большой базе](https://v8.1c.ru/platforma/obnovlenie-konfiguracii/)
- [Проверка изменений конфигурации](https://v8.1c.ru/platforma/proverka-konfiguracii/)
- [Витрина интернет-магазина](https://learn.microsoft.com/en-us/azure/architecture/patterns/materialized-view)
- [Условия виртуальной таблицы, Цена на дату и последний срез](https://1c-dn.com/library/using_filters_in_queries_with_virtual_tables/)
- [Длительное двустороннее соединение](https://v8.1c.ru/platforma/websocket-klient/)
- [Работа с XML-документом](https://v8.1c.ru/platforma/xml-dokumenty/)
