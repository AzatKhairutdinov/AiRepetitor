# Исследование: смешанная речь (русский + изучаемый язык) без перевода

Дата: 2026-11-30. Цены в USD без НДС, на эту дату. Ссылки ведут на первоисточники: документацию, страницы цен, карточки моделей, статьи, исходный код. Пометка **(не проверено)** значит, что первоисточник это прямо не подтверждает. Пометка **(оценка)** значит, что число посчитано нами.

Не повторяем то, что уже есть:

- общий обзор ASR-сервисов, цены и входы — `docs/research/media-extraction.md`, разделы B1 и B4;
- выбор модели на DeepInfra, сербский, скорость на Mac — `docs/research/model-selection.md`, раздел 1.1.

## Проблема

Worker шлёт куски Ogg Opus (~10 минут) в DeepInfra `openai/whisper-large-v3-turbo` через `/v1/openai/audio/transcriptions`, без `language`. В тесте 11 с (RU → ES → RU) Whisper выбрал `ru` и написал испанскую фразу по-русски.

Почему так. Эталонный Whisper определяет язык один раз, «using up to the first 30 seconds», и декодирует все сегменты с этим языком ([transcribe.py][wh-transcribe]). Токен языка задаёт язык вывода. Поэтому чужая фраза внутри окна выходит «переводом». Как именно режет звук DeepInfra, не задокументировано **(не проверено)**. Из этого следует: Whisper без деления на языки смешанную речь не решит. Нужна модель с заявленным code-switching или деление по языкам до Whisper.

## Коротко

- **Самый дешёвый шаг — сменить `model` в том же запросе.** На DeepInfra есть две модели с тем же OpenAI-совместимым API:
  - `nvidia/NVIDIA-Nemotron-3.5-Transcribe-30B-A4B`, $0.002/мин = **$0.12/ч**. В карточке code-switching отмечен для русского и испанского ([HF][nemo-hf], [DeepInfra][di-asr]).
  - `Qwen/Qwen3-ASR-1.7B`, $0.00045/мин = **$0.027/ч**. Сама Qwen о code-switching не пишет. Но в независимой статье на смешанной корейско-английской речи учеников у неё MER 22.9% против 49.8% у Whisper large-v3 ([arXiv 2512.23136][lake]).
- **Сербского нет ни у Nemotron, ни у Qwen3-ASR.** Для Профиля «Сербский» нужен другой провайдер: Soniox ($0.10/ч), ElevenLabs Scribe v3 ($0.20/ч) или Gladia Solaria-1 (€0.27/ч). У всех трёх есть ru, es и sr. API у них свой, не OpenAI.
- **Запасной путь без смены провайдера:** Silero VAD режет на фразы → язык каждой фразы определяем локально через Whisper LID, выбирая только из двух языков (русский и язык Профиля) → шлём фразу в Whisper с явным `language`. Всё есть на Rust: `ort`, `sherpa-onnx`, `whisper-rs`.

## Часть 1. Модели и API

### 1.1 DeepInfra (текущий провайдер)

Каталог ASR на 2026-11-30 ([DeepInfra ASR][di-asr]):

| Модель                                                | $/мин   | $/ч (оценка) | ru  | es  | sr  | Code-switching                                                                               |
| ----------------------------------------------------- | ------- | ------------ | --- | --- | --- | -------------------------------------------------------------------------------------------- |
| `openai/whisper-large-v3-turbo`                       | 0.0002  | 0.012        | да  | да  | да  | нет; язык один на окно ([transcribe.py][wh-transcribe])                                      |
| `openai/whisper-large-v3`                             | 0.00045 | 0.027        | да  | да  | да  | то же                                                                                        |
| `Qwen/Qwen3-ASR-0.6B`                                 | 0.0002  | 0.012        | да  | да  | нет | не заявлен                                                                                   |
| `Qwen/Qwen3-ASR-1.7B`                                 | 0.00045 | 0.027        | да  | да  | нет | не заявлен; один тег языка на вход ([тех. отчёт][qwen-report])                               |
| `nvidia/NVIDIA-Nemotron-3.5-Transcribe-30B-A4B`       | 0.002   | 0.12         | да  | да  | нет | **да**, отмечен для ru и es ([HF][nemo-hf])                                                  |
| `nvidia/Nemotron-3.5-ASR-Streaming-Multilingual-0.6b` | 0.0002  | 0.012        | да  | да  | нет | метит язык каждой реплики, но смену внутри реплики не заявляет ([DeepInfra][di-nemo-stream]) |
| `mistralai/Voxtral-Mini-3B-2507`                      | 0.001   | 0.06         | нет | да  | нет | не заявлен; в карточке 8 языков, русского нет ([HF][voxtral-2507])                           |
| `mistralai/Voxtral-Small-24B-2507`                    | 0.003   | 0.18         | нет | да  | нет | то же **(языки Small не проверены, считаем как у Mini)**                                     |
| `nvidia/Nemo3-ASR-Streaming`                          | 0.001   | 0.06         | нет | нет | нет | только английский                                                                            |

