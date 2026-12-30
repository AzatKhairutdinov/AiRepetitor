// Learner-facing reasons of a failed Material: on the Material card and in the Chat.
import type { MaterialFailure } from "@airepetitor/flows";

/** Reason for each failure of «Обработка материала». */
export const FAILURE_REASON: Record<MaterialFailure, string> = {
  noSourceRead: "Не удалось прочитать ни один файл",
  tutorUnavailable: "Репетитор сейчас недоступен",
  processingBroke: "Не удалось обработать материал",
  weakerResult: "Новый разбор получился неполным",
};

/** An original file of the lesson is deleted, so «Сделать заново» has nothing to read. */
export const REDO_ORIGINAL_GONE = "Сделать заново нельзя: исходный файл уже удалён.";

/**
 * The language after «по», from the Profile name: «Испанский» gives «испанскому». Every name ends
 * in «ий».
 */
export const languageDative = (language: string) => language.toLowerCase().replace(/ий$/, "ому");

/** A file that the check leaves out of the lesson. `language` is the Profile name. */
export const skippedFileReason = (language: string) =>
  `В нём нет ничего по ${languageDative(language)}`;

/** An upload that stopped halfway: no file is left to retry, so the Learner deletes and starts again. */
export const UPLOAD_INTERRUPTED = "Загрузка прервалась. Удалите материал и загрузите файл снова.";

/** A wait that timed out or a step that kept failing, where the machine could not take it. */
export const PROCESSING_BROKE = FAILURE_REASON.processingBroke;

/** The word step failed: only the words of the «Конспект» went into «Словарь». */
export const WORDS_NOT_TAKEN =
  "Не удалось взять из урока все слова. В «Словарь» попали слова из Конспекта.";

/** A Source whose job kept losing its lease, or whose stored text is gone: it has to be read again. */
export const SOURCE_NOT_PROCESSED = "не удалось обработать файл";

/** The app restarted and the Processing could not be started again; «Повторить» starts it. */
export const RESTART_INTERRUPTED = "Обработка прервалась из-за перезапуска";

// Reasons the Team sees when it saves the text standards (`PUT /team/standards`).

/** The save was made on an older revision, or another save won the race. */
export const STANDARDS_STALE =
  "Стандарты уже изменили. Обновите страницу, проверьте правки и сохраните снова.";

/** Longest text of a block or a pack, in characters. */
export const STANDARDS_TEXT_MAX = 4000;
/** Most stop words, and the longest one, in characters. */
export const STOP_WORDS_MAX = 200;
export const STOP_WORD_MAX_LENGTH = 60;

export const standardsReason = {
  blocks: "Нужны три блока: «База», «Правка чужого текста» и «Строгий регистр», по одному разу.",
  badAgent: (what: string, agent: string) => `«${what}» нельзя дать агенту «${agent}».`,
  emptyText: (what: string) =>
    `Текст «${what}» пустой, а он включён. Впишите текст или выключите его.`,
  longText: (what: string) =>
    `Текст «${what}» длиннее ${STANDARDS_TEXT_MAX} знаков. Сократите его.`,
  packCode: (code: string) =>
    `Код пакета «${code}» не подходит: нужны две или три строчные латинские буквы.`,
  packCodeRepeats: (code: string) => `Код пакета «${code}» повторяется.`,
  packName: (code: string) => `У пакета «${code}» нет названия.`,
  packNameRepeats: (name: string) => `Название пакета «${name}» повторяется.`,
  packPromptName: (code: string) => `У пакета «${code}» нет английского названия языка.`,
  noReplyPack: (code: string) =>
    `Нет пакета языка ответа «${code}». Без него Репетитор не ответит.`,
  packDeleted: (code: string) =>
    `Пакет «${code}» нельзя удалить: старые Редакции ссылаются на него.`,
  tooManyStopWords: `Стоп-слов больше ${STOP_WORDS_MAX}. Оставьте самые нужные.`,
  longStopWord: (word: string) =>
    `Стоп-слово «${word}» длиннее ${STOP_WORD_MAX_LENGTH} знаков. Сократите его.`,
};

// Reasons the Learner sees in «Тренажёр».

/** A session was asked for while the Profile has no words and no rules. */
export const TRAINER_NO_MATERIAL = "Загрузите урок, и здесь появятся задания.";

/** A screen that was open before «Домашка» asked for a session of 60 minutes. */
export const TRAINER_NO_60_MINUTES = "Занятия на 60 минут больше нет. Выберите 10 или 30 минут.";

