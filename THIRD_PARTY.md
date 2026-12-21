# Компоненты Dot Persona 0.13.0

Для захвата звука используется системный WASAPI. RAR открывается встроенной в Windows утилитой tar.exe. В поставку не входят сторонние аудиодрайверы, книги, индексы личной библиотеки и модели распознавания речи.

Предварительная сборка для проверки на Windows x64, без цифровой подписи. Названия сторонних продуктов принадлежат их владельцам. Проект не является официальным клиентом OpenAI или 1С.

## Исполняемые компоненты

- [Electron 45.8.2](https://github.com/electron/electron/releases/tag/v45.8.2) и Chromium. Файлы лицензий находятся рядом с программой.
- [CPython 3.12.16 для Windows x64, сборка Astral 20261215](https://github.com/astral-sh/python-build-standalone/releases/tag/20261215). Использован архив install_only_stripped с SHA-256 51ce1061f62891598a63d3adefd55d4e6381ac82f2d2dbc7fe352511789831da. Лицензия в resources/app/runtime/python/LICENSE.txt.
- aiohttp, его зависимости, certifi и pypdf. Описания и лицензии библиотек находятся в каталогах dist-info внутри resources/app/runtime/vendor.
- React 19, React DOM, Lucide и шрифт Manrope. Лицензии находятся в каталоге licenses. Версии зафиксированы в pnpm-lock.yaml.

## Голос и подготовка

Используется установленный пользователем [Codex CLI](https://github.com/openai/codex) со входом через ChatGPT или прямой OpenAI API. Codex CLI не включён в архив. В поставке нет весов нейросетей, локального распознавателя и генератора ответов. Тестовые аудиофразы в LIVE_TEST.html заранее синтезированы и содержат вымышленные ситуации. Индекс справки 1С создаётся только для выбранного профиля при установленной платформе. Справочная база 1С, данные предприятий и учётные данные не включены в поставку.

## Банк вопросов · 1С

[Kelll31/1C-Roadmap](https://github.com/Kelll31/1C-Roadmap/blob/577fe85867e8f056de97e19e3e0f26536abab1dd/08_Interview.md), MIT. [Сведения об источнике](bank_sources/README.md) и [полный текст лицензии](bank_sources/UPSTREAM-LICENSE.txt). В Windows ZIP файл находится в licenses/questions-MIT.txt.