**Nemotron 3.5 Transcribe — подробнее.**

- Code-switching — «использование нескольких языков в одной записи». Он отмечен в матрице языков для русского и испанского ([HF][nemo-hf]).
- Замеры есть только для пар с английским: Mandarin–English (ASCEND) 18.74% MER, Hindi–English 19.28% WER, Bengali–English 35.46% WER ([HF][nemo-hf]). Пар «русский + X» нет **(не проверено)**.
- Среди ошибок карточка называет «incorrect language choice». Для code-switching NVIDIA советует «targeted testing» ([HF][nemo-hf]).
- Модель умеет и переводить. Поэтому в её эталонных промптах стоит «Language: as spoken» и «Do not translate» ([HF][nemo-hf]).
- OpenAI-совместимый endpoint принимает `language`, `prompt`, `response_format=verbose_json`, `timestamp_granularities[]=segment|word` ([DeepInfra docs][di-nemo-openai]). Поля для инструкции там нет.
- Нативный API DeepInfra даёт больше: `instruction` (замена инструкции), `initial_prompt` («Context terms»), `diarize`, `task=transcribe|translate`, `chunk_length_s` 1–30 (по умолчанию 30) ([DeepInfra][di-nemo]).
- Длина — до 1 часа на запрос ([HF][nemo-hf]). Наши куски по 10 минут проходят.
- Лицензия OpenMDW-1.1, коммерческое использование разрешено ([HF][nemo-hf]).

**Qwen3-ASR — подробнее.**

- 30 языков, `language` можно задать или оставить автоопределение. Точность определения языка 97.9% против 94.1% у Whisper large-v3 ([HF][qwen3asr-hf]).
- Определяет язык один раз на вход, затем пишет текст ([тех. отчёт][qwen-report]). Смену языка внутри входа отчёт не описывает.
- Независимый замер на смешанной речи учеников (корейский + английский, 11 моделей): Gemini 3.5 Transcribe 20.5% MER, Qwen3-ASR-1.7B 22.9%, GPT-4o Mini Transcribe 22.9%, GPT-4o Transcribe 37.9%, Whisper large-v3 49.8% ([arXiv 2512.23136][lake]). Переводил ли Whisper, статья не пишет.
- Документация DeepInfra для Qwen3-ASR обещает `verbose_json` и сегменты ([DeepInfra docs][di-qwen-openai]). Страница сделана по общему шаблону; приходят ли сегменты на деле — **не проверено**.

Лимит размера файла и шаг тарификации (секунда или минута) DeepInfra не публикует **(не проверено)** ([Speech API][di-speech]).

### 1.2 Другие хостинги открытых моделей