/** A Learner with rules only, and no task of them could be prepared. */
export const TRAINER_NO_RULE_TASKS =
  "Не получилось подготовить задания по правилам. Попробуйте ещё раз.";

/** The answer came for a task that is not the current one, e.g. from another tab. */
export const TASK_CHANGED = "Это задание уже сменилось.";

/** The speech recognition failed once: the Learner keeps the recording. */
export const TRAINER_NOT_HEARD =
  "Не получилось распознать запись. Нажмите „Попробовать ещё раз“ или напишите ответ.";

/** The speech recognition failed twice in a row: the session uses no more voice. */
export const TRAINER_NOT_HEARD_AGAIN = "Запись снова не распознана. Напишите ответ.";

/** With the next task after those two failures. */
export const TRAINER_VOICE_FAILED =
  "Голос выключен: распознавание речи дважды не ответило. Пишите ответы. В новом занятии голос включится снова.";

/** With the first task that would have had voice, when the session gives no more. */
export const TRAINER_VOICE_SPENT =
  "Голос выключен: лимит голоса этого занятия израсходован. Пишите ответы. В новом занятии голос включится снова.";

/** The recording is larger than 30 seconds of sound can be. */
export const TRAINER_LONG_RECORDING = "Запись слишком длинная. Скажите короче.";

/** The model did not answer, and code alone cannot say that the answer is wrong. */
export const TRAINER_NO_JUDGEMENT = "Проверка ответа сейчас не работает. Ошибка не засчитана.";

/** The line of a wrong translation said aloud, when the model wrote none. */
export const TRAINER_WRONG_MEANING = "Смысл ответа не тот, что у русской фразы.";

/** The model did not answer while it wrote «Домашка». */
export const HOMEWORK_NO_ANSWER = "Модель не ответила, и домашка не составлена.";

/** What the model wrote fails the checks of the shape, after its one fix too. */
export const HOMEWORK_BROKEN = "Домашка получилась с ошибками, поэтому мы её не показываем.";

/** A try to make «Домашка» ran longer than its claim: the app restarted or the model hung. */
export const HOMEWORK_STALLED = "Составление домашки прервалось.";

/** After the reason of the last try, when the app paid for three: no more tries start. */
export const HOMEWORK_NO_MORE_TRIES = "Три попытки уже потрачены, новых не будет.";

/** The model did not check a part; the answers stay. */
export const HOMEWORK_NOT_CHECKED = "Проверка сейчас не работает. Ответы сохранены.";

/** The money for the checks of one «Домашка» is used up: the own text stays as written. */
export const HOMEWORK_CHECKS_SPENT =
  "Проверки этой домашки закончились. Текст остаётся, как вы его написали.";

/** «Написать» was checked with no text. */
export const HOMEWORK_NO_TEXT = "Вы не написали текст, проверять нечего.";

/** The own text is in another language, so it has no fixes. */
export const HOMEWORK_OTHER_LANGUAGE =
  "Этот текст не на изучаемом языке. Напишите его на изучаемом языке.";

/** A far longer text than «Домашка» asks for: it comes back in its right form with no marks. */
export const HOMEWORK_TOO_LONG = "Текст очень длинный, поэтому исправления в нём не отмечены.";

/** A part that has its result takes no new answers and no new check. */
export const HOMEWORK_PART_CHECKED = "Эта часть уже проверена.";

/** «Домашка» of a closed class lesson. */
export const HOMEWORK_CLOSED =
  "Домашка по урокам класса закрыта. Загрузите свой урок, и здесь появятся задания.";

/** «Тренажёр» of a notebook where only closed class lessons could give a task. */
export const TRAINER_CLOSED =
  "Тренировки по урокам класса закрыты. Загрузите свой урок, и здесь появятся задания.";

/** «Тренажёр» of a read-only notebook beside an own one of its language that has a lesson. */
export const TRAINER_READ_ONLY =
  "Здесь тренировки выключены. Занимайтесь в своей тетради этого языка.";

/** Why the window «Спряжение» does not open: no such verb of the Learner with a ready table. */
export const VERB_FORMS_NOT_FOUND = "Формы этого слова не найдены";

/** Why the page of the credits of the verb forms is empty. */
export const VERB_CREDITS_NOT_LOADED = "Тексты лицензий ещё не загружены";

// Why a verb has no full table, on the Team page of such verbs.

/** The file with the forms of the verb was not loaded into the storage, or cannot be read. */
export const VERB_SOURCES_NOT_LOADED = "файл с формами из источников не прочитан";

export const VERB_NOT_IN_SOURCES = "глагола нет в источниках";

