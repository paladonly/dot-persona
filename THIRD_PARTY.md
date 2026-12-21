# Компоненты Dot Persona

Выпуск 0.14.0 для Windows x64. Названия сторонних продуктов принадлежат их владельцам. Dot Persona — самостоятельный проект. Сборка не подписана.

## Исполняемая среда

| Компонент | Версия | Где найти лицензии в архиве |
| --- | --- | --- |
| [Electron](https://github.com/electron/electron/releases/tag/v45.8.2) и Chromium | 45.8.2 | `LICENSE` и `LICENSES.chromium.html` в корне приложения |
| [CPython для Windows x64](https://github.com/astral-sh/python-build-standalone/releases/tag/20261215) | 3.12.16, сборка Astral 20261215 | `resources/app/runtime/python/LICENSE.txt` |
| aiohttp, certifi, pypdf и зависимости | 3.14.5, 2026.11.20, 6.21.4 | Метаданные и лицензии в `resources/app/runtime/vendor/*.dist-info` |

Для Python использована сборка `install_only_stripped` с SHA-256 `51ce1061f62891598a63d3adefd55d4e6381ac82f2d2dbc7fe352511789831da`. Происхождение архива среды и процедура её проверки описаны в [руководстве по сборке](https://github.com/paladonly/dot-persona/blob/main/docs/development.md).

## Интерфейс

Общий файл `licenses/frontend.txt` собирается из лицензий пакетов, фактически попавших в клиентское приложение. Точные версии зафиксированы в [pnpm-lock.yaml](https://github.com/paladonly/dot-persona/blob/main/pnpm-lock.yaml).

| Компонент | Версия |
| --- | --- |
| React и React DOM | 19.3.1 |
| Base UI React | 1.10.0 |
| Lucide React | 0.563.0 |
| Valibot | 1.6.0 |
| Onest Variable, Fontsource | 5.3.2 |
| JetBrains Mono Variable, Fontsource | 5.3.1 |

В сводное уведомление также входят Base UI Utils, Floating UI, Reselect, Scheduler и use-sync-external-store. Файлы шрифтов поставляются локально.

## Банки вопросов

| Набор | Источник и лицензия | Документы в Windows ZIP |
| --- | --- | --- |
| 1С | [Kelll31/1C-Roadmap](https://github.com/Kelll31/1C-Roadmap/blob/577fe85867e8f056de97e19e3e0f26536abab1dd/08_Interview.md) · [MIT](https://github.com/Kelll31/1C-Roadmap/blob/577fe85867e8f056de97e19e3e0f26536abab1dd/LICENSE) | `licenses/questions-1c.txt`, `licenses/sources-1c.md` |
| Python | [yakimka/python_interview_questions](https://github.com/yakimka/python_interview_questions/blob/d4e0aed6ee8a20e92375d53f11aeac0ace78d2e9/questions.md) · [MIT](https://github.com/yakimka/python_interview_questions/blob/d4e0aed6ee8a20e92375d53f11aeac0ace78d2e9/LICENSE) | `licenses/questions-python.txt`, `licenses/sources-python.md` |

Лицензии исходных вопросов относятся к соответствующим материалам. В репозитории их тексты лежат рядом с индексами в `banks/1c` и `banks/python`. Справки и ограничения подготовлены для проекта.

## Внешние службы

Программа использует установленный пользователем [Codex CLI](https://github.com/openai/codex) или прямой OpenAI API. Codex CLI, ключи и веса моделей в архив не входят. Системный звук захватывается средствами Windows WASAPI, RAR читается системной утилитой `tar.exe`. Дополнительные аудиодрайверы не устанавливаются.

Аудиопримеры в `LIVE_TEST.html` синтезированы заранее для учебных сценариев. Книги, пользовательские профили, справка платформы 1С и данные предприятий в поставку не включены.