| Провайдер | Модели                                                   | Цена                                                                           | Code-switching    | OpenAI-совместим                                                                  | Лимиты                                                         |
| --------- | -------------------------------------------------------- | ------------------------------------------------------------------------------ | ----------------- | --------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| Groq      | `whisper-large-v3`, `whisper-large-v3-turbo`             | $0.111/ч и $0.04/ч; **минимум 10 с на запрос** ([Groq][groq-stt])              | нет (Whisper)     | да, `api.groq.com/openai/v1` ([Groq][groq-stt])                                   | 25 MB (free), 100 MB (dev) или `url`                           |
| Together  | Whisper large-v3, Parakeet TDT v3, Nemotron 3.5 ASR 0.6B | $0.0015/мин = $0.09/ч ([Together pricing][together-pricing])                   | не заявлен        | путь `/v1/audio/transcriptions`, совместимость не заявлена ([docs][together-stt]) | 80 MB загрузкой, 1 GB по ссылке, 4 часа ([docs][together-stt]) |
| Fireworks | `whisper-v3`, `whisper-v3-turbo`                         | $0.0015/мин и $0.0009/мин по посту 2024-12-09 ([блог][fw-blog])                | нет (Whisper)     | **не проверено**                                                                  | **не проверено**                                               |
| Replicate | обёртки Whisper large-v3, WhisperX                       | за время GPU; ~$0.0016 за запуск у `openai/whisper` ([Replicate][rep-whisper]) | нет (Whisper)     | нет                                                                               | —                                                              |
| fal       | Wizper (Whisper v3), ElevenLabs Scribe v2                | Scribe v2 $0.008/мин ([fal][fal-scribe]); у Wizper цена не видна               | Scribe — см. ниже | нет                                                                               | —                                                              |

Вывод: вне DeepInfra открытых моделей с заявленным code-switching и русским нет. Together дешевле DeepInfra только для Parakeet, а Parakeet code-switching не заявляет.

### 1.3 Облачные API

| Сервис и модель                     | Code-switching                                                                                                                | ru / es / sr                                                   | $/ч на 2026-11-30                                                                           | Метки времени                                                                   | Лимит на запрос                                                          | OpenAI-совместим                                           |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ---------------------------------------------------------- |
| OpenAI `gpt-transcribe`             | прямо не заявлен; `languages: ["ru","es"]` как подсказка, в ответе список найденных языков ([OpenAI STT][oai-stt])            | **(не проверено)**                                             | $0.27 ($0.0045/мин, см. media-extraction B4)                                                | **нет**: `timestamp_granularities` только у `whisper-1` ([OpenAI STT][oai-stt]) | 25 MB                                                                    | да (это и есть OpenAI)                                     |
| Google Chirp 3 (Speech V2)          | не заявлен; `language_codes=["auto"]` пишет «на самом частом языке», можно дать список языков ([Chirp 3][chirp3])             | **(не проверено)**                                             | $0.96 ($0.016/мин), dynamic batch $0.18 **(не проверено на 2026)** ([pricing][gcp-pricing]) | слова; с ними batch до 20 минут ([Chirp 3][chirp3])                             | batch до 1 часа                                                          | нет                                                        |
| Gemini (аудио в промпте)            | не заявлен; работает по промпту «пиши как сказано» **(не проверено)**; лучший MER в статье выше ([arXiv][lake])               | —                                                              | см. media-extraction B4                                                                     | только по просьбе в промпте, MM:SS ([Gemini audio][gemini-audio])               | 9.5 часа, inline до 20 MB                                                | нет                                                        |
| AssemblyAI-STT-3.7                  | **да**: «natively handles code switching across 32 languages», «without translating» ([AAI][aai-cs])                          | да / да / **нет** (sr только у Universal-2)                    | $0.21 ([AAI pricing][aai-pricing])                                                          | слова **(не проверено для 3.7)**                                                | см. media-extraction B4                                                  | нет                                                        |
| Deepgram Nova-3 `language=multi`    | **да**; язык у каждого слова ([Deepgram][dg-cs])                                                                              | да / да / **нет** в `multi` ([языки][dg-langs])                | $0.312 ($0.0052/мин) ([Deepgram pricing][dg-pricing])                                       | слова                                                                           | см. media-extraction B4                                                  | нет                                                        |
| Speechmatics Melia 1                | **да**, «code-switching across 55+ languages», на уровне слов ([анонс][sm-melia])                                             | ru **(не проверено для Melia)** / да / нет ([языки][sm-langs]) | $0.24 на странице цен ([pricing][sm-pricing]); «от $0.129» в анонсе                         | **(не проверено)**                                                              | **(не проверено)**                                                       | нет                                                        |
| ElevenLabs Scribe v3                | **да**: `secondary_language_codes`; «Scribe does not translate» ([Scribe][el-stt], [API][el-api])                             | да / да / да                                                   | $0.20 ([pricing][el-pricing])                                                               | слова и символы                                                                 | 5 GB, 15 часов                                                           | нет                                                        |
| Gladia Solaria-1                    | **да**: `language_config.code_switching`, язык на каждой реплике; Solaria-3 — только один язык ([init][gl-init], [CS][gl-cs]) | да / да / да ([языки][gl-langs])                               | €0.27 (0–100 ч/мес) ([pricing][gl-pricing])                                                 | реплики; слова **(не проверено)**                                               | **(не проверено)**                                                       | нет                                                        |
| Soniox `stt-async-v6`               | **да**: язык у каждого токена, `language_hints` ([LID][sx-lid], [async][sx-async])                                            | да / да / да ([языки][sx-langs])                               | **$0.10** async ([pricing][sx-pricing])                                                     | токены **(поля времени не проверены)**                                          | 300 минут на файл ([limits][sx-limits])                                  | нет                                                        |
| Mistral `voxtral-mini-transcribe-3` | не заявлен ([файлы][ms-files])                                                                                                | да / да / да ([языки][ms-langs])                               | $0.21 ($0.0035/мин) ([модель][ms-model])                                                    | только сегменты ([файлы][ms-files])                                             | 60 минут, 500 MB **(не проверено для этой модели)** ([limits][ms-known]) | путь `/v1/audio/transcriptions`, совместимость не заявлена |

