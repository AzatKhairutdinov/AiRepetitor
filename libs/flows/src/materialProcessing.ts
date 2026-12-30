import { assign, enqueueActions, setup } from "xstate";
import type { DigestWordGroup, LessonWordAnswer } from "../../contract/src/server/api.schemas.ts";
import { type StateMeta, WAITS_FOR_LEARNER } from "./meta.ts";
import { type PersistedFlow, snapshotAt } from "./runtime.ts";

/** Bump when states or context change shape; stored next to each snapshot in D1. */
export const MATERIAL_PROCESSING_VERSION = 19;

export interface MaterialProcessingInput {
  sourceIds: string[];
  /** The Learner pressed «Всё равно разобрать» before: a redo keeps the choice. */
  forced?: boolean;
  /** «Сделать заново» of a finished lesson; absent for its first Processing. */
  redo?: RedoInput;
  /** Set for a lesson of a class, in the class notebook of the Tutor. */
  classLesson?: ClassLesson;
}

/**
 * A lesson of a class: the Tutor did not give it to the learners yet, or did. «Учебник» of the
 * class takes it only when it is given.
 */
export type ClassLesson = "waiting" | "given";

/** What a redo knows of the old lesson, so that a weaker result never replaces it. */
export interface RedoInput {
  /** Sources whose text was read before. */
  readBefore: string[];
  /** The old «Конспект» is a full one: neither «Нет конспекта» nor «Только пересказ». */
  fullBefore: boolean;
}

/** A word of a lesson for «Словарь», as the word step gives it: code let it through (ADR 0033). */
export interface LessonWord {
  /** The title of a fixed Topic; none for «Разобрать». */
  topic?: string;
  word: string;
  translation: string;
  article?: string;
  preposition?: string;
  example?: string;
  /** Absent: the model gave none, so a job asks for it later. */
  partOfSpeech?: LessonWordAnswer["partOfSpeech"];
  /** The «я» form of a verb. An empty text: there is none to show. Absent: not checked yet. */
  form?: string;
  /** The short note and the heading of the word in «Слова» of «Конспект». */
  note?: string;
  group?: DigestWordGroup;
}

/** Why a Material ended in «ошибка». */
export type MaterialFailure =
  | "noSourceRead"
  | "tutorUnavailable"
  | "processingBroke"
  /** A redo gave less than the lesson has: the old content stays. */
  | "weakerResult";

/** Automatic retries after PROCESSING_BROKE before the Learner gets «Повторить». */
export const MAX_AUTO_RETRIES = 1;

/** Pause before an automatic retry, in minutes. */
export const AUTO_RETRY_MINUTES = 10;

export interface MaterialProcessingContext {
  /** Sources whose extraction result the flow still waits for. */
  awaiting: string[];
  extracted: string[];
  failed: string[];
  failure: MaterialFailure | null;
  /** The state a model failure or PROCESSING_BROKE happened in; a retry goes back there. */
  failedAt: RetryPoint | null;
  /** «done» once the Textbook edit went in. A failed edit never fails the Material. */
  textbook: "done" | null;
  /** The lesson words as the writer of «Конспект» answered them; null when there are none yet. */
  answeredWords: LessonWordAnswer[] | null;
  /** The known words that the writer named; none after a restart. */
  namedWords: string[];
  /** The words of the lesson for «Словарь»; null until the word step gives them. */
  words: LessonWord[] | null;
  /** The word step failed: the words of the «Конспект» go in without it, and it waits. */
  wordsFailed: boolean;
  /** Automatic retries since the last step that went through or the last «Повторить». */
  autoRetries: number;
  /** The Learner pressed «Всё равно разобрать»: all files are analysed, with no check. */
  forced: boolean;
  /** Set while the flow makes a finished lesson again. */
  redo: RedoInput | null;
  /** Null for a lesson of no class. */
  classLesson: ClassLesson | null;
  /** The Digest only retells the files. */
  retelling: boolean;
}