/** Two sets of forms, and the meaning of the word does not pick one. */
export const VERB_SET_NOT_PICKED = "несколько наборов форм, нужный по значению не выбран";

/** A reflexive verb whose pronoun or participle the rules are not sure of. */
export const VERB_PRONOUN_UNSURE = "приложение не уверено в формах с возвратным местоимением";

/** A German verb that takes «haben» or «sein», and the rules are not sure which one. */
export const VERB_HELPER_UNSURE = "приложение не уверено во вспомогательном глаголе";

export const verbFormsMissing = (forms: string) => `нет форм: ${forms}`;

/** Each cell where the two sources give different forms, with both; a person puts the right one. */
export const verbSourcesDiffer = (cells: string) => `источники расходятся: ${cells}`;

/** «Здесь ошибка»: the check gave no result, or its fix could not be written. */
export const RULE_CHECK_FAILED = "Проверить не получилось. Правило осталось прежним.";

/** «Здесь ошибка»: a check of the same rule still runs. */
export const RULE_CHECK_RUNNING = "Это правило уже проверяется. Подождите немного.";

/** «Здесь ошибка»: the Learner started all checks of the day. */
export const RULE_CHECK_LIMIT = "Сегодня проверок больше нет. Попробуйте завтра.";

/** «Вернуть, как было»: the rule changed after the fix, so the app keeps it. */
export const RULE_CHANGED_SINCE = "Это правило уже изменилось, поэтому старый текст не вернуть.";

/** «Вернуть, как было»: an edit of the lesson runs. */
export const RULE_TAKE_BACK_FAILED =
  "Не получилось вернуть старый текст. Правило осталось прежним.";

/** The daily limit of tapped words is used up and «Словарь» has no meaning for the word. */
export const TRANSLATE_LIMIT = "Сегодня переводов новых слов больше нет. Попробуйте завтра.";

/** The model gave no translation of a tapped word and «Словарь» has no meaning for it. */
export const TRANSLATE_FAILED = "Не удалось перевести";

/** A tapped word of a closed class lesson, with no translation that the app already has. */
export const TRANSLATE_CLOSED = "Новые переводы в уроках класса закрыты.";

/** «Здесь ошибка» on a rule that only closed class lessons give. */
export const RULE_CHECK_CLOSED = "Это правило из уроков класса. Проверка в них закрыта.";

/** A change of the «Учебник» or «Словарь» of a former class notebook that is read-only. */
export const NOTEBOOK_READ_ONLY = "Эта тетрадь только для чтения. Изменить её нельзя.";
export const LESSON_REDO_CLOSED =
  "Это урок из класса, в котором вы больше не учитесь. Сделать его заново нельзя.";

/** An upload or «Сделать заново» of a learner in the notebook of a class. */
export const CLASS_NOTEBOOK_LESSONS =
  "Это тетрадь класса. Уроки в неё добавляет преподаватель, изменить их нельзя.";

// The Tutor's cabinet.

export const TUTOR_ONLY = "Кабинет открыт только преподавателю.";
export const CLASS_NOT_FOUND = "Класс не найден";
export const LEARNER_NOT_FOUND = "Ученик не найден";
export const LESSON_NOT_FOUND = "Урок не найден";
export const LESSON_NOT_READY = "Урок ещё готовится. Подождите и попробуйте снова.";
export const LESSON_ALREADY_GIVEN = "Урок уже выдан.";
export const NO_LEARNER_TICKED = "Отметьте хотя бы одного ученика.";
export const NAME_MISSING = "Впишите название.";

// Reasons of the entry of a learner by the Tutor's link.

/** The link is used, older than 7 days or replaced. */
export const LINK_DEAD = "Ссылка больше не работает";
export const LOGIN_TAKEN = "Этот логин занят. Придумайте другой.";
/** The Tutor opened the link of their own learner. */
export const LINK_OWN_CLASS = "Это ваш класс. Такую ссылку открывает ученик.";
/** The learner of the link has an account, and another one is signed in. */
export const LINK_OTHER_ACCOUNT = "Это ссылка другого ученика. Выйдите и войдите в свой аккаунт.";
/** The learner of the link has an account already. */
export const LINK_HAS_ACCOUNT = "Аккаунт по этой ссылке уже есть. Обновите страницу и войдите.";
/** The account has an e-mail or a notebook outside the classes of the Tutor. */
export const LINK_SIGNS_NOBODY_IN = "Эта ссылка не меняет пароль. Войдите в свой аккаунт.";

/** The e-mail of an account does not change once it has one. */
export const EMAIL_STAYS = "Почту аккаунта изменить нельзя.";