Заметки:

- **Speechmatics** даёт две цены: $0.129 в анонсе от 2026-06-17 и $0.24 на странице цен ([анонс][sm-melia], [pricing][sm-pricing]). Верим странице цен.
- **Speechmatics, старые модели:** пар с русским нет. Есть только `es` + `bilingual-en` ([языки][sm-langs]).
- **Deepgram:** список `multi` (en, es, fr, de, hi, ru, pt, ja, it, nl) стоит в таблице `nova-3-medical`. Тот же ли он у обычного `nova-3`, страница не говорит **(не проверено)** ([языки][dg-langs]).
- **OpenAI `gpt-transcribe`** не отдаёт метки времени. Для нас это стоп: метки нужны для Текста исходника.

## Часть 2. Деление записи по языкам (VAD + LID)

Схема: VAD режет запись на фразы → LID определяет язык фразы → соседние фразы одного языка склеиваем → каждый кусок шлём в ASR с явным `language`.

### 2.1 Компоненты

| Компонент                                   | Что делает                             | Скорость на CPU                                                                              | Rust                                                                                                                                              | Лицензия                     |
| ------------------------------------------- | -------------------------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| Silero VAD                                  | речь и тишина, 8 и 16 kHz              | кусок 30+ мс — меньше 1 мс на одном потоке; модель ~2 MB ([silero][silero])                  | ONNX; официальный пример на `ort` ([пример][silero-rust]); крейты `voice_activity_detector` 0.2.1, `silero-vad-rs` 0.1.2 ([crates.io][crate-vad]) | MIT ([silero][silero])       |
| Whisper LID (tiny…medium) через sherpa-onnx | язык фразы по первому токену декодера  | tiny int8: 6.37 с аудио за 0.275 с, RTF 0.043; железо не указано ([sherpa-onnx][sherpa-lid]) | крейт `sherpa-onnx` 2.0.3 с `SpokenLanguageIdentification` ([docs.rs][sherpa-rs])                                                                 | Apache-2.0 / MIT             |
| Whisper LID через whisper.cpp               | то же                                  | **(не проверено на Intel Mac)**                                                              | `whisper-rs` 0.16.0: `WhisperState::lang_detect` ([docs.rs][wrs-lang])                                                                            | MIT                          |
| SpeechBrain VoxLingua107 ECAPA              | 107 языков, включая ru, es, sr, hr, bs | **(не проверено)**                                                                           | только Python/PyTorch; официального ONNX нет **(не проверено)**                                                                                   | Apache-2.0 ([HF][voxlingua]) |
| MMS-LID-126                                 | 126 языков                             | 1B параметров — тяжело для CPU ([HF][mms-lid])                                               | только Python                                                                                                                                     | **CC-BY-NC 4.0**             |
| pyannote                                    | диаризация, **не LID**                 | см. media-extraction B1                                                                      | —                                                                                                                                                 | —                            |

Про pyannote: учитель говорит на обоих языках, поэтому «кто говорит» не равно «на каком языке». Для деления по языкам диаризация не годится.