/** States a retry can return to. Only a redo fails in «words» or «textbook». */
export type RetryPoint = "extracting" | "relevance" | "digest" | "words" | "textbook";

/** A file the check found to have nothing about the language, with the reason for the Chat. */
export interface SkippedFile {
  sourceId: string;
  fileName: string;
  reason: string;
}

export type MaterialProcessingEvent =
  | { type: "SOURCE_DONE"; sourceId: string; ok: boolean }
  /** The check of the read files ended: how many fit the language, and which are skipped. */
  | { type: "JUDGED"; fit: number; skippedFiles: SkippedFile[] }
  /** «Всё равно разобрать», when no file fits the language. */
  | { type: "ANALYZE_ANYWAY" }
  /**
   * The Digest is saved; `retelling`: it only retells the files, with nothing to learn. `words` are
   * the lesson words of the same answer, `named` the known words it names.
   */
  | { type: "DIGEST_DONE"; retelling?: boolean; words?: LessonWordAnswer[]; named?: string[] }
  /** The writer and code found nothing about the language: no Digest was saved. */
  | { type: "NO_LANGUAGE" }
  /** The word step gave the words of the lesson. */
  | { type: "WORDS_DONE"; words: LessonWord[] }
  /** The words of a word step run again are in the Dictionary. */
  | { type: "WORDS_SAVED" }
  /** The learners have the lesson of the class, with its homework. */
  | { type: "LESSON_COPIED" }
  /** The «Правка Учебника» flow ended: applied, or not (not accepted, or the model failed). */
  | { type: "TEXTBOOK_DONE"; applied: boolean }
  | { type: "MODEL_FAILED" }
  /** A step kept failing or a wait timed out outside the machine (the Workflow caught it). */
  | { type: "PROCESSING_BROKE" }
  /** The pause before the automatic retry is over. */
  | { type: "AUTO_RETRY" }
  /**
   * «Повторить». With `sourceIds`: re-extract these failed Sources, or (none) go on from the
   * failed step. Without: the Learner's «Повторить» on the Material, see `sourcesToReextract`.
   */
  | { type: "RETRY"; sourceIds?: string[] };

/** A redo must not go on without a file that was read before. */
function lostSource(context: MaterialProcessingContext): boolean {
  return context.redo?.readBefore.some((id) => context.failed.includes(id)) ?? false;
}

/**
 * Failed Sources a RETRY extracts again. Once the Source texts that were read are being checked
 * or written into the Digest, a new one is not added, so none is. «Повторить» on the Material
 * re-extracts only when none was read.
 */
function sourcesToReextract(
  context: MaterialProcessingContext,
  sourceIds: string[] | undefined,
): string[] {
  if (context.failedAt !== null && context.failedAt !== "extracting") return [];
  if (sourceIds) return sourceIds.filter((id) => context.failed.includes(id));
  const readAgain =
    context.failure === "noSourceRead" ||
    (context.failure === "weakerResult" && context.failedAt === null);
  return readAgain ? context.failed : [];
}

