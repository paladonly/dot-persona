# Сборка для Windows x64

[К проекту](../README.md) · [Архитектура](architecture.md) · [Проверки](testing.md)

`Start-DotPersona.cmd` всегда запускает опубликованный ZIP с зафиксированной контрольной суммой. После правок в исходниках собирайте приложение через `bundle.py` и запускайте его через `app.py`.

## Инструменты

| Зависимость | Проверенная версия | Назначение |
| --- | --- | --- |
| Windows x64 | Windows 10 LTSC | Окна, системный звук, защита данных Windows |
| CPython x64 | 3.12.16 | Сборка, сервер, Python-тесты |
| Node.js | 24.24.0 | Сборка TypeScript и инструменты проекта |
| pnpm | 11.25.0 | Установка по `pnpm-lock.yaml` |
| Chrome | 64-разрядный | Браузерные проверки через Playwright |

Если в системе нет pnpm, установите его командой `npm install --global pnpm@11.25.0`. Версия также закреплена полем `packageManager`. Установка расширения в браузер не требуется.

## 1. Чистое окружение

Команды рассчитаны на PowerShell в корне клона. Используется отдельное окружение `.venv`. Активировать его необязательно.

```powershell
py -3.12 -m venv .venv
$python = (Resolve-Path .\.venv\Scripts\python.exe).Path
& $python -m pip install -r requirements-dev.txt
& $python -m pip check
pnpm install --frozen-lockfile --ignore-scripts
```

В [requirements-dev.txt](../requirements-dev.txt) зафиксированы версии и SHA-256 колёс для Python 3.12 на Windows x64. При установке JavaScript-пакетов не нужны сценарии загрузки Electron. Его двоичные файлы берутся из проверенного архива на следующем шаге.

## 2. Среда выполнения

Для первой сборки нужен исходный Windows ZIP версии 0.11.0. Скачайте его один раз или подставьте путь к локальной копии.

```powershell
$archive = Join-Path $env:TEMP 'Dot-Persona-0.11.0-win-x64.zip'
$url = 'https://github.com/paladonly/dot-persona/releases/download/v0.11.0/Dot-Persona-0.11.0-win-x64.zip'
curl.exe -q -fL --retry 2 -o $archive $url
if ($LASTEXITCODE) { throw 'Не удалось скачать среду' }
& $python bundle.py $archive --restore-only
```

[Модуль восстановления](../tools/windows_runtime.py) сверяет SHA-256 исходного ZIP и манифеста из 860 файлов. Он извлекает Electron, Python и библиотеки в `runtime`. Код приложения, интерфейс и документы из прежней версии не копируются. При каждой сборке содержимое среды сверяется пофайлово. Для восстановления повреждённых файлов повторите последнюю команду.

```text
SHA-256 архива 0.11.0
2e8b6861d214bdd432ca7df792b80d51085dd988f176c8f2f0c407df9a760416
```

## 3. Сборка и запуск

```powershell
& $python bundle.py
& $python app.py --edition 1c --no-book
```

Сборка запускает `node build.cjs`, пакует главный процесс и preload, собирает интерфейс, иконки и шрифты. Также создаются автономный проигрыватель, список файлов и уведомления о лицензиях. Исполняемый файл находится в `dist\windows\Dot Persona\Dot Persona.exe`.

Перед повторной сборкой закройте приложение. При изменении интерфейса для браузерных тестов достаточно `pnpm build`. Для проверки в Electron снова выполните `bundle.py`.

| Параметр | Результат |
| --- | --- |
| `app.py --edition 1c` | Codex и банк 1С |
| `app.py --edition python` | Codex и банк Python |
| `app.py --edition codex` | Codex без банка |
| `app.py --edition api` | Прямой API без банка |
| `app.py --no-book` | Отключает личную книгу на текущий запуск |
| `app.py --book 'D:\Books\1C.rar'` | Запрашивает локальный импорт при старте |

Без `--edition` берётся значение из [edition.txt](../edition.txt). Параметр управляет доступной библиотекой и выбором провайдера при первом запуске. Если провайдер уже сохранён в профиле Windows, его можно переключить в интерфейсе. Закройте активную копию программы перед сменой режима.

## 4. Перед коммитом

```powershell
pnpm check
pnpm test
& $python tests/desktop.py --no-book
```

`pnpm test` включает `pnpm check`. Его можно запускать отдельно, если необходимо проверить всё сразу. Если Chrome установлен нестандартно, укажите путь через `$env:CHROME_PATH`. Если Python находится за пределами `.venv`, задайте `$env:PYTHON`. [Состав проверок и сетевые ограничения](testing.md).

Для форматирования используйте `pnpm format` и `& $python -m ruff format persona tests tools voice_tests app.py bundle.py`. Не коммитьте `runtime`, `dist`, пользовательские профили, содержимое книг или реальные записи разговоров.

## 5. Подготовка выпуска

Для общего Windows-архива используется режим `1c`. В остальных ветках загрузчик передаёт нужный вариант через `DOT_PERSONA_EDITION`. При выпуске новой версии обновите `version` в `package.json` и ссылки на загрузки в документации.

```powershell
& $python bundle.py --zip
& $python tests/desktop.py --no-book
& $python -m tools.release
Get-Content .\dist\windows\Dot-Persona-SHA256SUMS.txt
```

`bundle.py --zip` создаёт архив из свежей временной папки. В неё не попадает содержимое предыдущих запусков. `tools.release` проверяет манифест, контрольные суммы среды и CRC, обновляет SHA-256 и версию в загрузчике и формирует небольшой стартовый ZIP. Команда работает только с локальными файлами.

| Артефакт в `dist\windows` | Назначение |
| --- | --- |
| `Dot-Persona-0.14.0-win-x64.zip` | Переносимое приложение и автономная справка |
| `Dot-Persona-Start.zip` | Загрузчик, `edition.txt`, инструкция |
| `Dot-Persona-SHA256SUMS.txt` | Контрольные суммы обоих архивов |

Если подготовили автономную страницу с синтетическими примерами, поместите её в `dist\windows\Dot-Persona-Examples.html`. Флаг `python -m tools.release --examples` добавит её контрольную сумму в общий список. Эту страницу можно скачать отдельно.

Архивы и файл контрольных сумм должны находиться в одном выпуске GitHub с тегом `v0.14.0-windows`. Перед публикацией проверьте запуск в чистом каталоге. В репозитории сохраняется загрузчик с контрольной суммой, двоичные файлы выпуска остаются в GitHub Releases.