**Хостинговый LID.** Отдельного дешёвого API для LID коротких фраз мы не нашли. Проще слать каждую фразу в ASR без `language`. DeepInfra Whisper и Qwen3-ASR вернут язык в `verbose_json` **(не проверено для Qwen3-ASR)**. Минус — на 1–3 с это тот же ненадёжный LID. У Groq ещё и минимум 10 с оплаты на запрос ([Groq][groq-stt]).

### 2.2 Подводные камни

- **Короткие фразы.** Ни одна из карточек не даёт точности LID на фразах 1–3 с **(не проверено)**. Whisper LID обучен на окне 30 с, короткую фразу дополняет тишиной ([transcribe.py][wh-transcribe]).
- **Выбор из двух языков.** `detect_language` в Whisper отдаёт вероятности по всем языкам ([decoding.py][wh-decoding]). Можно брать максимум только среди {ru, язык Профиля}. Это наш приём, он должен сильно снизить ошибки на коротких фразах **(не проверено)**.
- **Акцент.** VoxLingua107 прямо пишет, что плохо работает на речи с иностранным акцентом ([HF][voxlingua]). Это касается испанского от русскоязычного учителя и ученика.
- **Смена языка внутри фразы** («это слово — _ayer_»). VAD делит по паузам, а не по языкам. Такие вставки останутся в русской фразе. Whisper с `language=ru` напишет их по-русски или кириллицей **(не проверено)**.
- **Склейка.** Мелкие куски теряют контекст и дают больше запросов. Соседние фразы одного языка надо склеивать до 30 с.
- **Сербский.** Сербский и хорватский LID легко путает (близкие языки). При выборе из двух {ru, sr} это не мешает **(не проверено)**.

### 2.3 Цена и объём изменений

- Распознавание стоит столько же, сколько сейчас ($0.012/ч на turbo), если DeepInfra считает секунды, а не запросы **(не проверено)**.
- LID локально — бесплатно. По RTF 0.043 у tiny час урока займёт ~3 минуты CPU (оценка; железо в замере не указано).
- Код: в Rust worker появятся `ort`/`sherpa-onnx`, модели Silero (~2 MB) и Whisper tiny, логика склейки и сдвиг меток времени кусков. Это заметно больше, чем смена `model`.

## Сравнение

| Вариант                           | $/ч    | Смешанная речь                        | sr  | Метки                | Изменение кода                      |
| --------------------------------- | ------ | ------------------------------------- | --- | -------------------- | ----------------------------------- |
| Сейчас: DeepInfra Whisper turbo   | 0.012  | **переводит** (наш тест)              | да  | сегменты, слова      | —                                   |
| DeepInfra Qwen3-ASR-1.7B          | 0.027  | не заявлено; 22.9% MER в статье       | нет | **(не проверено)**   | только `model`                      |
| DeepInfra Nemotron 3.5 Transcribe | 0.12   | заявлено для ru и es                  | нет | сегменты, слова      | только `model`                      |
| VAD + LID + Whisper с `language`  | ~0.012 | по фразам; вставки внутри фразы — нет | да  | сегменты, слова      | большое: VAD, LID, склейка          |
| Soniox async                      | 0.10   | заявлено, язык на токен               | да  | токены               | новый клиент, загрузка файла, опрос |
| ElevenLabs Scribe v3              | 0.20   | заявлено, «не переводит»              | да  | слова                | новый клиент                        |
| AssemblyAI-STT-3.7                | 0.21   | заявлено, «without translating»       | нет | слова (не проверено) | новый клиент                        |
| Speechmatics Melia 1              | 0.24   | заявлено                              | нет | не проверено         | новый клиент                        |
| Gladia Solaria-1                  | €0.27  | заявлено, язык на реплику             | да  | реплики              | новый клиент                        |
| Deepgram Nova-3 `multi`           | 0.312  | заявлено, язык на слово               | нет | слова                | новый клиент                        |

## Рекомендация

**Основной путь.** Оставить DeepInfra и OpenAI-совместимый вызов, сменить `model`:

1. Прогнать тестовый клип на `nvidia/NVIDIA-Nemotron-3.5-Transcribe-30B-A4B` и `Qwen/Qwen3-ASR-1.7B` без `language`.
2. Взять более дешёвую из тех, что сохранили испанский дословно. Qwen3-ASR в 4.4 раза дешевле Nemotron, но code-switching у Nemotron заявлен, а у Qwen — нет.
3. Если Nemotron через OpenAI-endpoint всё же переводит — перейти на нативный endpoint DeepInfra с `instruction` «Language: as spoken. Do not translate.» ([DeepInfra][di-nemo]).

