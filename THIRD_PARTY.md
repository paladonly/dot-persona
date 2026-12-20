# Компоненты Dot Persona 0.10.1

Предварительная сборка для проверки на Windows x64, без цифровой подписи. Названия сторонних продуктов принадлежат их владельцам. Проект не является официальным клиентом OpenAI или 1С.

## Исполняемые компоненты

- [Electron 45.8.2](https://github.com/electron/electron/releases/tag/v45.8.2) и Chromium. Файлы лицензий находятся рядом с программой.
- [CPython 3.12.16 для Windows x64, сборка Astral 20261215](https://github.com/astral-sh/python-build-standalone/releases/tag/20261215). Использован архив install_only_stripped с SHA-256 51ce1061f62891598a63d3adefd55d4e6381ac82f2d2dbc7fe352511789831da. Лицензия в resources/app/runtime/python/LICENSE.txt.
- [llama.cpp b13368](https://github.com/ggml-org/llama.cpp/releases/tag/b13368), сборка для процессора. Временный процесс llama-server слушает только loopback и требует созданный при запуске ключ. Ключ OpenAI этому процессу не нужен.
- [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx), ONNX Runtime, NumPy, tokenizers, Vosk и aiohttp. Сведения о пакетах находятся в каталогах dist-info внутри resources/app/runtime/vendor.
- React 19, React DOM, Lucide и шрифт Manrope. Лицензии в каталоге licenses. Исходные версии клиентских зависимостей закреплены в pnpm-lock.yaml.

## Модели и данные

| Назначение | Источник |
| --- | --- |
| Русская речь | [GigaAM v4 CTC E2E](https://huggingface.co/ai-babai/gigaam-v4-onnx/tree/d39e2a200f596315acef7003d246b65a73e9a327/ctc-e2e), INT8, [оригинал](https://github.com/salute-developers/GigaAM) |
| Резервный распознаватель | [Vosk small ru 0.22](https://alphacephei.com/vosk/models) |
| Детектор речи | [Silero VAD](https://github.com/snakers4/silero-vad) |
| Сопоставление тем репетиции | [multilingual-e5-small, ONNX](https://huggingface.co/Xenova/multilingual-e5-small/tree/761b726dd34fb83930e26aab4e9ac3899aa1fa78), [исходная модель](https://huggingface.co/intfloat/multilingual-e5-small) |
| Локальные черновики | [Qwen3.5-2B](https://huggingface.co/Qwen/Qwen3.5-2B), [GGUF от Unsloth](https://huggingface.co/unsloth/Qwen3.5-2B-GGUF/tree/f6d5376be1edb4d416d56da11e5397a961aca8ae), Q4_K_M |

Windows SAPI и голоса Windows используются из установленной системы. Справка 1С считывается из каталогов локально установленной платформы. Справочная база 1С, данные предприятий и учётные данные не включены в поставку. Доступ к облачным моделям осуществляется через самостоятельные настройки владельца API.