/** «Обработка материала». Decides only; the Workflow runs each named action as a durable step. */
export const materialProcessing = setup({
  types: {} as {
    input: MaterialProcessingInput;
    context: MaterialProcessingContext;
    events: MaterialProcessingEvent;
  },
  actions: {
    /** Workflow: one extraction job per Source. */
    enqueueExtraction: () => {},
    /** Workflow: the model checks whether each read file is about the language. */
    judgeFiles: () => {},
    /** Workflow: the «Конспект» flow of this Material. */
    writeDigest: () => {},
    /** Workflow: the Digest is shown and the Material takes its place in the Textbook queue. */
    showDigest: () => {},
    /**
     * Workflow: code takes the lesson words of the writer's answer; without them the Tutor asks for
     * them.
     */
    collectWords: () => {},
    /**
     * Workflow: once the Profile's Textbook queue gives this Material its turn, the «Правка
     * Учебника» flow; the words of the lesson go into the Dictionary with its edit.
     */
    editTextbook: () => {},
    /** Workflow: in its turn of the queue, the words go into the Dictionary with no edit. */
    saveWords: () => {},
    /** Workflow: copy a given class lesson to each learner it is due to. */
    copyToLearners: () => {},
    /** Workflow: make the homework of a corrected class lesson again. */
    remakeHomework: () => {},
    /** Workflow: sleep AUTO_RETRY_MINUTES, then AUTO_RETRY. */
    pauseBeforeRetry: () => {},
    textbookDone: assign({ textbook: "done" as const }),
    keepAnsweredWords: assign(({ event }) =>
      event.type === "DIGEST_DONE"
        ? { answeredWords: event.words ?? null, namedWords: event.named ?? [] }
        : {},
    ),
    keepRetelling: assign(({ event }) =>
      event.type === "DIGEST_DONE" ? { retelling: event.retelling === true } : {},
    ),
    keepWords: assign(({ event }) => (event.type === "WORDS_DONE" ? { words: event.words } : {})),
    giveUpWords: assign({ words: null, wordsFailed: true }),
    wordsSaved: assign({ wordsFailed: false }),
    force: assign({ forced: true }),
    recordSource: assign(({ context, event }) => {
      if (event.type !== "SOURCE_DONE" || !context.awaiting.includes(event.sourceId)) return {};
      return {
        autoRetries: event.ok ? 0 : context.autoRetries,
        awaiting: context.awaiting.filter((id) => id !== event.sourceId),
        extracted: event.ok ? [...context.extracted, event.sourceId] : context.extracted,
        failed: event.ok ? context.failed : [...context.failed, event.sourceId],
      };
    }),
    noSourceRead: assign({ failure: "noSourceRead" as const, failedAt: null }),
    processingBroke: assign((_, params: { at: RetryPoint }) => ({
      failure: "processingBroke" as const,
      failedAt: params.at,
    })),
    resetAutoRetries: assign({ autoRetries: 0 }),
    countAutoRetry: assign(({ context }) => ({ autoRetries: context.autoRetries + 1 })),
    tutorUnavailable: assign((_, params: { at: RetryPoint }) => ({
      failure: "tutorUnavailable" as const,
      failedAt: params.at,
    })),
    weakerResult: assign((_, params: { at: RetryPoint | null }) => ({
      failure: "weakerResult" as const,
      failedAt: params.at,
    })),
    retrySources: assign(({ context, event }) => {
      if (event.type !== "RETRY") return {};
      const reextract = sourcesToReextract(context, event.sourceIds);
      return {
        autoRetries: 0,
        awaiting: reextract,
        failed: context.failed.filter((id) => !reextract.includes(id)),
        failure: null,
        failedAt: null,
      };
    }),
    clearFailure: assign({ failure: null, failedAt: null }),
  },
  guards: {
    noneExtracted: ({ context }) => context.awaiting.length === 0 && context.extracted.length === 0,
    allFinished: ({ context }) => context.awaiting.length === 0,
    retriesSources: ({ context, event }) =>
      event.type === "RETRY" && sourcesToReextract(context, event.sourceIds).length > 0,
    failedAt: ({ context }, params: { at: RetryPoint }) => context.failedAt === params.at,
    autoRetryLeft: ({ context }) => context.autoRetries < MAX_AUTO_RETRIES,
    applied: ({ event }) => event.type === "TEXTBOOK_DONE" && event.applied,
    appliedWithoutWords: ({ context, event }) =>
      event.type === "TEXTBOOK_DONE" && event.applied && context.wordsFailed,
    noneFits: ({ event }) => event.type === "JUDGED" && event.fit === 0,
    retelling: ({ event }) => event.type === "DIGEST_DONE" && event.retelling === true,
    wordsFailed: ({ context }) => context.wordsFailed,
    /** Words of a word step run again, not in the Dictionary yet. */
    wordsToSave: ({ context }) => context.wordsFailed && context.words !== null,
    redo: ({ context }) => context.redo !== null,
    waitingLesson: ({ context }) => context.classLesson === "waiting",
    givenLesson: ({ context }) => context.classLesson === "given",
    givenRetelling: ({ context, event }) =>
      context.classLesson === "given" && event.type === "DIGEST_DONE" && event.retelling === true,
    appliedGiven: ({ context, event }) =>
      context.classLesson === "given" && event.type === "TEXTBOOK_DONE" && event.applied,
    lostSource: ({ context }) => context.awaiting.length === 0 && lostSource(context),
    forcedAndFinished: ({ context }) => context.forced && context.awaiting.length === 0,
    redoNoneFits: ({ context, event }) =>
      context.redo !== null && event.type === "JUDGED" && event.fit === 0,
    redoLostDigest: ({ context, event }) =>
      context.redo?.fullBefore === true && event.type === "DIGEST_DONE" && event.retelling === true,
  },
}).createMachine({
  id: "materialProcessing",
  initial: "extracting",
  context: ({ input }) => ({
    awaiting: [...input.sourceIds],
    extracted: [],
    failed: [],
    failure: null,
    failedAt: null,
    textbook: null,
    answeredWords: null,
    namedWords: [],
    words: null,
    wordsFailed: false,
    autoRetries: 0,
    forced: input.forced ?? false,
    redo: input.redo ?? null,
    classLesson: input.classLesson ?? null,
    retelling: false,
  }),
  states: {
    extracting: {
      meta: { owner: "worker", title: "Извлечение текста из Исходников" } satisfies StateMeta,
      entry: "enqueueExtraction",
      on: {
        SOURCE_DONE: { actions: "recordSource" },
        PROCESSING_BROKE: [
          {
            guard: "autoRetryLeft",
            target: "retrying",
            actions: [{ type: "processingBroke", params: { at: "extracting" } }, "countAutoRetry"],
            description: "первый сбой подряд",
          },
          {
            target: "failed",
            actions: { type: "processingBroke", params: { at: "extracting" } },
            description: "сбой снова",
          },
        ],
      },
      always: [
        {
          guard: "lostSource",
          target: "failed",
          actions: { type: "weakerResult", params: { at: null } },
          description: "заново: прочитанный раньше файл не прочитан",
        },
        {
          guard: "noneExtracted",
          target: "failed",
          actions: "noSourceRead",
          description: "ни один Исходник не прочитан",
        },
        {
          guard: "forcedAndFinished",
          target: "digest",
          description: "заново: «Всё равно разобрать», без проверки файлов",
        },
        {
          guard: "allFinished",
          target: "relevance",
          description: "все Исходники обработаны",
        },
      ],
    },
    relevance: {
      meta: { owner: "tutor", title: "Проверка файлов" } satisfies StateMeta,
      entry: "judgeFiles",
      on: {
        JUDGED: [
          {
            guard: "redoNoneFits",
            target: "failed",
            actions: { type: "weakerResult", params: { at: "relevance" } },
            description: "заново: ни один файл не подходит",
          },
          { guard: "noneFits", target: "noLanguage", description: "ни один файл не подходит" },
          { target: "digest", actions: "resetAutoRetries", description: "есть подходящие файлы" },
        ],
        MODEL_FAILED: {
          target: "failed",
          actions: { type: "tutorUnavailable", params: { at: "relevance" } },
          description: "модель не ответила",
        },
        PROCESSING_BROKE: [
          {
            guard: "autoRetryLeft",
            target: "retrying",
            actions: [{ type: "processingBroke", params: { at: "relevance" } }, "countAutoRetry"],
            description: "первый сбой подряд",
          },
          {
            target: "failed",
            actions: { type: "processingBroke", params: { at: "relevance" } },
            description: "сбой снова",
          },
        ],
      },
    },
    noLanguage: {
      // Not final and not a failure: nothing is written, the Material waits for the Learner.
      tags: [WAITS_FOR_LEARNER],
      meta: {
        owner: "system",
        title: "Конспекта нет, кнопка «Всё равно разобрать»",
      } satisfies StateMeta,
      on: {
        ANALYZE_ANYWAY: {
          target: "digest",
          actions: ["force", "resetAutoRetries"],
          description: "разбираем все файлы",
        },
      },
    },
    digest: {
      meta: { owner: "system", title: "Конспект Материала" } satisfies StateMeta,
      entry: "writeDigest",
      on: {
        DIGEST_DONE: [
          {
            guard: "redoLostDigest",
            target: "failed",
            actions: { type: "weakerResult", params: { at: "digest" } },
            description: "заново: вместо Конспекта только пересказ",
          },
          {
            guard: "givenRetelling",
            target: "copying",
            actions: ["keepRetelling", "resetAutoRetries"],
            description: "выданный урок класса: пересказ, ученикам без Учебника",
          },
          // A retelling has nothing for the Textbook and the Dictionary.
          {
            guard: "retelling",
            target: "done",
            actions: "keepRetelling",
            description: "пересказ, Учебник не меняется",
          },
          {
            guard: "waitingLesson",
            target: "done",
            description: "урок класса: Учебник после «Выдать классу»",
          },
          { target: "words", actions: ["keepAnsweredWords", "resetAutoRetries"] },
        ],
        NO_LANGUAGE: [
          {
            guard: "redo",
            target: "failed",
            actions: { type: "weakerResult", params: { at: "digest" } },
            description: "заново: по языку ничего нет",
          },
          {
            target: "noLanguage",
            actions: "resetAutoRetries",
            description: "по языку ничего нет",
          },
        ],
        MODEL_FAILED: {
          target: "failed",
          actions: { type: "tutorUnavailable", params: { at: "digest" } },
        },
        PROCESSING_BROKE: [
          {
            guard: "autoRetryLeft",
            target: "retrying",
            actions: [{ type: "processingBroke", params: { at: "digest" } }, "countAutoRetry"],
            description: "первый сбой подряд",
          },
          {
            target: "failed",
            actions: { type: "processingBroke", params: { at: "digest" } },
            description: "сбой снова",
          },
        ],
      },
    },
    words: {
      meta: { owner: "tutor", title: "Слова урока для Словаря" } satisfies StateMeta,
      // The Digest is shown from here on: neither the words nor the edit ever fail the Material.
      // A redo shows nothing new yet: the old content stays until all of it worked.
      entry: enqueueActions(({ context, enqueue }) => {
        if (!context.redo) enqueue("showDigest");
        enqueue("collectWords");
      }),
      on: {
        WORDS_DONE: { target: "textbook", actions: ["keepWords", "resetAutoRetries"] },
        MODEL_FAILED: [
          {
            guard: "redo",
            target: "failed",
            actions: { type: "weakerResult", params: { at: "words" } },
            description: "заново: слова не взяты",
          },
          {
            target: "textbook",
            actions: ["giveUpWords", "resetAutoRetries"],
            description: "слова не взяты, в Словарь пойдут слова из Конспекта",
          },
        ],
        PROCESSING_BROKE: [
          {
            guard: "autoRetryLeft",
            target: "wordsRetrying",
            actions: "countAutoRetry",
            description: "первый сбой подряд",
          },
          {
            guard: "redo",
            target: "failed",
            actions: { type: "weakerResult", params: { at: "words" } },
            description: "заново: сбой снова",
          },
          {
            target: "textbook",
            actions: ["giveUpWords", "resetAutoRetries"],
            description: "сбой снова",
          },
        ],
      },
    },
    wordsRetrying: {
      meta: {
        owner: "system",
        title: `Слова урока не взяты, повторю через ${AUTO_RETRY_MINUTES} минут`,
      } satisfies StateMeta,
      entry: "pauseBeforeRetry",
      on: {
        AUTO_RETRY: [
          { guard: "wordsToSave", target: "wordsSaving", description: "слова собраны" },
          { guard: "wordsFailed", target: "wordsAgain", description: "повтор после «Повторить»" },
          { target: "words" },
        ],
      },
    },
    textbook: {
      meta: { owner: "system", title: "Правка Учебника, по очереди Профиля" } satisfies StateMeta,
      entry: "editTextbook",
      // The Digest is shown already: an edit that did not go in never fails the Material.
      on: {
        TEXTBOOK_DONE: [
          {
            guard: "appliedGiven",
            target: "copying",
            actions: ["textbookDone", "resetAutoRetries"],
            description: "выданный урок класса: правка внесена",
          },
          {
            guard: "appliedWithoutWords",
            target: "wordsFailed",
            actions: "textbookDone",
            description: "правка внесена, взяты не все слова",
          },
          {
            guard: "applied",
            target: "done",
            actions: "textbookDone",
            description: "правка внесена",
          },
          {
            guard: "autoRetryLeft",
            target: "textbookRetrying",
            actions: "countAutoRetry",
            description: "не внесена, первый раз подряд",
          },
          {
            guard: "redo",
            target: "failed",
            actions: { type: "processingBroke", params: { at: "textbook" } },
            description: "заново: не внесена снова",
          },
          { target: "textbookFailed", description: "не внесена снова" },
        ],
        PROCESSING_BROKE: [
          {
            guard: "autoRetryLeft",
            target: "textbookRetrying",
            actions: "countAutoRetry",
            description: "первый сбой подряд",
          },
          {
            guard: "redo",
            target: "failed",
            actions: { type: "processingBroke", params: { at: "textbook" } },
            description: "заново: сбой снова",
          },
          { target: "textbookFailed", description: "сбой снова" },
        ],
      },
    },
    textbookRetrying: {
      meta: {
        owner: "system",
        title: `Учебник не дополнен, повторю через ${AUTO_RETRY_MINUTES} минут`,
      } satisfies StateMeta,
      entry: "pauseBeforeRetry",
      on: { AUTO_RETRY: "textbook" },
    },
    textbookFailed: {
      // Not final: waits for «Повторить»; the Material stays readable with its Digest.
      tags: [WAITS_FOR_LEARNER],
      meta: {
        owner: "system",
        title: "Учебник не дополнен, кнопка «Повторить»",
      } satisfies StateMeta,
      on: {
        RETRY: { target: "textbook", actions: "resetAutoRetries", description: "правка заново" },
      },
    },
    wordsFailed: {
      // Not final: the Textbook is done, and «Повторить» runs the word step alone.
      tags: [WAITS_FOR_LEARNER],
      meta: {
        owner: "system",
        title: "Взяты не все слова урока, кнопка «Повторить»",
      } satisfies StateMeta,
      on: {
        RETRY: { target: "wordsAgain", actions: "resetAutoRetries", description: "слова заново" },
      },
    },
    wordsAgain: {
      meta: { owner: "tutor", title: "Слова урока ещё раз" } satisfies StateMeta,
      entry: "collectWords",
      on: {
        WORDS_DONE: { target: "wordsSaving", actions: ["keepWords", "resetAutoRetries"] },
        MODEL_FAILED: "wordsFailed",
        PROCESSING_BROKE: [
          {
            guard: "autoRetryLeft",
            target: "wordsRetrying",
            actions: "countAutoRetry",
            description: "первый сбой подряд",
          },
          { target: "wordsFailed", description: "сбой снова" },
        ],
      },
    },
    wordsSaving: {
      meta: {
        owner: "code",
        title: "Слова урока в Словарь, по очереди Профиля",
      } satisfies StateMeta,
      entry: "saveWords",
      on: {
        WORDS_SAVED: [
          {
            guard: "givenLesson",
            target: "copying",
            actions: ["wordsSaved", "resetAutoRetries"],
            description: "выданный урок класса: слова ученикам",
          },
          { target: "done", actions: "wordsSaved" },
        ],
        PROCESSING_BROKE: [
          {
            guard: "autoRetryLeft",
            target: "wordsRetrying",
            actions: "countAutoRetry",
            description: "первый сбой подряд",
          },
          { target: "wordsFailed", description: "сбой снова" },
        ],
      },
    },
    copying: {
      meta: { owner: "code", title: "Урок ученикам класса" } satisfies StateMeta,
      entry: ["copyToLearners", "remakeHomework"],
      on: {
        LESSON_COPIED: [
          { guard: "wordsFailed", target: "wordsFailed", description: "взяты не все слова" },
          { target: "done" },
        ],
        PROCESSING_BROKE: [
          {
            guard: "autoRetryLeft",
            target: "copyingRetrying",
            actions: "countAutoRetry",
            description: "первый сбой подряд",
          },
          { target: "copyingFailed", description: "сбой снова" },
        ],
      },
    },
    copyingRetrying: {
      meta: {
        owner: "system",
        title: `Урок не у всех учеников, повторю через ${AUTO_RETRY_MINUTES} минут`,
      } satisfies StateMeta,
      entry: "pauseBeforeRetry",
      on: { AUTO_RETRY: "copying" },
    },
    copyingFailed: {
      // Not final: the lesson stays readable for the Tutor, and «Повторить» copies it again.
      tags: [WAITS_FOR_LEARNER],
      meta: {
        owner: "system",
        title: "Урок не у всех учеников, кнопка «Повторить»",
      } satisfies StateMeta,
      on: {
        RETRY: { target: "copying", actions: "resetAutoRetries", description: "копии заново" },
      },
    },
    done: {
      type: "final",
      meta: { owner: "system", title: "Конспект готов" } satisfies StateMeta,
    },
    retrying: {
      meta: {
        owner: "system",
        title: `Сбой, повторю через ${AUTO_RETRY_MINUTES} минут`,
      } satisfies StateMeta,
      entry: "pauseBeforeRetry",
      on: {
        AUTO_RETRY: [
          {
            guard: { type: "failedAt", params: { at: "relevance" } },
            target: "relevance",
            actions: "clearFailure",
            description: "с проверки файлов",
          },
          {
            guard: { type: "failedAt", params: { at: "digest" } },
            target: "digest",
            actions: "clearFailure",
            description: "с Конспекта",
          },
          { target: "extracting", actions: "clearFailure", description: "с извлечения" },
        ],
      },
    },
    failed: {
      // Not final: the Processing stops here and waits for «Повторить» from the Learner.
      tags: [WAITS_FOR_LEARNER],
      meta: { owner: "system", title: "Ошибка, кнопка «Повторить»" } satisfies StateMeta,
      on: {
        RETRY: [
          {
            guard: "retriesSources",
            target: "extracting",
            actions: "retrySources",
            description: "повторить упавшие Исходники",
          },
          {
            guard: { type: "failedAt", params: { at: "relevance" } },
            target: "relevance",
            actions: ["clearFailure", "resetAutoRetries"],
            description: "с проверки файлов",
          },
          {
            guard: { type: "failedAt", params: { at: "digest" } },
            target: "digest",
            actions: ["clearFailure", "resetAutoRetries"],
            description: "с Конспекта",
          },
          {
            guard: { type: "failedAt", params: { at: "extracting" } },
            target: "extracting",
            actions: ["clearFailure", "resetAutoRetries"],
            description: "с извлечения",
          },
          {
            guard: { type: "failedAt", params: { at: "words" } },
            target: "words",
            actions: ["clearFailure", "resetAutoRetries"],
            description: "заново: со слов урока",
          },
          {
            guard: { type: "failedAt", params: { at: "textbook" } },
            target: "textbook",
            actions: ["clearFailure", "resetAutoRetries"],
            description: "заново: с правки Учебника",
          },
        ],
      },
    },
  },
});