**Для Профиля «Сербский».** Ни Nemotron, ни Qwen3-ASR сербского не знают. Самый дешёвый вариант с заявленным code-switching и sr — Soniox async ($0.10/ч, `language_hints: ["ru","sr"]`). Запасной — ElevenLabs Scribe v3 ($0.20/ч, `secondary_language_codes`).

**Запасной путь,** если ни одна модель не держит испанский на тесте: Silero VAD + Whisper LID с выбором из двух языков (`sherpa-onnx` или `whisper-rs`) → Whisper на DeepInfra с явным `language` на каждый кусок. Это дёшево и покрывает sr, но требует заметной доработки worker.

## Что проверить на тестовом клипе

Клип: синтетический WAV, RU → ES → RU, 11 с. Ключ DeepInfra есть.

1. Nemotron 3.5 Transcribe и Qwen3-ASR-1.7B через `/v1/openai/audio/transcriptions`, без `language`, `verbose_json`, `timestamp_granularities[]=segment`: испанская фраза осталась испанской? Приходят ли `segments` и `language`?
2. То же с `language=ru`: переводит ли модель при заданном русском? Это покажет, можно ли передавать язык вообще.
3. Nemotron через нативный endpoint с `instruction` «Language: as spoken. Do not translate.» — меняет ли это результат.
4. Whisper turbo на трёх кусках клипа отдельно, с `language` ru / es / ru: так проверяем запасной путь. Сравнить счёт за 11 с одним запросом и тремя (шаг тарификации DeepInfra).
5. Whisper LID (sherpa-onnx, tiny) на испанском куске 1–3 с: какой язык выигрывает среди всех и среди {ru, es}.
6. Если будет сербский клип: Soniox и Scribe v3 на нём; в какой азбуке они пишут сербский.

Один синтетический клип не заменяет замер на 3–5 настоящих уроках (см. model-selection 1.4).

## Результаты живого теста (2026-11-30)

Клип: голоса macOS `say` — Milena (ru), Mónica (es), Milena (ru); WAV 16 kHz, 11.4 с. Запрос как у worker'а: `/v1/openai/audio/transcriptions`, `verbose_json`, `timestamp_granularities[]=segment`, без `language`.

| Модель                                           | `language` | Сегменты | Испанская фраза «Ayer hablé con mi profesora durante una hora.» |
| ------------------------------------------------ | ---------- | -------- | --------------------------------------------------------------- |
| whisper-large-v3-turbo                           | `ru`       | 3        | **переведена**: «А я поговорю с моей профессорой на 1 час.»     |
| Nemotron-3.5-Transcribe                          | пусто      | 3        | **выброшена**, сегмента 5–8 с нет                               |
| Qwen3-ASR-1.7B                                   | `russian`  | 1 на всё | **выброшена**                                                   |
| whisper-large-v3-turbo, кусок только с испанским | `es`       | —        | дословно                                                        |
| Nemotron, кусок только с испанским               | пусто      | —        | дословно                                                        |

Вывод: ни одна модель DeepInfra не держит смену языка внутри записи, включая Nemotron с заявленным code-switching. Короткая фраза, поданная отдельно, распознаётся верно, и Whisper сам определяет язык. Значит, рабочий путь — резать запись на фразы (VAD) и распознавать каждую отдельно. Отдельная модель LID может не понадобиться. Не проверено: настоящий голос преподавателя (один голос на оба языка, акцент), шаг тарификации коротких запросов, пункты 2, 3, 5 и 6.

[wh-transcribe]: https://github.com/openai/whisper/blob/main/whisper/transcribe.py
[wh-decoding]: https://github.com/openai/whisper/blob/main/whisper/decoding.py
[di-asr]: https://deepinfra.com/models/automatic-speech-recognition
[di-speech]: https://docs.deepinfra.com/apis/speech.md
[di-nemo]: https://deepinfra.com/nvidia/NVIDIA-Nemotron-3.5-Transcribe-30B-A4B
[di-nemo-openai]: https://api.deepinfra.com/models/nvidia/NVIDIA-Nemotron-3.5-Transcribe-30B-A4B/docs/openai-speech-http.md
[di-qwen-openai]: https://api.deepinfra.com/models/Qwen/Qwen3-ASR-1.7B/docs/openai-speech-http.md
[di-nemo-stream]: https://deepinfra.com/nvidia/Nemotron-3.5-ASR-Streaming-Multilingual-0.6b
[nemo-hf]: https://huggingface.co/nvidia/NVIDIA-Nemotron-3.5-Transcribe-30B-A4B
[qwen3asr-hf]: https://huggingface.co/Qwen/Qwen3-ASR-1.7B
[qwen-report]: https://arxiv.org/html/2601.21337
[lake]: https://arxiv.org/html/2512.23136
[voxtral-2507]: https://huggingface.co/mistralai/Voxtral-Mini-3B-2507
[groq-stt]: https://console.groq.com/docs/speech-to-text
[together-stt]: https://docs.together.ai/docs/speech-to-text
[together-pricing]: https://www.together.ai/pricing
[fw-blog]: https://fireworks.ai/blog/audio-transcription-launch
[rep-whisper]: https://replicate.com/openai/whisper
[fal-scribe]: https://fal.ai/models/fal-ai/elevenlabs/speech-to-text/scribe-v2
[oai-stt]: https://developers.openai.com/api/docs/guides/speech-to-text
[chirp3]: https://docs.cloud.google.com/speech-to-text/v2/docs/chirp_3-model
[gcp-pricing]: https://cloud.google.com/speech-to-text/pricing
[gemini-audio]: https://aistudio.google.com/docs/audio
[aai-cs]: https://www.assemblyai.com/docs/pre-recorded-audio/code-switching
[aai-pricing]: https://www.assemblyai.com/pricing
[dg-cs]: https://developers.deepgram.com/docs/multilingual-code-switching
[dg-langs]: https://developers.deepgram.com/docs/models-languages-overview
[dg-pricing]: https://deepgram.com/pricing
[sm-melia]: https://www.speechmatics.com/company/articles-and-news/introducing-melia-multilingual-speech-to-text-model
[sm-langs]: https://docs.speechmatics.com/speech-to-text/languages
[sm-pricing]: https://www.speechmatics.com/pricing
[el-stt]: https://elevenlabs.io/docs/capabilities/speech-to-text
[el-api]: https://elevenlabs.io/docs/api-reference/speech-to-text/convert
[el-pricing]: https://elevenlabs.io/pricing/api
[gl-init]: https://docs.gladia.io/api-reference/v2/pre-recorded/init
[gl-cs]: https://docs.gladia.io/chapters/language/code-switching
[gl-langs]: https://docs.gladia.io/chapters/language/supported-languages
[gl-pricing]: https://www.gladia.io/pricing
[sx-lid]: https://docs.soniox.com/stt/concepts/language-identification
[sx-async]: https://docs.soniox.com/stt/async/async-transcription
[sx-langs]: https://docs.soniox.com/stt/concepts/supported-languages
[sx-limits]: https://docs.soniox.com/stt/async/limits-and-quotas
[sx-pricing]: https://soniox.com/pricing
[ms-files]: https://docs.mistral.ai/studio/audio/speech-to-text/transcribe-files
[ms-langs]: https://docs.mistral.ai/studio/audio/specs-and-limits/languages
[ms-model]: https://docs.mistral.ai/models/voxtral-mini-transcribe-3-0
[ms-known]: https://docs.mistral.ai/resources/known-limitations
[silero]: https://github.com/snakers4/silero-vad
[silero-rust]: https://github.com/snakers4/silero-vad/tree/master/examples/rust-example
[crate-vad]: https://crates.io/crates/voice_activity_detector
[sherpa-lid]: https://k2-fsa.github.io/sherpa/onnx/spoken-language-identification/pretrained_models.html
[sherpa-rs]: https://docs.rs/sherpa-onnx/latest/sherpa_onnx/
[wrs-lang]: https://docs.rs/whisper-rs/latest/whisper_rs/struct.WhisperState.html
[voxlingua]: https://huggingface.co/speechbrain/lang-id-voxlingua107-ecapa
[mms-lid]: https://huggingface.co/facebook/mms-lid-126