/** What D1 and storage say of a Material whose saved flow is of an older machine. */
export interface ProcessingFacts {
  /** Every Source of the Material, in order. */
  sourceIds: string[];
  /** Sources whose text is stored. */
  read: string[];
  /** Sources in error. A Source in neither list still waits to be read. */
  failed: string[];
  /** The Digest is shown to the Learner. */
  digestShown: boolean;
  /** The Learner pressed «Всё равно разобрать». */
  forced: boolean;
  /** The Material is being made again. */
  redo?: RedoInput;
  /** Set for a lesson of a class. */
  classLesson?: ClassLesson;
  /** The Digest of a class lesson only retells the files. */
  retelling?: boolean;
}

/**
 * The snapshot of this machine that matches the facts, for a Material whose saved flow has a
 * version we do not read (ADR 0004). It never looks at the old states. The Digest shown goes on
 * in the words of the lesson; Sources still to read go on in the reading; some read go on in the check of
 * the files, which judges only those not judged yet and leads to «noLanguage» again when none
 * fits; after «Всё равно разобрать» they go on in the Digest with no check; none read is «Ошибка».
 * A class lesson that is not given ends with its Digest; a given retelling goes on in its copies.
 */
export function rebuildProcessing(
  facts: ProcessingFacts,
): PersistedFlow<MaterialProcessingContext> {
  const inOrder = (ids: string[]) => facts.sourceIds.filter((id) => ids.includes(id));
  const extracted = inOrder(facts.read);
  const failed = inOrder(facts.failed).filter((id) => !extracted.includes(id));
  const awaiting = facts.sourceIds.filter((id) => !extracted.includes(id) && !failed.includes(id));
  const context = (over: Partial<MaterialProcessingContext>): MaterialProcessingContext => ({
    awaiting: [],
    extracted,
    failed,
    failure: null,
    failedAt: null,
    textbook: null,
    answeredWords: null,
    namedWords: [],
    words: null,
    wordsFailed: false,
    autoRetries: 0,
    forced: facts.forced,
    redo: facts.redo ?? null,
    classLesson: facts.classLesson ?? null,
    retelling: facts.retelling ?? false,
    ...over,
  });
  const at = (value: string, c: MaterialProcessingContext) =>
    snapshotAt(materialProcessing, value, c) as PersistedFlow<MaterialProcessingContext>;

  // Once the Digest is shown, a Source that never finished counts as not read.
  if (facts.digestShown) {
    const shown = context({ failed: [...failed, ...awaiting] });
    if (facts.classLesson === "waiting") return at("done", shown);
    return at(facts.classLesson === "given" && facts.retelling ? "copying" : "words", shown);
  }
  if (awaiting.length > 0) return at("extracting", context({ awaiting }));
  if (lostSource(context({}))) return at("failed", context({ failure: "weakerResult" }));
  if (extracted.length > 0) return at(facts.forced ? "digest" : "relevance", context({}));
  return at("failed", context({ failed: facts.sourceIds, failure: "noSourceRead" }));
}

/** The Workflow event the flow waits for next, or null when it waits for nothing. */
export function awaitedEvent(context: MaterialProcessingContext): string | null {
  const next = context.awaiting[0];
  return next === undefined ? null : sourceDoneEventType(next);
}

/**
 * Workflow event type that wakes a Processing that waits for the Learner: in «Ошибка» after
 * «Повторить», with no Digest after «Всё равно разобрать».
 */
export const RETRY_EVENT_TYPE = "retry";

/** Workflow event type: the Profile's Textbook queue gave this Material its turn. */
export const TEXTBOOK_TURN_EVENT_TYPE = "textbook-turn";

/** Workflow event type carrying one Source's extraction result. */
export const sourceDoneEventType = (sourceId: string) => `source-${sourceId}`;
