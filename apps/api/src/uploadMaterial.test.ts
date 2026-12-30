// Seam 1: the HTTP API of «Загрузить материал» end to end. The test plays the Learner and the
// worker at once; models are a fake OpenAI-compatible provider; Workflows run the real
// Processing loop (runProcessing) on an in-memory step executor. The test runs inside workerd
// (apps/api/vitest.config.ts): D1 and R2 are the native bindings, with no bridge to Node.
import { env as workerEnv } from "cloudflare:workers";
import { AsyncLocalStorage } from "node:async_hooks";
import { setImmediate } from "node:timers";
import { MATERIAL_PROCESSING_VERSION } from "@airepetitor/flows";
import {
  type EnglishEntry,
  type RowsEntry,
  SIMPLE_ROWS,
  type SourceEntry,
  VERB_CREDITS,
  VERB_ROWS,
  VERB_ROW_NAMES,
  type VerbCells,
  verbBuiltKey,
  verbGroup,
  verbGroupKey,
  verbLicenceKey,
} from "@airepetitor/formats/verbs";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  CreatedMaterial,
  Dictionary,
  DictionaryWordForms,
  Digest,
  DigestBlock,
  Journal,
  LearnerJournal,
  Material,
  MaterialCostList,
  MaterialList,
  RuleView,
  Standards,
  TeamVerbList,
  WorkerJob,
} from "../../../libs/contract/src/server/api.schemas.ts";
import { cheapPasswordHash } from "./auth.testing.ts";
import { PLAYBOOK_EDITION } from "./playbook.generated.ts";
import type { Env, ProcessingParams } from "./shared/env.ts";
import { FakeS3 } from "./shared/fakeS3.testing.ts";
import app from "./index.ts";
import {
  CLASS_NOTEBOOK_LESSONS,
  CLASS_NOT_FOUND,
  LESSON_ALREADY_GIVEN,
  NO_LEARNER_TICKED,
  TUTOR_ONLY,
  VERB_FORMS_NOT_FOUND,
  WORDS_NOT_TAKEN,
} from "./shared/reasons.ts";
import {
  type ProcessingStep,
  finishTextbookEdit,
  lookForOneTimeJobs,
  lookForProcessingToResume,
  recoverProcessing,
  runProcessing,
  takeTextbookTurn,
} from "./scopes/orchestration/index.ts";
import { purgeDeletedUploads, purgeOriginals } from "./scopes/lifecycle/index.ts";
import { giveEarlierLessons } from "./scopes/tutor/index.ts";
import { markOldLessons, saveDigest } from "./scopes/digest/index.ts";
import {
  applyEditStep,
  cleanSavedWords,
  convertOldVocabulary,
  hasUncleanedWords,
  hasCardsWithoutExample,
  hasRulesWithoutTenses,
  hasVerbsWithoutTable,
  hasWordsWithoutPartOfSpeech,
  sortOldWords,
  writePartsOfSpeech,
  writeRuleTenses,
  writeVerbExamples,
  writeVerbForms,
  writeVerbTables,
} from "./scopes/textbook/index.ts";
import { embeddedPlaybook } from "./scopes/playbook/index.ts";
import { forgetHelpStatements, writeWordHelp } from "./scopes/workouts/index.ts";

const randomValue = () => `${crypto.randomUUID()}${crypto.randomUUID()}`;
const ORIGIN = "http://localhost";
const MODELS = "https://models.test/v1";
const WORKER_PROTOCOL = "4";
/** What every test file and Source text contains. */
const BODY = "Lección 1. Hablé.";
const BODY_BYTES = new TextEncoder().encode(BODY).byteLength;
/** A PUT to a signed storage link; the storage route wants the length. */
const putInit = (headers: Record<string, string>, body = BODY): RequestInit => ({
  method: "PUT",
  headers: { ...headers, "content-length": String(new TextEncoder().encode(body).byteLength) },
  body,
});

// --- Fake model provider -----------------------------------------------------------------------

type Role =
  | "relevance"
  | "digest"
  | "digestFix"
  | "normCheck"
  | "textbookEdit"
  | "textbookFix"
  | "chat"
  | "keyPhrases"
  | "moveWords"
  | "sortWords"
  | "verbForms"
  | "partsOfSpeech"
  | "verbMeaning"
  | "ruleTenses"
  | "verbExamples"
  | "reviewExamples"
  | "collectWords"
  | "describeWords"
  | "reviewDescriptions";

/** The first line of each Playbook instruction tells the roles apart. */
const ROLE_BY_HEADING: Record<string, Role> = {
  "# Репетитор: проверка файла": "relevance",
  "# Репетитор: Конспект": "digest",
  "# Репетитор: проверка Конспекта по норме языка": "normCheck",
  "# Репетитор: правка Учебника": "textbookEdit",
  "# Репетитор: Реплика в Чате": "chat",
  "# Репетитор: главные фразы": "keyPhrases",
  "# Репетитор: перенос слов в Словарь": "moveWords",
  "# Репетитор: темы слов Словаря": "sortWords",
  "# Репетитор: задания по правилам, предложения, описания и вопросы для слов": "describeWords",
  "# Методист: проверка заданий по правилам, предложений, описаний и вопросов для слов":
    "reviewDescriptions",
  "# Репетитор: формы глаголов": "verbForms",
  "# Репетитор: части речи слов": "partsOfSpeech",
  "# Репетитор: набор форм глагола по значению": "verbMeaning",
  "# Репетитор: времена правил Учебника": "ruleTenses",
  "# Репетитор: примеры спряжения": "verbExamples",
  "# Методист: проверка примеров спряжения": "reviewExamples",
  "# Репетитор: слова урока": "collectWords",
};

/**
 * A fix by Code Checks has the system message of the writing call: the first line of its last
 * instruction tells it apart.
 */
const FIX_BY_HEADING: Record<string, Role> = {
  "# Репетитор: исправление частей Конспекта": "digestFix",
  "# Репетитор: исправление операций правки Учебника": "textbookFix",
};

/**
 * The answer of the writer with a Digest that passes every Code Check; `about` overrides «О чём
 * материал», `examples` add to its own. `lessonWords` are the words for «Словарь», which «Слова»
 * shows; `knownWords` are those the writer names.
 */
const digest = (
  about = "Прошедшее время для законченных действий.",
  {
    examples = [],
    lessonWords = [],
    knownWords = [],
    noLanguage = false,
  }: {
    examples?: object[];
    lessonWords?: object[];
    knownWords?: string[];
    noLanguage?: boolean;
  } = {},
) =>
  JSON.stringify({
    about,
    map: [{ title: "Окончания", blockId: "b1" }],
    blocks: [
      {
        id: "b1",
        title: "Окончания",
        rules: ["У глаголов на -ar окончание -é."],
        view: {
          kind: "table",
          table: {
            columns: ["Лицо", "Форма"],
            rows: [
              [
                { segments: [{ text: "yo", changed: false }] },
                {
                  segments: [
                    { text: "habl", changed: false },
                    { text: "é", changed: true },
                  ],
                },
              ],
            ],
          },
        },
        examples: [
          { target: "Hablé con Ana.", translation: "Я поговорил с Аней.", marked: ["é"] },
          ...examples,
        ],
      },
    ],
    lessonWords,
    knownWords,
    noLanguage,
  });

/** A Textbook edit with nothing to add. */
const EMPTY_EDIT = JSON.stringify({
  createTopics: [],
  createEntries: [],
  updateEntries: [],
  upsertAngles: [],
  removeAngles: [],
  links: [],
});

/**
 * `DOWN` answers 400, which the model client does not retry; `REFUSED` answers 429, which it
 * retries.
 */
type Reply = string | "DOWN" | "REFUSED";

/** Phrases for the Digest above: two stand in it word for word, the others do not. */
const PHRASES = JSON.stringify({
  keyPhrases: ["законченных действий", "окончание -é", "Прошедшее врем", "Hablé con Ana"],
});

/** A word of an old word Topic as the Tutor sends it, with the id of its Entry. */
const oldWord = (fields: Record<string, string>) => ({
  article: null,
  preposition: null,
  example: null,
  ...fields,
});
const movedWords = (...words: object[]) => JSON.stringify({ words });
/** The answer of the writer about a lesson with these words. */
const lessonWords = (...words: object[]) => digest(undefined, { lessonWords: words });
/** The words of an old Topic with the Entries E1 and E2; the first example is one of its lesson. */
const MOVED = movedWords(
  oldWord({
    entry: "E1",
    word: "la mesa",
    article: "la",
    translation: "стол",
    example: "¡la mesa es mía!",
  }),
  oldWord({
    entry: "E1",
    word: "soñar",
    translation: "мечтать",
    preposition: "con",
    example: "Voy a soñar con Roma.",
  }),
  oldWord({ entry: "E2", word: "cocina", article: "la", translation: "кухня" }),
);

/** The answer about the words of old Topics: the Topic of each word, in the order of the question. */
const sortedInto = (...topics: (string | null)[]) =>
  JSON.stringify({ words: topics.map((topic, i) => ({ number: i + 1, topic })) });

/** A description of a word that gives none of the words of these tests away. */
const DESCRIPTION = { text: "Está en la cama.", translation: "Это лежит на кровати." };
/** The numbers of the blocks of a request for the help of words that begin with `## kind`. */
const numbered = (request: string, kind: string) =>
  [...request.matchAll(new RegExp(`^## ${kind} (\\d+)$`, "gm"))].map((m) => Number(m[1]));

type Verdict = "fits" | "doesNotFit" | "unsure";

/** The answer of the check of the files: the verdict on each file of the request, by its number. */
const verdicts = (request: string, of: (file: string) => Verdict) =>
  JSON.stringify({
    files: request
      .split(/^(?=## Файл \d+$)/m)
      .map((file, i) => ({ number: i + 1, verdict: of(file) })),
  });
/** The same verdict on every file. */
const verdict = (value: Verdict) => (request: string) => verdicts(request, () => value);

/** The answer about the forms of verbs: the form of each word, in the order of the question. */
const formsOf = (...forms: (string | null)[]) =>
  JSON.stringify({ words: forms.map((form, i) => ({ number: i + 1, form })) });

/** The answer about the parts of speech of words, in the order of the question. */
const partsOf = (...parts: (string | null)[]) =>
  JSON.stringify({ words: parts.map((partOfSpeech, i) => ({ number: i + 1, partOfSpeech })) });

/** The answer about the tenses of rules of «Учебник», in the order of the question. */
const tensesOf = (...rules: string[][]) =>
  JSON.stringify({ rules: rules.map((tenses, i) => ({ number: i + 1, tenses })) });

const DEFAULTS: Record<Role, (user: string) => Reply> = {
  relevance: verdict("fits"),
  digest: () => digest(),
  digestFix: () => digest(),
  normCheck: () => JSON.stringify({ map: [], blocks: [], words: [] }),
  textbookEdit: () => EMPTY_EDIT,
  textbookFix: () => EMPTY_EDIT,
  // Echo the event, so a test sees which Message it was.
  chat: (user) => `Реплика: ${/^Событие: (.+)\.$/m.exec(user)?.[1] ?? "?"}`,
  keyPhrases: () => PHRASES,
  moveWords: () => MOVED,
  sortWords: (user) => sortedInto(...[...user.matchAll(/^\d+\. /gm)].map(() => "Дом и быт")),
  verbForms: (user) => formsOf(...[...user.matchAll(/^\d+\. /gm)].map(() => null)),
  partsOfSpeech: (user) => partsOf(...[...user.matchAll(/^\d+\. /gm)].map(() => null)),
  verbMeaning: () => JSON.stringify({ entry: null }),
  ruleTenses: (user) => tensesOf(...[...user.matchAll(/^## Правило /gm)].map(() => [])),
  verbExamples: () => JSON.stringify({ examples: [] }),
  reviewExamples: (user) =>
    JSON.stringify({ checks: numbered(user, "Пример").map((number) => ({ number, ok: true })) }),
  collectWords: () => movedWords(),
  describeWords: (user) =>
    JSON.stringify({
      descriptions: numbered(user, "Слово").map((number) => ({ number, ...DESCRIPTION })),
      questions: numbered(user, "Предложение").map((number) => ({ number, question: "Что это?" })),
      links: [],
    }),
  reviewDescriptions: (user) =>
    JSON.stringify({
      checks: numbered(user, "(?:Описание|Вопрос)").map((number) => ({ number, ok: true })),
    }),
};

interface Sent {
  role: string;
  content: string;
}

/** The shape of an answer: its top-level fields, a list with the values its items may name. */
interface Format {
  schema: {
    properties: Record<string, { items?: { properties?: Record<string, { enum?: string[] }> } }>;
  };
}

/**
 * The answer of a narrow fix: of `reply`, only the fields of `format` and, of a list, the items that
 * the format names. A real model can answer nothing else in strict mode. Text that is no JSON stays.
 */
function narrowed(reply: string, { schema }: Format): string {
  let answer: Record<string, unknown>;
  try {
    answer = JSON.parse(reply) as Record<string, unknown>;
  } catch {
    return reply;
  }
  return JSON.stringify(
    Object.fromEntries(
      Object.entries(schema.properties).map(([key, { items }]) => {
        if (!items) return [key, answer[key]];
        const named = Object.entries(items.properties ?? {});
        const list = (answer[key] ?? []) as Record<string, string>[];
        const kept = list.filter((item) =>
          named.every(([field, { enum: values }]) => !values || values.includes(item[field]!)),
        );
        return [key, kept];
      }),
    ),
  );
}

const models = {
  /** Replies used before the defaults, per role, in order. */
  queued: {} as Partial<Record<Role, Reply[]>>,
  /** Answers by the request, per role, used instead of the defaults. */
  answers: {} as Partial<Record<Role, (user: string) => Reply | Promise<Reply>>>,
  /** Every role answers DOWN while set. */
  down: false,
  calls: [] as Role[],
  /**
   * Every request, as the provider saw it. A request of the Responses API also has its `input` as
   * `messages` and its effort as `reasoning_effort`, so a test reads both APIs alike.
   */
  requests: [] as {
    role: Role;
    model: string;
    system: string;
    user: string;
    body: { messages: Sent[]; input?: unknown[] };
  }[],
  reset() {
    this.queued = {};
    this.answers = {};
    this.down = false;
    this.calls = [];
    this.requests = [];
  },
};

/** The S3 server that the tests of the upload in parts reach; `withS3` sets the Env to it. */
const S3_ENDPOINT = "http://garage:3900";
const S3_PUBLIC_ENDPOINT = "https://repetitor.local/s3";
let fakeS3 = new FakeS3();

const realFetch = globalThis.fetch;
async function fakeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = input instanceof Request ? input.url : String(input);
  if (url.startsWith(S3_ENDPOINT)) return fakeS3.handle(new Request(input, init));
  if (!url.startsWith(MODELS)) return realFetch(input, init);
  const sent = JSON.parse(String(init?.body)) as {
    model: string;
    messages: Sent[];
    input: (Sent & { type?: string; text?: { format: Format } })[];
    reasoning?: { effort: string };
  };
  const responses = url.endsWith("/responses");
  // A change of the answer shape is an item of the input, not a message.
  const update = responses
    ? sent.input.findLast((item) => item.type === "configuration_update")
    : undefined;
  const body = responses
    ? {
        ...sent,
        messages: sent.input.filter((item) => item.type !== "configuration_update"),
        reasoning_effort: sent.reasoning?.effort,
      }
    : sent;
  const system = body.messages.find((m) => m.role === "system")?.content ?? "";
  const user = body.messages.find((m) => m.role === "user")?.content ?? "";
  const heading = (content: string) => content.split("\n")[0]!.trim();
  const fix = body.messages
    .filter((m) => m.role === "user")
    .map((m) => FIX_BY_HEADING[heading(m.content)])
    .find(Boolean);
  const role = fix ?? ROLE_BY_HEADING[heading(system)];
  if (!role) throw new Error(`Unknown model role: ${system.slice(0, 80)}`);
  models.calls.push(role);
  models.requests.push({
    role,
    model: body.model,
    system,
    user: body.messages
      .filter((m) => m.role !== "system")
      .map((m) => m.content)
      .join("\n"),
    body,
  });
  const reply = models.down
    ? "DOWN"
    : (models.queued[role]?.shift() ?? (await (models.answers[role] ?? DEFAULTS[role])(user)));
  if (reply === "DOWN") return new Response("unavailable", { status: 400 });
  if (reply === "REFUSED") return new Response("busy", { status: 429 });
  if (!responses)
    return Response.json({
      choices: [{ message: { content: reply } }],
      usage: { prompt_tokens: 1000, completion_tokens: 500 },
    });
  const text = update ? narrowed(reply, update.text!.format) : reply;
  return Response.json({
    status: "completed",
    output: [{ type: "message", content: [{ type: "output_text", text }] }],
    usage: { input_tokens: 1000, output_tokens: 500 },
  });
}

// --- Fake Workflows: the real Processing loop on an in-memory step executor --------------------

type InstanceState = "running" | "waiting" | "done" | "errored" | "terminated";

/**
 * Results that steps saved before a release, by the end of the step name. A replay reads each once
 * and does not run its step.
 */
const savedSteps = new Map<string, string>();

class FakeInstance {
  private current: InstanceState = "running";
  /** Names of the sleeps the flow took; they end at once here. */
  readonly slept: string[] = [];
  error: unknown = null;
  private buffered = new Map<string, unknown[]>();

  /** `onChange` runs at every change of the state, so a waiter looks again at once. */
  private readonly onChange: () => void;

  constructor(onChange: () => void) {
    this.onChange = onChange;
  }

  get state(): InstanceState {
    return this.current;
  }

  set state(next: InstanceState) {
    this.current = next;
    this.onChange();
  }

  /** Steps in flight: an instance that waits for one event may still run another step. */
  private stepsRunning = 0;

  get busy(): boolean {
    return this.current === "running" || this.stepsRunning > 0;
  }

  private waiter: {
    type: string;
    resolve: (e: { payload: unknown }) => void;
    reject: (e: unknown) => void;
  } | null = null;

  /** Durable steps run once here; a throwing step fails the test instead of being retried. */
  readonly step = {
    do: async (name: string, a: unknown, b?: unknown) => {
      const fn = (typeof a === "function" ? a : b) as () => Promise<unknown>;
      for (const [end, saved] of savedSteps)
        if (name.endsWith(end) && savedSteps.delete(end)) return saved;
      this.stepsRunning += 1;
      try {
        return await runningStep.run(name, fn);
      } finally {
        this.stepsRunning -= 1;
        this.onChange();
      }
    },
    sleep: async (name: string) => {
      this.slept.push(name);
    },
    waitForEvent: (_name: string, options: { type: string }) => {
      const queued = this.buffered.get(options.type);
      if (queued?.length) return Promise.resolve({ payload: queued.shift() });
      this.state = "waiting";
      return new Promise((resolve, reject) => {
        this.waiter = { type: options.type, resolve, reject };
      });
    },
  } as unknown as ProcessingStep;

  async sendEvent(event: { type: string; payload: unknown }) {
    if (this.waiter?.type === event.type) {
      const { resolve } = this.waiter;
      this.waiter = null;
      this.state = "running";
      resolve({ payload: event.payload });
      return;
    }
    // Workflows buffer events that nobody waits for yet.
    this.buffered.set(event.type, [...(this.buffered.get(event.type) ?? []), event.payload]);
  }

  async terminate() {
    this.state = "terminated";
    this.waiter?.reject(new Error("terminated"));
  }

  /** What the Workflows binding reports of a run. */
  async status() {
    return { status: this.current === "done" ? "complete" : this.current };
  }

  /** An app restart: the run is gone with no error, and its waits never end. */
  kill() {
    this.waiter = null;
    this.state = "terminated";
  }
}

class FakeWorkflows {
  readonly instances = new Map<string, FakeInstance>();

  async create({ id, params }: { id: string; params: ProcessingParams }) {
    const instance = new FakeInstance(() => this.changed());
    this.instances.set(id, instance);
    this.changed();
    runProcessing(env, params.materialId, instance.step, params.resume === true).then(
      () => {
        if (instance.state !== "terminated") instance.state = "done";
      },
      (error) => {
        if (instance.state === "terminated") return;
        instance.error = error;
        instance.state = "errored";
      },
    );
    return instance;
  }

  async get(id: string) {
    const instance = this.instances.get(id);
    if (!instance) throw new Error(`No Workflow instance ${id}`);
    return instance;
  }

  private readonly watchers = new Set<() => void>();

  private changed() {
    for (const watcher of this.watchers) watcher();
  }

  /** Resolves at the next change of the state of any instance. */
  private nextChange() {
    return new Promise<void>((resolve) => {
      const watcher = () => {
        this.watchers.delete(watcher);
        resolve();
      };
      this.watchers.add(watcher);
    });
  }

  /**
   * Waits until every instance waits for an event or has ended. An instance that does work is
   * "running" while it awaits storage, so the wait ends only when a state change leaves none
   * running; five turns of the event loop in a row, with none running, only cover the hand-over
   * between two instances. One guard of 20 seconds fails a Processing that never settles; the
   * guard stops when the wait ends.
   */
  async settle() {
    let guard: ReturnType<typeof setTimeout> | undefined;
    const stuck = new Promise<never>((_, reject) => {
      guard = setTimeout(() => reject(new Error("Processing did not settle")), 20_000);
    });
    try {
      await Promise.race([this.untilCalm(), stuck]);
    } finally {
      clearTimeout(guard);
    }
  }

  private async untilCalm() {
    for (let calm = 0; calm < 5;) {
      const all = [...this.instances.values()];
      const broken = all.find((i) => i.state === "errored");
      if (broken) throw broken.error;
      if (all.some((i) => i.busy)) {
        calm = 0;
        await this.nextChange();
      } else {
        calm += 1;
        await new Promise((resolve) => setImmediate(resolve));
      }
    }
  }
}

// --- D1 call counter ----------------------------------------------------------------------------

/** Name of the Workflow step that runs now; the store follows the step through its awaits. */
const runningStep = new AsyncLocalStorage<string>();
const OUTSIDE_STEPS = "(outside a step)";
const d1Calls = new Map<string, number>();
const COUNTED_METHODS = new Set<string | symbol>(["run", "all", "raw", "first"]);
/** The real statement behind each counted one, since `batch` of the real database wants it. */
const realStatements = new WeakMap<object, D1PreparedStatement>();

/** One round trip to D1: a `run`, `all`, `raw` or `first`, or a whole `batch`. */
function countCall() {
  const name = runningStep.getStore() ?? OUTSIDE_STEPS;
  d1Calls.set(name, (d1Calls.get(name) ?? 0) + 1);
}

function countedStatement(real: D1PreparedStatement): D1PreparedStatement {
  const counted = new Proxy(real, {
    get(target, prop) {
      if (prop === "bind") {
        return (...values: unknown[]) => countedStatement(target.bind(...values));
      }
      const member = Reflect.get(target, prop) as unknown;
      if (!COUNTED_METHODS.has(prop) || typeof member !== "function") return member;
      return (...args: unknown[]) => {
        countCall();
        return member.apply(target, args) as unknown;
      };
    },
  });
  realStatements.set(counted, real);
  return counted;
}

/** The database as the code under test sees it: every round trip is counted by the running step. */
function countingDb(real: D1Database): D1Database {
  return {
    prepare: (sql: string) => countedStatement(real.prepare(sql)),
    batch: (statements: D1PreparedStatement[]) => {
      countCall();
      return real.batch(statements.map((s) => realStatements.get(s) ?? s));
    },
    exec: (query: string) => {
      countCall();
      return real.exec(query);
    },
  } as unknown as D1Database;
}

/** The table of D1 round trips per step name, the most calls first. */
function printD1Calls() {
  const rows = [...d1Calls].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const total = rows.reduce((sum, [, calls]) => sum + calls, 0);
  console.table([
    ...rows.map(([step, calls]) => ({ step, calls })),
    { step: "TOTAL", calls: total },
  ]);
}

// --- Environment --------------------------------------------------------------------------------

/** The bindings of workerd, as `wrangler.toml` declares them. */
const bindings = workerEnv as unknown as Pick<Env, "DB" | "FILES">;
let env: Env;
/** The database without the round trip counter, for set-up that is not under test. */
const plainDb = bindings.DB;
/** One Learner for the tests that do not need an account of their own. */
let sharedLearner: Learner;
let workflows: FakeWorkflows;

// The migrations are applied by `src/test-setup.ts`.
beforeAll(async () => {
  workflows = new FakeWorkflows();
  env = {
    DB: countingDb(plainDb),
    FILES: bindings.FILES,
    PROCESSING: workflows as unknown as Env["PROCESSING"],
    // A run that does nothing: the tests of the old lessons call the job themselves.
    ONE_TIME_JOBS: {
      create: async () => ({ status: async () => ({ status: "complete" }) }),
    } as unknown as Env["ONE_TIME_JOBS"],
    DEEPINFRA_API_KEY: "test-key",
    OPENAI_API_KEY: "test-openai-key",
    LESSON_BASE_URL: MODELS,
    TUTOR_BASE_URL: MODELS,
    METHODOLOGIST_BASE_URL: MODELS,
    WORKER_TOKEN: randomValue(),
    BETTER_AUTH_SECRET: randomValue(),
    BETTER_AUTH_URL: ORIGIN,
    TEST_PASSWORD_HASH: cheapPasswordHash,
  };
  globalThis.fetch = fakeFetch as typeof fetch;
  sharedLearner = await signUp();
}, 60_000);

afterAll(() => {
  globalThis.fetch = realFetch;
  printD1Calls();
});

beforeEach(() => {
  models.reset();
  savedSteps.clear();
});
afterEach(() => vi.useRealTimers());

// --- The Learner --------------------------------------------------------------------------------

interface Learner {
  email: string;
  call(path: string, init?: RequestInit): Promise<Response>;
  json<T = any>(path: string, init?: RequestInit): Promise<T>;
}

/** A new account; `team` gives it the Team role, as `mise run team:grant` does. */
async function signUp({ team = false } = {}): Promise<Learner> {
  const email = `${crypto.randomUUID()}@example.com`;
  const res = await app.request(
    "/api/auth/sign-up/email",
    {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({
        email,
        password: randomValue(),
        name: "Ученик",
      }),
    },
    env,
  );
  expect(res.status).toBe(200);
  if (team) await env.DB.prepare("UPDATE user SET role = 'team' WHERE email = ?").bind(email).run();
  const cookie = res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
  const call = async (path: string, init: RequestInit = {}) =>
    app.request(
      path,
      {
        ...init,
        headers: {
          cookie,
          origin: ORIGIN,
          ...(init.body ? { "content-type": "application/json" } : {}),
          ...init.headers,
        },
      },
      env,
    );
  return { email, call, json: async (path, init) => (await call(path, init)).json() };
}

/**
 * The Learner all tests share, with no Profile left from an earlier test, so `profileOf` makes a
 * new one. A Profile takes its Materials, Digests and Textbook with it. Tests about ownership,
 * empty lists, counts or the Team role sign up their own account instead.
 */
async function reusedLearner(): Promise<Learner> {
  await plainDb
    .prepare("DELETE FROM profile WHERE user_id = (SELECT id FROM user WHERE email = ?)")
    .bind(sharedLearner.email)
    .run();
  return sharedLearner;
}

const put = (body: unknown): RequestInit => ({ method: "PUT", body: JSON.stringify(body) });

const post = (body?: unknown): RequestInit => ({
  method: "POST",
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});

async function profileOf(learner: Learner, language = "es") {
  const res = await learner.call("/profiles", post({ language }));
  expect(res.status).toBe(201);
  return ((await res.json()) as { id: string }).id;
}

/** A Dictionary with no word: only the Topics a word can be moved to. */
const EMPTY_DICTIONARY = { topics: [], choices: expect.any(Array) };

/** Path and query of a signed storage link, which this API serves itself in local mode. */
const pathOf = (url: string) => {
  const u = new URL(url);
  return `${u.pathname}${u.search}`;
};

/** Creates a Material, PUTs every file and confirms the upload; Processing starts or queues. */
async function upload(
  learner: Learner,
  profileId: string,
  files: string[],
  mimeType = "text/plain",
) {
  const res = await learner.call(
    `/profiles/${profileId}/materials`,
    post({
      sources: files.map((fileName) => ({ fileName, mimeType, size: BODY_BYTES })),
    }),
  );
  expect(res.status).toBe(201);
  const created = (await res.json()) as CreatedMaterial;
  for (const u of created.uploads) {
    const put = await app.request(pathOf(u.url), putInit(u.headers), env);
    expect(put.status).toBeLessThan(300);
  }
  const confirmed = await learner.call(`/materials/${created.material.id}/uploaded`, post());
  expect(confirmed.status).toBe(200);
  await workflows.settle();
  return created.material.id;
}

// --- The worker ---------------------------------------------------------------------------------

type Job = WorkerJob;

const workerCall = (path: string, body: unknown, protocol = WORKER_PROTOCOL) =>
  app.request(
    path,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${env.WORKER_TOKEN}`,
        "x-worker-protocol": protocol,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    },
    env,
  );

async function claim(): Promise<Job | null> {
  const res = await workerCall("/worker/claim", {
    kinds: ["pdf", "image", "document", "audio", "video"],
  });
  if (res.status === 204) return null;
  expect(res.status).toBe(200);
  return (await res.json()) as Job;
}

/** Reports a job: `"success"` uploads `text` first, any other string is the failure reason. */
async function complete(
  job: Job,
  outcome: "success" | string,
  usage?: { model: string; inputTokens: number; outputTokens: number }[],
  text?: string,
) {
  const { attempt } = job;
  if (outcome === "success") {
    const init = putInit(job.writeText.headers, text);
    const put = await app.request(pathOf(job.writeText.url), init, env);
    expect(put.status).toBeLessThan(300);
  }
  return workerCall(
    `/worker/jobs/${job.jobId}/complete`,
    outcome === "success"
      ? { attempt, outcome: "success", method: "vision", ...(usage ? { usage } : {}) }
      : { attempt, outcome: "failure", code: "unreadable_document", reason: outcome },
  );
}

/**
 * Takes every queued job; files named in `failing` fail with that reason, and files named in
 * `texts` get that text.
 */
async function work(failing: Record<string, string> = {}, texts: Record<string, string> = {}) {
  for (let job = await claim(); job; job = await claim()) {
    const outcome = failing[job.fileName] ?? "success";
    const res = await complete(job, outcome, undefined, texts[job.fileName]);
    expect(res.status).toBe(204);
    await workflows.settle();
  }
}

const materialOf = (learner: Learner, id: string) => learner.json(`/materials/${id}`);

/** The Chat of a Material as its texts, oldest first. */
const chatOf = async (learner: Learner, id: string): Promise<string[]> =>
  (await learner.json(`/materials/${id}/messages`)).items.map((m: { text: string }) => m.text);

/** «Всё равно разобрать». */
const analyzeAnyway = (learner: Learner, materialId: string) =>
  learner.call(`/materials/${materialId}/analyze-anyway`, post());

/** A Material of which the check of the files found nothing about the language. */
async function materialWithNothing(learner: Learner, profileId: string, files = ["sums.txt"]) {
  models.answers.relevance = verdict("doesNotFit");
  const materialId = await upload(learner, profileId, files);
  await work();
  expect((await materialOf(learner, materialId)).status).toBe("noLanguage");
  return materialId;
}

/** The line of the Chat that says there is no Digest. */
const noDigestLine = (language: string) =>
  `Не нашли здесь ничего по ${language}. Конспекта нет, в «Словарь» и «Учебник» ничего не добавили.`;

// --- Scenarios ----------------------------------------------------------------------------------

describe("Профили", () => {
  it("creates one Profile per language", async () => {
    const learner = await signUp();
    await profileOf(learner, "es");
    const again = await learner.call("/profiles", post({ language: "es" }));
    expect(again.status).toBe(409);
    expect((await learner.json("/profiles")).items).toHaveLength(1);
  });
});

describe("Проверка файлов", () => {
  /** A file of sums: the fake judge answers by the text it gets. */
  const BILL = "Вода 120, свет 240, итого 360.";
  const judgeByText = () => {
    models.answers.relevance = (user) =>
      verdicts(user, (file) => (file.includes("итого") ? "doesNotFit" : "fits"));
  };
  const marksOf = async (materialId: string) =>
    (
      await plainDb
        .prepare(
          "SELECT file_name AS file, relevance, status FROM source WHERE material_id = ? ORDER BY position",
        )
        .bind(materialId)
        .all()
    ).results;
  const skippedLines = async (learner: Learner, materialId: string) =>
    (await chatOf(learner, materialId)).filter((t) => t.startsWith("Пропущен файл"));
  const requestOf = (role: Role) => models.requests.find((r) => r.role === role)!.user;
  const systemOf = (role: Role) => models.requests.find((r) => r.role === role)!.system;

  it.each([
    ["es", "в нём нет ничего по испанскому"],
    ["sr", "в нём нет ничего по сербскому"],
  ])(
    "writes the Digest without a file that does not fit, and names it in the Chat (%s)",
    async (language, reason) => {
      judgeByText();
      const learner = await signUp();
      const profileId = await profileOf(learner, language);
      const materialId = await upload(learner, profileId, ["lesson.txt", "bill.txt"]);
      await work({}, { "bill.txt": BILL });

      expect((await materialOf(learner, materialId)).status).toBe("digestReady");
      expect(await marksOf(materialId)).toEqual([
        { file: "lesson.txt", relevance: "fits", status: "extracted" },
        { file: "bill.txt", relevance: "skipped", status: "extracted" },
      ]);
      expect(requestOf("digest")).toContain("### lesson.txt");
      expect(requestOf("digest")).not.toContain("bill.txt");
      expect(systemOf("digest")).not.toContain("# Только из материала");
      expect(systemOf("digest")).toContain("## Местные варианты языка");
      expect(await skippedLines(learner, materialId)).toEqual([
        `Пропущен файл bill.txt: ${reason}`,
      ]);
      // One request holds both files.
      expect(models.calls.filter((r) => r === "relevance")).toHaveLength(1);
      expect(requestOf("relevance")).toContain("## Файл 2");
    },
  );

  it.each([
    ["is not sure", JSON.stringify({ files: [{ number: 1, verdict: "unsure" }] })],
    ["says nothing of the file", JSON.stringify({ files: [] })],
    ["answers outside the schema", "Это счёт."],
  ])("analyses a file when the judge %s", async (_, reply) => {
    models.queued.relevance = [reply];
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const learner = await reusedLearner();
    const materialId = await upload(learner, await profileOf(learner), ["lesson.txt"]);
    await work();

    expect((await materialOf(learner, materialId)).status).toBe("digestReady");
    expect(await marksOf(materialId)).toMatchObject([{ relevance: "fits" }]);
    expect(requestOf("digest")).toContain("### lesson.txt");
    expect(await skippedLines(learner, materialId)).toEqual([]);
    vi.restoreAllMocks();
  });

  it("stops at no answer of the model, and «Повторить» checks without a new reading", async () => {
    models.queued.relevance = ["DOWN"];
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const learner = await reusedLearner();
    const materialId = await upload(learner, await profileOf(learner), ["lesson.txt", "bill.txt"]);
    await work({}, { "bill.txt": BILL });

    expect(await materialOf(learner, materialId)).toMatchObject({
      status: "failed",
      errorReason: "Репетитор сейчас недоступен",
    });
    expect(await marksOf(materialId)).toMatchObject([
      { relevance: null, status: "extracted" },
      { relevance: null, status: "extracted" },
    ]);
    expect(models.calls).not.toContain("digest");

    judgeByText();
    expect((await learner.call(`/materials/${materialId}/retry`, post())).status).toBe(200);
    await workflows.settle();

    // No file goes to the worker again.
    expect(await claim()).toBeNull();
    expect((await materialOf(learner, materialId)).status).toBe("digestReady");
    expect(await marksOf(materialId)).toMatchObject([
      { relevance: "fits" },
      { relevance: "skipped" },
    ]);
    vi.restoreAllMocks();
  });

  it("stops the lesson and sends no check without the OpenAI key", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const learner = await reusedLearner();
    const profileId = await profileOf(learner);
    const key = env.OPENAI_API_KEY;
    env.OPENAI_API_KEY = "";
    let materialId: string;
    try {
      materialId = await upload(learner, profileId, ["lesson.txt"]);
      await work();
    } finally {
      env.OPENAI_API_KEY = key;
    }

    expect(await materialOf(learner, materialId)).toMatchObject({
      status: "failed",
      errorReason: "Репетитор сейчас недоступен",
    });
    expect(models.calls).not.toContain("relevance");
    vi.restoreAllMocks();
  });

  it.each([
    ["es", "испанскому"],
    ["sr", "сербскому"],
  ])(
    "writes no Digest when no file fits, says so once and adds nothing (%s)",
    async (language, dative) => {
      const learner = await reusedLearner();
      const profileId = await profileOf(learner, language);
      const materialId = await materialWithNothing(learner, profileId, ["one.txt", "two.txt"]);

      const material = await materialOf(learner, materialId);
      expect(material.errorReason).toBeFalsy();
      expect(material.textbookStatus).toBeFalsy();
      const chat = await chatOf(learner, materialId);
      expect(chat.filter((line) => line === noDigestLine(dative))).toHaveLength(1);
      expect(await skippedLines(learner, materialId)).toEqual([]);
      expect(models.calls.filter((r) => r !== "relevance" && r !== "chat")).toEqual([]);
      expect((await learner.call(`/materials/${materialId}/digest`)).status).toBe(404);
      expect(await textbookOf(learner, profileId)).toEqual({ sections: [] });
      expect(await learner.json(`/profiles/${profileId}/dictionary`)).toEqual(EMPTY_DICTIONARY);
    },
  );

  it("still names a file that could not be read when no other file fits", async () => {
    models.answers.relevance = verdict("doesNotFit");
    const learner = await reusedLearner();
    const materialId = await upload(learner, await profileOf(learner), ["one.txt", "bad.txt"]);
    await work({ "bad.txt": "не удалось прочитать" });

    expect((await materialOf(learner, materialId)).status).toBe("noLanguage");
    const chat = await chatOf(learner, materialId);
    expect(chat).toContain("Реплика: Исходник не прочитан");
    expect(chat).toContain(noDigestLine("испанскому"));
  });

  it("puts the next Material of the Profile into «Учебник»", async () => {
    const learner = await reusedLearner();
    const profileId = await profileOf(learner);
    const first = await materialWithNothing(learner, profileId);

    models.answers = {};
    const next = await upload(learner, profileId, ["lesson.txt"]);
    await work();

    expect(await materialOf(learner, next)).toMatchObject({
      status: "digestReady",
      textbookStatus: "done",
    });
    expect((await materialOf(learner, first)).status).toBe("noLanguage");
  });

  it("analyses all files on «Всё равно разобрать», by what they hold only", async () => {
    const learner = await reusedLearner();
    const materialId = await materialWithNothing(learner, await profileOf(learner), [
      "one.txt",
      "two.txt",
    ]);
    expect((await analyzeAnyway(await signUp(), materialId)).status).toBe(404);

    expect((await analyzeAnyway(learner, materialId)).status).toBe(200);
    await workflows.settle();

    expect(await materialOf(learner, materialId)).toMatchObject({
      status: "digestReady",
      textbookStatus: "done",
    });
    expect(await learner.json(`/materials/${materialId}/digest`)).toMatchObject({
      words: [],
    });
    // No second check, and no file stays skipped.
    expect(models.calls.filter((r) => r === "relevance")).toHaveLength(1);
    expect(await marksOf(materialId)).toMatchObject([{ relevance: null }, { relevance: null }]);
    expect(requestOf("digest")).toContain("### one.txt");
    expect(requestOf("digest")).toContain("### two.txt");
    expect(systemOf("digest")).toContain("# Только из материала");
    const chat = await chatOf(learner, materialId);
    expect(chat.filter((line) => line === noDigestLine("испанскому"))).toHaveLength(1);
  });

  /** The writer finds nothing about the language. */
  const NO_LANGUAGE = digest(undefined, { noLanguage: true });
  const nothingToLearn = () => {
    models.answers.digest = () => NO_LANGUAGE;
  };
  const modelRoles = () => models.calls.filter((r) => r !== "relevance" && r !== "chat");

  it("saves no Digest when the writer finds nothing about the language", async () => {
    nothingToLearn();
    const learner = await reusedLearner();
    const profileId = await profileOf(learner);
    const materialId = await upload(learner, profileId, ["sums.txt"]);
    await work();

    const material = await materialOf(learner, materialId);
    expect(material.status).toBe("noLanguage");
    expect(material.errorReason).toBeFalsy();
    expect(material.textbookStatus).toBeFalsy();
    const chat = await chatOf(learner, materialId);
    expect(chat.filter((line) => line === noDigestLine("испанскому"))).toHaveLength(1);
    // No fix and no second call for the answer.
    expect(modelRoles()).toEqual(["digest"]);
    expect((await learner.call(`/materials/${materialId}/digest`)).status).toBe(404);
    expect(await textbookOf(learner, profileId)).toEqual({ sections: [] });
    expect(await learner.json(`/profiles/${profileId}/dictionary`)).toEqual(EMPTY_DICTIONARY);
  });

  const lección = { word: "lección", translation: "занятие" };

  it.each([
    ["a word", { lessonWords: [lección] }, [lección]],
    [
      "an example",
      { examples: [{ target: "Hablé.", translation: "Я поговорил.", marked: ["é"] }] },
      [],
    ],
  ])("saves the Digest despite the mark when %s of it is in the files", async (_, added, words) => {
    models.answers.digest = () => digest(undefined, { ...added, noLanguage: true });
    const learner = await reusedLearner();
    const materialId = await upload(learner, await profileOf(learner), ["lesson.txt"]);
    await work();

    expect(await materialOf(learner, materialId)).toMatchObject({
      status: "digestReady",
      textbookStatus: "done",
    });
    // The first draft is saved: no fix by Code Checks took the word out of it.
    expect(models.calls).not.toContain("digestFix");
    const saved = await learner.json(`/materials/${materialId}/digest`);
    expect(saved.words).toEqual(words);
    expect(await chatOf(learner, materialId)).toContain("Реплика: Конспект готов");
  });

  it("saves a retelling only, when the writer finds nothing after «Всё равно разобрать»", async () => {
    const learner = await reusedLearner();
    const profileId = await profileOf(learner);
    const materialId = await materialWithNothing(learner, profileId);
    // The Tutor retells in lines that are too long in one block and in a view in another.
    const piso = { word: "piso", translation: "квартира" };
    const retold = JSON.parse(digest(undefined, { lessonWords: [piso] })) as Digest;
    const [first] = retold.blocks as [DigestBlock];
    first.rules = [
      "Автор снял квартиру в Мадриде.",
      "Рядом с домом есть парк, где по вечерам гуляют все соседи и их дети.",
    ];
    retold.blocks.push({
      ...first,
      id: "b2",
      title: "Соседи",
      rules: [],
      view: { kind: "lines", lines: ["Соседи шумят по вечерам"] },
    });
    models.queued.digest = [NO_LANGUAGE, JSON.stringify(retold)];

    expect((await analyzeAnyway(learner, materialId)).status).toBe(200);
    await workflows.settle();

    const material = await materialOf(learner, materialId);
    expect(material.status).toBe("digestReady");
    expect(material.textbookStatus).toBeFalsy();
    // The Tutor writes the retelling once, and nothing goes to «Учебник».
    expect(modelRoles()).toEqual(["digest", "digest"]);
    const retelling = models.requests.filter((r) => r.role === "digest").at(-1)!;
    expect(retelling.model).toBe("gpt-6.2-sol");
    expect(retelling.system).toContain("# Только из материала");
    expect(retelling.system).toContain("# Только пересказ");
    // The answer of the Tutor had words, examples and a table.
    const saved = await learner.json(`/materials/${materialId}/digest`);
    expect(saved).toMatchObject({ words: [], keyPhrases: [] });
    expect(await learner.json(`/profiles/${profileId}/dictionary`)).toEqual(EMPTY_DICTIONARY);
    // A line of more than six words is split at punctuation first, then between words.
    expect(saved.blocks).toEqual([
      {
        id: "b1",
        title: "Окончания",
        rules: [],
        view: {
          kind: "lines",
          lines: [
            "Автор снял квартиру в Мадриде.",
            "Рядом с домом есть парк",
            "где по вечерам гуляют все соседи",
            "и их дети.",
          ],
        },
        examples: [],
      },
      {
        id: "b2",
        title: "Соседи",
        rules: [],
        view: { kind: "lines", lines: ["Соседи шумят по вечерам"] },
        examples: [],
      },
    ]);
    expect(await textbookOf(learner, profileId)).toEqual({ sections: [] });
    expect(await learner.json(`/profiles/${profileId}/dictionary`)).toEqual(EMPTY_DICTIONARY);
    // The storage time of the originals starts.
    const row = await plainDb
      .prepare("SELECT processed_at AS at FROM material WHERE id = ?")
      .bind(materialId)
      .first<{ at: number | null }>();
    expect(row!.at).toEqual(expect.any(Number));
    const chat = await chatOf(learner, materialId);
    expect(chat).toContain(
      "Конспект готов. Здесь нет ничего по испанскому, поэтому это только пересказ. В «Словарь» и «Учебник» ничего не добавили.",
    );
    expect(chat).not.toContain("Реплика: Конспект готов");

    // The Material gave up its place in the Textbook queue.
    models.answers = {};
    const next = await upload(learner, profileId, ["lesson.txt"]);
    await work();
    expect(await materialOf(learner, next)).toMatchObject({ textbookStatus: "done" });
  });

  it("keeps the old look of a retelling whose instructions ask for no views", async () => {
    const learner = await reusedLearner();
    const materialId = await materialWithNothing(learner, await profileOf(learner));
    // The lesson started with older instructions, with their own retelling rule, and keeps them.
    await plainDb
      .prepare(
        `INSERT INTO playbook_edition (edition, files, checks)
         SELECT 'old-retelling',
           json_set(files, '$."content/templates/digest-retelling.md"', 'Прежнее правило пересказа'),
           json_remove(checks, '$.maxCaptionWords')
         FROM playbook_edition
         WHERE edition = (SELECT playbook_edition FROM material WHERE id = ?)`,
      )
      .bind(materialId)
      .run();
    await plainDb
      .prepare("UPDATE material SET playbook_edition = 'old-retelling' WHERE id = ?")
      .bind(materialId)
      .run();
    nothingToLearn();
    const retold = JSON.parse(digest()) as Digest;
    retold.keyPhrases = ["квартиру в Мадриде"];
    const [first] = retold.blocks as [DigestBlock];
    first.rules = ["Автор снял квартиру в Мадриде и каждый вечер гуляет в парке."];
    models.queued.digest = [NO_LANGUAGE, JSON.stringify(retold)];

    expect((await analyzeAnyway(learner, materialId)).status).toBe(200);
    await workflows.settle();

    const retelling = models.requests.filter((r) => r.role === "digest").at(-1)!;
    expect(retelling.system).toContain("Прежнее правило пересказа");
    expect(retelling.system).not.toContain("# Только пересказ");
    const saved = await learner.json(`/materials/${materialId}/digest`);
    expect(saved).toMatchObject({ words: [], keyPhrases: retold.keyPhrases });
    expect(saved.blocks).toEqual([
      { id: "b1", title: "Окончания", rules: first.rules, examples: [] },
    ]);
  });

  it("refuses «Всё равно разобрать» for a Material with another result", async () => {
    const learner = await reusedLearner();
    const materialId = await upload(learner, await profileOf(learner), ["lesson.txt"]);
    await work();

    const refused = await analyzeAnyway(learner, materialId);

    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({
      message: "Разобрать всё равно можно, только когда по языку ничего не нашли",
    });
    expect((await materialOf(learner, materialId)).status).toBe("digestReady");
  });

  it("deletes a Material with no Digest", async () => {
    const learner = await reusedLearner();
    const materialId = await materialWithNothing(learner, await profileOf(learner));

    const res = await learner.call(`/materials/${materialId}`, { method: "DELETE" });

    expect(res.status).toBe(204);
    expect((await learner.call(`/materials/${materialId}`)).status).toBe(404);
  });

  it("goes on after a restart during the check, without a second check of a judged file", async () => {
    judgeByText();
    const learner = await reusedLearner();
    const materialId = await upload(learner, await profileOf(learner), ["bill.txt", "lesson.txt"]);
    (await workflows.get(`material-${materialId}`)).kill();
    await work({}, { "bill.txt": BILL });
    const sourceIds = (await materialOf(learner, materialId)).sources.map(
      (s: { id: string }) => s.id,
    );
    // The check had judged the first file when the app stopped.
    await plainDb
      .prepare("UPDATE source SET relevance = 'skipped' WHERE id = ?")
      .bind(sourceIds[0])
      .run();
    const snapshot = {
      value: "relevance",
      status: "active",
      context: {
        awaiting: [],
        extracted: sourceIds,
        failed: [],
        failure: null,
        failedAt: null,
        textbook: null,
        autoRetries: 0,
        forced: false,
      },
    };
    await plainDb
      .prepare("UPDATE material_flow SET snapshot = ? WHERE material_id = ?")
      .bind(JSON.stringify(snapshot), materialId)
      .run();

    await recoverProcessing(env);
    await workflows.settle();

    expect((await materialOf(learner, materialId)).status).toBe("digestReady");
    expect(models.calls.filter((r) => r === "relevance")).toHaveLength(1);
    expect(requestOf("digest")).not.toContain("bill.txt");
    expect(await skippedLines(learner, materialId)).toEqual([
      "Пропущен файл bill.txt: в нём нет ничего по испанскому",
    ]);
  });
});

describe("Загрузка", () => {
  it("refuses an unknown format and a file over 1 GB", async () => {
    const learner = await reusedLearner();
    const profileId = await profileOf(learner);
    const wrongFormat = await learner.call(
      `/profiles/${profileId}/materials`,
      post({ sources: [{ fileName: "virus.exe", mimeType: "application/x-msdownload", size: 9 }] }),
    );
    expect(wrongFormat.status).toBe(400);
    const tooLarge = await learner.call(
      `/profiles/${profileId}/materials`,
      post({ sources: [{ fileName: "lesson.pdf", mimeType: "application/pdf", size: 2e9 }] }),
    );
    expect(tooLarge.status).toBe(400);
  });

  it("says in the Chat which files the window skipped, one fixed line each, and none when it skipped nothing", async () => {
    const learner = await reusedLearner();
    const profileId = await profileOf(learner);
    const create = async (skipped?: { fileName: string; reason: string }[]) => {
      const res = await learner.call(
        `/profiles/${profileId}/materials`,
        post({
          sources: [{ fileName: "lesson.txt", mimeType: "text/plain", size: BODY_BYTES }],
          ...(skipped ? { skipped } : {}),
        }),
      );
      expect(res.status).toBe(201);
      return ((await res.json()) as CreatedMaterial).material.id;
    };

    const withSkipped = await create([
      { fileName: "архив.zip", reason: "Этот формат пока не поддерживается" },
      { fileName: "big.mp4", reason: "Файл больше 1 ГБ" },
    ]);
    expect(await chatOf(learner, withSkipped)).toEqual([
      "Пропущен файл архив.zip: этот формат пока не поддерживается",
      "Пропущен файл big.mp4: файл больше 1 ГБ",
    ]);
    // The line is fixed: no model call wrote it.
    expect(models.calls).toEqual([]);
    expect(await chatOf(learner, await create())).toEqual([]);
    expect(await chatOf(learner, await create([]))).toEqual([]);
    expect(models.calls).toEqual([]);
  });

  it("gives the browser upload links on the BETTER_AUTH_URL address, not on the request address", async () => {
    const learner = await reusedLearner();
    const profileId = await profileOf(learner);
    // Behind Caddy the API sees the internal address of the app, not the one of the browser.
    const res = await learner.call(
      `http://app:8080/profiles/${profileId}/materials`,
      post({ sources: [{ fileName: "lesson.txt", mimeType: "text/plain", size: BODY_BYTES }] }),
    );
    expect(res.status).toBe(201);
    const created = (await res.json()) as CreatedMaterial;
    expect(created.uploads).toHaveLength(1);
    for (const u of created.uploads) expect(u.url.startsWith(`${ORIGIN}/storage/`)).toBe(true);
  });

  it("hides another Learner's Profile and Material", async () => {
    const owner = await signUp();
    const profileId = await profileOf(owner);
    const materialId = await upload(owner, profileId, ["lesson.txt"]);
    await work();

    const stranger = await signUp();
    expect((await stranger.call(`/materials/${materialId}`)).status).toBe(404);
    expect((await stranger.call(`/materials/${materialId}/messages`)).status).toBe(404);
    expect((await stranger.call(`/profiles/${profileId}/materials`)).status).toBe(404);
    const intoTheirs = await stranger.call(
      `/profiles/${profileId}/materials`,
      post({ sources: [{ fileName: "a.txt", mimeType: "text/plain", size: 1 }] }),
    );
    expect(intoTheirs.status).toBe(404);
    expect((await stranger.call(`/materials/${materialId}`, { method: "DELETE" })).status).toBe(
      404,
    );
  });
});

/** Runs `run` with S3 settings in the Env and an empty S3 server. */
async function withS3(run: () => Promise<void>) {
  const before = env;
  fakeS3 = new FakeS3();
  env = {
    ...env,
    S3_ENDPOINT,
    S3_PUBLIC_ENDPOINT,
    S3_REGION: "garage",
    S3_BUCKET: "files",
    S3_ACCESS_KEY_ID: "key-id",
    S3_SECRET_ACCESS_KEY: "key-secret",
  };
  try {
    await run();
  } finally {
    env = before;
  }
}

/** A Material with one file of this size; the upload is started, not sent. */
async function register(learner: Learner, size: number, profile?: string) {
  const profileId = profile ?? (await profileOf(learner));
  const res = await learner.call(
    `/profiles/${profileId}/materials`,
    post({ sources: [{ fileName: "lesson.txt", mimeType: "text/plain", size }] }),
  );
  expect(res.status).toBe(201);
  const created = (await res.json()) as CreatedMaterial;
  return {
    profileId,
    materialId: created.material.id,
    sourceId: created.material.sources[0]!.id,
    uploads: created.uploads,
  };
}

describe("Загрузка по частям", () => {
  const PART = 8 * 1024 * 1024;
  const signPath = (materialId: string, sourceId: string) =>
    `/materials/${materialId}/sources/${sourceId}/sign`;

  const sign = (
    learner: Learner,
    materialId: string,
    sourceId: string,
    body: Record<string, unknown>,
  ) => learner.call(signPath(materialId, sourceId), post(body));

  const confirm = (learner: Learner, materialId: string) =>
    learner.call(`/materials/${materialId}/uploaded`, post());

  it("tells the window whether the storage takes parts", async () => {
    const learner = await reusedLearner();
    const profileId = await profileOf(learner);
    expect((await register(learner, 5, profileId)).uploads[0]!.multipart).toBe(false);
    await withS3(async () => {
      expect((await register(learner, 5, profileId)).uploads[0]!.multipart).toBe(true);
    });
  });

  it("signs the create, list, part and complete calls for the key of the source, with a short expiry", async () => {
    await withS3(async () => {
      const learner = await reusedLearner();
      const { materialId, sourceId } = await register(learner, 2 * PART + 5);
      const signed = async (body: Record<string, unknown>) => {
        const res = await sign(learner, materialId, sourceId, body);
        expect(res.status).toBe(200);
        const { url, headers } = (await res.json()) as {
          url: string;
          headers: Record<string, string>;
        };
        const link = new URL(url);
        expect(link.origin + link.pathname).toBe(
          `${S3_PUBLIC_ENDPOINT}/files/originals/${materialId}/${sourceId}`,
        );
        expect(Number(link.searchParams.get("X-Amz-Expires"))).toBeLessThanOrEqual(60 * 60);
        expect(link.searchParams.get("X-Amz-Signature")).toBeTruthy();
        return { link, headers };
      };

      const create = await signed({ operation: "create" });
      expect(create.link.searchParams.has("uploads")).toBe(true);
      expect(create.headers).toEqual({ "content-type": "text/plain" });

      const list = await signed({ operation: "listParts", uploadId: "up1" });
      expect(list.link.searchParams.get("uploadId")).toBe("up1");

      const part = await signed({ operation: "uploadPart", uploadId: "up1", partNumber: 2 });
      expect(part.link.searchParams.get("uploadId")).toBe("up1");
      expect(part.link.searchParams.get("partNumber")).toBe("2");

      const complete = await signed({ operation: "complete", uploadId: "up1" });
      expect(complete.link.searchParams.get("uploadId")).toBe("up1");
      expect(complete.link.searchParams.has("partNumber")).toBe(false);

      expect(fakeS3.requests).toEqual([]);
    });
  });

  it("hides the Material and its file from another Learner", async () => {
    await withS3(async () => {
      const owner = await signUp();
      const { materialId, sourceId, profileId } = await register(owner, PART);
      const other = await register(owner, PART, profileId);
      const stranger = await signUp();
      expect((await sign(stranger, materialId, sourceId, { operation: "create" })).status).toBe(
        404,
      );
      expect(
        (await sign(owner, materialId, crypto.randomUUID(), { operation: "create" })).status,
      ).toBe(404);
      // A source of another Material of the same Learner is not a source of this one.
      expect((await sign(owner, materialId, other.sourceId, { operation: "create" })).status).toBe(
        404,
      );
    });
  });

  it("refuses a call without what it needs, a part out of range and an unknown operation", async () => {
    await withS3(async () => {
      const learner = await reusedLearner();
      const { materialId, sourceId } = await register(learner, 2 * PART);
      const status = async (body: Record<string, unknown>) =>
        (await sign(learner, materialId, sourceId, body)).status;
      expect(await status({ operation: "listParts" })).toBe(400);
      expect(await status({ operation: "complete" })).toBe(400);
      expect(await status({ operation: "uploadPart", uploadId: "up1" })).toBe(400);
      expect(await status({ operation: "uploadPart", uploadId: "up1", partNumber: 0 })).toBe(400);
      expect(await status({ operation: "uploadPart", uploadId: "up1", partNumber: 10_001 })).toBe(
        400,
      );
      expect(await status({ operation: "delete-everything" })).toBe(400);
    });
  });

  it("refuses to sign for a Material that is uploaded already", async () => {
    const learner = await reusedLearner();
    const profileId = await profileOf(learner);
    const materialId = await upload(learner, profileId, ["lesson.txt"]);
    const material = (await learner.json(`/materials/${materialId}`)) as Material;
    await withS3(async () => {
      const res = await sign(learner, materialId, material.sources[0]!.id, { operation: "create" });
      expect(res.status).toBe(400);
    });
  });

  it("refuses to sign without an S3 server, which takes no parts", async () => {
    const learner = await reusedLearner();
    const { materialId, sourceId } = await register(learner, 2 * PART);
    expect((await sign(learner, materialId, sourceId, { operation: "create" })).status).toBe(400);
  });

  it("checks the size of the stored file on confirm", async () => {
    await withS3(async () => {
      const learner = await reusedLearner();
      const { materialId, sourceId } = await register(learner, 5);
      const key = `originals/${materialId}/${sourceId}`;

      const missing = await confirm(learner, materialId);
      expect(missing.status).toBe(400);
      expect(((await missing.json()) as { message: string }).message).toContain("lesson.txt");
      fakeS3.objects.set(key, "hell");
      expect((await confirm(learner, materialId)).status).toBe(400);

      fakeS3.objects.set(key, "hello");
      const res = await confirm(learner, materialId);
      expect(res.status).toBe(200);
      expect(((await res.json()) as Material).status).not.toBe("uploading");
      await workflows.settle();
    });
  });
});

describe("Worker protocol", () => {
  it("serves parts of an original by Range, as ffmpeg reads recordings", async () => {
    const learner = await reusedLearner();
    await upload(learner, await profileOf(learner), ["lesson.txt"]);
    const job = (await claim())!;
    const bytes = new TextEncoder().encode(BODY);
    const part = async (range: string) => {
      const res = await app.request(pathOf(job.readUrl), { headers: { range } }, env);
      return {
        status: res.status,
        range: res.headers.get("content-range"),
        body: new Uint8Array(await res.arrayBuffer()),
      };
    };
    expect(await part("bytes=0-3")).toEqual({
      status: 206,
      range: `bytes 0-3/${bytes.length}`,
      body: bytes.slice(0, 4),
    });
    expect(await part("bytes=5-")).toMatchObject({ status: 206, body: bytes.slice(5) });
    expect(await part("bytes=-4")).toMatchObject({
      status: 206,
      range: `bytes ${bytes.length - 4}-${bytes.length - 1}/${bytes.length}`,
      body: bytes.slice(-4),
    });
    expect((await complete(job, "success")).status).toBe(204);
    await workflows.settle();
  });

  it("gives the worker links on the address of its request, not on BETTER_AUTH_URL", async () => {
    const learner = await reusedLearner();
    await upload(learner, await profileOf(learner), ["lesson.txt"]);
    const res = await app.request(
      "http://app:8080/worker/claim",
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${env.WORKER_TOKEN}`,
          "x-worker-protocol": WORKER_PROTOCOL,
          "content-type": "application/json",
        },
        body: JSON.stringify({ kinds: ["pdf", "image", "document", "audio", "video"] }),
      },
      env,
    );
    expect(res.status).toBe(200);
    const job = (await res.json()) as Job;
    expect(job.readUrl.startsWith("http://app:8080/storage/")).toBe(true);
    expect(job.writeText.url.startsWith("http://app:8080/storage/")).toBe(true);
    expect((await complete(job, "success")).status).toBe(204);
    await workflows.settle();
  });

  it("reads the job with its Source in one D1 call when it claims and when it completes", async () => {
    const learner = await reusedLearner();
    await upload(learner, await profileOf(learner), ["lesson.txt"]);
    // The Workflow that wakes on the complete reads D1 inside its own steps: not counted here.
    const roundTrips = () => d1Calls.get(OUTSIDE_STEPS) ?? 0;

    const beforeClaim = roundTrips();
    const job = (await claim())!;
    // The select with the Source, the lease update, and the batch with the Source status and log.
    expect(roundTrips() - beforeClaim).toBe(3);

    const put = await app.request(pathOf(job.writeText.url), putInit(job.writeText.headers), env);
    expect(put.status).toBeLessThan(300);
    const beforeComplete = roundTrips();
    const res = await workerCall(`/worker/jobs/${job.jobId}/complete`, {
      attempt: job.attempt,
      outcome: "success",
      method: "vision",
    });
    expect(res.status).toBe(204);
    // The select with the Source, and the batch with every write.
    expect(roundTrips() - beforeComplete).toBe(2);
    await workflows.settle();
  });

  it("adds the Profile language and the speech provider to audio jobs only", async () => {
    // One Material with two recordings and a document: one Processing for the whole test.
    const learner = await signUp();
    const team = await signUp({ team: true });
    await upload(learner, await profileOf(learner, "sr"), ["a.mp3", "b.mp3", "lesson.txt"], "");
    const claimKind = async (kind: string) => {
      const res = await workerCall("/worker/claim", { kinds: [kind] });
      expect(res.status).toBe(200);
      return (await res.json()) as Job;
    };
    try {
      // No provider saved: Whisper.
      const first = await claimKind("audio");
      expect(first).toMatchObject({ kind: "audio", language: "sr", asrProvider: "whisper" });

      // The next claim sees the change at once, with no restart.
      const saved = await team.call("/team/settings/asr-provider", put({ provider: "tinyasr" }));
      expect(saved.status).toBe(200);
      const second = await claimKind("audio");
      expect(second).toMatchObject({ language: "sr", asrProvider: "tinyasr" });

      const document = await claimKind("document");
      expect(document.kind).toBe("document");
      expect(document).not.toHaveProperty("language");
      expect(document).not.toHaveProperty("asrProvider");

      for (const job of [first, second, document]) {
        expect((await complete(job, "success")).status).toBe(204);
      }
      await workflows.settle();
    } finally {
      await env.DB.prepare("DELETE FROM setting").run();
    }
  });

  it("tells the Learner in the Chat when the backup speech path read a recording, once, and prices it at 0", async () => {
    const warn = vi.spyOn(console, "warn");
    const learner = await signUp({ team: true });
    const materialId = await upload(
      learner,
      await profileOf(learner, "sr"),
      ["a.mp3", "b.mp3"],
      "",
    );
    const NOTE = "Запись расшифрована запасным способом — в тексте возможны неточности.";
    const report = async (job: Job, extra: Record<string, unknown>) => {
      const put = await app.request(pathOf(job.writeText.url), putInit(job.writeText.headers), env);
      expect(put.status).toBeLessThan(300);
      return workerCall(`/worker/jobs/${job.jobId}/complete`, {
        attempt: job.attempt,
        outcome: "success",
        method: "tinyasr",
        ...extra,
      });
    };

    const first = (await claim())!;
    const marked = {
      speechFallback: true,
      usage: [{ model: "tinyasr", audioMinutes: 2 }],
    };
    expect((await report(first, marked)).status).toBe(204);
    // The worker repeats its report after a lost answer: still one note.
    expect((await report(first, marked)).status).toBe(204);
    // A recording read the usual way: no note, and a report with no field is accepted as before.
    const second = (await claim())!;
    expect((await report(second, { usage: [{ model: "tinyasr", audioMinutes: 1 }] })).status).toBe(
      204,
    );
    await workflows.settle();

    const chat = await chatOf(learner, materialId);
    expect(chat.filter((text) => text === NOTE)).toHaveLength(1);
    expect(chat.filter((text) => text.includes("запасным"))).toHaveLength(1);

    // The Learner never sees the provider name.
    expect(chat.join("\n")).not.toMatch(/tinyasr/i);

    // The price table knows the model: 0 dollars, and no "unknown model" warning.
    const { items } = await learner.json<MaterialCostList>("/team/costs");
    const calls = items.find((m) => m.materialId === materialId)!.calls;
    const speech = calls.filter((c) => c.model === "tinyasr");
    expect(speech).toHaveLength(2);
    for (const c of speech) expect(c.costMicroUsd).toBe(0);
    expect(warn.mock.calls.filter((args) => args[0] === "No minute price for model")).toEqual([]);
    warn.mockRestore();
  });

  it("answers 426 to another protocol version", async () => {
    const res = await workerCall("/worker/claim", { kinds: ["document"] }, "1");
    expect(res.status).toBe(426);
  });

  it("gives an expired lease to the next claim and refuses the old attempt", async () => {
    const learner = await reusedLearner();
    await upload(learner, await profileOf(learner), ["lesson.txt"]);
    const first = (await claim())!;
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 31 * 60 * 1000);
    const second = (await claim())!;
    expect(second.jobId).toBe(first.jobId);
    expect(second.attempt).toBe(first.attempt + 1);
    // The old attempt's links have expired too; its report alone is refused.
    expect((await complete(first, "не удалось прочитать документ")).status).toBe(409);
    expect((await complete(second, "success")).status).toBe(204);
    vi.useRealTimers();
    await workflows.settle();
  });

  it("fails the Source after its third lease ran out", async () => {
    const learner = await reusedLearner();
    const materialId = await upload(learner, await profileOf(learner), ["lesson.txt"]);
    vi.useFakeTimers({ toFake: ["Date"] });
    for (let i = 0; i < 3; i++) {
      expect(await claim()).not.toBeNull();
      vi.setSystemTime(Date.now() + 31 * 60 * 1000);
    }
    expect(await claim()).toBeNull();
    vi.useRealTimers();
    await workflows.settle();

    const material = await materialOf(learner, materialId);
    expect(material.sources[0]).toMatchObject({
      status: "failed",
      errorReason: "не удалось обработать файл",
    });
    expect(material.status).toBe("failed");
  });
});

describe("Обработка", () => {
  it("turns a read Material into one Digest, tells about it in the Chat, and adds up cost", async () => {
    models.queued.textbookEdit = [firstEdit];
    // Strict mode sends null for a missing optional field.
    const written = JSON.parse(digest()) as Digest;
    const blocks = written.blocks.map((b) => ({ ...b, table: null }));
    models.queued.digest = [JSON.stringify({ ...written, blocks })];
    const learner = await reusedLearner();
    const profileId = await profileOf(learner);
    const materialId = await upload(learner, profileId, ["lesson.txt"]);
    // The worker read a scan with the vision model: 1500 + 20 tokens = 237 millionths of a dollar.
    const job = (await claim())!;
    const usage = [
      { model: "Qwen/Qwen3-VL-30B-A3B-Instruct", inputTokens: 1500, outputTokens: 20 },
    ];
    expect((await complete(job, "success", usage)).status).toBe(204);
    await workflows.settle();

    const material = await materialOf(learner, materialId);
    expect(material.status).toBe("digestReady");
    const saved = await learner.json(`/materials/${materialId}/digest`);
    const { lessonWords: _, knownWords: __, noLanguage: ___, ...rest } = JSON.parse(digest());
    // The null the model sent for a missing optional field is left out. A Digest without main
    // phrases gets an empty list.
    expect(saved).toEqual({ ...rest, words: [], keyPhrases: [] });
    // The list of the Profile counts the blocks of the Digest.
    const listed = (await learner.json(`/profiles/${profileId}/materials`)) as MaterialList;
    expect(listed.items.find((m) => m.id === materialId)?.blockCount).toBe(rest.blocks.length);

    const chat = await chatOf(learner, materialId);
    expect(chat).toEqual([
      "Реплика: Материал принят",
      "Реплика: Исходник прочитан",
      "Реплика: Конспект готов",
      "Реплика: Учебник дополнен",
    ]);

    // Cost is not part of the API yet (the Team will see it later); read it where it is kept.
    const row = await env.DB.prepare("SELECT cost_micro_usd AS cost FROM material WHERE id = ?")
      .bind(materialId)
      .first<{ cost: number }>();
    // Adds up: the worker's call plus every model call of the API, 1000 + 500 tokens each, by
    // the price table (DeepSeek 0.2 / 0.6, GPT-6.2 Sol 2 / 10 dollars per million tokens).
    // GPT-6.2 Sol checks the files, writes «Конспект» and changes «Учебник»; DeepSeek writes the
    // Chat.
    const sol = models.calls.filter((r) => r !== "chat").length;
    expect(sol).toBe(3);
    expect(row!.cost).toBe(237 + (models.calls.length - sol) * 500 + sol * 7000);
    // NORM_CHECK is not set, so nothing compares the lesson with the norm.
    expect(models.calls).not.toContain("normCheck");
  });

  describe("with the check against the language norm on", () => {
    beforeEach(() => {
      env.NORM_CHECK = "tutor";
    });
    afterEach(() => {
      delete env.NORM_CHECK;
    });

    /** A lesson of one file, and its saved «Конспект». */
    async function newLesson() {
      const learner = await reusedLearner();
      const materialId = await upload(learner, await profileOf(learner), ["lesson.txt"]);
      await work();
      expect((await materialOf(learner, materialId)).status).toBe("digestReady");
      const saved = (await learner.json(`/materials/${materialId}/digest`)) as Digest;
      return { materialId, saved };
    }

    it("saves the lesson with the changed part, and records the price as its own step", async () => {
      const [block] = (JSON.parse(digest()) as Digest).blocks;
      const table = block!.view!.table!;
      const added = [
        { segments: [{ text: "tú", changed: false }] },
        {
          segments: [
            { text: "habl", changed: false },
            { text: "aste", changed: true },
          ],
        },
      ];
      const rows = [...table.rows, added];
      const changed = { ...block!, view: { ...block!.view!, table: { ...table, rows } } };
      models.queued.normCheck = [JSON.stringify({ map: [], blocks: [changed], words: [] })];

      const { materialId, saved } = await newLesson();

      expect(saved.blocks[0]!.view!.table!.rows).toEqual(rows);
      expect(models.requests.find((r) => r.role === "normCheck")!.user).toContain("habl");
      const { results } = await plainDb
        .prepare("SELECT step, cost_micro_usd AS cost FROM model_call WHERE material_id = ?")
        .bind(materialId)
        .all<{ step: string; cost: number }>();
      expect(results.filter((c) => c.step === "checkNorm")).toEqual([
        { step: "checkNorm", cost: 500 },
      ]);
    });

    it("shows the lesson as written when the check fails", async () => {
      vi.spyOn(console, "warn").mockImplementation(() => {});
      models.queued.normCheck = ["DOWN"];

      const { saved } = await newLesson();

      expect(models.calls).toContain("normCheck");
      expect(saved.blocks).toEqual((JSON.parse(digest()) as Digest).blocks);
      vi.restoreAllMocks();
    });
  });

  const writerCalls = () =>
    models.requests.filter((r) => ["digest", "digestFix", "collectWords"].includes(r.role));

  it("writes the Digest and the lesson words with GPT-6.2 Sol in one request", async () => {
    models.queued.digest = [lessonWords({ word: "charlar", translation: "болтать" })];
    models.queued.textbookEdit = [firstEdit];
    const learner = await reusedLearner();
    const profileId = await profileOf(learner);
    const materialId = await upload(learner, profileId, ["lesson.txt"]);
    await work();

    expect(writerCalls().map((r) => r.role)).toEqual(["digest"]);
    expect(writerCalls()[0]!.model).toBe("gpt-6.2-sol");
    expect(writerCalls()[0]!.body).toMatchObject({
      reasoning_effort: "medium",
      prompt_cache_options: { mode: "implicit", ttl: "30m" },
      prompt_cache_key: materialId,
      text: { format: { type: "json_schema", name: "digest_answer" } },
    });
    // No model checks «Конспект» or the change of «Учебник»: nothing runs on Qwen.
    expect(models.requests.filter((r) => r.model.startsWith("Qwen/"))).toEqual([]);
    expect(
      (
        await learner.json<{ topics: { words: { word: string }[] }[] }>(
          `/profiles/${profileId}/dictionary`,
        )
      ).topics.flatMap((t) => t.words.map((w) => w.word)),
    ).toEqual(["charlar"]);
  });

  it("fixes a draft that fails the Code Checks in one more request", async () => {
    models.queued.digest = [digest("Данный материал о прошедшем времени.")];
    const learner = await reusedLearner();
    const materialId = await upload(learner, await profileOf(learner), ["lesson.txt"]);
    await work();

    expect((await materialOf(learner, materialId)).status).toBe("digestReady");
    expect(writerCalls().map((r) => r.role)).toEqual(["digest", "digestFix"]);
  });

  it("shows «Конспект» before the change of «Учебник» starts", async () => {
    const learner = await reusedLearner();
    const materialId = await upload(learner, await profileOf(learner), ["lesson.txt"]);
    let during: unknown;
    models.answers.textbookEdit = async () => {
      // Outside of the step, so these reads do not count as its calls.
      during = await runningStep.exit(async () => ({
        status: (await materialOf(learner, materialId)).status,
        digest: (await learner.call(`/materials/${materialId}/digest`)).status,
        chat: (await chatOf(learner, materialId)).at(-1),
      }));
      return EMPTY_EDIT;
    };
    await work();

    expect(during).toEqual({ status: "digestReady", digest: 200, chat: "Реплика: Конспект готов" });
  });

  it("stops when OpenAI gives no answer for «Конспект», and «Повторить» reads no file again", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    models.queued.digest = ["DOWN"];
    const learner = await reusedLearner();
    const materialId = await upload(learner, await profileOf(learner), ["lesson.txt"]);
    await work();

    expect(await materialOf(learner, materialId)).toMatchObject({
      status: "failed",
      errorReason: "Репетитор сейчас недоступен",
    });
    expect((await learner.call(`/materials/${materialId}/retry`, post())).status).toBe(200);
    await workflows.settle();

    // The stored text and the stored result of the check of the files are used again.
    expect(await claim()).toBeNull();
    expect(models.calls.filter((r) => r === "relevance")).toHaveLength(1);
    expect(writerCalls().map((r) => r.role)).toEqual(["digest", "digest"]);
    expect((await materialOf(learner, materialId)).status).toBe("digestReady");
    vi.restoreAllMocks();
  });

  it("asks only for the broken part, keeps the others and says nothing in the Chat", async () => {
    const about = "Данный материал о прошедшем времени.";
    const word = { word: "ayer", translation: "вчера" };
    const other = { word: "hoy", translation: "сегодня" };
    models.queued.digest = [digest(about, { lessonWords: [word] })];
    models.answers.digestFix = () => digest("Новое начало.", { lessonWords: [other] });
    const learner = await reusedLearner();
    const materialId = await upload(learner, await profileOf(learner), ["lesson.txt"]);
    await work();

    const request = models.requests.find((r) => r.role === "digestFix")!;
    const sent = request.user.split("Части Конспекта с ошибками:\n\n")[1]!;
    expect(JSON.parse(sent)).toEqual({ about });
    expect(request.system).toContain("## Местные варианты языка");
    // The fix call is the writing call with one more message and, before it, the narrow shape.
    const written = models.requests.find((r) => r.role === "digest")!.body;
    const message = { role: "user", content: expect.stringContaining(about) };
    const format = expect.objectContaining({ name: "digest_fix" });
    expect(request.body).toEqual({
      ...written,
      input: [...written.input!, { type: "configuration_update", text: { format } }, message],
      messages: [...written.messages, message],
    });
    const saved = (await learner.json(`/materials/${materialId}/digest`)) as Digest;
    expect(saved.about).toBe("Новое начало.");
    expect(saved.words.map((w) => w.word)).toEqual(["ayer"]);
    // The Chat of a lesson with a fix is that of a lesson with none.
    expect(await chatOf(learner, materialId)).toEqual([
      "Реплика: Материал принят",
      "Реплика: Исходник прочитан",
      "Реплика: Конспект готов",
    ]);
  });

  it("asks the Tutor again with the schema errors when the answer is outside the schema", async () => {
    models.queued.digest = [JSON.stringify({ about: 1, map: [] }), digest()];
    const learner = await reusedLearner();
    const materialId = await upload(learner, await profileOf(learner), ["lesson.txt"]);
    await work();

    expect((await materialOf(learner, materialId)).status).toBe("digestReady");
    // Both tries are one step.
    expect(models.calls.filter((r) => r === "digest")).toHaveLength(2);
    expect(models.requests.filter((r) => r.role === "digest")[1]!.user).toContain(
      "Ответ не по схеме",
    );
  });

  it("takes the JSON out of text around it", async () => {
    models.queued.digest = [`Вот Конспект:\n\n\`\`\`json\n${digest()}\n\`\`\`\nГотово.`];
    const learner = await reusedLearner();
    const materialId = await upload(learner, await profileOf(learner), ["lesson.txt"]);
    await work();

    expect((await materialOf(learner, materialId)).status).toBe("digestReady");
    expect(models.calls.filter((r) => r === "digest")).toHaveLength(1);
  });

  it("stores no main phrase of a lesson with rule views", async () => {
    models.queued.digest = [
      JSON.stringify({ ...JSON.parse(digest()), keyPhrases: ["окончание -é"] }),
    ];
    const learner = await reusedLearner();
    const materialId = await upload(learner, await profileOf(learner), ["lesson.txt"]);
    await work();

    expect((await learner.json(`/materials/${materialId}/digest`)).keyPhrases).toEqual([]);
    expect(models.calls.filter((r) => r === "digest")).toHaveLength(1);
  });

  it("checks length and plain Russian in Russian fields only", async () => {
    const long = JSON.parse(digest());
    // A Spanish example of 25 words passes: target-language text is not checked.
    long.blocks[0].examples.push({
      target: Array.from({ length: 25 }, () => "hablé").join(" ") + ".",
      translation: "Я говорил.",
      marked: ["hablé"],
    });
    long.about = `${"Слово ".repeat(1250)}.`;
    models.queued.digest = [JSON.stringify(long)];
    const learner = await reusedLearner();
    await upload(learner, await profileOf(learner), ["lesson.txt"]);
    await work();

    // The remarks come before the Digest itself in the request.
    const remarks = models.requests
      .find((r) => r.role === "digestFix")!
      .user.split("Части Конспекта с ошибками:")[0]!;
    expect(remarks).toContain("Конспект длиннее 1200 слов");
    expect(remarks).toContain("Предложение длиннее 20 слов");
    expect(remarks).not.toContain("hablé hablé");
  });

  describe("groups of words", () => {
    const GROUPED = [
      {
        word: "cama",
        article: "la",
        translation: "кровать",
        group: { verb: false, topic: "Спальня" },
      },
      // Strict mode sends null for a missing optional field.
      { word: "cocinar", translation: "готовить", group: { verb: true, topic: null } },
    ];

    it("saves the group of each word, and gives the change of «Учебник» the verbs first", async () => {
      models.queued.digest = [lessonWords(...GROUPED)];
      const learner = await reusedLearner();
      const materialId = await upload(learner, await profileOf(learner), ["lesson.txt"]);
      await work();

      const saved = (await learner.json(`/materials/${materialId}/digest`)) as Digest;
      expect(saved.words.map((w) => w.group)).toEqual([
        { verb: false, topic: "Спальня" },
        { verb: true },
      ]);
      expect(models.requests.find((r) => r.role === "textbookEdit")!.user).toContain(
        "# Слова\n\n## Глаголы урока\n\n- cocinar — готовить\n\n## Спальня\n\n- la cama — кровать",
      );
      expect(models.calls).not.toContain("digestFix");
    });

    it("sends a topic heading of more than six words back to the Tutor", async () => {
      const long = "Все вещи которые стоят в нашей спальне";
      models.queued.digest = [
        lessonWords({ ...GROUPED[0], group: { verb: false, topic: long } }, GROUPED[1]!),
      ];
      const learner = await reusedLearner();
      await upload(learner, await profileOf(learner), ["lesson.txt"]);
      await work();

      expect(models.requests.find((r) => r.role === "digestFix")!.user).toContain(
        `Название темы слов «${long}» длиннее 6 слов`,
      );
    });
  });

  describe("rule views", () => {
    /** A view of each kind but a plain table. */
    const NEW_VIEWS = {
      fork: {
        kind: "fork",
        fork: {
          question: "Когда это было?",
          branches: [
            { label: "вчера", form: "hablé", example: "Hablé con Ana." },
            { label: "сейчас", form: "hablo", example: "Hablé con Ana." },
          ],
        },
      },
      formula: {
        kind: "formula",
        formulas: [
          {
            parts: [
              { text: "habl", changed: false },
              { text: "é", changed: true },
            ],
            result: "hablé",
          },
        ],
      },
      picture: { kind: "picture", picture: [{ place: "on", form: "encima de", caption: "на" }] },
      scale: {
        kind: "scale",
        scale: [
          { form: "siempre", caption: "всегда" },
          { form: "nunca", caption: "никогда" },
        ],
      },
    } satisfies Record<string, RuleView>;
    const LONG_STEP = { form: "encima de", caption: "на самом верху этого большого старого стола" };
    /** The Digest above with its only rule changed. */
    const withRule = (change: (block: DigestBlock) => void) => {
      const changed = JSON.parse(digest()) as Digest;
      change(changed.blocks[0]!);
      return JSON.stringify(changed);
    };
    /** The fork above with `example` in both branches. */
    const forkWith = (example: string): RuleView => {
      const { question, branches } = NEW_VIEWS.fork.fork;
      return {
        kind: "fork",
        fork: { question, branches: branches.map((b) => ({ ...b, example })) },
      };
    };
    const strayExample = withRule((b) => (b.view = forkWith("Hablo con Eva.")));
    const longCaption = withRule((b) => {
      b.view!.table!.columns[0] = "Кто делает это дело в этом предложении";
    });
    const savedRule = async () => {
      const learner = await reusedLearner();
      const materialId = await upload(learner, await profileOf(learner), ["lesson.txt"]);
      await work();
      const saved = (await learner.json(`/materials/${materialId}/digest`)) as Digest;
      return saved.blocks[0]!;
    };
    /** The simple table that code builds from the example of the rule. */
    const SIMPLE = {
      kind: "simple",
      table: {
        columns: ["Форма", "Пример", "Перевод"],
        rows: [
          [
            { segments: [{ text: "é", changed: false }] },
            {
              segments: [
                { text: "Habl", changed: false },
                { text: "é", changed: true },
                { text: " con Ana.", changed: false },
              ],
            },
            { segments: [{ text: "Я поговорил с Аней.", changed: false }] },
          ],
        ],
      },
    };

    it.each([
      ["a rule with no view", withRule((b) => delete b.view), "нет вида правила"],
      ["a table rule with no example", withRule((b) => (b.examples = [])), "вид без примеров"],
      [
        "a rule with no example and no picture",
        withRule((b) => {
          b.view = NEW_VIEWS.scale;
          b.examples = [];
        }),
        "вид без примеров",
      ],
      [
        "a view with no part of its kind",
        withRule((b) => (b.view = { kind: "fork" })),
        "заполните view.fork",
      ],
      [
        "a fork with a sentence that is not an example of the rule",
        strayExample,
        "примера ветки «Hablo con Eva.» нет в examples",
      ],
      [
        "a long caption of a view outside a table",
        withRule((b) => (b.view = { kind: "scale", scale: [LONG_STEP, LONG_STEP] })),
        "подпись длиннее 6 слов",
      ],
      ["a caption of more than six words", longCaption, "подпись длиннее 6 слов"],
      [
        "an explanation of more than three sentences",
        withRule((b) => (b.rules = ["Это прошлое. Оно прошло. Окончание -é. Ударение в конце."])),
        "объяснение длиннее трёх предложений",
      ],
      [
        "an example with no marker",
        withRule((b) => delete b.examples[0]!.marked),
        "нет метки в примере",
      ],
      [
        "a marked part that stands twice in its example",
        withRule((b) => (b.examples[0]!.marked = ["a"])),
        "часть «a» стоит в примере «Hablé con Ana.» несколько раз",
      ],
    ])("sends %s back to the Tutor", async (_, draft, fault) => {
      models.queued.digest = [draft];

      expect((await savedRule()).view?.kind).toBe("table");
      expect(models.calls.filter((r) => r === "digestFix")).toHaveLength(1);
      expect(models.requests.find((r) => r.role === "digestFix")!.user).toContain(fault);
    });

    it.each(Object.entries(NEW_VIEWS))(
      "saves a %s view with the parts of its kind only",
      async (_, view) => {
        models.queued.digest = [
          // A table that the Tutor wrote beside another kind is not kept.
          withRule((b) => (b.view = { ...view, table: b.view!.table! })),
        ];

        expect((await savedRule()).view).toEqual(view);
        expect(models.calls).not.toContain("digestFix");
      },
    );

    it("saves a table and its formulas in one view", async () => {
      const { formulas } = NEW_VIEWS.formula;
      const both = withRule((b) => (b.view = { ...b.view!, formulas }));
      models.queued.digest = [both];

      expect((await savedRule()).view).toEqual((JSON.parse(both) as Digest).blocks[0]!.view);
    });

    it("reads the example of a fork branch as target language and counts it once", async () => {
      // Longer than a Russian sentence may be; counted three times, longer than a Digest may be.
      const long = `Hablé con Ana ${"y con Eva ".repeat(200)}ayer.`;
      models.queued.digest = [
        withRule((b) => {
          b.view = forkWith(long);
          b.examples[0]!.target = long;
        }),
      ];

      expect((await savedRule()).view).toEqual(forkWith(long));
      expect(models.calls).not.toContain("digestFix");
    });

    it("keeps a fork whose sentence the fixes leave unknown", async () => {
      models.answers.digest = () => strayExample;
      models.answers.digestFix = () => strayExample;

      expect((await savedRule()).view).toEqual(forkWith("Hablo con Eva."));
    });

    it("accepts a picture with no example", async () => {
      models.queued.digest = [
        withRule((b) => {
          b.view = NEW_VIEWS.picture;
          b.examples = [];
        }),
      ];

      expect((await savedRule()).view).toEqual(NEW_VIEWS.picture);
      expect(models.calls).not.toContain("digestFix");
    });

    it("gives the change of «Учебник» the text of each view", async () => {
      models.queued.digest = [withRule((b) => (b.view = NEW_VIEWS.scale))];
      await savedRule();

      expect(models.requests.find((r) => r.role === "textbookEdit")!.user).toContain(
        "Шкала: siempre — всегда | nunca — никогда",
      );
    });

    it("builds the simple table of a rule with no example from the forms of its view", async () => {
      const draft = withRule((b) => {
        b.view = { kind: "picture", picture: [{ ...LONG_STEP, place: "on" }] };
        b.examples = [];
      });
      models.answers.digest = () => draft;
      models.answers.digestFix = () => draft;

      expect((await savedRule()).view).toEqual({
        kind: "simple",
        table: {
          columns: ["Форма", "Подпись"],
          rows: [
            [LONG_STEP.form, LONG_STEP.caption].map((text) => ({
              segments: [{ text, changed: false }],
            })),
          ],
        },
      });
    });

    it("saves a simple table for a view that the fixes leave wrong", async () => {
      models.answers.digest = () => longCaption;
      models.answers.digestFix = () => longCaption;

      const rule = await savedRule();
      expect(rule.view).toEqual(SIMPLE);
      expect(rule.rules).toEqual(["У глаголов на -ar окончание -é."]);
      // The two fixes by the Code Checks, and no model call for the simple table.
      expect(models.calls.filter((r) => r === "digestFix")).toHaveLength(2);
      expect(models.calls.filter((r) => r === "digest")).toHaveLength(1);
    });

    it("applies no view check to a lesson whose instructions ask for no views", async () => {
      const learner = await reusedLearner();
      const materialId = await upload(learner, await profileOf(learner), ["lesson.txt"]);
      models.down = true;
      await work();
      // The lesson started with instructions that have no caption limit, and keeps them.
      const { edition } = (await plainDb
        .prepare("SELECT playbook_edition AS edition FROM material WHERE id = ?")
        .bind(materialId)
        .first<{ edition: string }>())!;
      await plainDb
        .prepare(
          `INSERT INTO playbook_edition (edition, files, checks)
           SELECT 'before-views', files, json_remove(checks, '$.maxCaptionWords')
           FROM playbook_edition WHERE edition = ?`,
        )
        .bind(edition)
        .run();
      await plainDb
        .prepare("UPDATE material SET playbook_edition = 'before-views' WHERE id = ?")
        .bind(materialId)
        .run();
      // A rule as before the views: a table of its own, and no marker.
      const old = JSON.parse(digest()) as Digest;
      const [block] = old.blocks;
      block!.table = block!.view!.table;
      delete block!.view;
      delete block!.examples[0]!.marked;
      models.down = false;
      // The schema has a place for the group of a word, so the model can fill it unasked.
      const word = { word: "ayer", translation: "вчера" };
      const lessonWords = [{ ...word, group: { verb: false, topic: "Время" } }];
      models.queued.digest = [
        JSON.stringify({ ...old, lessonWords, keyPhrases: ["окончание -é"] }),
      ];

      await learner.call(`/materials/${materialId}/retry`, post());
      await workflows.settle();

      const saved = (await learner.json(`/materials/${materialId}/digest`)) as Digest;
      expect(saved.blocks).toEqual(old.blocks);
      expect(saved.words).toEqual([word]);
      expect(saved.keyPhrases).toEqual(["окончание -é"]);
      expect(models.calls).not.toContain("digestFix");
    });
  });

  describe("versions of an old lesson", () => {
    /** A lesson of a Team member with a stored version of its change of «Учебник», as before. */
    const withVersion = async () => {
      models.queued.textbookEdit = [firstEdit];
      const learner = await signUp({ team: true });
      const materialId = await upload(learner, await profileOf(learner), ["lesson.txt"]);
      await work();
      await plainDb
        .prepare(
          `INSERT INTO processing_version
             (id, material_id, run, flow, round, content, errors, violations, score, accepted)
           VALUES (?, ?, 'old', 'textbook', 0, '{}', '[]', '[]', 5, 0)`,
        )
        .bind(crypto.randomUUID(), materialId)
        .run();
      return { learner, materialId };
    };
    const versionCount = async (materialId: string) =>
      (
        await env.DB.prepare("SELECT count(*) AS n FROM processing_version WHERE material_id = ?")
          .bind(materialId)
          .first<{ n: number }>()
      )?.n;

    it("shows them on the cost page, and deletes them with the Material", async () => {
      const { learner, materialId } = await withVersion();
      const { items } = await learner.json<MaterialCostList>("/team/costs");
      expect(items.find((m) => m.materialId === materialId)!.versions).toEqual([
        { flow: "textbook", round: 0, score: 5, accepted: false, chosen: false },
      ]);

      expect((await learner.call(`/materials/${materialId}`, { method: "DELETE" })).status).toBe(
        204,
      );
      expect(await versionCount(materialId)).toBe(0);
    });
  });

  it("goes on with the Sources that were read when some fail", async () => {
    const learner = await reusedLearner();
    const materialId = await upload(learner, await profileOf(learner), ["good.txt", "bad.txt"]);
    await work({ "bad.txt": "не удалось прочитать документ" });

    const material = await materialOf(learner, materialId);
    expect(material.status).toBe("digestReady");
    expect(
      material.sources.find((s: { fileName: string }) => s.fileName === "bad.txt"),
    ).toMatchObject({ status: "failed", errorReason: "не удалось прочитать документ" });
    const chat = await chatOf(learner, materialId);
    expect(chat).toContain("Реплика: Исходник не прочитан");
  });

  it("fails the Material when no Source was read", async () => {
    const learner = await reusedLearner();
    const materialId = await upload(learner, await profileOf(learner), ["bad.txt"]);
    await work({ "bad.txt": "не удалось прочитать документ" });

    const material = await materialOf(learner, materialId);
    expect(material).toMatchObject({
      status: "failed",
      errorReason: "Не удалось прочитать ни один файл",
    });
  });

  it("goes on from the failed step after «Повторить»", async () => {
    const learner = await reusedLearner();
    const materialId = await upload(learner, await profileOf(learner), ["lesson.txt"]);
    models.down = true;
    await work();

    const failed = await materialOf(learner, materialId);
    expect(failed).toMatchObject({ status: "failed", errorReason: "Репетитор сейчас недоступен" });
    // The Chat still got its lines: the fallback lines of the Playbook.
    const chat = (await learner.json(`/materials/${materialId}/messages`)).items;
    expect(chat.at(-1).text).toContain("Репетитор сейчас недоступен");

    models.down = false;
    const retried = await learner.call(`/materials/${materialId}/retry`, post());
    expect(retried.status).toBe(200);
    await workflows.settle();
    expect((await materialOf(learner, materialId)).status).toBe("digestReady");
  });

  it("retries a step that keeps breaking once by itself, then «Повторить» goes on from it", async () => {
    const learner = await reusedLearner();
    const materialId = await upload(learner, await profileOf(learner), ["lesson.txt"]);
    // Source texts cannot be read from storage: the Digest step throws every time.
    const files = env.FILES;
    env.FILES = new Proxy(files, {
      get: (target, key) => {
        if (key === "get") {
          return async (k: string) => {
            if (k.startsWith("texts/")) throw new Error("storage is down");
            return target.get(k);
          };
        }
        // The native binding runs its methods only on itself, not on the proxy.
        const member = Reflect.get(target, key) as unknown;
        return typeof member === "function" ? member.bind(target) : member;
      },
    });
    try {
      await work();
    } finally {
      env.FILES = files;
    }

    expect(await materialOf(learner, materialId)).toMatchObject({
      status: "failed",
      errorReason: "Не удалось обработать материал",
    });
    const instance = await workflows.get(`material-${materialId}`);
    expect(instance.slept).toHaveLength(1);
    const chat = await chatOf(learner, materialId);
    expect(chat.filter((t) => t.startsWith("Реплика: Сбой"))).toEqual([
      "Реплика: Сбой, повторю сам",
      "Реплика: Сбой, нужен Повторить",
    ]);

    const retried = await learner.call(`/materials/${materialId}/retry`, post());
    expect(retried.status).toBe(200);
    await workflows.settle();
    // From the Digest: the Source that was read is not offered to the worker again.
    expect(await claim()).toBeNull();
    expect((await materialOf(learner, materialId)).status).toBe("digestReady");
  });

  it("processes the Materials of one Profile at once and adds both to the Textbook", async () => {
    const learner = await reusedLearner();
    const profileId = await profileOf(learner);
    const first = await upload(learner, profileId, ["one.txt"]);
    const second = await upload(learner, profileId, ["two.txt"]);

    // Both Materials' files are offered to the worker: Digests do not wait for each other.
    const jobs = [(await claim())!, (await claim())!];
    expect(jobs.map((j) => j.fileName).sort()).toEqual(["one.txt", "two.txt"]);
    for (const job of jobs) expect((await complete(job, "success")).status).toBe(204);
    await workflows.settle();

    for (const id of [first, second])
      expect(await materialOf(learner, id)).toMatchObject({
        status: "digestReady",
        textbookStatus: "done",
      });
  });
});

describe("Удаление и хранение", () => {
  it("refuses to delete during Processing, then deletes the Material with its Digest", async () => {
    const learner = await reusedLearner();
    const materialId = await upload(learner, await profileOf(learner), ["lesson.txt"]);
    const busy = await learner.call(`/materials/${materialId}`, { method: "DELETE" });
    expect(busy.status).toBe(409);
    expect(((await busy.json()) as { message: string }).message).toBe(
      "Подождите, пока материал обработается",
    );

    await work();
    const material = await materialOf(learner, materialId);
    expect((await learner.call(`/materials/${materialId}/digest`)).status).toBe(200);

    expect((await learner.call(`/materials/${materialId}`, { method: "DELETE" })).status).toBe(204);
    expect((await learner.call(`/materials/${materialId}`)).status).toBe(404);
    expect((await learner.call(`/materials/${materialId}/digest`)).status).toBe(404);
    expect((await learner.call(`/sources/${material.sources[0].id}/text`)).status).toBe(404);
  });

  it("fails an upload still unfinished after 2 hours when the Material is read, then deletes it", async () => {
    const learner = await reusedLearner();
    const profileId = await profileOf(learner);
    const res = await learner.call(
      `/profiles/${profileId}/materials`,
      post({ sources: [{ fileName: "lesson.txt", mimeType: "text/plain", size: BODY_BYTES }] }),
    );
    expect(res.status).toBe(201);
    const materialId = ((await res.json()) as CreatedMaterial).material.id;
    const listed = async () =>
      ((await learner.json(`/profiles/${profileId}/materials`)) as MaterialList).items
        .filter((m) => m.id === materialId)
        .map((m) => m.status);

    // Created and read at once, then 1 h 59 min later: still uploading.
    const created = Date.now();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(created + (2 * 60 - 1) * 60 * 1000);
    expect((await materialOf(learner, materialId)).status).toBe("uploading");
    expect(await listed()).toEqual(["uploading"]);
    // A Material with no Digest has no block count.
    const list = (await learner.json(`/profiles/${profileId}/materials`)) as MaterialList;
    expect(list.items.find((m) => m.id === materialId)).not.toHaveProperty("blockCount");
    // A Material that is uploading can be deleted; another one, so that this one stays.
    const { materialId: cancelled } = await register(learner, BODY_BYTES, profileId);
    expect((await learner.call(`/materials/${cancelled}`, { method: "DELETE" })).status).toBe(204);

    // 2 h 01 min later the list read fails it.
    vi.setSystemTime(created + (2 * 60 + 1) * 60 * 1000);
    expect(await listed()).toEqual(["failed"]);
    const material = await materialOf(learner, materialId);
    expect(material).toMatchObject({
      status: "failed",
      errorReason: "Загрузка прервалась. Удалите материал и загрузите файл снова.",
    });
    expect(material.sources[0].status).toBe("failed");
    // There is no file to retry, so «Повторить» is refused.
    expect((await learner.call(`/materials/${materialId}/retry`, post())).status).toBe(409);

    expect((await learner.call(`/materials/${materialId}`, { method: "DELETE" })).status).toBe(204);
    expect((await learner.call(`/materials/${materialId}`)).status).toBe(404);
  });

  it("fails a stale upload when the one Material is read, and leaves a confirmed one alone", async () => {
    const learner = await reusedLearner();
    const profileId = await profileOf(learner);
    const confirmedId = await upload(learner, profileId, ["a.txt"]);
    const res = await learner.call(
      `/profiles/${profileId}/materials`,
      post({ sources: [{ fileName: "b.txt", mimeType: "text/plain", size: BODY_BYTES }] }),
    );
    const staleId = ((await res.json()) as CreatedMaterial).material.id;

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 3 * 60 * 60 * 1000);
    expect((await materialOf(learner, staleId)).status).toBe("failed");
    expect((await materialOf(learner, confirmedId)).status).not.toBe("failed");
  });

  it("deletes originals 7 days after a successful Processing and keeps the Source text", async () => {
    const learner = await reusedLearner();
    const materialId = await upload(learner, await profileOf(learner), ["lesson.txt"]);
    const job = (await claim())!;
    expect((await complete(job, "success")).status).toBe(204);
    await workflows.settle();
    const material = await materialOf(learner, materialId);
    expect(material.status).toBe("digestReady");

    expect(await purgeOriginals(env, new Date(Date.now() + 6 * 24 * 3600 * 1000))).toBe(0);
    expect((await app.request(pathOf(job.readUrl), {}, env)).status).toBe(200);
    expect(await purgeOriginals(env, new Date(Date.now() + 8 * 24 * 3600 * 1000))).toBeGreaterThan(
      0,
    );
    expect((await app.request(pathOf(job.readUrl), {}, env)).status).toBe(404);
    expect((await learner.call(`/sources/${material.sources[0].id}/text`)).status).toBe(200);
  });
});

describe("Отмена загрузки", () => {
  /** Later than the day for which a removal is kept. */
  const afterADay = () => new Date(Date.now() + 25 * 60 * 60 * 1000);
  const remove = async (learner: Learner, materialId: string) =>
    (await learner.call(`/materials/${materialId}`, { method: "DELETE" })).status;
  /** How many later cleanups the removal of this Material still has noted: 0 or 1. */
  const removalsOf = async (materialId: string) =>
    (await plainDb
      .prepare("SELECT COUNT(*) AS count FROM upload_purge WHERE material_id = ?")
      .bind(materialId)
      .first<{ count: number }>())!.count;

  /** An upload of one file through the local storage link; `send` PUTs the file. */
  async function startUpload() {
    const learner = await reusedLearner();
    const { profileId, materialId, sourceId, uploads } = await register(learner, BODY_BYTES);
    const send = async () => {
      const { url, headers } = uploads[0]!;
      expect((await app.request(pathOf(url), putInit(headers), env)).status).toBe(200);
    };
    return { learner, profileId, materialId, key: `originals/${materialId}/${sourceId}`, send };
  }

  it("removes an uploading Material and its file, and later the files that arrive after it", async () => {
    const { learner, profileId, materialId, key, send } = await startUpload();
    await send();

    expect(await remove(learner, materialId)).toBe(204);
    expect((await learner.call(`/materials/${materialId}`)).status).toBe(404);
    const { items } = await learner.json<MaterialList>(`/profiles/${profileId}/materials`);
    expect(items.map((m) => m.id)).not.toContain(materialId);
    expect(await env.FILES.head(key)).toBeNull();

    // The link signed before the removal still takes the file. A request some minutes later
    // starts the cleanup.
    await send();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 10 * 60 * 1000);
    await app.request("/health", {}, env);
    await vi.waitFor(async () => expect(await env.FILES.head(key)).toBeNull());
    vi.useRealTimers();
    expect(await removalsOf(materialId)).toBe(1);

    // After a day the cleanup is made for the last time.
    await send();
    await purgeDeletedUploads(env, afterADay());
    expect(await env.FILES.head(key)).toBeNull();
    expect(await removalsOf(materialId)).toBe(0);
  });

  it("keeps the files of a Material that exists, however old the noted removal", async () => {
    const { materialId, key, send } = await startUpload();
    await send();
    await plainDb
      .prepare("INSERT INTO upload_purge (material_id) VALUES (?)")
      .bind(materialId)
      .run();

    await purgeDeletedUploads(env, afterADay());
    expect(await env.FILES.head(key)).not.toBeNull();
    expect(await removalsOf(materialId)).toBe(1);
  });

  it("notes a later cleanup for an interrupted upload, not for a finished lesson", async () => {
    const { learner, materialId } = await startUpload();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 3 * 60 * 60 * 1000);
    expect((await materialOf(learner, materialId)).status).toBe("failed");
    expect(await remove(learner, materialId)).toBe(204);
    expect(await removalsOf(materialId)).toBe(1);
    vi.useRealTimers();

    const finished = await upload(learner, await profileOf(learner, "en"), ["lesson.txt"]);
    await work();
    expect(await remove(learner, finished)).toBe(204);
    expect(await removalsOf(finished)).toBe(0);
  });

  it("aborts an unfinished upload in parts, and still removes the Material when storage fails", async () => {
    await withS3(async () => {
      const learner = await reusedLearner();
      const { materialId, sourceId } = await register(learner, 5);
      fakeS3.uploads.set("up1", `originals/${materialId}/${sourceId}`);
      // The server refuses every call about the files of this Material while it is broken.
      const handle = fakeS3.handle;
      let broken = true;
      fakeS3.handle = async (input) => {
        const request = new Request(input);
        if (broken && request.url.includes(materialId)) return new Response(null, { status: 403 });
        return handle(request);
      };

      expect(await remove(learner, materialId)).toBe(204);
      expect((await learner.call(`/materials/${materialId}`)).status).toBe(404);
      // A cleanup that fails is made again, however old the removal.
      await purgeDeletedUploads(env, afterADay());
      expect([...fakeS3.uploads.keys()]).toEqual(["up1"]);
      expect(await removalsOf(materialId)).toBe(1);

      broken = false;
      await purgeDeletedUploads(env, afterADay());
      expect(fakeS3.uploads.size).toBe(0);
      expect(await removalsOf(materialId)).toBe(0);
    });
  });

  it.each(["before", "after"])(
    "answers a confirm with 404 when the Material is removed %s the server checks the file",
    async (moment) => {
      await withS3(async () => {
        const learner = await reusedLearner();
        const { materialId, sourceId } = await register(learner, 5);
        fakeS3.objects.set(`originals/${materialId}/${sourceId}`, "hello");
        const handle = fakeS3.handle;
        fakeS3.handle = async (input) => {
          const request = new Request(input);
          if (request.method !== "HEAD") return handle(request);
          const early = moment === "after" ? await handle(request) : null;
          expect(await remove(learner, materialId)).toBe(204);
          return early ?? handle(request);
        };

        const res = await learner.call(`/materials/${materialId}/uploaded`, post());
        expect(res.status).toBe(404);
        expect(fakeS3.objects.size).toBe(0);
      });
    },
  );
});

describe("Удаление во время обработки", () => {
  const stop = (learner: Learner, materialId: string, stopProcessing = true) =>
    learner.call(`/materials/${materialId}?stopProcessing=${stopProcessing}`, { method: "DELETE" });
  const filesOf = async (materialId: string) =>
    (
      await Promise.all(
        ["originals", "texts", "audio"].map((folder) =>
          env.FILES.list({ prefix: `${folder}/${materialId}/` }),
        ),
      )
    ).flatMap((list) => list.objects.map((o) => o.key.split("/")[0]));

  it("stops the Processing, so a late worker report adds nothing and another Material finishes", async () => {
    const learner = await reusedLearner();
    const profileId = await profileOf(learner);
    const materialId = await upload(learner, profileId, ["lesson.txt"]);
    const job = (await claim())!;
    const otherId = await upload(learner, profileId, ["other.txt"]);
    const terminate = vi.spyOn(await workflows.get(`material-${materialId}`), "terminate");

    // Without the flag the answer stays as it was, and only the owner may delete.
    expect((await stop(learner, materialId, false)).status).toBe(409);
    expect((await stop(await signUp(), materialId)).status).toBe(404);
    expect((await materialOf(learner, materialId)).status).toBe("processing");

    expect((await stop(learner, materialId)).status).toBe(204);
    await workflows.settle();
    expect((await learner.call(`/materials/${materialId}`)).status).toBe(404);
    expect((await learner.call(`/materials/${materialId}/messages`)).status).toBe(404);
    expect(terminate).toHaveBeenCalled();
    expect((await stop(learner, materialId)).status).toBe(404);

    models.reset();
    expect((await complete(job, "success")).status).toBe(404);
    await workflows.settle();
    expect(models.calls).toEqual([]);
    expect(await textbookOf(learner, profileId)).toEqual({ sections: [] });
    expect(await learner.json(`/profiles/${profileId}/dictionary`)).toEqual(EMPTY_DICTIONARY);

    await work();
    expect(await materialOf(learner, otherId)).toMatchObject({
      status: "digestReady",
      textbookStatus: "done",
    });
  });

  it("deletes with the flag a Material whose Processing has ended meanwhile", async () => {
    const learner = await reusedLearner();
    const materialId = await upload(learner, await profileOf(learner), ["lesson.txt"]);
    await work();
    expect((await materialOf(learner, materialId)).status).toBe("digestReady");

    expect((await stop(learner, materialId)).status).toBe(204);
    expect((await learner.call(`/materials/${materialId}`)).status).toBe(404);
  });

  it("does not bring the Material back when the app restarts", async () => {
    const learner = await reusedLearner();
    const materialId = await upload(learner, await profileOf(learner), ["lesson.txt"]);
    // The restart killed the run, and the Material still says it is in Processing.
    (await workflows.get(`material-${materialId}`)).kill();

    expect((await stop(learner, materialId)).status).toBe(204);
    await recoverProcessing(env);
    await workflows.settle();

    expect((await learner.call(`/materials/${materialId}`)).status).toBe(404);
    expect(
      [...workflows.instances.keys()].filter((id) => id.startsWith(`material-${materialId}`)),
    ).toEqual([`material-${materialId}`]);
  });

  it("keeps no file, also not one the worker sends after the delete", async () => {
    const learner = await reusedLearner();
    const materialId = await upload(
      learner,
      await profileOf(learner),
      ["lesson.mp3"],
      "audio/mpeg",
    );
    const job = (await claim())!;
    const sendRead = async () => {
      for (const { url, headers } of [job.writeText, job.writeAudio!])
        expect((await app.request(pathOf(url), putInit(headers), env)).status).toBe(200);
    };
    await sendRead();

    expect((await stop(learner, materialId)).status).toBe(204);
    expect(await filesOf(materialId)).toEqual([]);

    // The worker still reads the file and writes what it got through its signed links.
    await sendRead();
    expect(await filesOf(materialId)).toEqual(["texts", "audio"]);
    await purgeDeletedUploads(env, new Date(Date.now() + 25 * 60 * 60 * 1000));
    expect(await filesOf(materialId)).toEqual([]);
  });
});

describe("Перезапуск приложения", () => {
  /** The id of the run the Material stores. */
  const runOf = async (materialId: string) =>
    (await plainDb
      .prepare("SELECT processing_run_id AS id FROM material WHERE id = ?")
      .bind(materialId)
      .first<{ id: string | null }>())!.id;
  const runsOf = (materialId: string) =>
    [...workflows.instances.keys()].filter((id) => id.startsWith(`material-${materialId}`));
  /** Moves every progress mark of the Material back to `minutes` ago. */
  async function age(materialId: string, minutes: number) {
    const at = Date.now() - minutes * 60_000;
    const marks = [
      "material_flow SET updated_at = ? WHERE material_id = ?",
      "flow_transition SET at = ? WHERE material_id = ?",
      "material SET textbook_queued_at = ? WHERE id = ?",
      "model_call SET created_at = ? WHERE material_id = ?",
      "check_report SET created_at = ? WHERE material_id = ?",
    ];
    await plainDb.batch(
      marks.map((mark) => plainDb.prepare(`UPDATE ${mark}`).bind(at, materialId)),
    );
  }

  it("starts a new run for a dead one, and the Learner sees no line about it", async () => {
    const learner = await reusedLearner();
    const materialId = await upload(learner, await profileOf(learner), ["lesson.txt"]);
    const first = `material-${materialId}`;
    expect(await runOf(materialId)).toBe(first);
    const chatBefore = await chatOf(learner, materialId);
    (await workflows.get(first)).kill();

    await recoverProcessing(env);
    await workflows.settle();

    const second = await runOf(materialId);
    expect(second).not.toBe(first);
    expect(runsOf(materialId)).toEqual([first, second]);
    // No wait of 10 minutes: the new run slept for nothing.
    expect((await workflows.get(second!)).slept).toEqual([]);
    expect(await chatOf(learner, materialId)).toEqual(chatBefore);

    // The job the dead run queued is still there: the new run waits for its result.
    await work();
    expect((await materialOf(learner, materialId)).status).toBe("digestReady");
    expect((await chatOf(learner, materialId)).filter((t) => t.includes("Сбой"))).toEqual([]);
  });

  it("takes a Source that was read while no run was there", async () => {
    const learner = await reusedLearner();
    const materialId = await upload(learner, await profileOf(learner), ["lesson.txt"]);
    (await workflows.get(`material-${materialId}`)).kill();
    await work();
    expect((await materialOf(learner, materialId)).status).toBe("processing");

    await recoverProcessing(env);
    await workflows.settle();

    expect((await materialOf(learner, materialId)).status).toBe("digestReady");
  });

  it("goes on in the Digest from the saved result", async () => {
    const learner = await reusedLearner();
    const materialId = await upload(learner, await profileOf(learner), ["lesson.txt"]);
    const first = await workflows.get(`material-${materialId}`);
    first.kill();
    const sourceId = (await materialOf(learner, materialId)).sources[0].id as string;
    await work();
    // The flow had taken the Source already and was writing the Digest.
    const snapshot = {
      value: "digest",
      status: "active",
      context: {
        awaiting: [],
        extracted: [sourceId],
        failed: [],
        failure: null,
        failedAt: null,
        textbook: null,
        autoRetries: 0,
        forced: false,
      },
    };
    await plainDb
      .prepare("UPDATE material_flow SET snapshot = ? WHERE material_id = ?")
      .bind(JSON.stringify(snapshot), materialId)
      .run();

    await recoverProcessing(env);
    await workflows.settle();

    expect((await materialOf(learner, materialId)).status).toBe("digestReady");
    const saved = await plainDb
      .prepare("SELECT snapshot FROM material_flow WHERE material_id = ?")
      .bind(materialId)
      .first<{ snapshot: string }>();
    expect(JSON.parse(saved!.snapshot)).toMatchObject({ value: "done" });
  });

  it("analyses a Material with no Digest on a press after the restart", async () => {
    const learner = await reusedLearner();
    const materialId = await materialWithNothing(learner, await profileOf(learner));
    const first = `material-${materialId}`;
    (await workflows.get(first)).kill();
    await age(materialId, 60);

    // Nothing to do for the restart: the Material waits for the Learner.
    await recoverProcessing(env);
    await workflows.settle();
    expect(runsOf(materialId)).toEqual([first]);

    expect((await analyzeAnyway(learner, materialId)).status).toBe(200);
    await workflows.settle();

    expect((await materialOf(learner, materialId)).status).toBe("digestReady");
    expect(runsOf(materialId)).toHaveLength(2);
  });

  it("analyses on a press a Material with no Digest whose flow is of an older machine", async () => {
    const learner = await reusedLearner();
    const materialId = await materialWithNothing(learner, await profileOf(learner));
    (await workflows.get(`material-${materialId}`)).kill();
    await plainDb
      .prepare("UPDATE material_flow SET machine_version = 9 WHERE material_id = ?")
      .bind(materialId)
      .run();

    expect((await analyzeAnyway(learner, materialId)).status).toBe(200);
    await workflows.settle();

    expect((await materialOf(learner, materialId)).status).toBe("digestReady");
    expect(models.calls.filter((r) => r === "relevance")).toHaveLength(1);
  });

  it("starts a new run for a press of «Всё равно разобрать» that no run took", async () => {
    const learner = await reusedLearner();
    const materialId = await materialWithNothing(learner, await profileOf(learner));
    const waiting = await workflows.get(`material-${materialId}`);
    vi.spyOn(waiting, "sendEvent").mockResolvedValueOnce();
    expect((await analyzeAnyway(learner, materialId)).status).toBe(200);
    await workflows.settle();
    expect((await materialOf(learner, materialId)).status).toBe("processing");
    await age(materialId, 6);

    await recoverProcessing(env);
    await workflows.settle();

    expect((await materialOf(learner, materialId)).status).toBe("digestReady");
  });

  it("leaves a run that works as it is", async () => {
    const learner = await reusedLearner();
    const materialId = await upload(learner, await profileOf(learner), ["lesson.txt"]);
    const runs = runsOf(materialId);

    await recoverProcessing(env);
    await workflows.settle();

    expect(runsOf(materialId)).toEqual(runs);
    expect(await runOf(materialId)).toBe(runs[0]);
  });

  it("fails the Material with the reason of the restart when the new run cannot start, then «Повторить» starts it", async () => {
    const learner = await reusedLearner();
    const materialId = await upload(learner, await profileOf(learner), ["lesson.txt"]);
    (await workflows.get(`material-${materialId}`)).kill();
    const create = vi.spyOn(workflows, "create").mockRejectedValueOnce(new Error("no Workflows"));
    try {
      await recoverProcessing(env);
    } finally {
      create.mockRestore();
    }

    expect(await materialOf(learner, materialId)).toMatchObject({
      status: "failed",
      errorReason: "Обработка прервалась из-за перезапуска",
    });
    expect((await chatOf(learner, materialId)).at(-1)).toBe("Реплика: Ошибка материала");

    const retried = await learner.call(`/materials/${materialId}/retry`, post());
    expect(retried.status).toBe(200);
    await workflows.settle();
    await work();
    expect((await materialOf(learner, materialId)).status).toBe("digestReady");
  });

  describe("a run that the engine calls alive while the files are read", () => {
    afterEach(() => vi.restoreAllMocks());

    /** A lesson whose files wait for the worker, its run gone though the engine says "running". */
    async function reading(files = ["lesson.txt"]) {
      const learner = await reusedLearner();
      const materialId = await upload(learner, await profileOf(learner), files);
      const first = await workflows.get(`material-${materialId}`);
      first.kill();
      vi.spyOn(first, "status").mockResolvedValue({ status: "running" });
      return { learner, materialId };
    }

    it.each(["queued", "leased"])("is kept while the file is %s, however long", async (state) => {
      const { materialId } = await reading();
      if (state === "leased") expect(await claim()).not.toBeNull();
      await age(materialId, 600);
      const runs = runsOf(materialId);

      await recoverProcessing(env);

      expect(runsOf(materialId)).toEqual(runs);
    });

    it("is replaced 5 minutes after a file was read that it did not take", async () => {
      const { learner, materialId } = await reading();
      await work();
      const runs = runsOf(materialId);

      await recoverProcessing(env);
      expect(runsOf(materialId)).toEqual(runs);

      await age(materialId, 6);
      await recoverProcessing(env);
      await workflows.settle();

      expect(runsOf(materialId)).toHaveLength(2);
      expect((await materialOf(learner, materialId)).status).toBe("digestReady");
    });

    it("is replaced after 5 quiet minutes when the job of the file is lost", async () => {
      const { learner, materialId } = await reading();
      const sourceId = (await materialOf(learner, materialId)).sources[0].id as string;
      await plainDb.prepare("DELETE FROM job WHERE id = ?").bind(sourceId).run();
      const runs = runsOf(materialId);

      await recoverProcessing(env);
      expect(runsOf(materialId)).toEqual(runs);

      await age(materialId, 6);
      await recoverProcessing(env);
      await workflows.settle();
      expect(runsOf(materialId)).toHaveLength(2);

      // The new run queued the file again.
      await work();
      expect((await materialOf(learner, materialId)).status).toBe("digestReady");
    });

    it("gives way to one run that takes every file read meanwhile", async () => {
      const { learner, materialId } = await reading(["lesson.txt", "words.txt"]);
      await work();
      await age(materialId, 6);

      await recoverProcessing(env);
      await workflows.settle();

      expect(runsOf(materialId)).toHaveLength(2);
      expect((await materialOf(learner, materialId)).status).toBe("digestReady");
    });
  });

  describe("a lesson with no saved flow", () => {
    afterEach(() => vi.restoreAllMocks());

    /** A lesson that a restart stopped before its run saved anything. */
    async function unstarted() {
      const learner = await reusedLearner();
      const profileId = await profileOf(learner);
      const create = vi
        .spyOn(workflows, "create")
        .mockResolvedValueOnce(undefined as unknown as FakeInstance);
      const materialId = await upload(learner, profileId, ["lesson.txt"]);
      create.mockRestore();
      return { learner, materialId };
    }

    it("starts from the beginning at the second look", async () => {
      const { learner, materialId } = await unstarted();

      await recoverProcessing(env);
      expect(runsOf(materialId)).toEqual([]);

      await recoverProcessing(env);
      await workflows.settle();
      expect(runsOf(materialId)).toHaveLength(1);
      expect(await runOf(materialId)).not.toBe(`material-${materialId}`);

      await work();
      expect((await materialOf(learner, materialId)).status).toBe("digestReady");
    });

    it("fails with the reason of the restart when it cannot start, then «Повторить» starts it", async () => {
      const { learner, materialId } = await unstarted();
      await recoverProcessing(env);
      vi.spyOn(workflows, "create").mockRejectedValueOnce(new Error("no Workflows"));

      await recoverProcessing(env);

      expect(await materialOf(learner, materialId)).toMatchObject({
        status: "failed",
        errorReason: "Обработка прервалась из-за перезапуска",
      });

      const retried = await learner.call(`/materials/${materialId}/retry`, post());
      expect(retried.status).toBe(200);
      await workflows.settle();
      await work();
      expect((await materialOf(learner, materialId)).status).toBe("digestReady");
    });
  });

  describe("a flow of an older machine", () => {
    const OLD_VERSION = 4;
    afterEach(() => vi.restoreAllMocks());

    /** Stores a flow of an older machine, last changed `idleMinutes` ago, with a state this machine lacks. */
    async function saveOlderFlow(materialId: string, idleMinutes = 60) {
      await plainDb
        .prepare(
          "UPDATE material_flow SET machine_version = ?, snapshot = ?, updated_at = ? WHERE material_id = ?",
        )
        .bind(
          OLD_VERSION,
          JSON.stringify({ value: "digests", status: "active", context: { sources: [] } }),
          Date.now() - idleMinutes * 60_000,
          materialId,
        )
        .run();
    }

    /** A Material that an older build left: its Sources are read, its run is dead, its flow is old. */
    async function olderMaterial() {
      const learner = await reusedLearner();
      const materialId = await upload(learner, await profileOf(learner), ["lesson.txt"]);
      (await workflows.get(`material-${materialId}`)).kill();
      await work();
      await saveOlderFlow(materialId);
      return { learner, materialId };
    }

    const flowOf = (materialId: string) =>
      plainDb
        .prepare(
          "SELECT machine_version AS version, snapshot, updated_at AS at FROM material_flow WHERE material_id = ?",
        )
        .bind(materialId)
        .first<{ version: number; snapshot: string; at: number }>();

    const upgradesOf = async (materialId: string) =>
      (
        await plainDb
          .prepare(
            "SELECT from_state AS fromState, to_state AS toState, event FROM flow_transition WHERE material_id = ? AND event LIKE 'UPGRADED%'",
          )
          .bind(materialId)
          .all()
      ).results;

    /** Deletes the stored text of every Source of the Material, as a lost storage would. */
    async function loseTexts(materialId: string) {
      const { results } = await plainDb
        .prepare(
          "SELECT text_key AS key FROM source_text WHERE source_id IN (SELECT id FROM source WHERE material_id = ?)",
        )
        .bind(materialId)
        .all<{ key: string }>();
      expect(results.length).toBeGreaterThan(0);
      for (const { key } of results) await env.FILES.delete(key);
    }

    it("goes on in the Digest from the facts, with no file read again, and logs the upgrade", async () => {
      const { learner, materialId } = await olderMaterial();

      await recoverProcessing(env);
      await workflows.settle();

      expect(await materialOf(learner, materialId)).toMatchObject({
        status: "digestReady",
        textbookStatus: "done",
      });
      expect(await claim()).toBeNull();
      expect(await upgradesOf(materialId)).toEqual([
        { fromState: null, toState: "relevance", event: `UPGRADED_FROM_V${OLD_VERSION}` },
      ]);
      const flow = await flowOf(materialId);
      expect(flow).toMatchObject({ version: MATERIAL_PROCESSING_VERSION });
      expect(JSON.parse(flow!.snapshot)).toMatchObject({ value: "done" });
    });

    it("asks GPT-6.2 Sol for the lesson words when the answer of the writer is gone", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const learner = await reusedLearner();
      const profileId = await profileOf(learner);
      models.queued.digest = [lessonWords({ word: "charlar", translation: "болтать" })];
      const materialId = await upload(learner, profileId, ["lesson.txt"]);
      await work();
      // The words did not reach «Словарь».
      await plainDb
        .prepare("DELETE FROM dictionary_word WHERE profile_id = ?")
        .bind(profileId)
        .run();
      // The app stopped after it showed «Конспект», with the change of «Учебник» not in.
      await plainDb
        .prepare("UPDATE material SET textbook_status = 'pending' WHERE id = ?")
        .bind(materialId)
        .run();
      await saveOlderFlow(materialId);
      const words = async () =>
        (
          await learner.json<{ topics: { words: { word: string }[] }[] }>(
            `/profiles/${profileId}/dictionary`,
          )
        ).topics.flatMap((t) => t.words.map((w) => w.word));

      models.reset();
      models.queued.collectWords = ["DOWN"];
      await recoverProcessing(env);
      await workflows.settle();

      expect(await materialOf(learner, materialId)).toMatchObject({
        status: "digestReady",
        textbookStatus: "done",
        wordsErrorReason: WORDS_NOT_TAKEN,
      });
      expect(models.requests.find((r) => r.role === "collectWords")!.model).toBe("gpt-6.2-sol");

      // The model gives more than the stored «Слова» has.
      models.queued.collectWords = [
        movedWords(
          oldWord({ topic: "Дом и быт", word: "charlar", translation: "болтать" }),
          oldWord({ topic: "Дом и быт", word: "silla", article: "la", translation: "стул" }),
        ),
      ];
      expect((await learner.call(`/materials/${materialId}/retry`, post())).status).toBe(200);
      await workflows.settle();

      expect(await materialOf(learner, materialId)).not.toHaveProperty("wordsErrorReason");
      expect(await words()).toEqual(["charlar"]);
      expect(models.calls).not.toContain("digest");
    });

    it("goes on in the reading when a Source still waits, after the run was alive for 30 minutes with no progress", async () => {
      const learner = await reusedLearner();
      const materialId = await upload(learner, await profileOf(learner), ["lesson.txt"]);
      const first = await workflows.get(`material-${materialId}`);
      await saveOlderFlow(materialId);
      // The upload left marks of progress (the Chat lines are model calls): all are old now.
      await age(materialId, 31);
      vi.spyOn(first, "status").mockResolvedValue({ status: "running" });
      vi.spyOn(console, "warn").mockImplementation(() => {});

      await recoverProcessing(env);
      await workflows.settle();

      expect(await upgradesOf(materialId)).toMatchObject([{ toState: "extracting" }]);
      expect(await runOf(materialId)).not.toBe(`material-${materialId}`);
      // The job the first run queued is the one the new run waits for.
      await work();
      expect((await materialOf(learner, materialId)).status).toBe("digestReady");
    });

    it("is left as it is while its run works, and before 30 minutes with no progress", async () => {
      const learner = await reusedLearner();
      const materialId = await upload(learner, await profileOf(learner), ["lesson.txt"]);
      await saveOlderFlow(materialId, 10);
      const before = await flowOf(materialId);
      const runs = runsOf(materialId);

      await recoverProcessing(env);

      expect(runsOf(materialId)).toEqual(runs);
      expect(await flowOf(materialId)).toEqual(before);
      expect(await upgradesOf(materialId)).toEqual([]);
      expect((await materialOf(learner, materialId)).status).toBe("processing");
    });

    it("fails the Material when no text is in storage, and «Повторить» reads the files again to the end", async () => {
      const { learner, materialId } = await olderMaterial();
      await loseTexts(materialId);
      const runs = runsOf(materialId);

      await recoverProcessing(env);
      await workflows.settle();

      expect(await materialOf(learner, materialId)).toMatchObject({
        status: "failed",
        errorReason: "Не удалось прочитать ни один файл",
        sources: [{ status: "failed" }],
      });
      expect(
        (await plainDb
          .prepare("SELECT textbook_status AS status FROM material WHERE id = ?")
          .bind(materialId)
          .first<{ status: string | null }>())!.status,
      ).toBeNull();
      expect(await upgradesOf(materialId)).toMatchObject([{ toState: "failed" }]);
      expect(JSON.parse((await flowOf(materialId))!.snapshot)).toMatchObject({
        value: "failed",
        context: { failure: "noSourceRead" },
      });
      expect((await chatOf(learner, materialId)).at(-1)).toBe("Реплика: Ошибка материала");
      // No run for a Material that waits for «Повторить».
      expect(runsOf(materialId)).toEqual(runs);

      const retried = await learner.call(`/materials/${materialId}/retry`, post());
      expect(retried.status).toBe(200);
      await workflows.settle();
      await work();
      expect(await materialOf(learner, materialId)).toMatchObject({
        status: "digestReady",
        textbookStatus: "done",
      });
    });

    it("pins the current Playbook edition when the pinned one lacks a file, so the Textbook is reached", async () => {
      const { learner, materialId } = await olderMaterial();
      const current = (await plainDb
        .prepare("SELECT playbook_edition AS edition FROM material WHERE id = ?")
        .bind(materialId)
        .first<{ edition: string }>())!.edition;
      await plainDb
        .prepare(
          `INSERT INTO playbook_edition (edition, files, checks)
           SELECT 'old-edition', json_remove(files, '$."content/templates/textbook.md"'), checks
           FROM playbook_edition WHERE edition = ?`,
        )
        .bind(current)
        .run();
      await plainDb
        .prepare("UPDATE material SET playbook_edition = 'old-edition' WHERE id = ?")
        .bind(materialId)
        .run();

      await recoverProcessing(env);
      await workflows.settle();

      expect(await materialOf(learner, materialId)).toMatchObject({
        status: "digestReady",
        textbookStatus: "done",
      });
      expect(
        (await plainDb
          .prepare("SELECT playbook_edition AS edition FROM material WHERE id = ?")
          .bind(materialId)
          .first<{ edition: string }>())!.edition,
      ).toBe(current);
    });

    it("keeps the pinned Playbook edition when it has every file of the current one", async () => {
      const { learner, materialId } = await olderMaterial();
      const pinned = async () =>
        (await plainDb
          .prepare("SELECT playbook_edition AS edition FROM material WHERE id = ?")
          .bind(materialId)
          .first<{ edition: string }>())!.edition;
      const before = await pinned();
      await plainDb
        .prepare(
          `INSERT INTO playbook_edition (edition, files, checks)
           SELECT 'older-standards', json_set(files, '$."content/standards/base.md"', 'changed'), checks
           FROM playbook_edition WHERE edition = ?`,
        )
        .bind(before)
        .run();
      await plainDb
        .prepare("UPDATE material SET playbook_edition = 'older-standards' WHERE id = ?")
        .bind(materialId)
        .run();

      await recoverProcessing(env);
      await workflows.settle();

      expect((await materialOf(learner, materialId)).status).toBe("digestReady");
      expect(await pinned()).toBe("older-standards");
    });

    it("leaves a finished Material with its saved flow as it is", async () => {
      const learner = await reusedLearner();
      const materialId = await upload(learner, await profileOf(learner), ["lesson.txt"]);
      await work();
      expect(await materialOf(learner, materialId)).toMatchObject({
        status: "digestReady",
        textbookStatus: "done",
      });
      await saveOlderFlow(materialId);
      const before = await flowOf(materialId);
      const runs = runsOf(materialId);

      await recoverProcessing(env);
      await workflows.settle();

      expect(await flowOf(materialId)).toEqual(before);
      expect(await upgradesOf(materialId)).toEqual([]);
      expect(runsOf(materialId)).toEqual(runs);
    });

    it("does not restart a Material of the current version whose run works", async () => {
      const learner = await reusedLearner();
      const materialId = await upload(learner, await profileOf(learner), ["lesson.txt"]);
      const before = await flowOf(materialId);
      const runs = runsOf(materialId);

      await recoverProcessing(env);
      await workflows.settle();

      expect(runsOf(materialId)).toEqual(runs);
      expect(await flowOf(materialId)).toEqual(before);
      expect(await upgradesOf(materialId)).toEqual([]);
    });
  });

  it("stops the Digest with an error when the stored text of a Source is gone, and asks no model", async () => {
    const learner = await reusedLearner();
    const materialId = await upload(learner, await profileOf(learner), ["lesson.txt"]);
    const first = await workflows.get(`material-${materialId}`);
    first.kill();
    const sourceId = (await materialOf(learner, materialId)).sources[0].id as string;
    await work();
    await plainDb
      .prepare("UPDATE material_flow SET snapshot = ? WHERE material_id = ?")
      .bind(
        JSON.stringify({
          value: "digest",
          status: "active",
          context: {
            awaiting: [],
            extracted: [sourceId],
            failed: [],
            failure: null,
            failedAt: null,
            textbook: null,
            autoRetries: 0,
          },
        }),
        materialId,
      )
      .run();
    await env.FILES.delete(`texts/${materialId}/${sourceId}.md`);
    vi.spyOn(console, "error").mockImplementation(() => {});
    models.calls = [];

    try {
      await recoverProcessing(env);
      await workflows.settle();
    } finally {
      vi.restoreAllMocks();
    }

    expect(models.calls).not.toContain("digest");
    expect(await materialOf(learner, materialId)).toMatchObject({
      status: "failed",
      errorReason: "Не удалось обработать материал",
    });
  });

  describe("an addition to «Учебник»", () => {
    afterEach(() => {
      delete env.APP_STARTED_AT;
      vi.restoreAllMocks();
    });

    const startedMinutesAgo = (minutes: number) =>
      String(Math.floor((Date.now() - minutes * 60_000) / 1000));
    const holderOf = async (profileId: string) =>
      (await plainDb
        .prepare("SELECT active_material_id AS id FROM profile WHERE id = ?")
        .bind(profileId)
        .first<{ id: string | null }>())!.id;
    const setHolder = (profileId: string, materialId: string | null) =>
      plainDb
        .prepare("UPDATE profile SET active_material_id = ? WHERE id = ?")
        .bind(materialId, profileId)
        .run();
    const setEdit = (materialId: string, status: "pending" | "done") =>
      plainDb
        .prepare("UPDATE material SET textbook_status = ? WHERE id = ?")
        .bind(status, materialId)
        .run();
    const flowContextOf = async (materialId: string) =>
      (
        JSON.parse(
          (await plainDb
            .prepare("SELECT snapshot FROM material_flow WHERE material_id = ?")
            .bind(materialId)
            .first<{ snapshot: string }>())!.snapshot,
        ) as { context: { autoRetries: number } }
      ).context;

    async function lesson(learner: Learner, profileId: string, file: string) {
      const materialId = await upload(learner, profileId, [file]);
      await work();
      return materialId;
    }

    /**
     * A lesson whose addition waits for its turn, behind a finished lesson that stands for a long
     * addition: it holds the queue and is still pending.
     */
    async function waitingLesson() {
      const learner = await reusedLearner();
      const profileId = await profileOf(learner);
      const before = await lesson(learner, profileId, "before.txt");
      await setEdit(before, "pending");
      await setHolder(profileId, before);
      const materialId = await lesson(learner, profileId, "lesson.txt");
      const run = await workflows.get(`material-${materialId}`);
      return { learner, profileId, before, materialId, run };
    }

    /** The app restarted and left a run that the engine calls alive, while nobody drives it. */
    function abandon(run: FakeInstance) {
      run.kill();
      vi.spyOn(run, "status").mockResolvedValue({ status: "running" });
      vi.spyOn(console, "warn").mockImplementation(() => {});
    }

    /** A lesson that holds the queue with such a run, and the next lesson that waits. */
    async function abandonedHolder() {
      const { learner, profileId, before, materialId, run } = await waitingLesson();
      const next = await lesson(learner, profileId, "next.txt");
      abandon(run);
      await setEdit(before, "done");
      await setHolder(profileId, materialId);
      return { learner, profileId, materialId, next };
    }

    it("gets a new run at the first look when nothing happened since the app start, and the next lesson follows", async () => {
      const { learner, profileId, materialId, next } = await abandonedHolder();
      await age(materialId, 10);
      env.APP_STARTED_AT = startedMinutesAgo(5);
      const nextRuns = runsOf(next);
      // The new run is not accepted once: the automatic retry is still there for it.
      models.queued.textbookEdit = ["DOWN", firstEdit];
      vi.spyOn(console, "error").mockImplementation(() => {});

      await recoverProcessing(env);
      await workflows.settle();

      expect(await runOf(materialId)).not.toBe(`material-${materialId}`);
      expect((await materialOf(learner, materialId)).textbookStatus).toBe("done");
      const retries = await plainDb
        .prepare(
          "SELECT COUNT(*) AS n FROM flow_transition WHERE material_id = ? AND to_state = 'textbookRetrying'",
        )
        .bind(materialId)
        .first<{ n: number }>();
      expect(retries!.n).toBe(1);
      expect((await materialOf(learner, next)).textbookStatus).toBe("done");
      expect(runsOf(next)).toEqual(nextRuns);
      expect(await holderOf(profileId)).toBeNull();
    });

    it("keeps a run with progress since the app start until it is quiet for 30 minutes", async () => {
      const { learner, materialId } = await abandonedHolder();
      env.APP_STARTED_AT = startedMinutesAgo(40);
      await age(materialId, 29);

      await recoverProcessing(env);
      expect(await runOf(materialId)).toBe(`material-${materialId}`);

      await age(materialId, 31);
      await recoverProcessing(env);
      await workflows.settle();
      expect(await runOf(materialId)).not.toBe(`material-${materialId}`);
      expect((await materialOf(learner, materialId)).textbookStatus).toBe("done");
    });

    it("keeps the run of a waiting lesson with old marks, and does not end it right after its turn", async () => {
      const { before, materialId, run } = await waitingLesson();
      abandon(run);
      await age(materialId, 600);
      env.APP_STARTED_AT = startedMinutesAgo(1);
      const runs = runsOf(materialId);

      await recoverProcessing(env);
      expect(runsOf(materialId)).toEqual(runs);

      await setEdit(before, "done");
      await finishTextbookEdit(env, before);
      await recoverProcessing(env);
      expect(runsOf(materialId)).toEqual(runs);
      expect(await runOf(materialId)).toBe(runs[0]);
    });

    it("starts a failed addition that is still pending again after 5 quiet minutes", async () => {
      models.queued.textbookEdit = ["DOWN", "DOWN"];
      vi.spyOn(console, "error").mockImplementation(() => {});
      const learner = await reusedLearner();
      const materialId = await lesson(learner, await profileOf(learner), "lesson.txt");
      expect((await materialOf(learner, materialId)).textbookStatus).toBe("failed");
      // The restart came before the edit was marked failed.
      await setEdit(materialId, "pending");
      const runs = runsOf(materialId);

      await age(materialId, 4);
      await recoverProcessing(env);
      expect(runsOf(materialId)).toEqual(runs);

      await age(materialId, 6);
      await recoverProcessing(env);
      await workflows.settle();
      expect(runsOf(materialId)).toHaveLength(2);
      expect((await materialOf(learner, materialId)).textbookStatus).toBe("done");
      expect((await flowContextOf(materialId)).autoRetries).toBe(0);
    });

    it("closes a finished addition that is still pending with no new run, and the next lesson follows", async () => {
      const learner = await reusedLearner();
      const profileId = await profileOf(learner);
      const materialId = await lesson(learner, profileId, "lesson.txt");
      // The restart came before the end of the run was written.
      await setEdit(materialId, "pending");
      await setHolder(profileId, materialId);
      const next = await lesson(learner, profileId, "next.txt");
      const runs = runsOf(materialId);

      await age(materialId, 4);
      await recoverProcessing(env);
      expect((await materialOf(learner, materialId)).textbookStatus).toBe("pending");

      await age(materialId, 6);
      await recoverProcessing(env);
      await workflows.settle();
      expect(await materialOf(learner, materialId)).toMatchObject({
        status: "digestReady",
        textbookStatus: "done",
      });
      expect(runsOf(materialId)).toEqual(runs);
      expect((await materialOf(learner, next)).textbookStatus).toBe("done");
      expect(await holderOf(profileId)).toBeNull();
    });

    it("is marked failed when the new run cannot start, and the queue is free", async () => {
      const { learner, profileId, materialId, next } = await abandonedHolder();
      await age(materialId, 31);
      vi.spyOn(console, "error").mockImplementation(() => {});
      vi.spyOn(workflows, "create").mockRejectedValueOnce(new Error("no Workflows"));

      await recoverProcessing(env);
      await workflows.settle();

      expect(await materialOf(learner, materialId)).toMatchObject({
        status: "digestReady",
        textbookStatus: "failed",
      });
      expect((await chatOf(learner, materialId)).at(-1)).toBe("Реплика: Учебник не дополнен");
      expect((await materialOf(learner, next)).textbookStatus).toBe("done");
      expect(await holderOf(profileId)).toBeNull();

      expect((await learner.call(`/materials/${materialId}/retry`, post())).status).toBe(200);
      await workflows.settle();
      expect((await materialOf(learner, materialId)).textbookStatus).toBe("done");
    });

    it("gets its turn when a restart cut the hand-over", async () => {
      const { learner, profileId, before, materialId } = await waitingLesson();
      // The holder is done and the queue is free, but the waiting run got no word.
      await setEdit(before, "done");
      await setHolder(profileId, null);
      const runs = runsOf(materialId);

      await recoverProcessing(env);
      await workflows.settle();

      expect((await materialOf(learner, materialId)).textbookStatus).toBe("done");
      expect(runsOf(materialId)).toEqual(runs);
    });
  });

  describe("a run that the engine calls alive", () => {
    /**
     * A Material in the Digest whose run the engine reports as "running" while nobody drives it,
     * its flow last changed `idleMinutes` ago.
     */
    async function zombie(state: string, idleMinutes: number) {
      const learner = await reusedLearner();
      const materialId = await upload(learner, await profileOf(learner), ["lesson.txt"]);
      const first = await workflows.get(`material-${materialId}`);
      first.kill();
      const sourceId = (await materialOf(learner, materialId)).sources[0].id as string;
      await work();
      const snapshot = {
        value: state,
        status: "active",
        context: {
          awaiting: state === "extracting" ? [sourceId] : [],
          extracted: state === "extracting" ? [] : [sourceId],
          failed: [],
          failure: null,
          failedAt: null,
          textbook: null,
          autoRetries: 0,
        },
      };
      await plainDb
        .prepare("UPDATE material_flow SET snapshot = ? WHERE material_id = ?")
        .bind(JSON.stringify(snapshot), materialId)
        .run();
      // The upload left progress marks too: the run is quiet since `idleMinutes` ago.
      await age(materialId, idleMinutes);
      vi.spyOn(first, "status").mockResolvedValue({ status: "running" });
      return { learner, materialId, first };
    }

    afterEach(() => vi.restoreAllMocks());

    it("is ended and replaced after 30 minutes with no progress, with a warning", async () => {
      const { learner, materialId } = await zombie("digest", 31);
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

      await recoverProcessing(env);
      await workflows.settle();

      expect(warn).toHaveBeenCalledWith(
        "Ending a run that looks alive but made no progress",
        expect.objectContaining({ materialId, status: "running", idleMinutes: 31 }),
      );
      expect(await runOf(materialId)).not.toBe(`material-${materialId}`);
      expect((await materialOf(learner, materialId)).status).toBe("digestReady");
    });

    it("also goes on from an automatic retry", async () => {
      const { learner, materialId } = await zombie("retrying", 45);
      vi.spyOn(console, "warn").mockImplementation(() => {});

      await recoverProcessing(env);
      await workflows.settle();

      expect(await runOf(materialId)).not.toBe(`material-${materialId}`);
      expect((await materialOf(learner, materialId)).status).toBe("digestReady");
    });

    it("is left as it is before 30 minutes", async () => {
      const { materialId } = await zombie("digest", 20);
      const runs = runsOf(materialId);

      await recoverProcessing(env);

      expect(runsOf(materialId)).toEqual(runs);
      expect(await runOf(materialId)).toBe(runs[0]);
    });

    it("is left as it is when a model call or a check report is newer than 30 minutes", async () => {
      const { materialId } = await zombie("digest", 90);
      await plainDb
        .prepare(
          "INSERT INTO model_call (id, material_id, role, step, model, created_at) VALUES (?, ?, 'worker', 'digest', 'm', ?)",
        )
        .bind(crypto.randomUUID(), materialId, Date.now() - 5 * 60_000)
        .run();
      const runs = runsOf(materialId);

      await recoverProcessing(env);
      expect(runsOf(materialId)).toEqual(runs);

      await plainDb.prepare("DELETE FROM model_call WHERE material_id = ?").bind(materialId).run();
      await plainDb
        .prepare(
          "INSERT INTO check_report (id, material_id, kind, round, passed, findings, created_at) VALUES (?, ?, 'codeChecks', 0, 1, '[]', ?)",
        )
        .bind(crypto.randomUUID(), materialId, Date.now() - 5 * 60_000)
        .run();
      await recoverProcessing(env);
      expect(runsOf(materialId)).toEqual(runs);
    });

    it("is replaced while the Sources are read once their result has waited for long", async () => {
      const { learner, materialId } = await zombie("extracting", 600);

      await recoverProcessing(env);
      await workflows.settle();

      expect(await runOf(materialId)).not.toBe(`material-${materialId}`);
      expect((await materialOf(learner, materialId)).status).toBe("digestReady");
    });

    it("fails the Material with the reason of the restart when the new run cannot start", async () => {
      const { learner, materialId } = await zombie("digest", 40);
      vi.spyOn(console, "warn").mockImplementation(() => {});
      vi.spyOn(workflows, "create").mockRejectedValueOnce(new Error("no Workflows"));

      await recoverProcessing(env);

      expect(await materialOf(learner, materialId)).toMatchObject({
        status: "failed",
        errorReason: "Обработка прервалась из-за перезапуска",
      });
    });

    it("is found by a request, at most once every 5 minutes", async () => {
      const { learner, materialId } = await zombie("digest", 20);
      vi.spyOn(console, "warn").mockImplementation(() => {});
      // 11 minutes later the run has idled for 31 minutes.
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(Date.now() + 11 * 60_000);
      const now = Date.now();

      const first = lookForProcessingToResume(env, now);
      expect(first).not.toBeNull();
      await first;
      await workflows.settle();
      expect(await runOf(materialId)).not.toBe(`material-${materialId}`);
      expect((await materialOf(learner, materialId)).status).toBe("digestReady");

      expect(lookForProcessingToResume(env, now + 2 * 60_000)).toBeNull();
      await lookForProcessingToResume(env, now + 6 * 60_000);
    });
  });
});

// --- Textbook ---------------------------------------------------------------------------------

/** A Textbook edit; lists left out are empty. */
const edit = (operations: Record<string, unknown> = {}) =>
  JSON.stringify({
    createTopics: [],
    createEntries: [],
    updateEntries: [],
    upsertAngles: [],
    removeAngles: [],
    links: [],
    ...operations,
  });
const example = { target: "Hablé con Ana.", translation: "Я поговорил с Аней." };
/** The view of a new sheet. */
const sheetView = {
  kind: "table",
  table: { columns: ["Форма"], rows: [[{ segments: [{ text: "-é", changed: true }] }]] },
};
/** Creates Topic «Прошедшие времена» with Entry «Окончания» (E1) and its Angle. */
const firstEdit = edit({
  createTopics: [{ ref: "nt1", section: "grammar", title: "Прошедшие времена" }],
  createEntries: [
    {
      ref: "ne1",
      topic: "nt1",
      title: "Окончания",
      rule: ["У глаголов на -ar окончание -é."],
      view: sheetView,
      table: null,
      examples: [example],
    },
  ],
  upsertAngles: [{ entry: "ne1", heading: "Через таблицу", text: "Смотрим на окончание." }],
});
const textbookOf = (learner: Learner, profileId: string) =>
  learner.json(`/profiles/${profileId}/textbook`);
/** Entries of the Textbook as «title: Angle headings». */
const entriesOf = async (learner: Learner, profileId: string) =>
  (
    (await textbookOf(learner, profileId)) as {
      sections: {
        topics: { entries: { title: string; angles: { heading: string }[] }[] }[];
      }[];
    }
  ).sections.flatMap((s) =>
    s.topics.flatMap((t) =>
      t.entries.map((e) => `${e.title}: ${e.angles.map((a) => a.heading).join(", ")}`),
    ),
  );

/** Every key anywhere in a JSON value. */
const keysOf = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.flatMap(keysOf)
    : value && typeof value === "object"
      ? Object.entries(value).flatMap(([k, v]) => [k, ...keysOf(v)])
      : [];

/**
 * Processes a Material again from the Source texts it has: a new run of its Workflow. The product
 * has no button for it yet; the Textbook edit must handle it already (#62).
 */
async function processAgain(learner: Learner, materialId: string) {
  const material = await materialOf(learner, materialId);
  const instance = await workflows.create({ id: `material-${materialId}`, params: { materialId } });
  for (const s of material.sources as { id: string }[])
    await instance.sendEvent({ type: `source-${s.id}`, payload: {} });
  await workflows.settle();
}

describe("Учебник", () => {
  it("adds the Digest to the Textbook, says so in the Chat, and shows no sources", async () => {
    models.queued.textbookEdit = [firstEdit];
    const learner = await reusedLearner();
    const profileId = await profileOf(learner);
    expect(await textbookOf(learner, profileId)).toEqual({ sections: [] });
    const materialId = await upload(learner, profileId, ["lesson.txt"]);
    await work();

    expect(await materialOf(learner, materialId)).toMatchObject({
      status: "digestReady",
      textbookStatus: "done",
    });
    expect(await chatOf(learner, materialId)).toEqual([
      "Реплика: Материал принят",
      "Реплика: Исходник прочитан",
      "Реплика: Конспект готов",
      "Реплика: Учебник дополнен",
    ]);
    // The fallback line names the Entries; the fake model echoes only the event.
    const chatRequest = models.requests.filter((r) => r.role === "chat").at(-1)!;
    expect(chatRequest.user).toContain("«Окончания»");
    expect(chatRequest.system).toContain("## Местные варианты языка");

    const textbook = await textbookOf(learner, profileId);
    expect(textbook.sections).toHaveLength(1);
    expect(textbook.sections[0]).toMatchObject({
      key: "grammar",
      title: "Грамматика",
      topics: [
        {
          title: "Прошедшие времена",
          entries: [
            {
              title: "Окончания",
              examples: [example],
              angles: [{ heading: "Через таблицу", text: "Смотрим на окончание." }],
              seeAlso: [],
            },
          ],
        },
      ],
    });
    // No Material, Source or timecode: only what the Learner reads.
    expect(keysOf(textbook).filter((k) => /material|source|time|lesson/i.test(k))).toEqual([]);
    expect(JSON.stringify(textbook)).not.toContain(materialId);
    expect(await learner.json(`/materials/${materialId}/textbook-entries`)).toEqual({
      items: [textbook.sections[0].topics[0].entries[0].id],
    });
  });

  it("gives each rule a short mistake name, else its title", async () => {
    models.queued.textbookEdit = [
      edit({
        createTopics: [{ ref: "nt1", section: "grammar", title: "Предлоги" }],
        createEntries: ["Por и para", "Место"].map((title, i) => ({
          ref: `ne${i + 1}`,
          topic: "nt1",
          title,
          ...(i === 0 ? { mistakeName: "Путает por и para" } : {}),
          rule: ["Правило урока."],
          view: sheetView,
          table: null,
          examples: [example],
        })),
      }),
    ];
    const learner = await reusedLearner();
    const profileId = await profileOf(learner);
    await upload(learner, profileId, ["lesson.txt"]);
    await work();

    const rules = await plainDb
      .prepare(
        "SELECT e.title, e.mistake_name AS name FROM textbook_entry e JOIN textbook_topic t ON t.id = e.topic_id WHERE t.profile_id = ? ORDER BY e.title",
      )
      .bind(profileId)
      .all();
    expect(rules.results).toEqual([
      { title: "Por и para", name: "Путает por и para" },
      { title: "Место", name: "Место" },
    ]);
  });

  it("changes «Учебник» with GPT-6.2 Sol, with no Source text, in 3 requests for the lesson", async () => {
    models.queued.textbookEdit = [firstEdit];
    const learner = await reusedLearner();
    const materialId = await upload(learner, await profileOf(learner), ["lesson.txt"]);
    await work();

    // No fix and no extra Entry: the check of the files, «Конспект» and one change of «Учебник».
    const lessonRequests = models.requests.filter((r) => r.role !== "chat");
    expect(lessonRequests.map((r) => r.role)).toEqual(["relevance", "digest", "textbookEdit"]);
    const request = lessonRequests.at(-1)!;
    expect(request.model).toBe("gpt-6.2-sol");
    expect(request.body).toMatchObject({
      reasoning_effort: "medium",
      prompt_cache_key: materialId,
    });
    expect(request.user).not.toContain(BODY);
    expect(request.user).toContain("Hablé con Ana."); // the Digest it works from
  });

  /** «Окончания» (E1) and, in a Topic that the Digest does not name, «Место» (E2). */
  const twoTopics = edit({
    createTopics: [
      { ref: "nt1", section: "grammar", title: "Прошедшие времена" },
      { ref: "nt2", section: "grammar", title: "Предлоги" },
    ],
    createEntries: ["Окончания", "Место"].map((title, i) => ({
      ref: `ne${i + 1}`,
      topic: `nt${i + 1}`,
      title,
      rule: ["Правило урока."],
      view: sheetView,
      table: null,
      examples: [example],
    })),
  });
  const hiddenAngle = { entry: "E2", heading: "Где", text: "Где стоит предмет." };

  it.each([
    ["asks for it", edit({ needEntries: ["E2"], upsertAngles: [hiddenAngle] })],
    ["changes it from its contents line alone", edit({ upsertAngles: [hiddenAngle] })],
  ])(
    "sends an Entry in one more request, and only once, when the model %s",
    async (_how, answer) => {
      const learner = await signUp({ team: true });
      const profileId = await profileOf(learner);
      models.queued.textbookEdit = [twoTopics];
      await upload(learner, profileId, ["one.txt"]);
      await work();

      models.reset();
      // The second answer is the same: what it asks for again brings no third request.
      models.answers.textbookEdit = () => answer;
      const materialId = await upload(learner, profileId, ["two.txt"]);
      await work();

      const requests = models.requests.filter((r) => r.role === "textbookEdit");
      expect(requests).toHaveLength(2);
      const [first, second] = requests;
      // The contents list names every Entry; only the one that the Digest names is in full.
      expect(first!.user).toContain("- E2 «Место»");
      expect(first!.user).toContain("### E1 «Окончания»");
      expect(first!.user).not.toContain("### E2");
      // The extra request keeps the first messages, so it reads them from the prompt cache.
      expect(second!.body.messages.slice(0, -1)).toEqual(first!.body.messages);
      expect(second!.body.messages.at(-1)!.content).toContain("### E2 «Место»");
      expect(await entriesOf(learner, profileId)).toEqual(["Окончания: ", "Место: Где"]);
      const { items } = await learner.json<MaterialCostList>("/team/costs");
      const { steps } = items.find((m) => m.materialId === materialId)!;
      expect(steps.find((s) => s.step === "textbookEdit")).toMatchObject({ calls: 2 });
    },
  );

  describe("a lesson saved with mistakes", () => {
    const WRONG = ["Yo hablo ayer.", "Yo como ayer."];
    const [quoted, crossed] = WRONG;
    const oldView = {
      kind: "correction",
      corrections: [
        { wrong: crossed, right: { segments: [{ text: "Yo comí ayer.", changed: false }] } },
      ],
    };
    const RULE = "У глаголов на -ar окончание -é.";
    const oldRules = [`${RULE} Не говорите «${quoted}».`];

    /** A processed lesson with its sheet, both rewritten as the app saved them before. */
    async function saved() {
      models.queued.textbookEdit = [firstEdit];
      const learner = await reusedLearner();
      const profileId = await profileOf(learner);
      const materialId = await upload(learner, profileId, ["lesson.txt"]);
      await work();
      const lesson = (await learner.json(`/materials/${materialId}/digest`)) as Digest;
      const old = JSON.stringify({
        ...lesson,
        blocks: [{ ...lesson.blocks[0], rules: oldRules }],
        mistakes: [{ wrong: quoted, right: "Yo hablé ayer." }],
      });
      const entry = "SELECT entry_id FROM textbook_entry_source WHERE material_id = ?";
      await env.DB.batch([
        env.DB.prepare("UPDATE material_digest SET digest = ? WHERE material_id = ?").bind(
          old,
          materialId,
        ),
        env.DB.prepare(
          `UPDATE textbook_entry SET rule = ?, view_json = ? WHERE id IN (${entry})`,
        ).bind(JSON.stringify(oldRules), JSON.stringify(oldView), materialId),
        env.DB.prepare("UPDATE textbook_angle SET text = ? WHERE material_id = ?").bind(
          `Нельзя сказать «${crossed}».`,
          materialId,
        ),
      ]);
      return { learner, profileId, materialId };
    }
    const storedRules = async (materialId: string) => {
      const row = await env.DB.prepare(
        "SELECT rule FROM textbook_entry JOIN textbook_entry_source ON entry_id = id WHERE material_id = ?",
      )
        .bind(materialId)
        .first<{ rule: string }>();
      return JSON.parse(row!.rule) as string[];
    };

    it("opens without them, with no model call and no new row", async () => {
      const { learner, profileId, materialId } = await saved();
      models.reset();

      const lesson = await learner.json(`/materials/${materialId}/digest`);
      const textbook = await textbookOf(learner, profileId);

      expect(keysOf(lesson)).not.toContain("mistakes");
      expect((lesson as Digest).blocks[0]!.rules).toEqual([RULE]);
      for (const wrong of WRONG) {
        expect(JSON.stringify(lesson)).not.toContain(wrong);
        expect(JSON.stringify(textbook)).not.toContain(wrong);
      }
      // The sheet has a simple table: its example, then the right phrase with no translation.
      expect(keysOf(textbook)).not.toContain("corrections");
      expect(JSON.stringify(textbook)).toContain(
        '{"segments":[{"text":"Yo comí ayer.","changed":false}]},{"segments":[{"text":"","changed":false}]}',
      );
      expect(models.calls).toEqual([]);
      expect(await storedRules(materialId)).toEqual(oldRules);
    });

    it("saves the cleaned sheet when a «Учебник» change saves it", async () => {
      const { learner, profileId, materialId } = await saved();
      models.queued.textbookEdit = [
        edit({ upsertAngles: [{ entry: "E1", heading: "Иначе", text: "Окончание ударное." }] }),
      ];

      await upload(learner, profileId, ["two.txt"]);
      await work();

      expect(await storedRules(materialId)).toEqual([RULE]);
      expect(await entriesOf(learner, profileId)).toEqual(["Окончания: Иначе"]);
    });

    it("is saved without them when its Processing started before", async () => {
      const learner = await reusedLearner();
      const materialId = await upload(learner, await profileOf(learner), ["lesson.txt"]);
      await work();
      const { noLanguage: _, ...written } = JSON.parse(digest());
      const draft = {
        ...written,
        words: [],
        blocks: [{ ...written.blocks[0], rules: oldRules, view: oldView }],
        mistakes: [{ wrong: quoted, right: "Yo hablé ayer." }],
      };

      await saveDigest(env, materialId, draft, [], false);

      const lesson = (await learner.json(`/materials/${materialId}/digest`)) as Digest;
      const row = await env.DB.prepare("SELECT digest FROM material_digest WHERE material_id = ?")
        .bind(materialId)
        .first<{ digest: string }>();
      expect(JSON.parse(row!.digest)).toEqual(lesson);
      expect(keysOf(lesson)).not.toContain("mistakes");
      expect(lesson.blocks[0]!.view!.kind).not.toBe("correction");
      for (const wrong of WRONG) expect(row!.digest).not.toContain(wrong);
    });
  });

  /** What 1000 tokens in and 500 out cost on each model, in millionths of a dollar. */
  const PRICE_OF_CALL: Record<string, number> = {
    "gpt-6.2-sol": 7000,
    "deepseek-ai/DeepSeek-V4.1-Flash": 500,
  };

  it("records role, step, model, tokens and price of every call; they add up", async () => {
    models.queued.textbookEdit = [firstEdit];
    const learner = await signUp({ team: true });
    const materialId = await upload(learner, await profileOf(learner), ["lesson.txt"]);
    await work();

    const { items } = await learner.json<MaterialCostList>("/team/costs");
    const cost = items.find((m) => m.materialId === materialId)!;
    expect(cost.calls).toHaveLength(models.calls.length);
    expect(cost.calls.map((c) => `${c.role}:${c.step}`).sort()).toEqual(
      [
        "tutor:relevance",
        "tutor:digest",
        "tutor:textbookEdit",
        ...Array.from({ length: 4 }, () => "tutor:chat"),
      ].sort(),
    );
    for (const c of cost.calls) {
      expect(c).toMatchObject({ inputTokens: 1000, outputTokens: 500 });
      expect(c.costMicroUsd).toBe(PRICE_OF_CALL[c.model]);
    }
    const sum = (xs: { costMicroUsd: number }[]) => xs.reduce((n, x) => n + x.costMicroUsd, 0);
    expect(cost.costMicroUsd).toBe(sum(cost.calls));
    expect(sum(cost.steps)).toBe(cost.costMicroUsd);
    // A new lesson has no «Версии» table.
    expect(cost.versions).toEqual([]);
  });

  it("tries the change of «Учебник» once more when OpenAI gives no answer, then «Повторить» adds it", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    // No answer, and none after the automatic retry.
    models.queued.textbookEdit = ["DOWN", "DOWN"];
    const learner = await reusedLearner();
    const profileId = await profileOf(learner);
    const first = await upload(learner, profileId, ["one.txt"]);
    await work();

    expect(await materialOf(learner, first)).toMatchObject({
      status: "digestReady",
      textbookStatus: "failed",
    });
    expect(models.calls.filter((r) => r === "textbookEdit")).toHaveLength(2);
    expect(await textbookOf(learner, profileId)).toEqual({ sections: [] });
    expect((await chatOf(learner, first)).slice(-2)).toEqual([
      "Реплика: Учебник, повторю сам",
      "Реплика: Учебник не дополнен",
    ]);
    expect((await learner.json(`/materials/${first}/digest`)).about).toBeTruthy();

    // The next Material is not held up by it.
    const second = await upload(learner, profileId, ["two.txt"]);
    await work();
    expect((await materialOf(learner, second)).textbookStatus).toBe("done");

    models.queued.textbookEdit = [firstEdit];
    const digests = models.calls.filter((r) => r === "digest").length;
    expect((await learner.call(`/materials/${first}/retry`, post())).status).toBe(200);
    await workflows.settle();
    expect((await materialOf(learner, first)).textbookStatus).toBe("done");
    expect(models.calls.filter((r) => r === "digest")).toHaveLength(digests);
    expect(await entriesOf(learner, profileId)).toEqual(["Окончания: Через таблицу"]);
  });

  /** A rule that points to a Topic that does not exist. */
  const lostEntry = {
    ref: "ne2",
    topic: "T9",
    title: "Предлоги",
    rule: ["После глагола часто стоит предлог."],
    view: sheetView,
    table: null,
    examples: [{ target: "Hablé con mi madre.", translation: "Я поговорил с мамой." }],
  };
  /** `firstEdit` with a second rule, which the Code Checks find wrong. */
  const editWithWrong = edit({
    ...JSON.parse(firstEdit),
    createEntries: [
      ...(JSON.parse(firstEdit) as { createEntries: object[] }).createEntries,
      lostEntry,
    ],
  });
  const SKIPPED_LINE = "Не добавил из урока: «Предлоги». Остальное на месте.";
  const anyMessage = expect.objectContaining({ role: "user" });
  const wordsOf = async (learner: Learner, profileId: string) =>
    (
      await learner.json<{ topics: { words: { word: string }[] }[] }>(
        `/profiles/${profileId}/dictionary`,
      )
    ).topics.flatMap((t) => t.words.map((w) => w.word));
  const oneWord = lessonWords({ word: "charlar", translation: "болтать" });

  it("asks only for the wrong operation, and removes it when the fixes leave it wrong", async () => {
    models.queued.digest = [oneWord];
    models.queued.textbookEdit = [editWithWrong];
    models.answers.textbookFix = () => editWithWrong;
    const learner = await reusedLearner();
    const profileId = await profileOf(learner);
    const materialId = await upload(learner, profileId, ["lesson.txt"]);
    await work();

    const first = models.requests.find((r) => r.role === "textbookEdit")!;
    const request = models.requests.find((r) => r.role === "textbookFix")!;
    // The fix is the writing call with one more message and, before it, the narrow shape: it keeps
    // the first messages, so it reads them from the prompt cache.
    const format = expect.objectContaining({ name: "textbook_edit_fix" });
    expect(request.body).toEqual({
      ...first.body,
      input: [...first.body.input!, { type: "configuration_update", text: { format } }, anyMessage],
      messages: [...first.body.messages, anyMessage],
    });
    const sent = request.user.split("Операции с ошибками:\n\n")[1]!;
    expect(sent).toContain("Предлоги");
    expect(sent).not.toContain("Через таблицу");
    expect(request.system).toContain("## Местные варианты языка");
    expect(models.calls.filter((r) => r === "textbookFix")).toHaveLength(2);
    expect((await materialOf(learner, materialId)).textbookStatus).toBe("done");
    expect(await entriesOf(learner, profileId)).toEqual(["Окончания: Через таблицу"]);
    expect(await wordsOf(learner, profileId)).toEqual(["charlar"]);
    expect((await chatOf(learner, materialId)).slice(-2)).toEqual([
      "Реплика: Учебник дополнен",
      SKIPPED_LINE,
    ]);
  });

  it("ends an attempt that started before the release as it did then", async () => {
    // The first attempt replays the run id as a release before trimming saved it.
    savedSteps.set("-textbook-run", JSON.stringify(crypto.randomUUID()));
    models.queued.digest = [oneWord];
    models.answers.textbookEdit = () => editWithWrong;
    models.answers.textbookFix = () => editWithWrong;
    const learner = await reusedLearner();
    const profileId = await profileOf(learner);
    const materialId = await upload(learner, profileId, ["lesson.txt"]);
    await work();

    // It stops; the automatic retry is a new attempt and adds the correct part.
    expect((await chatOf(learner, materialId)).slice(-3)).toEqual([
      "Реплика: Учебник, повторю сам",
      "Реплика: Учебник дополнен",
      SKIPPED_LINE,
    ]);
    expect(await wordsOf(learner, profileId)).toEqual(["charlar"]);
  });

  it("adds the words of a lesson when no rule of the edit is left", async () => {
    const lost = edit({ createEntries: [lostEntry] });
    models.queued.digest = [oneWord];
    models.answers.textbookEdit = () => lost;
    models.answers.textbookFix = () => lost;
    const learner = await reusedLearner();
    const profileId = await profileOf(learner);
    const materialId = await upload(learner, profileId, ["lesson.txt"]);
    await work();

    expect((await materialOf(learner, materialId)).textbookStatus).toBe("done");
    expect(await entriesOf(learner, profileId)).toEqual([]);
    expect(await wordsOf(learner, profileId)).toEqual(["charlar"]);
  });

  it("makes no more D1 round trips than the limit from signing up to the finished Textbook", async () => {
    // Measured: 91 round trips for one Learner, one Profile and one Material with one Source, with
    // every Workflow step and the Chat counted. The limit is that number plus about 10 %. It
    // counts calls, not seconds, so the load of the machine does not change it. A new extra call
    // in any step fails the test: cut the call, and lower the numbers when a cut makes room.
    const MEASURED = 91;
    const LIMIT = 100;
    models.queued.textbookEdit = [firstEdit];
    const total = () => [...d1Calls.values()].reduce((sum, calls) => sum + calls, 0);
    const before = total();
    const learner = await signUp();
    const profileId = await profileOf(learner);
    const materialId = await upload(learner, profileId, ["lesson.txt"]);
    await work();
    expect(await materialOf(learner, materialId)).toMatchObject({ textbookStatus: "done" });
    const used = total() - before;
    expect(used, `measured ${MEASURED}, limit ${LIMIT}`).toBeLessThanOrEqual(LIMIT);
  });

  it("edits the Textbook one Material at a time, in upload order", async () => {
    const learner = await reusedLearner();
    const profileId = await profileOf(learner);
    const first = await upload(learner, profileId, ["first.txt"]);
    const second = await upload(learner, profileId, ["second.txt"]);
    const jobs = [(await claim())!, (await claim())!];
    const byFile = (name: string) => jobs.find((j) => j.fileName === name)!;

    // The second Digest is ready first; its Textbook edit still waits for the first.
    models.queued.digest = [digest("Про второй материал."), digest("Про первый материал.")];
    expect((await complete(byFile("second.txt"), "success")).status).toBe(204);
    await workflows.settle();
    expect(await materialOf(learner, second)).toMatchObject({
      status: "digestReady",
      textbookStatus: "pending",
    });
    expect(models.calls).not.toContain("textbookEdit");

    expect((await complete(byFile("first.txt"), "success")).status).toBe(204);
    await workflows.settle();
    const order = models.requests
      .filter((r) => r.role === "textbookEdit")
      .map((r) => (r.user.includes("Про первый") ? "first" : "second"));
    expect(order).toEqual(["first", "second"]);
    for (const id of [first, second])
      expect((await materialOf(learner, id)).textbookStatus).toBe("done");
  });

  it("goes on with the next Material's edit when OpenAI gives no answer for the first one", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    models.answers.textbookEdit = (user) => (user.includes("Про первый") ? "DOWN" : firstEdit);
    models.queued.digest = [digest("Про первый материал."), digest("Про второй материал.")];
    const learner = await reusedLearner();
    const profileId = await profileOf(learner);
    const first = await upload(learner, profileId, ["first.txt"]);
    const second = await upload(learner, profileId, ["second.txt"]);
    await work();

    expect((await materialOf(learner, first)).textbookStatus).toBe("failed");
    expect((await materialOf(learner, second)).textbookStatus).toBe("done");
    // Only the second Material's edit went in.
    expect(await entriesOf(learner, profileId)).toEqual(["Окончания: Через таблицу"]);
    const sources = await learner.json(`/materials/${first}/textbook-entries`);
    expect(sources).toEqual({ items: [] });
  });

  it("takes a deleted Material out of the Textbook without the model", async () => {
    const learner = await reusedLearner();
    const profileId = await profileOf(learner);
    models.queued.textbookEdit = [firstEdit];
    const first = await upload(learner, profileId, ["one.txt"]);
    await work();
    // The second gives «Окончания» its own Angle and adds an Entry only it holds.
    models.queued.textbookEdit = [
      edit({
        createEntries: [
          {
            ref: "ne1",
            topic: "T1",
            title: "Наречия времени",
            rule: ["Ayer — вчера."],
            view: sheetView,
            table: null,
            examples: [example],
          },
        ],
        upsertAngles: [{ entry: "E1", heading: "Через время", text: "Смотрим, когда это было." }],
      }),
    ];
    const second = await upload(learner, profileId, ["two.txt"]);
    await work();
    expect(await entriesOf(learner, profileId)).toEqual([
      "Окончания: Через таблицу, Через время",
      "Наречия времени: ",
    ]);

    const calls = models.calls.length;
    expect((await learner.call(`/materials/${second}`, { method: "DELETE" })).status).toBe(204);
    expect(await entriesOf(learner, profileId)).toEqual(["Окончания: Через таблицу"]);
    expect(models.calls).toHaveLength(calls);

    expect((await learner.call(`/materials/${first}`, { method: "DELETE" })).status).toBe(204);
    expect(await textbookOf(learner, profileId)).toEqual({ sections: [] });
  });

  it("replaces the Angles of a Material processed again instead of adding second ones", async () => {
    const learner = await reusedLearner();
    const profileId = await profileOf(learner);
    models.queued.textbookEdit = [firstEdit];
    const materialId = await upload(learner, profileId, ["one.txt"]);
    await work();

    models.queued.digest = [digest("Новый пересказ урока.")];
    models.queued.textbookEdit = [
      edit({ upsertAngles: [{ entry: "E1", heading: "По-новому", text: "Иначе." }] }),
    ];
    await processAgain(learner, materialId);

    expect((await learner.json(`/materials/${materialId}/digest`)).about).toBe(
      "Новый пересказ урока.",
    );
    const request = models.requests.filter((r) => r.role === "textbookEdit").at(-1)!;
    expect(request.user).toContain("# Прежний Конспект этого материала");
    expect(request.user).toContain("(Ракурс этого материала)");
    expect(await entriesOf(learner, profileId)).toEqual(["Окончания: По-новому"]);
  });
});

describe("Словарь", () => {
  /** A word as the Tutor sends it; strict mode writes null for a missing optional field. */
  const word = (fields: Record<string, string>) => ({
    article: null,
    preposition: null,
    example: null,
    ...fields,
  });
  const home = (fields: Record<string, string>) => word({ topic: "Дом и быт", ...fields });
  const talk = (fields: Record<string, string>) => word({ topic: "Мысли и речь", ...fields });
  const dictionaryOf = (learner: Learner, profileId: string) =>
    learner.json(`/profiles/${profileId}/dictionary`);
  /** The Dictionary without the ids. */
  const topicsOf = async (learner: Learner, profileId: string) =>
    (
      (await dictionaryOf(learner, profileId)) as {
        topics: { title: string; words: { word: string }[] }[];
      }
    ).topics.map((t) => ({ title: t.title, words: t.words.map((w) => ({ ...w, id: undefined })) }));
  /** The Topics with the words in each. */
  const namesOf = async (learner: Learner, profileId: string) =>
    (await topicsOf(learner, profileId)).map((t) => [t.title, t.words.map((w) => w.word)]);

  const firstWords = lessonWords(
    home({ word: "la mesa", article: "la", translation: "стол" }),
    talk({ word: "charlar", translation: "говорить" }),
  );
  const secondWords = [
    word({ topic: "Мебель", word: "Mesa", article: "la", translation: "Стол, таблица" }),
    talk({
      word: "charlar",
      translation: "говорить",
      preposition: "con",
      example: "Charlé con Ana",
    }),
    home({ word: "silla", article: "la", translation: "стул" }),
  ];

  it("keeps one record of a word, as the first lesson gave it, and forgets a deleted lesson", async () => {
    const learner = await reusedLearner();
    const profileId = await profileOf(learner);
    expect(await dictionaryOf(learner, profileId)).toEqual(EMPTY_DICTIONARY);
    models.queued.digest = [firstWords];
    const first = await upload(learner, profileId, ["one.txt"]);
    await work();
    expect(await topicsOf(learner, profileId)).toEqual([
      { title: "Мысли и речь", words: [{ word: "charlar", translation: "говорить" }] },
      { title: "Дом и быт", words: [{ word: "mesa", article: "la", translation: "стол" }] },
    ]);

    // The lesson gives two of the words again, with other fields.
    models.queued.digest = [lessonWords(...secondWords)];
    const second = await upload(learner, profileId, ["two.txt"]);
    await work({}, { "two.txt": `${BODY}\nCharlé con Ana.` });
    const charlar = { word: "charlar", translation: "говорить" };
    const mesa = { word: "mesa", article: "la", translation: "стол" };
    expect(await topicsOf(learner, profileId)).toEqual([
      { title: "Мысли и речь", words: [charlar] },
      { title: "Дом и быт", words: [mesa, { word: "silla", article: "la", translation: "стул" }] },
    ]);
    // Only what the Learner reads: no lesson.
    const dictionary = await dictionaryOf(learner, profileId);
    expect(keysOf(dictionary).filter((k) => /material|source|lesson/i.test(k))).toEqual([]);
    expect(JSON.stringify(dictionary)).not.toContain(first);

    expect((await learner.call(`/materials/${second}`, { method: "DELETE" })).status).toBe(204);
    expect(await topicsOf(learner, profileId)).toEqual([
      { title: "Мысли и речь", words: [charlar] },
      { title: "Дом и быт", words: [mesa] },
    ]);

    expect((await learner.call(`/materials/${first}`, { method: "DELETE" })).status).toBe(204);
    expect(await dictionaryOf(learner, profileId)).toEqual(EMPTY_DICTIONARY);
  });

  /** An answer with these words, each with the Topic the Tutor names. */
  const lesson = (...words: [word: string, topic: string][]) =>
    lessonWords(...words.map(([w, topic]) => word({ word: w, topic, translation: "перевод" })));

  it("shows «Разобрать», the general Topics and those of life, in the order of the list", async () => {
    const learner = await reusedLearner();
    const profileId = await profileOf(learner);
    models.queued.digest = [
      lesson(
        ["lluvia", "Природа и погода"],
        ["mano", "Тело и внешность"],
        ["entre", "Место и движение"],
        // A name outside the list, and no name.
        ["silla", "Мебель"],
        ["banco", ""],
      ),
    ];
    await upload(learner, profileId, ["one.txt"]);
    await work();

    expect(await namesOf(learner, profileId)).toEqual([
      ["Разобрать", ["banco", "silla"]],
      ["Место и движение", ["entre"]],
      ["Тело и внешность", ["mano"]],
      ["Природа и погода", ["lluvia"]],
    ]);
    const { topics } = (await dictionaryOf(learner, profileId)) as {
      topics: { unsorted?: boolean }[];
    };
    expect(topics.map((t) => t.unsorted)).toEqual([true, undefined, undefined, undefined]);
  });

  it("leaves a known word where it is when a later lesson names its Topic", async () => {
    const learner = await reusedLearner();
    const profileId = await profileOf(learner);
    models.queued.digest = [lesson(["mesa", "Дом и быт"], ["banco", ""], ["sobre", ""])];
    await upload(learner, profileId, ["one.txt"]);
    await work();
    models.queued.digest = [
      lesson(["mesa", "Еда и кухня"], ["banco", "Город и услуги"], ["sobre", ""]),
    ];
    await upload(learner, profileId, ["two.txt"]);
    await work();

    expect(await namesOf(learner, profileId)).toEqual([
      ["Разобрать", ["banco", "sobre"]],
      ["Дом и быт", ["mesa"]],
    ]);
  });

  it("shows old Topics after the fixed ones, and one title once", async () => {
    const learner = await reusedLearner();
    const profileId = await profileOf(learner);
    models.queued.digest = [lesson(["mesa", "Дом и быт"])];
    await upload(learner, profileId, ["one.txt"]);
    await work();
    const topic = (id: string, title: string, position: number) =>
      plainDb
        .prepare(
          "INSERT INTO dictionary_topic (id, profile_id, title, position) VALUES (?1, ?2, ?3, ?4)",
        )
        .bind(`${profileId}-${id}`, profileId, title, position);
    const oldWord = (id: string, text: string) =>
      plainDb
        .prepare(
          "INSERT INTO dictionary_word (id, profile_id, topic_id, word, word_key, translation) VALUES (?1, ?2, ?3, ?4, ?4, 'перевод')",
        )
        .bind(`${profileId}-w${id}`, profileId, `${profileId}-${id}`, text);
    await plainDb.batch([
      topic("furniture", "Мебель", 1),
      oldWord("furniture", "silla"),
      topic("home", "Дом и быт", 2),
      oldWord("home", "manta"),
    ]);

    expect(await namesOf(learner, profileId)).toEqual([
      ["Дом и быт", ["manta", "mesa"]],
      ["Мебель", ["silla"]],
    ]);
  });

  const toaster = home({
    word: "tostadora",
    partOfSpeech: "noun",
    translation: "тостер",
    article: "de",
    preposition: "con",
    example: "La cama está al lado.",
  });

  it("removes a wrong field of a new word with no model call", async () => {
    const learner = await reusedLearner();
    const profileId = await profileOf(learner);
    models.queued.digest = [lessonWords(toaster)];
    await upload(learner, profileId, ["one.txt"]);
    await work();

    expect(models.calls.filter((r) => ["digest", "digestFix", "collectWords"].includes(r))).toEqual(
      ["digest"],
    );
    expect(await topicsOf(learner, profileId)).toEqual([
      { title: "Дом и быт", words: [{ word: "tostadora", translation: "тостер" }] },
    ]);
  });

  const heard = "Las baterías no eran votos, no funcionan.";
  const written = "La mesa funciona bien.";
  const battery = (example: string) => home({ word: "batería", translation: "батарея", example });
  const table = home({ word: "mesa", translation: "стол", example: written });

  /** A lesson with a recording and a written file, with its words. */
  async function recordedLesson(draft = lessonWords(battery(heard), table)) {
    const learner = await reusedLearner();
    const profileId = await profileOf(learner);
    models.queued.digest = [draft];
    await upload(learner, profileId, ["lesson.mp3", "one.txt"], "");
    await work({}, { "lesson.mp3": `[00:12] ${heard}\n\n[00:15] ${written}`, "one.txt": written });
    return { learner, profileId };
  }

  /** The words of the lesson above, saved with no example that only the recording has. */
  const WITHOUT_HEARD = [
    {
      title: "Дом и быт",
      words: [
        { word: "batería", translation: "батарея" },
        { word: "mesa", translation: "стол", example: written },
      ],
    },
  ];

  it("removes an example that only a recording has, with no model call", async () => {
    const { learner, profileId } = await recordedLesson();

    expect(models.calls).not.toContain("digestFix");
    expect(await topicsOf(learner, profileId)).toEqual(WITHOUT_HEARD);
  });

  it("removes such an example before a fix of another fault, which does not name it", async () => {
    const { learner, profileId } = await recordedLesson(
      digest("Данный материал о прошедшем времени.", { lessonWords: [battery(heard), table] }),
    );

    const fixes = models.requests.filter((r) => r.role === "digestFix");
    expect(fixes).toHaveLength(1);
    expect(fixes[0]!.user.split("Части Конспекта с ошибками:")[1]).not.toContain("lessonWords");
    expect(await topicsOf(learner, profileId)).toEqual(WITHOUT_HEARD);
  });

  it("fills the Textbook when a translation is a word the glossary avoids", async () => {
    const learner = await reusedLearner();
    const profileId = await profileOf(learner);
    models.queued.textbookEdit = [firstEdit];
    models.queued.digest = [
      lessonWords(
        talk({ word: "pregunta", article: "la", translation: "вопрос" }),
        talk({ word: "además", translation: "кроме того" }),
      ),
    ];
    await upload(learner, profileId, ["one.txt"]);
    await work();

    expect(await entriesOf(learner, profileId)).toEqual(["Окончания: Через таблицу"]);
    expect(await topicsOf(learner, profileId)).toEqual([
      {
        title: "Мысли и речь",
        words: [
          { word: "además", translation: "кроме того" },
          { word: "pregunta", article: "la", translation: "вопрос" },
        ],
      },
    ]);
  });

  it("returns the words of a Topic in alphabetical order, an accented letter in its place", async () => {
    const learner = await reusedLearner();
    const profileId = await profileOf(learner);
    models.queued.digest = [
      lessonWords(
        ...["zapato", "árbol", "mesa"].map((w) => home({ word: w, translation: "перевод" })),
      ),
    ];
    await upload(learner, profileId, ["one.txt"]);
    await work();

    const [topic] = await topicsOf(learner, profileId);
    expect(topic!.words).toMatchObject([{ word: "árbol" }, { word: "mesa" }, { word: "zapato" }]);
  });

  it("shows the Dictionary of a Profile to its Learner only", async () => {
    const profileId = await profileOf(await reusedLearner());
    const path = `/profiles/${profileId}/dictionary`;
    expect((await app.request(path, {}, env)).status).toBe(401);
    const stranger = await signUp();
    expect((await stranger.call(path)).status).toBe(404);
  });

  /** The stored ids of a word and its Topic, as the screen gets them. */
  const placeOf = async (learner: Learner, profileId: string, text: string) => {
    const { topics } = (await dictionaryOf(learner, profileId)) as {
      topics: { id: string; words: { id: string; word: string }[] }[];
    };
    const topic = topics.find((t) => t.words.some((w) => w.word === text))!;
    return { topicId: topic.id, wordId: topic.words.find((w) => w.word === text)!.id };
  };
  const movePath = (profileId: string, wordId: string) =>
    `/profiles/${profileId}/dictionary/words/${wordId}/topic`;

  it("moves a word to the Topic the Learner chose, keeps it in a later lesson and puts it back", async () => {
    const learner = await reusedLearner();
    const profileId = await profileOf(learner);
    models.queued.digest = [lesson(["mesa", "Дом и быт"], ["banco", ""])];
    await upload(learner, profileId, ["one.txt"]);
    await work();
    const { choices } = (await dictionaryOf(learner, profileId)) as {
      choices: { title: string; topics: { key: string; title: string }[] }[];
    };
    expect(choices.map((g) => [g.title, g.topics.length])).toEqual([
      ["Общие, для любого разговора", 7],
      ["По темам жизни", 16],
    ]);
    const mesa = await placeOf(learner, profileId, "mesa");
    const banco = await placeOf(learner, profileId, "banco");
    const move = async (wordId: string, body: object) => {
      const res = await learner.call(movePath(profileId, wordId), put(body));
      expect(res.status).toBe(200);
      return (await res.json()) as { previousTopicId: string };
    };

    // A Topic the Profile does not have yet, and one from «Разобрать».
    expect(await move(mesa.wordId, { topic: "health" })).toEqual({
      previousTopicId: mesa.topicId,
    });
    await move(banco.wordId, { topic: "city" });
    const moved = [
      ["Город и услуги", ["banco"]],
      ["Здоровье и уход", ["mesa"]],
    ];
    expect(await namesOf(learner, profileId)).toEqual(moved);

    models.queued.digest = [lesson(["mesa", "Еда и кухня"], ["banco", "Общество и деньги"])];
    await upload(learner, profileId, ["two.txt"]);
    await work();
    expect(await namesOf(learner, profileId)).toEqual(moved);

    // «Отменить»: the emptied Topic is still there.
    await move(mesa.wordId, { topicId: mesa.topicId });
    await move(banco.wordId, { topicId: banco.topicId });
    expect(await namesOf(learner, profileId)).toEqual([
      ["Разобрать", ["banco"]],
      ["Дом и быт", ["mesa"]],
    ]);
  });

  it("keeps the mark «Знаю» when a later lesson brings the word again", async () => {
    const learner = await reusedLearner();
    const profileId = await profileOf(learner);
    models.queued.digest = [lesson(["mesa", "Дом и быт"])];
    await upload(learner, profileId, ["one.txt"]);
    await work();
    const { wordId } = await placeOf(learner, profileId, "mesa");
    const path = `/profiles/${profileId}/dictionary/words/${wordId}/known`;
    expect((await learner.call(path, put({ known: true }))).status).toBe(200);

    models.queued.digest = [lesson(["mesa", "Дом и быт"])];
    await upload(learner, profileId, ["two.txt"]);
    await work();
    expect((await topicsOf(learner, profileId))[0]!.words).toMatchObject([
      { word: "mesa", known: true },
    ]);
  });

  it("refuses to move the word of another Learner, or to a Topic that is not a choice", async () => {
    const learner = await reusedLearner();
    const profileId = await profileOf(learner);
    models.queued.digest = [lesson(["mesa", "Дом и быт"])];
    await upload(learner, profileId, ["one.txt"]);
    await work();
    const { wordId, topicId } = await placeOf(learner, profileId, "mesa");
    const path = movePath(profileId, wordId);
    const body = put({ topic: "food" });
    expect((await app.request(path, body, env)).status).toBe(401);

    const stranger = await signUp();
    const strangerProfileId = await profileOf(stranger);
    expect((await stranger.call(path, body)).status).toBe(404);
    expect((await stranger.call(movePath(strangerProfileId, wordId), body)).status).toBe(404);

    // A Topic of another Profile, «Разобрать», no Topic and two.
    await plainDb
      .prepare(
        "INSERT INTO dictionary_topic (id, profile_id, title, position) VALUES (?1, ?2, 'Мебель', 1)",
      )
      .bind(`${strangerProfileId}-furniture`, strangerProfileId)
      .run();
    for (const wrong of [
      { topicId: `${strangerProfileId}-furniture` },
      { topic: "unsorted" },
      {},
      { topic: "food", topicId },
    ])
      expect((await learner.call(path, put(wrong))).status).toBe(400);
    expect(await namesOf(learner, profileId)).toEqual([["Дом и быт", ["mesa"]]]);
  });

  /** Gives the stored «Слова» of a lesson these words, as a writer before ADR 0059 wrote them. */
  const oldList = (materialId: string, ...words: object[]) =>
    plainDb
      .prepare(
        "UPDATE material_digest SET digest = json_set(digest, '$.words', json(?1)) WHERE material_id = ?2",
      )
      .bind(JSON.stringify(words), materialId)
      .run();

  describe("the words of a lesson", () => {
    const pedir = {
      topic: "Мысли и речь",
      word: "pedir",
      partOfSpeech: "verb",
      translation: "просить",
      form: "yo pido",
      used: "pido",
      example: "Siempre pido café.",
    };
    const ayer = talk({ word: "ayer", partOfSpeech: "adverb", translation: "вчера" });
    const texts = { "one.txt": `${BODY}\nSiempre pido café.` };
    const stored = async (profileId: string) =>
      (
        await plainDb
          .prepare(
            "SELECT word, form, extra FROM dictionary_word WHERE profile_id = ? ORDER BY word_key",
          )
          .bind(profileId)
          .all()
      ).results;

    async function lessonOf(learner: Learner, profileId: string) {
      const materialId = await upload(learner, profileId, ["one.txt"]);
      await work({}, texts);
      return materialId;
    }

    it("takes a verb of the files once, with its form and example, and no simplest verb", async () => {
      const again = talk({ word: "Pedir", translation: "заказывать" });
      models.queued.digest = [
        lessonWords(pedir, again, ayer, talk({ word: "hablar", translation: "говорить" })),
      ];
      const learner = await reusedLearner();
      const profileId = await profileOf(learner);
      await lessonOf(learner, profileId);

      // Both new words are in «Слова» of the «Конспект».
      expect(await stored(profileId)).toEqual([
        { word: "ayer", form: "", extra: 0 },
        { word: "pedir", form: "yo pido", extra: 0 },
      ]);
      expect((await topicsOf(learner, profileId))[0]!.words).toContainEqual({
        word: "pedir",
        translation: "просить",
        form: "yo pido",
        example: "Siempre pido café.",
      });
    });

    it("names a known word to the writer and marks a later lesson that uses it", async () => {
      models.queued.digest = [lessonWords(pedir)];
      const learner = await reusedLearner();
      const profileId = await profileOf(learner);
      const first = await lessonOf(learner, profileId);
      const before = await topicsOf(learner, profileId);
      models.reset();
      models.queued.digest = [digest(undefined, { knownWords: ["pedir"] })];
      const second = await upload(learner, profileId, ["two.txt"]);
      await work();

      expect(models.requests.find((r) => r.role === "digest")!.user).toContain(
        "# Слова, которые уже есть в Словаре\n\npedir",
      );
      expect(await topicsOf(learner, profileId)).toEqual(before);
      expect(await learner.json(`/materials/${second}/digest`)).toMatchObject({ words: [] });

      expect((await learner.call(`/materials/${first}`, { method: "DELETE" })).status).toBe(204);
      expect(await topicsOf(learner, profileId)).toEqual(before);
      expect((await learner.call(`/materials/${second}`, { method: "DELETE" })).status).toBe(204);
      expect(await dictionaryOf(learner, profileId)).toEqual(EMPTY_DICTIONARY);
    });

    it("takes the first 50 new words, the same as «Слова» shows, and keeps an earlier «Слова»", async () => {
      // 60 different words: «palabra aa», «palabra ab» and so on.
      const names = Array.from(
        { length: 60 },
        (_, i) => `palabra ${String.fromCharCode(97 + Math.floor(i / 26), 97 + (i % 26))}`,
      );
      const given = names.map((word) => ({ word, translation: "слово" }));
      models.queued.digest = [lessonWords(pedir)];
      const learner = await reusedLearner();
      const profileId = await profileOf(learner);
      const first = await lessonOf(learner, profileId);
      // The known word comes first and takes no place among the 50.
      models.queued.digest = [lessonWords(pedir, ...given)];
      const second = await upload(learner, profileId, ["two.txt"]);
      await work();

      const wordsOf = async (materialId: string) =>
        (await learner.json<Digest>(`/materials/${materialId}/digest`)).words.map((w) => w.word);
      expect(await wordsOf(second)).toEqual(names.slice(0, 50));
      expect(await wordsOf(first)).toEqual(["pedir"]);
      expect((await stored(profileId)).map((w) => w.word).sort()).toEqual(
        ["pedir", ...names.slice(0, 50)].sort(),
      );
    });
  });

  describe("the words of the old Topics of the Textbook", () => {
    /** The steps of the one-time job, each run once with no engine behind it. */
    const jobStep = {
      do: (_name: string, a: unknown, b?: unknown) => ((b ?? a) as () => Promise<unknown>)(),
    } as unknown as Parameters<typeof convertOldVocabulary>[1];
    const move = () => convertOldVocabulary(env, jobStep);
    const asked = () => models.calls.filter((r) => r === "moveWords").length;

    const newEntry = (ref: string, topic: string, title: string) => ({
      ref,
      topic,
      title,
      rule: ["Слова для дома."],
      view: sheetView,
      table: null,
      examples: [example],
    });
    const cocina = { word: "cocina", article: "la", translation: "кухня" };
    const mesa = { word: "mesa", article: "la", translation: "стол" };
    const sonar = {
      word: "soñar",
      translation: "мечтать",
      preposition: "con",
      example: "Voy a soñar con Roma.",
    };
    /** The lesson of «Предметы»: it gives «soñar con» and has an example with «mesa». */
    const lesson = () =>
      digest(undefined, {
        examples: [{ target: "La mesa es mía.", translation: "Стол мой.", marked: ["es"] }],
      });
    /** Its stored «Слова». */
    const listed = (materialId: string) =>
      oldList(materialId, { word: "soñar con", translation: "мечтать о" });

    const storedEntries = async (profileId: string) =>
      (
        await plainDb
          .prepare(
            "SELECT e.title FROM textbook_entry e JOIN textbook_topic t ON t.id = e.topic_id WHERE t.profile_id = ? ORDER BY e.position",
          )
          .bind(profileId)
          .all<{ title: string }>()
      ).results.map((r) => r.title);

    /**
     * Two lessons and the word Topic «Мебель» as it was stored before the update: the first lesson
     * gave the Entry «Предметы» (E1), the second one gave «Комнаты» (E2).
     */
    async function oldTopic(learner: Learner) {
      const profileId = await profileOf(learner);
      models.queued.textbookEdit = [
        edit({
          createTopics: [{ ref: "nt1", section: "functions", title: "Мебель" }],
          createEntries: [newEntry("ne1", "nt1", "Предметы")],
        }),
      ];
      models.queued.digest = [lesson()];
      const first = await upload(learner, profileId, ["one.txt"]);
      await work();
      models.queued.textbookEdit = [edit({ createEntries: [newEntry("ne2", "T1", "Комнаты")] })];
      const second = await upload(learner, profileId, ["two.txt"]);
      await work();
      await listed(first);
      // The models cannot name the old Section any more. Its sheets are from before the views.
      await plainDb
        .prepare("UPDATE textbook_topic SET section = 'vocabulary' WHERE profile_id = ?")
        .bind(profileId)
        .run();
      await plainDb.prepare("UPDATE textbook_entry SET view_json = NULL").run();
      expect(await storedEntries(profileId)).toEqual(["Предметы", "Комнаты"]);
      models.reset();
      return { profileId, first, second };
    }

    afterEach(async () => {
      vi.restoreAllMocks();
      await plainDb.prepare("DELETE FROM textbook_topic WHERE section = 'vocabulary'").run();
    });

    it("moves a Topic under its title, with no example of a lesson, once", async () => {
      const learner = await signUp({ team: true });
      const { profileId, first } = await oldTopic(learner);

      await move();

      const moved = [{ title: "Мебель", words: [cocina, mesa, sonar] }];
      expect(await topicsOf(learner, profileId)).toEqual(moved);
      expect(await storedEntries(profileId)).toEqual([]);
      expect(models.requests[0]!.user).toContain(
        "# Тема «Мебель»\n\n## E1 «Предметы»\nСлова для дома.\n- Hablé con Ana. — Я поговорил с Аней.",
      );
      const { items } = await learner.json<MaterialCostList>("/team/costs");
      const { steps } = items.find((m) => m.materialId === first)!;
      expect(steps.find((s) => s.step === "moveWords")).toMatchObject({
        role: "tutor",
        calls: 1,
        costMicroUsd: 500,
      });

      await move();
      expect(asked()).toBe(1);
      expect(await topicsOf(learner, profileId)).toEqual(moved);
    });

    it("removes a moved word with the lessons that gave its Entry", async () => {
      const learner = await reusedLearner();
      const { profileId, first, second } = await oldTopic(learner);
      await move();

      expect((await learner.call(`/materials/${second}`, { method: "DELETE" })).status).toBe(204);
      expect(await topicsOf(learner, profileId)).toEqual([
        { title: "Мебель", words: [mesa, sonar] },
      ]);

      expect((await learner.call(`/materials/${first}`, { method: "DELETE" })).status).toBe(204);
      expect(await dictionaryOf(learner, profileId)).toEqual(EMPTY_DICTIONARY);
    });

    const table = oldWord({ entry: "E1", word: "mesa", translation: "стол" });

    it.each([
      ["an empty word", movedWords(table, oldWord({ entry: "E2", word: " ", translation: "а" }))],
      [
        "an empty translation",
        movedWords(table, oldWord({ entry: "E2", word: "cocina", translation: " " })),
      ],
      [
        "a repeat",
        movedWords(
          table,
          oldWord({ entry: "E2", word: "la Mesa", article: "la", translation: "стол" }),
        ),
      ],
      ["no words", movedWords()],
      ["an error of the provider", "DOWN"],
    ])("deletes nothing after %s and moves the Topic in a later run", async (_what, reply) => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const learner = await reusedLearner();
      const { profileId } = await oldTopic(learner);
      models.queued.moveWords = [reply];

      await move();

      expect(await dictionaryOf(learner, profileId)).toEqual(EMPTY_DICTIONARY);
      expect(await storedEntries(profileId)).toEqual(["Предметы", "Комнаты"]);
      // The stored old Topic does not show, and the Textbook still opens.
      expect(await textbookOf(learner, profileId)).toEqual({ sections: [] });

      await move();
      expect(await topicsOf(learner, profileId)).toEqual([
        { title: "Мебель", words: [cocina, mesa, sonar] },
      ]);
    });

    it("tries a failing Topic three times after a start and no more", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const learner = await reusedLearner();
      const { profileId } = await oldTopic(learner);
      models.answers.moveWords = () => movedWords();

      for (let i = 0; i < 4; i++) await move();

      expect(asked()).toBe(3);
      expect(await storedEntries(profileId)).toEqual(["Предметы", "Комнаты"]);
    });

    it("moves a Topic that a saved edit adds late, and skips what the edit does to old ones", async () => {
      const learner = await reusedLearner();
      const profileId = await profileOf(learner);
      models.queued.textbookEdit = [firstEdit];
      models.queued.digest = [lesson()];
      const materialId = await upload(learner, profileId, ["one.txt"]);
      await work();
      const late = edit({
        createTopics: [{ ref: "nt1", section: "vocabulary", title: "Мебель" }],
        // «T9» and «E9» were in the Section that is gone.
        createEntries: [newEntry("ne1", "nt1", "Предметы"), newEntry("ne2", "T9", "Комнаты")],
        updateEntries: [{ entry: "E9", rule: ["Новое правило."] }],
        upsertAngles: [{ entry: "E9", heading: "Иначе", text: "Другое объяснение." }],
        removeAngles: [{ entry: "E9" }],
        links: [{ entry: "E9", seeAlso: "E1" }],
      });

      expect(
        await applyEditStep(
          env,
          materialId,
          JSON.parse(late),
          [],
          "late",
          [],
          [],
          forgetHelpStatements,
        ),
      ).toEqual({ type: "SAVED", touched: ["Предметы"], skipped: [] });
      expect(await entriesOf(learner, profileId)).toEqual(["Окончания: Через таблицу"]);
      await listed(materialId);

      await move();
      expect(await topicsOf(learner, profileId)).toEqual([
        { title: "Мебель", words: [cocina, mesa, sonar] },
      ]);
    });
  });

  describe("the sort of the words in old Topics", () => {
    /** The steps of the one-time job, each run once with no engine behind it. */
    const jobStep = {
      do: (_name: string, a: unknown, b?: unknown) => ((b ?? a) as () => Promise<unknown>)(),
    } as unknown as Parameters<typeof sortOldWords>[1];
    const sort = () => sortOldWords(env, jobStep);
    const asked = () => models.calls.filter((r) => r === "sortWords").length;

    /** Every field of the words of a Profile, with the title of the Topic for its id. */
    const storedWords = async (profileId: string) =>
      (
        await plainDb
          .prepare(
            "SELECT w.*, t.title AS topic_id FROM dictionary_word w JOIN dictionary_topic t ON t.id = w.topic_id WHERE w.profile_id = ? ORDER BY w.word_key",
          )
          .bind(profileId)
          .all<Record<string, unknown>>()
      ).results;

    /** A Profile with «charlar» and «la mesa» in the old Topic «Мебель». */
    async function oldWords(learner: Learner) {
      const profileId = await profileOf(learner);
      models.queued.digest = [firstWords];
      const materialId = await upload(learner, profileId, ["one.txt"]);
      await work();
      await plainDb.batch([
        plainDb
          .prepare(
            "INSERT INTO dictionary_topic (id, profile_id, title, position) VALUES (?1, ?2, 'Мебель', 9)",
          )
          .bind(`${profileId}-old`, profileId),
        plainDb
          .prepare("UPDATE dictionary_word SET topic_id = ?1 WHERE profile_id = ?2")
          .bind(`${profileId}-old`, profileId),
        plainDb
          .prepare(
            "UPDATE dictionary_word SET preposition = 'con', example = 'Hablé con Ana' WHERE profile_id = ? AND word_key = 'charlar'",
          )
          .bind(profileId),
      ]);
      models.reset();
      return { profileId, materialId, before: await storedWords(profileId) };
    }

    // Words that other tests left in old Topics would be sorted too.
    beforeEach(async () => {
      await plainDb.prepare("DELETE FROM dictionary_word").run();
    });
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it("changes only the Topic of each word, records the cost and asks once", async () => {
      const learner = await signUp({ team: true });
      const { profileId, materialId, before } = await oldWords(learner);
      models.queued.sortWords = [sortedInto("Мысли и речь", "Дом и быт")];

      await sort();

      expect(models.requests[0]!.user).toContain(
        "1. charlar — говорить\nПример: Hablé con Ana\n\n2. la mesa — стол",
      );
      expect(await storedWords(profileId)).toEqual([
        { ...before[0], topic_id: "Мысли и речь" },
        { ...before[1], topic_id: "Дом и быт" },
      ]);
      expect((await namesOf(learner, profileId)).map(([title]) => title)).toEqual([
        "Мысли и речь",
        "Дом и быт",
      ]);
      const { items } = await learner.json<MaterialCostList>("/team/costs");
      const { steps } = items.find((m) => m.materialId === materialId)!;
      expect(steps.find((s) => s.step === "sortWords")).toMatchObject({
        role: "tutor",
        calls: 1,
        costMicroUsd: 500,
      });

      await sort();
      expect(asked()).toBe(1);
    });

    it("puts a word with no Topic of the list into «Разобрать»", async () => {
      const learner = await signUp();
      const { profileId } = await oldWords(learner);
      models.queued.sortWords = [sortedInto("Мебель", null)];

      await sort();

      expect(await namesOf(learner, profileId)).toEqual([["Разобрать", ["charlar", "mesa"]]]);
    });

    it.each([
      ["an answer that is not JSON", "Дом и быт"],
      ["a missing word", sortedInto("Дом и быт")],
      ["a word too many", sortedInto("Дом и быт", "Дом и быт", "Дом и быт")],
      [
        "a word named twice",
        JSON.stringify({
          words: [
            { number: 1, topic: "Дом и быт" },
            { number: 1, topic: "Дом и быт" },
          ],
        }),
      ],
      ["an error of the provider", "DOWN"],
    ])("writes nothing after %s and sorts the words in a later run", async (_what, reply) => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const learner = await signUp();
      const { profileId, before } = await oldWords(learner);
      models.queued.sortWords = [reply];

      await sort();

      expect(await storedWords(profileId)).toEqual(before);

      await sort();
      expect(await namesOf(learner, profileId)).toEqual([["Дом и быт", ["charlar", "mesa"]]]);
    });

    it("tries a failing Profile three times after a start and no more", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const { profileId, before } = await oldWords(await signUp());
      models.answers.sortWords = () => sortedInto();

      for (let i = 0; i < 4; i++) await sort();

      expect(asked()).toBe(3);
      expect(await storedWords(profileId)).toEqual(before);
    });

    it("does not ask when the next call can pass the cost limit of the Learner", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const learner = await signUp();
      // The cost of an earlier sort in another Profile of the Learner counts too.
      const otherProfile = await profileOf(learner, "pt");
      const paid = await upload(learner, otherProfile, ["one.txt"]);
      await work();
      await plainDb
        .prepare(
          "INSERT INTO model_call (id, material_id, role, step, model, cost_micro_usd) VALUES (?1, ?2, 'tutor', 'sortWords', 'test', 19900)",
        )
        .bind(crypto.randomUUID(), paid)
        .run();
      const { profileId, before } = await oldWords(learner);

      await sort();

      expect(asked()).toBe(0);
      expect(await storedWords(profileId)).toEqual(before);
    });

    it("keeps the Topic of a word that left its old Topic while the Tutor answered", async () => {
      const learner = await signUp();
      const { profileId } = await oldWords(learner);
      models.answers.sortWords = async () => {
        await plainDb.batch([
          plainDb
            .prepare(
              "INSERT INTO dictionary_topic (id, profile_id, key, title, position) VALUES (?1, ?2, 'food', 'Еда и кухня', 10)",
            )
            .bind(`${profileId}-food`, profileId),
          plainDb
            .prepare(
              "UPDATE dictionary_word SET topic_id = ?1 WHERE profile_id = ?2 AND word_key = 'mesa'",
            )
            .bind(`${profileId}-food`, profileId),
        ]);
        return sortedInto("Мысли и речь", "Дом и быт");
      };

      await sort();

      expect(await namesOf(learner, profileId)).toEqual([
        ["Мысли и речь", ["charlar"]],
        ["Еда и кухня", ["mesa"]],
      ]);
    });

    it("gives the Tutor the same Topic rules as the word step", () => {
      const rules = (file: string) =>
        /## Темы Словаря\n[\s\S]+?(?=\nОтветьте)/.exec(embeddedPlaybook().file(file))?.[0];

      expect(rules("content/tutor/dictionary-sort.md")).toBeDefined();
      expect(rules("content/tutor/dictionary-sort.md")).toBe(rules("content/tutor/words.md"));
    });
  });

  describe("the form of each verb", () => {
    /** The steps of the one-time job, each run once with no engine behind it. */
    const jobStep = {
      do: (_name: string, a: unknown, b?: unknown) => ((b ?? a) as () => Promise<unknown>)(),
    } as unknown as Parameters<typeof writeVerbForms>[1];
    const write = () => writeVerbForms(env, jobStep);
    const asked = () => models.calls.filter((r) => r === "verbForms").length;

    /** The words of a Profile as they are stored, in alphabetical order. */
    const storedWords = async (profileId: string) =>
      (
        await plainDb
          .prepare("SELECT * FROM dictionary_word WHERE profile_id = ? ORDER BY word_key")
          .bind(profileId)
          .all<Record<string, unknown>>()
      ).results;
    const formsIn = async (profileId: string) =>
      (await storedWords(profileId)).map((w) => [w.word, w.form]);

    const verbs = lessonWords(
      talk({ word: "conducir", translation: "водить" }),
      talk({ word: "dibujar", translation: "рисовать" }),
      home({ word: "la mesa", article: "la", translation: "стол" }),
      home({ word: "ponerse", translation: "надевать" }),
    );
    /** The answer about `verbs`: «dibujar» is regular and «la mesa» is no verb. */
    const verbAnswer = formsOf("yo conduzco", null, null, "me pongo");

    /** A Profile with the words of `verbs`, none checked yet. */
    async function savedVerbs(learner: Learner, language = "es") {
      const profileId = await profileOf(learner, language);
      models.queued.digest = [verbs];
      const materialId = await upload(learner, profileId, ["one.txt"]);
      await work();
      // An example of a lesson stands in its Digest, which these tests do not write.
      await plainDb
        .prepare(
          "UPDATE dictionary_word SET example = 'Voy a conducir.' WHERE profile_id = ? AND word_key = 'conducir'",
        )
        .bind(profileId)
        .run();
      models.reset();
      return { profileId, materialId };
    }

    // Words that other tests left with no form would be asked about too.
    beforeEach(async () => {
      await plainDb.prepare("DELETE FROM dictionary_word").run();
    });
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it("saves the forms of the saved verbs, changes nothing else and asks once", async () => {
      const learner = await signUp({ team: true });
      const { profileId, materialId } = await savedVerbs(learner);
      await plainDb
        .prepare(
          "INSERT INTO word_progress (word_id, level, mistakes, interval_step) SELECT id, 'write', 1, 2 FROM dictionary_word WHERE profile_id = ?",
        )
        .bind(profileId)
        .run();
      const progress = async () =>
        (await plainDb.prepare("SELECT * FROM word_progress ORDER BY word_id").all()).results;
      const before = await storedWords(profileId);
      const progressBefore = await progress();
      models.queued.verbForms = [verbAnswer];

      await write();

      expect(models.requests[0]!.user).toContain(
        "1. conducir — водить\nПример: Voy a conducir.\n\n2. dibujar — рисовать",
      );
      expect(models.requests[0]!.system).toContain("Ученик изучает язык: Испанский.");
      expect(await storedWords(profileId)).toEqual(
        ["yo conduzco", "", "", "me pongo"].map((form, i) => ({ ...before[i], form })),
      );
      expect(await progress()).toEqual(progressBefore);

      // Only a word with a form has one on the screen.
      const shown = (await topicsOf(learner, profileId)).flatMap((t) => t.words);
      expect(shown.map((w) => [w.word, (w as { form?: string }).form])).toEqual([
        ["conducir", "yo conduzco"],
        ["dibujar", undefined],
        ["mesa", undefined],
        ["ponerse", "me pongo"],
      ]);
      const { items } = await learner.json<MaterialCostList>("/team/costs");
      const { steps } = items.find((m) => m.materialId === materialId)!;
      expect(steps.find((s) => s.step === "verbForms")).toMatchObject({
        role: "tutor",
        calls: 1,
        costMicroUsd: 500,
      });

      await write();
      expect(asked()).toBe(1);
    });

    it("asks only about the verbs of a new lesson and keeps the saved forms", async () => {
      const learner = await signUp();
      const { profileId } = await savedVerbs(learner);
      models.queued.verbForms = [verbAnswer];
      await write();

      models.queued.digest = [
        lessonWords(
          talk({ word: "conducir", translation: "вести" }),
          talk({ word: "sentir", translation: "чувствовать" }),
        ),
      ];
      await upload(learner, profileId, ["two.txt"]);
      await work();
      models.reset();
      models.queued.verbForms = [formsOf("yo siento")];
      await write();

      expect(models.requests[0]!.user).toBe("1. sentir — чувствовать");
      expect(await formsIn(profileId)).toEqual([
        ["conducir", "yo conduzco"],
        ["dibujar", ""],
        ["mesa", ""],
        ["ponerse", "me pongo"],
        ["sentir", "yo siento"],
      ]);
    });

    it("asks nothing about Chinese words", async () => {
      const { profileId } = await savedVerbs(await signUp(), "zh");

      await write();

      expect(asked()).toBe(0);
      expect((await formsIn(profileId)).map(([, form]) => form)).toEqual(["", "", "", ""]);
    });

    it("leaves a word with no fit answer for a later run", async () => {
      const { profileId } = await savedVerbs(await signUp());
      models.queued.verbForms = [
        JSON.stringify({
          words: [
            { number: 1, form: "я веду" },
            { number: 2, form: "yo dibujo, потому что это обычная форма настоящего времени" },
            { number: 4, form: " me pongo " },
          ],
        }),
      ];

      await write();

      expect(await formsIn(profileId)).toEqual([
        ["conducir", null],
        ["dibujar", null],
        ["mesa", null],
        ["ponerse", "me pongo"],
      ]);

      await write();
      expect(models.requests[1]!.user).not.toContain("ponerse");
      expect((await formsIn(profileId)).map(([, form]) => form)).toEqual(["", "", "", "me pongo"]);
    });

    it("tries a failing word three times after a start and no more", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const { profileId } = await savedVerbs(await signUp());
      models.answers.verbForms = () => "DOWN";

      for (let i = 0; i < 4; i++) await write();

      expect(asked()).toBe(3);
      expect((await formsIn(profileId)).map(([, form]) => form)).toEqual([null, null, null, null]);
    });
  });

  describe("the words saved before the rules of their fields", () => {
    /** The steps of the one-time job, each run once with no engine behind it. */
    const jobStep = {
      do: (_name: string, a: unknown, b?: unknown) => ((b ?? a) as () => Promise<unknown>)(),
    } as unknown as Parameters<typeof cleanSavedWords>[1];
    const clean = (jobEnv = env) => cleanSavedWords(jobEnv, jobStep, forgetHelpStatements);

    const BED = "La cama está al lado.";
    const SUN = "Disfruto del sol.";
    const OTHER = "Voy a traer pan.";

    /** Writes the fields of a word as they could be saved before the rules. */
    const store = (id: string, article: string | null, preposition: string, example: string) =>
      plainDb
        .prepare(
          "UPDATE dictionary_word SET article = ?, preposition = ?, example = ? WHERE id = ?",
        )
        .bind(article, preposition, example, id)
        .run();

    const addTask = (wordId: string, kind: string, body: object) =>
      plainDb
        .prepare(
          "INSERT INTO word_task (id, word_id, kind, body, source_hash, playbook_edition) VALUES (?, ?, ?, ?, 'h', 'old')",
        )
        .bind(crypto.randomUUID(), wordId, kind, JSON.stringify(body))
        .run();

    const tasksOf = async (wordId: string) =>
      (
        await plainDb
          .prepare("SELECT kind, body FROM word_task WHERE word_id = ? ORDER BY kind, body")
          .bind(wordId)
          .all<{ kind: string; body: string }>()
      ).results.map((r) => ({ kind: r.kind, ...(JSON.parse(r.body) as object) }));

    /** The only words of the database: three of a lesson that gives «disfrutar de». */
    async function savedWords(learner: Learner) {
      await plainDb.batch([
        plainDb.prepare("DELETE FROM dictionary_word"),
        plainDb.prepare("DELETE FROM setting WHERE key = 'savedWordFieldsCleaned'"),
      ]);
      const profileId = await profileOf(learner);
      models.queued.digest = [
        lessonWords(
          home({ word: "traer", translation: "приносить" }),
          home({ word: "disfrutar", translation: "наслаждаться" }),
          home({ word: "mesa", article: "la", translation: "стол" }),
        ),
      ];
      const materialId = await upload(learner, profileId, ["one.txt"]);
      await work();
      await oldList(materialId, { word: "disfrutar de", translation: "наслаждаться" });
      const rows = await plainDb
        .prepare("SELECT word, id FROM dictionary_word WHERE profile_id = ?")
        .bind(profileId)
        .all<{ word: string; id: string }>();
      const ids = Object.fromEntries(rows.results.map((r) => [r.word, r.id]));
      const [traer, disfrutar, mesa] = [ids.traer!, ids.disfrutar!, ids.mesa!];
      await store(traer, "de", "de", BED);
      await store(disfrutar, null, "de", SUN);
      await store(mesa, "la", "de", "La mesa es mía.");
      models.reset();
      return { profileId, traer, disfrutar, mesa };
    }

    /** The Dictionary of `savedWords` after the job. */
    const cleaned = [
      {
        title: "Дом и быт",
        words: [
          { word: "disfrutar", translation: "наслаждаться", preposition: "de", example: SUN },
          { word: "mesa", article: "la", translation: "стол", example: "La mesa es mía." },
          { word: "traer", translation: "приносить" },
        ],
      },
    ];

    it("removes the wrong fields once, keeps progress and writes the help again", async () => {
      const learner = await reusedLearner();
      const { profileId, traer, mesa } = await savedWords(learner);
      // A language with no rules.
      const portuguese = await profileOf(learner, "pt");
      await plainDb.batch([
        plainDb
          .prepare(
            "INSERT INTO dictionary_topic (id, profile_id, title, position) VALUES (?1, ?2, 'Дом', 0)",
          )
          .bind(`${portuguese}-t`, portuguese),
        plainDb
          .prepare(
            "INSERT INTO dictionary_word (id, profile_id, topic_id, word, word_key, translation, article, preposition, example) VALUES (?1, ?2, ?3, 'trazer', 'trazer', 'приносить', 'de', 'de', ?4)",
          )
          .bind(`${portuguese}-w`, portuguese, `${portuguese}-t`, BED),
      ]);
      await plainDb
        .prepare("INSERT INTO word_progress (word_id, level, interval_step) VALUES (?, 'build', 2)")
        .bind(traer)
        .run();
      const written = { text: "Старое.", translation: "Старое." };
      await addTask(traer, "description", written);
      await addTask(traer, "question", { sentence: BED, question: "Где она?" });
      await addTask(traer, "question", { sentence: OTHER, question: "Что вы несёте?" });
      await addTask(mesa, "description", written);
      const before = (await dictionaryOf(learner, profileId)) as { topics: object[] };
      const idsOf = (d: object) => JSON.stringify(d).match(/"id":"[^"]+"/g);

      await clean();

      expect(await topicsOf(learner, profileId)).toEqual(cleaned);
      expect(idsOf(await dictionaryOf(learner, profileId))).toEqual(idsOf(before));
      expect(await topicsOf(learner, portuguese)).toEqual([
        {
          title: "Дом",
          words: [
            {
              word: "trazer",
              translation: "приносить",
              article: "de",
              preposition: "de",
              example: BED,
            },
          ],
        },
      ]);
      expect(
        await plainDb
          .prepare("SELECT level, interval_step FROM word_progress WHERE word_id = ?")
          .bind(traer)
          .first(),
      ).toEqual({ level: "build", interval_step: 2 });
      expect(await tasksOf(traer)).toEqual([
        { kind: "question", sentence: OTHER, question: "Что вы несёте?" },
      ]);
      expect(await tasksOf(mesa)).toEqual([{ kind: "description", ...written }]);
      expect(models.calls).toEqual([]);

      await writeWordHelp(env, jobStep);
      expect(await tasksOf(traer)).toContainEqual({ kind: "description", ...DESCRIPTION });

      // The job is done: a later run changes no word, whatever it holds.
      await store(traer, "de", "de", BED);
      await clean();
      expect(await hasUncleanedWords(env)).toBe(false);
      expect(await topicsOf(learner, profileId)).toContainEqual({
        title: "Дом и быт",
        words: expect.arrayContaining([
          {
            word: "traer",
            translation: "приносить",
            article: "de",
            preposition: "de",
            example: BED,
          },
        ]),
      });
    });

    /** The database, with `before` run in front of the batch with this number, from 1. */
    const beforeBatch = (number: number, before: () => Promise<unknown>): Env => {
      let batches = 0;
      const DB = {
        prepare: (query: string) => plainDb.prepare(query),
        batch: async (statements: D1PreparedStatement[]) => {
          if (++batches === number) await before();
          return plainDb.batch(statements);
        },
      } as unknown as D1Database;
      return { ...env, DB };
    };

    it("keeps a value that changed after the job read it", async () => {
      const learner = await reusedLearner();
      const { profileId, traer } = await savedWords(learner);

      // The first batch of the job reads the words, the second one writes them.
      await clean(beforeBatch(2, () => store(traer, "el", "de", BED)));

      const [topic] = await topicsOf(learner, profileId);
      expect(topic!.words).toContainEqual({
        word: "traer",
        translation: "приносить",
        article: "el",
      });
    });

    it("does the job again in a later run when it failed", async () => {
      const log = vi.spyOn(console, "error").mockImplementation(() => {});
      const learner = await reusedLearner();
      const { profileId } = await savedWords(learner);

      await clean(beforeBatch(1, () => Promise.reject(new Error("D1 is away"))));

      expect(log).toHaveBeenCalledTimes(1);
      log.mockRestore();
      expect(await hasUncleanedWords(env)).toBe(true);
      await clean();
      expect(await hasUncleanedWords(env)).toBe(false);
      expect(await topicsOf(learner, profileId)).toEqual(cleaned);
    });
  });
});

describe("Сделать заново", () => {
  const redo = (learner: Learner, materialId: string) =>
    learner.call(`/team/materials/${materialId}/redo`, post());
  const digestOf = (learner: Learner, materialId: string) =>
    learner.json(`/materials/${materialId}/digest`);
  const houseWord = (word: string, translation: string) =>
    oldWord({ topic: "Дом и быт", word, article: "la", translation });
  const mesa = houseWord("la mesa", "стол");
  const NEW_ABOUT = "Новый рассказ о прошедшем времени.";
  const NEW_RULE = "Прошедшее время глаголов на -ar кончается на -é.";
  const newAngle = { entry: "E1", heading: "По-новому", text: "Иначе." };
  /** Writes the Entry that the lesson made again: a new rule and a new Angle of the lesson. */
  const secondEdit = edit({
    updateEntries: [{ entry: "E1", rule: [NEW_RULE], view: sheetView, examples: [example] }],
    upsertAngles: [newAngle],
  });
  const dropEdit = edit({ dropEntries: [{ entry: "E1" }] });
  const OLD_ENTRIES = ["Окончания: Через таблицу"];
  const NEW_ENTRIES = ["Окончания: По-новому"];

  /** A finished lesson of a Team member, with one Entry in «Учебник» and one word. */
  async function finishedLesson() {
    models.queued.textbookEdit = [firstEdit];
    models.queued.digest = [lessonWords(mesa)];
    const learner = await signUp({ team: true });
    const profileId = await profileOf(learner);
    const materialId = await upload(learner, profileId, ["one.txt"]);
    await work();
    return { learner, profileId, materialId };
  }

  /** The rule progress of the Entries that carry the source mark of the lesson. */
  const progressOf = async (materialId: string) =>
    (
      await plainDb
        .prepare(
          `SELECT p.interval_step AS step FROM textbook_entry_source s
           LEFT JOIN rule_progress p ON p.entry_id = s.entry_id WHERE s.material_id = ?`,
        )
        .bind(materialId)
        .all<{ step: number | null }>()
    ).results;

  const originalsOf = async (materialId: string) =>
    (await env.FILES.list({ prefix: `originals/${materialId}/` })).objects.length;

  it("makes the lesson again: the old one stays until the new one is whole", async () => {
    const { learner, profileId, materialId } = await finishedLesson();
    const dictionary = `/profiles/${profileId}/dictionary`;
    const wordsOf = async () =>
      (
        (await learner.json(dictionary)) as {
          topics: { words: { id: string; word: string; known?: boolean }[] }[];
        }
      ).topics.flatMap((t) => t.words);
    const { id: wordId } = (await wordsOf()).find((w) => w.word === "mesa")!;
    const known = await learner.call(`${dictionary}/words/${wordId}/known`, put({ known: true }));
    expect(known.status).toBe(200);
    await plainDb
      .prepare(
        `INSERT INTO rule_progress (entry_id, interval_step)
         SELECT entry_id, 3 FROM textbook_entry_source WHERE material_id = ?`,
      )
      .bind(materialId)
      .run();
    const { sources: _, ...kept } = await materialOf(learner, materialId);
    const oldDigest = await digestOf(learner, materialId);
    const chatBefore = await chatOf(learner, materialId);

    models.reset();
    models.answers.digest = () =>
      digest(NEW_ABOUT, { lessonWords: [mesa, houseWord("la silla", "стул")] });
    /** What the Learner sees when the new Digest is written and the edit is not in yet. */
    let during: unknown;
    models.answers.textbookEdit = async () => {
      // Outside of the step, so these reads do not count as its calls.
      during = await runningStep.exit(async () => ({
        digest: await digestOf(learner, materialId),
        entries: await entriesOf(learner, profileId),
        chat: await chatOf(learner, materialId),
      }));
      return secondEdit;
    };
    const started = await redo(learner, materialId);
    expect(started.status).toBe(200);
    expect(await started.json()).toMatchObject({ status: "digestReady", redoState: "running" });
    await workflows.settle();

    // A second start changes nothing.
    const runs = workflows.instances.size;
    const again = await redo(learner, materialId);
    expect(await again.json()).toMatchObject({ redoState: "running" });
    expect(workflows.instances.size).toBe(runs);
    // The originals are kept, however old the lesson is.
    await purgeOriginals(env, new Date(Date.now() + 8 * 24 * 3600 * 1000));
    expect(await originalsOf(materialId)).toBe(1);

    await work();
    expect(models.requests.filter((r) => r.role === "digest").map((r) => r.model)).toEqual([
      "gpt-6.2-sol",
    ]);
    expect(during).toEqual({ digest: oldDigest, entries: OLD_ENTRIES, chat: chatBefore });
    const after = await materialOf(learner, materialId);
    expect(after).toMatchObject(kept);
    expect(after.redoState).toBeUndefined();
    expect(await digestOf(learner, materialId)).toMatchObject({ about: NEW_ABOUT });
    expect(await entriesOf(learner, profileId)).toEqual(NEW_ENTRIES);
    expect(JSON.stringify(await textbookOf(learner, profileId))).toContain(NEW_RULE);
    expect(await progressOf(materialId)).toEqual([{ step: 3 }]);
    const words = await wordsOf();
    expect(words.find((w) => w.word === "mesa")).toMatchObject({ id: wordId, known: true });
    expect(words.map((w) => w.word)).toContain("silla");
    expect(await chatOf(learner, materialId)).toEqual([...chatBefore, "Урок сделан заново."]);
  });

  it("keeps the old lesson when a file cannot be read now, then «Повторить» ends the redo", async () => {
    const { learner, profileId, materialId } = await finishedLesson();
    const oldDigest = await digestOf(learner, materialId);
    const chatBefore = await chatOf(learner, materialId);

    models.answers.digest = () => digest(NEW_ABOUT);
    models.answers.textbookEdit = () => secondEdit;
    expect((await redo(learner, materialId)).status).toBe(200);
    await workflows.settle();
    await work({ "one.txt": "не удалось прочитать файл" });

    expect(await materialOf(learner, materialId)).toMatchObject({
      status: "digestReady",
      textbookStatus: "done",
      redoState: "failed",
      redoErrorReason: "Новый разбор получился неполным",
    });
    expect(await digestOf(learner, materialId)).toEqual(oldDigest);
    expect(await entriesOf(learner, profileId)).toEqual(OLD_ENTRIES);
    expect(await chatOf(learner, materialId)).toHaveLength(chatBefore.length + 1);

    expect((await redo(learner, materialId)).status).toBe(200);
    await workflows.settle();
    await work();

    expect((await materialOf(learner, materialId)).redoState).toBeUndefined();
    expect(await digestOf(learner, materialId)).toMatchObject({ about: NEW_ABOUT });
    expect((await chatOf(learner, materialId)).at(-1)).toBe("Урок сделан заново.");
  });

  it("goes on from the «Учебник» edit that failed: the files are not read again", async () => {
    const { learner, profileId, materialId } = await finishedLesson();
    const oldDigest = await digestOf(learner, materialId);

    models.answers.digest = () => digest(NEW_ABOUT);
    models.answers.textbookEdit = () => "DOWN";
    await redo(learner, materialId);
    await workflows.settle();
    await work();

    expect(await materialOf(learner, materialId)).toMatchObject({
      textbookStatus: "done",
      redoState: "failed",
      redoErrorReason: expect.any(String),
    });
    expect(await digestOf(learner, materialId)).toEqual(oldDigest);
    expect(await entriesOf(learner, profileId)).toEqual(OLD_ENTRIES);

    models.reset();
    models.answers.textbookEdit = () => secondEdit;
    expect((await redo(learner, materialId)).status).toBe(200);
    await workflows.settle();

    expect(await claim()).toBeNull();
    expect(models.calls).not.toContain("digest");
    expect((await materialOf(learner, materialId)).redoState).toBeUndefined();
    expect(await digestOf(learner, materialId)).toMatchObject({ about: NEW_ABOUT });
    expect(await entriesOf(learner, profileId)).toEqual(NEW_ENTRIES);
  });

  it("returns an edit that leaves a Пункт of the lesson out for correction", async () => {
    const { learner, profileId, materialId } = await finishedLesson();

    models.answers.digest = () => digest(NEW_ABOUT);
    // A new Angle alone does not write the rule of the lesson again.
    models.answers.textbookEdit = () => edit({ upsertAngles: [newAngle] });
    models.answers.textbookFix = () => secondEdit;
    await redo(learner, materialId);
    await workflows.settle();
    await work();

    const request = models.requests.find((r) => r.role === "textbookFix")!;
    expect(request.user).toContain("Пункт E1 «Окончания» дал этот урок, а правка его пропускает.");
    expect(request.user).toContain("# Урок делают заново: его Пункты");
    expect(await entriesOf(learner, profileId)).toEqual(NEW_ENTRIES);
  });

  it("keeps the old «Учебник» when the corrections still leave a Пункт out", async () => {
    const { learner, profileId, materialId } = await finishedLesson();
    const oldDigest = await digestOf(learner, materialId);
    const oldTextbook = await textbookOf(learner, profileId);

    models.answers.digest = () => digest(NEW_ABOUT);
    await redo(learner, materialId);
    await workflows.settle();
    await work();

    expect(await materialOf(learner, materialId)).toMatchObject({
      redoState: "failed",
      redoErrorReason: "Не удалось обработать материал",
    });
    expect(await digestOf(learner, materialId)).toEqual(oldDigest);
    expect(await textbookOf(learner, profileId)).toEqual(oldTextbook);

    models.reset();
    models.answers.textbookEdit = () => secondEdit;
    await redo(learner, materialId);
    await workflows.settle();
    expect(await entriesOf(learner, profileId)).toEqual(NEW_ENTRIES);
  });

  it("deletes a dropped Пункт with no other lesson, and its empty Тема", async () => {
    const { learner, profileId, materialId } = await finishedLesson();

    models.answers.digest = () => digest(NEW_ABOUT);
    models.answers.textbookEdit = () => dropEdit;
    await redo(learner, materialId);
    await workflows.settle();
    await work();

    expect((await materialOf(learner, materialId)).redoState).toBeUndefined();
    expect(await textbookOf(learner, profileId)).toEqual({ sections: [] });
  });

  it("keeps the explanation of another lesson when it drops a shared Пункт", async () => {
    const { learner, profileId, materialId } = await finishedLesson();
    models.answers.textbookEdit = () =>
      edit({ upsertAngles: [{ entry: "E1", heading: "Через время", text: "Когда это было." }] });
    await upload(learner, profileId, ["two.txt"]);
    await work();

    models.reset();
    models.answers.digest = () => digest(NEW_ABOUT);
    models.answers.textbookEdit = () => dropEdit;
    await redo(learner, materialId);
    await workflows.settle();
    await work();

    expect((await materialOf(learner, materialId)).redoState).toBeUndefined();
    expect(await entriesOf(learner, profileId)).toEqual(["Окончания: Через время"]);
    expect(await progressOf(materialId)).toEqual([]);
  });

  interface StoredWord {
    id: string;
    word: string;
    translation: string;
  }
  /** The words of «Словарь» by their spelling, each with the title of its Topic. */
  const dictionaryWords = async (learner: Learner, profileId: string) => {
    const { topics } = (await learner.json(`/profiles/${profileId}/dictionary`)) as {
      topics: { title: string; words: StoredWord[] }[];
    };
    return Object.fromEntries(
      topics.flatMap((t) => t.words.map((w) => [w.word, { ...w, topic: t.title }])),
    );
  };

  it("replaces the words of the lesson, and keeps those the Student used", async () => {
    const noun = (word: string, translation: string, fields: Record<string, string> = {}) =>
      oldWord({
        topic: "Дом и быт",
        word,
        translation,
        article: "la",
        partOfSpeech: "noun",
        ...fields,
      });
    const dream = (translation: string, form: string, fields: Record<string, string> = {}) =>
      oldWord({ topic: "Дом и быт", word: "soñar", translation, form, ...fields });
    const oldExample = "La mesa es grande.";
    const texts = { "one.txt": `${oldExample} Pongo la mesa. Voy a soñar con Roma.` };

    models.queued.digest = [
      lessonWords(
        noun("mesa", "стол", { example: oldExample }),
        noun("mano", "рука", { article: "el" }),
        dream("мечтать", "sueño", { preposition: "con", partOfSpeech: "verb" }),
        noun("cama", "кровать"),
        noun("silla", "стул"),
        noun("gata", "кошка"),
        noun("rana", "лягушка"),
        noun("casa", "дом"),
        noun("ventana", "окно"),
        noun("llave", "ключ"),
        noun("puerta", "дверь"),
      ),
    ];
    const learner = await signUp({ team: true });
    const profileId = await profileOf(learner);
    const materialId = await upload(learner, profileId, ["one.txt"]);
    await work({}, texts);
    // Another lesson gives two of the words: one the new version keeps, one it lacks.
    models.queued.digest = [lessonWords(noun("cama", "кровать"), noun("ventana", "окно"))];
    await upload(learner, profileId, ["two.txt"]);
    await work();

    const before = await dictionaryWords(learner, profileId);
    const idOf = (word: string) => before[word]!.id;
    const path = (word: string, end: string) =>
      `/profiles/${profileId}/dictionary/words/${idOf(word)}/${end}`;
    const move = async (word: string, to: object) =>
      (await (await learner.call(path(word, "topic"), put(to))).json()) as {
        previousTopicId: string;
      };
    // A level record, an answer, «Уже знаю», two moves by hand and a move that was taken back.
    await plainDb
      .prepare("INSERT INTO word_progress (word_id, level, interval_step) VALUES (?, 'build', 2)")
      .bind(idOf("gata"))
      .run();
    const workoutId = crypto.randomUUID();
    await plainDb.batch([
      plainDb
        .prepare("INSERT INTO workout (id, profile_id, minutes) VALUES (?, ?, 10)")
        .bind(workoutId, profileId),
      plainDb
        .prepare(
          "INSERT INTO workout_answer (id, workout_id, word_id, task_no, exercise, correct) VALUES (?, ?, ?, 1, 'choose', 0)",
        )
        .bind(crypto.randomUUID(), workoutId, idOf("rana")),
    ]);
    expect((await learner.call(path("casa", "known"), put({ known: true }))).status).toBe(200);
    await move("mesa", { topic: "health" });
    await move("llave", { topic: "health" });
    const { previousTopicId } = await move("puerta", { topic: "health" });
    await move("puerta", { topicId: previousTopicId });

    const help = (word: string, kind: string, body: object) =>
      plainDb
        .prepare(
          "INSERT INTO word_task (id, word_id, kind, body, source_hash, playbook_edition) VALUES (?, ?, ?, ?, 'redo', 'old')",
        )
        .bind(crypto.randomUUID(), idOf(word), kind, JSON.stringify(body))
        .run();
    const helpOf = async (word: string) =>
      (
        await plainDb
          .prepare(
            "SELECT kind FROM word_task WHERE word_id = ? AND source_hash = 'redo' ORDER BY kind",
          )
          .bind(idOf(word))
          .all<{ kind: string }>()
      ).results.map((r) => r.kind);
    for (const word of ["mesa", "mano", "cama"]) {
      await help(word, "description", { text: "Está aquí." });
      await help(word, "question", { sentence: oldExample, question: "Что это?" });
    }

    models.reset();
    models.answers.digest = () =>
      digest(NEW_ABOUT, {
        lessonWords: [
          noun("mesa", "таблица", { example: "Pongo la mesa." }),
          noun("mano", "кисть"),
          dream("видеть сны", "me sueño", { partOfSpeech: "verb" }),
          noun("cama", "постель"),
          noun("lámpara", "лампа"),
        ],
      });
    models.answers.textbookEdit = () => secondEdit;
    expect((await redo(learner, materialId)).status).toBe(200);
    await workflows.settle();
    await work({}, texts);
    expect((await materialOf(learner, materialId)).redoState).toBeUndefined();

    const after = await dictionaryWords(learner, profileId);
    expect(Object.keys(after).sort()).toEqual(
      [
        "cama",
        "casa",
        "gata",
        "llave",
        "lámpara",
        "mano",
        "mesa",
        "rana",
        "soñar",
        "ventana",
      ].sort(),
    );
    // A word that only this lesson gave takes the new fields and stays where the Learner put it.
    expect(after.mesa).toEqual({
      id: idOf("mesa"),
      word: "mesa",
      translation: "таблица",
      article: "la",
      example: "Pongo la mesa.",
      topic: "Здоровье и уход",
    });
    expect(after.mano).toMatchObject({ id: idOf("mano"), translation: "кисть", article: "la" });
    expect(after["soñar"]).toEqual({
      id: idOf("soñar"),
      word: "soñar",
      translation: "видеть сны",
      form: "me sueño",
      topic: "Дом и быт",
    });
    // A word that another lesson gave too keeps its translation.
    expect(after.cama).toMatchObject({ id: idOf("cama"), translation: "кровать" });
    expect(after.casa).toMatchObject({ known: true });
    expect(after.llave).toMatchObject({ topic: "Здоровье и уход" });
    // The help written from a changed article or example is gone.
    expect(await helpOf("mesa")).toEqual(["description"]);
    expect(await helpOf("mano")).toEqual(["question"]);
    expect(await helpOf("cama")).toEqual(["description", "question"]);
    // The kept words still have this lesson, but for the one another lesson gives.
    const { results } = await plainDb
      .prepare(
        "SELECT w.word FROM dictionary_word w JOIN dictionary_word_source s ON s.word_id = w.id WHERE s.material_id = ?",
      )
      .bind(materialId)
      .all<{ word: string }>();
    expect(results.map((r) => r.word).sort()).toEqual(
      Object.keys(after)
        .filter((w) => w !== "ventana")
        .sort(),
    );
  });

  it("does not mark a redone lesson on a word that a later lesson gave", async () => {
    const { learner, profileId, materialId } = await finishedLesson();
    models.queued.digest = [lessonWords(houseWord("la silla", "стул"))];
    await upload(learner, profileId, ["two.txt"]);
    await work();

    models.reset();
    models.answers.digest = () => digest(NEW_ABOUT, { knownWords: ["silla"] });
    models.answers.textbookEdit = () => secondEdit;
    expect((await redo(learner, materialId)).status).toBe(200);
    await workflows.settle();
    await work();

    expect((await materialOf(learner, materialId)).redoState).toBeUndefined();
    const { results } = await plainDb
      .prepare(
        "SELECT w.word FROM dictionary_word w JOIN dictionary_word_source s ON s.word_id = w.id WHERE s.material_id = ?",
      )
      .bind(materialId)
      .all<{ word: string }>();
    expect(results.map((r) => r.word)).not.toContain("silla");
  });

  it("keeps the old words when the redo fails", async () => {
    const { learner, profileId, materialId } = await finishedLesson();
    const before = await dictionaryWords(learner, profileId);

    models.answers.digest = () =>
      digest(NEW_ABOUT, { lessonWords: [houseWord("la silla", "стул")] });
    models.answers.textbookEdit = () => "DOWN";
    await redo(learner, materialId);
    await workflows.settle();
    await work();

    expect((await materialOf(learner, materialId)).redoState).toBe("failed");
    expect(await dictionaryWords(learner, profileId)).toEqual(before);
  });

  it("goes on after an app restart", async () => {
    const { learner, materialId } = await finishedLesson();
    models.answers.textbookEdit = () => secondEdit;
    await redo(learner, materialId);
    await workflows.settle();
    [...workflows.instances]
      .filter(([id]) => id.startsWith(`material-${materialId}`))
      .at(-1)![1]
      .kill();

    await recoverProcessing(env);
    await workflows.settle();
    await work();

    expect((await materialOf(learner, materialId)).redoState).toBeUndefined();
    expect((await chatOf(learner, materialId)).at(-1)).toBe("Урок сделан заново.");
  });

  it("stops when the lesson is deleted", async () => {
    const { learner, materialId } = await finishedLesson();
    await redo(learner, materialId);
    await workflows.settle();
    const job = (await claim())!;

    const deleted = await learner.call(`/materials/${materialId}`, { method: "DELETE" });
    expect(deleted.status).toBe(204);
    models.reset();
    expect((await complete(job, "success")).status).toBe(404);
    await workflows.settle();
    expect(models.calls).toEqual([]);
  });

  it("refuses an account with no Team role and the lesson of another person", async () => {
    const learner = await reusedLearner();
    const materialId = await upload(learner, await profileOf(learner), ["lesson.txt"]);
    await work();

    expect((await redo(learner, materialId)).status).toBe(403);
    expect((await redo(await signUp({ team: true }), materialId)).status).toBe(404);
    expect((await materialOf(learner, materialId)).redoState).toBeUndefined();
  });

  it("refuses a lesson that is not finished, and one whose original file is gone", async () => {
    const learner = await signUp({ team: true });
    const materialId = await upload(learner, await profileOf(learner), ["lesson.txt"]);
    expect((await redo(learner, materialId)).status).toBe(409);
    await work();
    expect((await materialOf(learner, materialId)).redoBlockedReason).toBeUndefined();

    await plainDb
      .prepare("UPDATE source SET original_deleted_at = ? WHERE material_id = ?")
      .bind(Date.now(), materialId)
      .run();

    const reason = "Сделать заново нельзя: исходный файл уже удалён.";
    expect((await materialOf(learner, materialId)).redoBlockedReason).toBe(reason);
    const refused = await redo(learner, materialId);
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ message: reason });
  });
});

describe("Очередь Учебника", () => {
  /** The D1 round trips `run` makes, counted as one step. */
  async function callsOf(run: () => Promise<void>): Promise<number> {
    const name = `test-${crypto.randomUUID()}`;
    await runningStep.run(name, run);
    return d1Calls.get(name) ?? 0;
  }
  const holderOf = async (profileId: string) =>
    (
      await env.DB.prepare("SELECT active_material_id AS id FROM profile WHERE id = ?")
        .bind(profileId)
        .first<{ id: string | null }>()
    )?.id;
  const hold = (profileId: string, materialId: string) =>
    env.DB.prepare("UPDATE profile SET active_material_id = ? WHERE id = ?")
      .bind(materialId, profileId)
      .run();

  it("frees a stale holder and looks for the next Material in one call", async () => {
    const learner = await reusedLearner();
    const profileId = await profileOf(learner);
    await hold(profileId, "gone");

    expect(await callsOf(() => takeTextbookTurn(env, profileId))).toBe(1);
    expect(await holderOf(profileId)).toBeNull();
  });

  it("reads the Profile and frees it in one call when the Material finishes", async () => {
    const learner = await reusedLearner();
    const profileId = await profileOf(learner);
    const materialId = await upload(learner, profileId, ["lesson.txt"]);
    await hold(profileId, materialId);

    // The same call reads the queue, where no Material can take the turn.
    expect(await callsOf(() => finishTextbookEdit(env, materialId))).toBe(1);
    expect(await holderOf(profileId)).toBeNull();
  });

  it("does not try to take a held Profile", async () => {
    const learner = await reusedLearner();
    const profileId = await profileOf(learner);
    const materialId = await upload(learner, profileId, ["lesson.txt"]);
    await env.DB.prepare("UPDATE material SET status = 'digestReady' WHERE id = ?")
      .bind(materialId)
      .run();
    await hold(profileId, materialId);

    expect(await callsOf(() => takeTextbookTurn(env, profileId))).toBe(1);
    expect(await holderOf(profileId)).toBe(materialId);
  });

  it("frees the Profile only for the Material that holds it", async () => {
    const learner = await reusedLearner();
    const profileId = await profileOf(learner);
    const materialId = await upload(learner, profileId, ["lesson.txt"]);
    const other = await upload(learner, profileId, ["other.txt"]);
    await hold(profileId, other);

    await finishTextbookEdit(env, materialId);
    expect(await holderOf(profileId)).toBe(other);
  });

  it("frees nothing for a deleted Material", async () => {
    const learner = await reusedLearner();
    const profileId = await profileOf(learner);
    await hold(profileId, "gone");

    expect(await callsOf(() => finishTextbookEdit(env, "gone"))).toBe(1);
    expect(await holderOf(profileId)).toBe("gone");
  });
});

describe("the parts of speech and the verb tables of «Словарь»", () => {
  /** The steps of the one-time job, each run once with no engine behind it. */
  const jobStep = {
    do: (_name: string, a: unknown, b?: unknown) => ((b ?? a) as () => Promise<unknown>)(),
  } as unknown as Parameters<typeof writeVerbTables>[1];
  const name = () => writePartsOfSpeech(env, jobStep);
  const build = () => writeVerbTables(env, jobStep);
  const asked = (role: Role) => models.calls.filter((r) => r === role).length;

  const lessonWord = (word: string, translation: string, fields: object = {}) => ({
    article: null,
    preposition: null,
    example: null,
    topic: "Мысли и речь",
    word,
    translation,
    ...fields,
  });
  const verb = (word: string, translation: string) =>
    lessonWord(word, translation, { partOfSpeech: "verb" });

  /** A set of forms made of the stem, the row and the number of each cell. */
  const entry = (stem: string, meanings: string[], without: Partial<VerbCells> = {}) => ({
    meanings,
    source: "wiktionary" as const,
    cells: {
      ...(Object.fromEntries(
        VERB_ROW_NAMES.map((row) => [
          row,
          Array.from({ length: VERB_ROWS[row] }, (_, i) => `${stem}-${row}-${i}`),
        ]),
      ) as VerbCells),
      ...without,
    },
  });

  /** Writes the group files of these verbs, as the build command does. */
  async function writeFiles(verbs: Record<string, SourceEntry[]>, builtAt = 1) {
    const groups = new Map<number, Record<string, SourceEntry[]>>();
    for (const [name, entries] of Object.entries(verbs))
      groups.set(verbGroup(name), { ...groups.get(verbGroup(name)), [name]: entries });
    for (const [group, content] of groups)
      await bindings.FILES.put(verbGroupKey("es", group), JSON.stringify(content));
    await bindings.FILES.put(verbBuiltKey("es"), String(builtAt));
  }

  const FILES = {
    abolir: [entry("abol", ["to abolish"], { present: [null, null, "a", "b", "c", "d"] })],
    apostar: [entry("apuest", ["to bet"]), entry("apost", ["to post a sentry"])],
    conducir: [entry("conduc", ["to drive"])],
    zumbar: [],
  };

  /** A new Profile whose lesson gave these words. */
  async function lessonWith(learner: Learner, ...words: object[]) {
    const profileId = await profileOf(learner);
    models.queued.digest = [lessonWords(...words)];
    await upload(learner, profileId, ["one.txt"]);
    await work();
    models.reset();
    return profileId;
  }

  const partsIn = async (profileId: string) =>
    (
      await plainDb
        .prepare(
          "SELECT word, part_of_speech AS part FROM dictionary_word WHERE profile_id = ? ORDER BY word_key",
        )
        .bind(profileId)
        .all<{ word: string; part: string | null }>()
    ).results.map((r) => [r.word, r.part]);

  const tables = async () =>
    (
      await plainDb
        .prepare(
          "SELECT verb, meaning, state, missing, forms FROM verb_form ORDER BY verb, meaning",
        )
        .all<{
          verb: string;
          meaning: string;
          state: string;
          missing: string | null;
          forms: string | null;
        }>()
    ).results;
  const states = async () => (await tables()).map((t) => [t.verb, t.meaning, t.state, t.missing]);

  // Words and files that other tests left would be work too.
  beforeEach(async () => {
    await plainDb.batch([
      plainDb.prepare("DELETE FROM dictionary_word"),
      plainDb.prepare("DELETE FROM verb_form"),
    ]);
    const { objects } = await bindings.FILES.list({ prefix: "verb-sources/" });
    for (const { key } of objects) await bindings.FILES.delete(key);
    models.reset();
  });
  afterEach(() => {
    delete env.APP_STARTED_AT;
    vi.restoreAllMocks();
  });

  it("stores the part of speech of a new word of a lesson", async () => {
    const learner = await reusedLearner();
    const profileId = await lessonWith(
      learner,
      verb("conducir", "водить"),
      lessonWord("ayer", "вчера", { partOfSpeech: "adverb" }),
    );

    expect(await partsIn(profileId)).toEqual([
      ["ayer", "adverb"],
      ["conducir", "verb"],
    ]);
  });

  it("asks once for the part of speech of a saved word that has none", async () => {
    const learner = await reusedLearner();
    const profileId = await lessonWith(
      learner,
      lessonWord("conducir", "водить"),
      lessonWord("manta", "одеяло"),
      lessonWord("quizá", "может быть"),
    );
    expect(await hasWordsWithoutPartOfSpeech(env)).toBe(true);
    models.queued.partsOfSpeech = [partsOf("verb", "noun", null)];

    await name();

    expect(models.requests[0]!.system).toContain("Ученик изучает язык: Испанский.");
    expect(models.requests[0]!.user).toContain("1. conducir — водить");
    // Another part of speech is «other», so the word is not asked about again.
    expect(await partsIn(profileId)).toEqual([
      ["conducir", "verb"],
      ["manta", "noun"],
      ["quizá", "other"],
    ]);
    expect(await hasWordsWithoutPartOfSpeech(env)).toBe(false);
    await name();
    expect(asked("partsOfSpeech")).toBe(1);
  });

  it("builds the table of each Spanish verb and shows the Team those that are not full", async () => {
    await writeFiles(FILES);
    const team = await signUp({ team: true });
    await lessonWith(
      team,
      verb("abolir", "отменять"),
      verb("apostar", "держать пари"),
      verb("conducir", "водить"),
      verb("zumbar", "жужжать"),
      lessonWord("manta", "одеяло", { partOfSpeech: "noun" }),
    );
    // A verb of another language gets no table.
    const profileId = await profileOf(team, "pt");
    models.queued.digest = [lessonWords(verb("trazer", "приносить"))];
    await upload(team, profileId, ["one.txt"]);
    await work();
    models.reset();
    models.queued.verbMeaning = [JSON.stringify({ entry: 1 })];
    expect(await hasVerbsWithoutTable(env)).toBe(true);

    await build();

    expect(await states()).toEqual([
      ["abolir", "", "missing", "нет форм: Presente (yo, tú)"],
      ["apostar", "держать пари", "ready", null],
      ["conducir", "", "ready", null],
      ["zumbar", "", "missing", "глагола нет в источниках"],
    ]);
    // The Tutor only picks between the two sets.
    expect(models.calls).toEqual(["verbMeaning"]);
    expect(models.requests[0]!.user).toContain(
      "Глагол: apostar — держать пари\n\nНабор 1: to bet\n\nНабор 2: to post a sentry",
    );
    const forms = JSON.parse((await tables())[1]!.forms!) as Record<string, string[]>;
    expect(forms.present![0]).toBe("apuest-present-0");
    expect(forms.perfect![0]).toBe("he apuest-participle-0");

    const { items } = await team.json<TeamVerbList>("/team/verbs");
    const triedAt = expect.stringMatching(/^\d{4}-\d\d-\d\dT/);
    expect(items).toEqual([
      { language: "es", verb: "abolir", missing: "нет форм: Presente (yo, tú)", triedAt },
      { language: "es", verb: "zumbar", missing: "глагола нет в источниках", triedAt },
    ]);
    expect((await (await reusedLearner()).call("/team/verbs")).status).toBe(403);

    // Nothing is due until the app starts or a day passes.
    expect(await hasVerbsWithoutTable(env)).toBe(false);
  });

  it("keeps a verb with two sets not ready when the Tutor cannot pick", async () => {
    await writeFiles(FILES);
    await lessonWith(await reusedLearner(), verb("apostar", "ставить"));

    await build();

    expect(await states()).toEqual([
      ["apostar", "ставить", "missing", "несколько наборов форм, нужный по значению не выбран"],
    ]);
    expect((await tables())[0]!.forms).toBeNull();
  });

  it("tries a missing verb again after a start of the app and after a day", async () => {
    const learner = await reusedLearner();
    await lessonWith(learner, verb("conducir", "водить"));
    await build();
    expect(await states()).toEqual([
      ["conducir", "", "missing", "файл с формами из источников не прочитан"],
    ]);
    await writeFiles(FILES);
    expect(await hasVerbsWithoutTable(env)).toBe(false);

    env.APP_STARTED_AT = String(Math.floor(Date.now() / 1000) + 60);
    expect(await hasVerbsWithoutTable(env)).toBe(true);
    delete env.APP_STARTED_AT;
    await plainDb.prepare("UPDATE verb_form SET tried_at = tried_at - 90000000").run();
    await build();

    expect(await states()).toEqual([["conducir", "", "ready", null]]);
    expect(await hasVerbsWithoutTable(env)).toBe(false);
  });

  it("builds a ready table again from new files", async () => {
    await writeFiles(FILES);
    await lessonWith(await reusedLearner(), verb("conducir", "водить"));
    await build();

    await writeFiles({ conducir: [entry("guia", ["to drive"])] }, Date.now() + 1000);
    await build();

    const [table, ...others] = await tables();
    expect(others).toEqual([]);
    expect(table!.forms).toContain("guia-present-0");
  });

  /**
   * «conducir», «llover» with no «я» form, no gerund and no imperative, and two verbs with «se»: the
   * «я» form of «levantarse» follows the rule, that of «ponerse» does not.
   */
  const WINDOW_FILES = {
    conducir: [
      entry("conduc", ["to drive"], {
        gerund: ["conduciendo"],
        participle: ["conducido"],
        present: ["conduzco", "conduces", "conduce", "conducimos", "conducís", "conducen"],
        imperative: ["conduce", "conduzca", "conduzcamos", "conducid", "conduzcan"],
      }),
    ],
    llover: [
      entry("llov", ["to rain"], {
        gerund: ["-"],
        present: ["-", "a", "llueve", "b", "c", "d"],
        imperative: ["-", "-", "-", "-", "-"],
      }),
    ],
    levantarse: [
      entry("levant", ["to get up"], { present: ["me levanto", "a", "b", "c", "d", "e"] }),
    ],
    ponerse: [entry("pon", ["to put on"], { present: ["me pongo", "a", "b", "c", "d", "e"] })],
  };

  /** The words of a Dictionary by their text. */
  async function wordsOf(learner: Learner, profileId: string) {
    const found = await learner.json<Dictionary>(`/profiles/${profileId}/dictionary`);
    return new Map(found.topics.flatMap((t) => t.words).map((w) => [w.word, w]));
  }

  const formsPath = (profileId: string, wordId: string) =>
    `/profiles/${profileId}/dictionary/words/${wordId}/forms`;

  it("marks a verb with a ready table, and gives its «я» form and its window", async () => {
    await writeFiles(WINDOW_FILES);
    const learner = await reusedLearner();
    const profileId = await lessonWith(
      learner,
      verb("conducir", "водить"),
      verb("llover", "идти (о дожде)"),
      verb("zumbar", "жужжать"),
      verb("levantarse", "вставать"),
      verb("ponerse", "надевать"),
      lessonWord("manta", "одеяло", { partOfSpeech: "noun" }),
    );
    // Forms that were saved before the tables.
    await plainDb.prepare("UPDATE dictionary_word SET form = 'yo ' || word_key || 'x'").run();
    await build();

    const words = await wordsOf(learner, profileId);
    expect(words.get("conducir")).toMatchObject({ form: "yo conduzco", hasForms: true });
    expect(words.get("llover")).toMatchObject({ hasForms: true });
    expect(words.get("llover")).not.toHaveProperty("form");
    // A verb with «se» shows its form, marked when it follows the rule.
    expect(words.get("levantarse")).toMatchObject({ form: "me levanto", regularForm: true });
    expect(words.get("ponerse")).toMatchObject({ form: "me pongo" });
    for (const red of ["conducir", "ponerse", "zumbar"]) {
      expect(words.get(red)).not.toHaveProperty("regularForm");
    }
    for (const other of ["zumbar", "manta"]) {
      expect(words.get(other)).toMatchObject({ form: `yo ${other}x` });
      expect(words.get(other)).not.toHaveProperty("hasForms");
    }

    const window = await learner.json<DictionaryWordForms>(
      formsPath(profileId, words.get("conducir")!.id),
    );
    expect(window).toMatchObject({
      verb: "conducir",
      translation: "водить",
      gerund: { form: "conduciendo" },
      participle: { form: "conducido" },
      credits: [VERB_CREDITS.wiktionary],
    });
    expect(window.gerund).not.toHaveProperty("irregular");
    expect(window.groups.map((g) => g.title)).toEqual([
      "Настоящее и прошедшее",
      "Будущее и условие",
      "Желание и просьба",
    ]);
    const tenses = window.groups.flatMap((g) => g.tenses);
    expect(tenses.map((t) => t.name)).toEqual([
      "Presente",
      "Pretérito perfecto",
      "Pretérito indefinido",
      "Pretérito imperfecto",
      "Pluscuamperfecto",
      "Futuro",
      expect.any(String),
      "Subjuntivo presente",
      "Subjuntivo imperfecto",
      "Imperativo",
    ]);
    expect(tenses[0]!.forms.slice(0, 2)).toEqual([
      { person: "yo", form: "conduzco", irregular: true },
      { person: "tú", form: "conduces" },
    ]);
    expect(tenses[0]!.forms.map((f) => f.person)).toContain("vosotros");
    expect(tenses.at(-1)!.forms.slice(0, 2)).toEqual([
      { person: "tú", form: "conduce" },
      { person: "él / ella", note: "usted", form: "conduzca", irregular: true },
    ]);

    // A form that does not exist has no line.
    const rain = await learner.json<DictionaryWordForms>(
      formsPath(profileId, words.get("llover")!.id),
    );
    expect(rain).not.toHaveProperty("gerund");
    const ofRain = rain.groups.flatMap((g) => g.tenses);
    expect(ofRain[0]!.forms.map((f) => f.person)).not.toContain("yo");
    expect(ofRain.at(-1)!.forms).toEqual([]);

    for (const other of ["zumbar", "manta"]) {
      const res = await learner.call(formsPath(profileId, words.get(other)!.id));
      expect(res.status).toBe(404);
    }
  });

  it("stores a Serbian table with its pair, and gives the «я» form of its window", async () => {
    /** The sets of a regular verb on «-iti» or «-ati», but for its present. */
    const serbian = (stem: string, pair: string, present: string[]) => [
      {
        meanings: [],
        source: "srlex",
        pair,
        cells: {
          present,
          participle: ["o", "la", "li", "le"].map((end) => `${stem}${end}`),
          future: ["ću", "ćeš", "će", "ćemo", "ćete", "će"].map((end) => `${stem}${end}`),
          imperative: ["j", "jmo", "jte"].map((end) => `${stem}${end}`),
        },
      },
    ];
    const present = ["vežem", "vežeš", "veže", "vežemo", "vežete", "vežu"];
    const cooking = ["kuvam", "kuvaš", "kuva", "kuvamo", "kuvate", "kuvaju"];
    const verbs = {
      vezati: serbian("veza", "svezati", present),
      kuvati: serbian("kuva", "skuvati", cooking),
    };
    for (const [name, sets] of Object.entries(verbs))
      await bindings.FILES.put(
        verbGroupKey("sr", verbGroup(name)),
        JSON.stringify({ [name]: sets }),
      );
    await bindings.FILES.put(verbBuiltKey("sr"), "1");
    const learner = await reusedLearner();
    const profileId = await profileOf(learner, "sr");
    models.queued.digest = [lessonWords(verb("vezati", "вязать"), verb("kuvati", "готовить"))];
    await upload(learner, profileId, ["one.txt"]);
    await work();
    models.reset();

    await build();

    expect(await states()).toEqual([
      ["kuvati", "", "ready", null],
      ["vezati", "", "ready", null],
    ]);
    const words = await wordsOf(learner, profileId);
    expect(words.get("vezati")).toMatchObject({ form: "ja vežem", hasForms: true });
    expect(words.get("kuvati")).toMatchObject({ hasForms: true });
    expect(words.get("kuvati")).not.toHaveProperty("form");

    const window = await learner.json<DictionaryWordForms>(
      formsPath(profileId, words.get("vezati")!.id),
    );
    expect(window).toMatchObject({ verb: "vezati", pair: "svezati" });
    const tenses = window.groups.flatMap((g) => g.tenses);
    expect(tenses.map((t) => t.name)).toEqual([
      "Prezent",
      "Perfekat",
      "Futur",
      "Potencijal",
      "Imperativ",
    ]);
    expect(tenses[0]!.forms[0]).toEqual({ person: "ja", form: "vežem", irregular: true });
    expect(tenses[1]!.forms[0]).toEqual({ person: "ja", form: "vezao/vezala sam" });
  });

  it("refuses the forms of a word of another Learner", async () => {
    await writeFiles(WINDOW_FILES);
    const owner = await reusedLearner();
    const profileId = await lessonWith(owner, verb("conducir", "водить"));
    await build();
    const { id } = (await wordsOf(owner, profileId)).get("conducir")!;

    const stranger = await signUp();
    for (const path of [formsPath(profileId, id), formsPath(await profileOf(stranger), id)]) {
      const res = await stranger.call(path);
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ message: VERB_FORMS_NOT_FOUND });
    }
    expect((await app.request(formsPath(profileId, id), {}, env)).status).toBe(401);
    expect((await owner.call(formsPath(profileId, id))).status).toBe(200);
  });

  describe("the tenses that the rules of «Учебник» teach", () => {
    const record = () => writeRuleTenses(env, jobStep);

    // Rules that other tests left would be work too.
    beforeEach(async () => {
      await plainDb.prepare("UPDATE textbook_entry SET tenses = '[]'").run();
      await writeFiles(WINDOW_FILES);
    });

    /** A Learner with the rule of `firstEdit` in «Учебник» and the verb «conducir». */
    async function taught() {
      const learner = await reusedLearner();
      models.queued.textbookEdit = [firstEdit];
      const profileId = await lessonWith(learner, verb("conducir", "водить"));
      await build();
      models.reset();
      const wordId = (await wordsOf(learner, profileId)).get("conducir")!.id;
      return { learner, profileId, wordId };
    }

    const passedIn = async (learner: Learner, profileId: string, wordId: string) =>
      (await learner.json<DictionaryWordForms>(formsPath(profileId, wordId))).groups
        .flatMap((g) => g.tenses)
        .filter((t) => t.passed)
        .map((t) => t.name);

    it("records the tenses of a saved rule once, from a text with no example", async () => {
      const { learner, profileId, wordId } = await taught();
      const textbook = await textbookOf(learner, profileId);
      expect(await passedIn(learner, profileId, wordId)).toEqual([]);
      expect(await hasRulesWithoutTenses(env)).toBe(true);
      models.queued.ruleTenses = [tensesOf(["Pretérito indefinido"])];

      await record();

      const { system, user } = models.requests[0]!;
      expect(system).toContain("Ученик изучает язык: Испанский.");
      expect(user).toContain("Времена: Presente, Pretérito perfecto, Pretérito indefinido, ");
      expect(user).toContain("## Правило 1. Окончания\nУ глаголов на -ar окончание -é.");
      expect(user).not.toContain(example.target);
      expect(await passedIn(learner, profileId, wordId)).toEqual(["Pretérito indefinido"]);
      expect(await textbookOf(learner, profileId)).toEqual(textbook);
      await record();
      expect(asked("ruleTenses")).toBe(1);
    });

    it("asks again about a rule with a new explanation, not about one with new examples", async () => {
      const { learner, profileId } = await taught();
      await record();
      /** A later lesson that changes the rule. */
      const lesson = async (update: object) => {
        models.queued.textbookEdit = [edit({ updateEntries: [{ entry: "E1", ...update }] })];
        await upload(learner, profileId, ["two.txt"]);
        await work();
      };

      await lesson({ examples: [{ target: "Canté.", translation: "Я спел." }] });
      expect(JSON.stringify(await textbookOf(learner, profileId))).toContain("Canté.");
      expect(await hasRulesWithoutTenses(env)).toBe(false);

      await lesson({ rule: ["Окончание -é говорит о прошлом."] });
      expect(await hasRulesWithoutTenses(env)).toBe(true);
    });

    it("counts the rules of its own Profile only, and asks about no language with no tables", async () => {
      const { learner, profileId, wordId } = await taught();
      models.queued.ruleTenses = [tensesOf(["Pretérito indefinido"])];
      await record();

      const other = await signUp();
      const otherProfile = await lessonWith(other, verb("conducir", "водить"));
      const otherWord = (await wordsOf(other, otherProfile)).get("conducir")!.id;
      expect(await passedIn(other, otherProfile, otherWord)).toEqual([]);
      expect(await passedIn(learner, profileId, wordId)).toEqual(["Pretérito indefinido"]);

      models.queued.textbookEdit = [firstEdit];
      await upload(other, await profileOf(other, "pt"), ["one.txt"]);
      await work();
      expect(await hasRulesWithoutTenses(env)).toBe(false);
    });

    it("tries a rule with no answer a few times only", async () => {
      await taught();
      models.answers.ruleTenses = () => tensesOf();

      for (let run = 0; run < 4; run += 1) await record();

      expect(asked("ruleTenses")).toBe(3);
      expect(await hasRulesWithoutTenses(env)).toBe(false);
    });

    describe("the examples of the passed tenses", () => {
      const write = () => writeVerbExamples(env, jobStep);
      const translation = "Я вожу медленно.";
      /** The Tutor's answer: a sentence for each card, in the order of the question. */
      const examplesOf = (...sentences: string[]) =>
        JSON.stringify({
          examples: sentences.map((sentence, i) => ({ number: i + 1, sentence, translation })),
        });

      /** A Learner with the verb «conducir» whose «Учебник» teaches these tenses. */
      async function passedWith(...tenses: string[]) {
        const found = await taught();
        models.queued.ruleTenses = [tensesOf(tenses)];
        await record();
        models.reset();
        return found;
      }

      /** The examples that the window shows, by the name of the tense. */
      const shownIn = async (learner: Learner, profileId: string, wordId: string) =>
        Object.fromEntries(
          (await learner.json<DictionaryWordForms>(formsPath(profileId, wordId))).groups
            .flatMap((g) => g.tenses)
            .flatMap((t) => (t.example ? [[t.name, t.example]] : [])),
        );
      const present = { before: "Yo ", form: "conduzco", after: " despacio.", translation };

      it("writes a checked example for a passed tense only, shared by all Learners", async () => {
        const { learner, profileId, wordId } = await passedWith("Presente");
        expect(await shownIn(learner, profileId, wordId)).toEqual({});
        expect(await hasCardsWithoutExample(env)).toBe(true);
        models.queued.verbExamples = [examplesOf("Yo conduzco despacio.")];

        await write();

        const [tutor, methodologist] = models.requests;
        expect(tutor!.system).toContain("Ученик изучает язык: Испанский.");
        for (const r of [tutor!, methodologist!])
          expect(r.system).toContain("## Местные варианты языка");
        expect(tutor!.user).toContain(
          "## Карточка 1\nГлагол: conducir — водить\nВремя: Presente\nФормы: yo: conduzco, tú: ",
        );
        expect(tutor!.user).not.toContain("## Карточка 2");
        expect(methodologist!.user).toContain(
          `Предложение: Yo conduzco despacio.\nФорма: conduzco\nПеревод: ${translation}`,
        );
        expect(await shownIn(learner, profileId, wordId)).toEqual({ Presente: present });
        expect(await hasCardsWithoutExample(env)).toBe(false);

        // The tense is not passed for this Learner.
        const other = await signUp();
        const otherProfile = await lessonWith(other, verb("conducir", "водить"));
        const otherWord = (await wordsOf(other, otherProfile)).get("conducir")!.id;
        expect(await shownIn(other, otherProfile, otherWord)).toEqual({});
      });

      it.each([
        ["a sentence without the form of the table", "Yo manejo despacio.", 0],
        ["a sentence that the Methodologist refuses", "Yo conduzco despacio.", 3],
      ])("shows no %s, and tries the card a few times only", async (_what, sentence, reviews) => {
        const { learner, profileId, wordId } = await passedWith("Presente");
        models.answers.verbExamples = () => examplesOf(sentence);
        models.answers.reviewExamples = () =>
          JSON.stringify({ checks: [{ number: 1, ok: false }] });

        for (let run = 0; run < 4; run += 1) await write();

        expect(asked("verbExamples")).toBe(3);
        expect(asked("reviewExamples")).toBe(reviews);
        expect(await hasCardsWithoutExample(env)).toBe(false);
        expect(await shownIn(learner, profileId, wordId)).toEqual({});
        expect(await passedIn(learner, profileId, wordId)).toEqual(["Presente"]);
      });

      it("writes the example of a newly passed tense and keeps the one it has", async () => {
        const { learner, profileId, wordId } = await passedWith("Presente");
        models.queued.verbExamples = [examplesOf("Yo conduzco despacio.")];
        await write();
        await plainDb
          .prepare("UPDATE textbook_entry SET tenses = ? WHERE tenses != '[]'")
          .bind(JSON.stringify(["present", "preterite"]))
          .run();
        models.reset();
        // The made-up form of the files.
        models.queued.verbExamples = [examplesOf("Ayer conduc-preterite-0 despacio.")];

        await write();

        expect(models.requests[0]!.user).toContain("Время: Pretérito indefinido");
        expect(models.requests[0]!.user).not.toContain("Время: Presente");
        expect(await shownIn(learner, profileId, wordId)).toEqual({
          Presente: present,
          "Pretérito indefinido": {
            before: "Ayer ",
            form: "conduc-preterite-0",
            after: " despacio.",
            translation,
          },
        });
      });

      it("keeps an example of a table built again while its form stays", async () => {
        const { learner, profileId, wordId } = await passedWith("Presente");
        models.queued.verbExamples = [examplesOf("Yo conduzco despacio.")];
        await write();

        await writeFiles(WINDOW_FILES, Date.now() + 1000);
        await build();
        expect(await shownIn(learner, profileId, wordId)).toEqual({ Presente: present });
        expect(await hasCardsWithoutExample(env)).toBe(false);

        await writeFiles({ conducir: [entry("guia", ["to drive"])] }, Date.now() + 2000);
        await build();
        expect(await shownIn(learner, profileId, wordId)).toEqual({});
        models.queued.verbExamples = [examplesOf("Yo guia-present-0 despacio.")];
        await write();
        expect(await shownIn(learner, profileId, wordId)).toEqual({
          Presente: { ...present, form: "guia-present-0" },
        });
      });
    });
  });

  describe("an English verb", () => {
    /** A set of forms of an English verb: «he/she/it», past, past participle and «-ing». */
    const englishEntry = (forms: string, meanings: string[] = []): EnglishEntry => {
      const [third, past, participle, ing] = forms.split(" ").map((form) => [form]);
      return {
        meanings,
        source: "wiktionary",
        forms: { third: third!, past: past!, participle: participle!, ing: ing! },
      };
    };
    const ENGLISH_FILES = {
      lie: [
        englishEntry("lies lay lain lying", ["to recline"]),
        englishEntry("lies lied lied lying", ["to tell untruths"]),
      ],
      swim: [englishEntry("swims swam swum swimming")],
      walk: [englishEntry("walks walked walked walking")],
      blimp: [],
    };

    beforeEach(async () => {
      for (const [name, entries] of Object.entries(ENGLISH_FILES))
        await bindings.FILES.put(
          verbGroupKey("en", verbGroup(name)),
          JSON.stringify({ [name]: entries }),
        );
      await bindings.FILES.put(verbBuiltKey("en"), "1");
    });

    /** A new English Profile whose lesson gave these words. */
    async function englishWith(learner: Learner, ...words: object[]) {
      const profileId = await profileOf(learner, "en");
      models.queued.digest = [lessonWords(...words)];
      await upload(learner, profileId, ["one.txt"]);
      await work();
      models.reset();
      return profileId;
    }

    const windowOf = async (learner: Learner, profileId: string, word: string) =>
      learner.json<DictionaryWordForms>(
        formsPath(profileId, (await wordsOf(learner, profileId)).get(word)!.id),
      );

    it("has the set of forms of «lie» that fits its meaning", async () => {
      await englishWith(await reusedLearner(), verb("lie", "лежать"), verb("blimp", "блимпить"));
      models.queued.verbMeaning = [JSON.stringify({ entry: 1 })];

      await build();

      expect(await states()).toEqual([
        ["blimp", "", "missing", "глагола нет в источниках"],
        ["lie", "лежать", "ready", null],
      ]);
      expect(models.requests[0]!.system).toContain("Ученик изучает язык: Английский.");
      expect(models.requests[0]!.user).toContain("Набор 2: to tell untruths");
      const forms = JSON.parse((await tables())[1]!.forms!) as Record<string, string[]>;
      expect(forms).toMatchObject({ past: ["lay"], participle: ["lain"] });
    });

    it("shows no «Спряжение» while no set of forms is picked for the meaning", async () => {
      const learner = await reusedLearner();
      const profileId = await englishWith(learner, verb("lie", "врать"));

      await build();

      expect((await wordsOf(learner, profileId)).get("lie")).not.toHaveProperty("hasForms");
    });

    it("shows its past forms in «Словарь» and one row of forms in its window", async () => {
      const learner = await reusedLearner();
      const profileId = await englishWith(learner, verb("swim", "плавать"), verb("walk", "гулять"));
      // A form that was saved before the tables.
      await plainDb.prepare("UPDATE dictionary_word SET form = word_key || 'x'").run();

      await build();

      const words = await wordsOf(learner, profileId);
      expect(words.get("swim")).toMatchObject({
        principalParts: [
          { form: "swam", irregular: true },
          { form: "swum", irregular: true },
        ],
        hasForms: true,
      });
      expect(words.get("walk")).toMatchObject({ hasForms: true });
      expect(words.get("walk")).not.toHaveProperty("principalParts");
      for (const word of words.values()) expect(word).not.toHaveProperty("form");
      const window = await windowOf(learner, profileId, "swim");
      expect(window).toEqual({
        verb: "swim",
        translation: "плавать",
        groups: [],
        row: [
          { form: "swim", note: "основа" },
          { form: "swims", note: "he, she, it" },
          { form: "swam", irregular: true, note: "вчера" },
          { form: "swum", irregular: true, note: "после have" },
          { form: "swimming", irregular: true, note: "прямо сейчас" },
        ],
        cards: [
          { name: "Present Simple" },
          { name: "Past Simple" },
          { name: "Present Continuous" },
          { name: "Present Perfect" },
          { name: "Future Simple" },
          { name: "Past Continuous" },
        ],
        credits: [VERB_CREDITS.wiktionary],
      });
    });

    it("shows a checked example on each card, passed or not, with the verb marked", async () => {
      const learner = await reusedLearner();
      const profileId = await englishWith(learner, verb("swim", "плавать"));
      await build();
      models.reset();
      const sentences = [
        "I swim daily.",
        "I swam yesterday.",
        "I am swimming now.",
        "She has swum.",
        "I will swim tomorrow.",
        "I was swimming.",
      ];
      const translation = "Я плаваю.";
      models.queued.verbExamples = [
        JSON.stringify({
          examples: sentences.map((sentence, i) => ({ number: i + 1, sentence, translation })),
        }),
      ];

      await writeVerbExamples(env, jobStep);

      const [tutor, methodologist] = models.requests;
      expect(tutor!.system).toContain("Ученик изучает язык: Английский.");
      expect(tutor!.user).toContain("Время: Present Perfect\nФормы: have swum, has swum");
      expect(methodologist!.user).toContain("Предложение: She has swum.\nФорма: has swum");
      const { cards } = await windowOf(learner, profileId, "swim");
      expect(cards!.map((card) => card.example?.form)).toEqual([
        "swim",
        "swam",
        "swimming",
        "swum",
        "swim",
        "swimming",
      ]);
      expect(cards![3]!.example).toEqual({
        before: "She has ",
        form: "swum",
        after: ".",
        translation,
      });
      expect(await hasCardsWithoutExample(env)).toBe(false);
    });

    it("marks the cards of the tenses that «Учебник» teaches", async () => {
      // Rules that other tests left would be work too.
      await plainDb.prepare("UPDATE textbook_entry SET tenses = '[]'").run();
      const learner = await reusedLearner();
      models.queued.textbookEdit = [firstEdit];
      const profileId = await englishWith(learner, verb("swim", "плавать"));
      await build();
      models.reset();
      models.queued.ruleTenses = [tensesOf(["Past Simple"])];

      await writeRuleTenses(env, jobStep);

      expect(models.requests[0]!.system).toContain("Ученик изучает язык: Английский.");
      expect(models.requests[0]!.user).toContain("Времена: Present Simple, Past Simple, ");
      const { cards } = await windowOf(learner, profileId, "swim");
      expect(cards!.filter((card) => card.passed).map((card) => card.name)).toEqual([
        "Past Simple",
      ]);
    });
  });

  describe("a French verb", () => {
    /** Writes the group file of «chanter», each form made of its row and number. */
    async function writeChanter(fields: Partial<RowsEntry> = {}, builtAt = 1) {
      const entry: RowsEntry = {
        meanings: [],
        source: "wiktionary",
        forms: Object.fromEntries(
          Object.entries(SIMPLE_ROWS.fr).map(([row, cells]) => [
            row,
            Array.from({ length: cells }, (_, i) => `chant-${row}-${i}`),
          ]),
        ),
        aux: ["avoir"],
        ...fields,
      };
      await bindings.FILES.put(
        verbGroupKey("fr", verbGroup("chanter")),
        JSON.stringify({ chanter: [entry] }),
      );
      await bindings.FILES.put(verbBuiltKey("fr"), String(builtAt));
    }

    it("has no button while the sources differ on a form, and the Team sees the cell", async () => {
      await writeChanter({
        differs: [{ row: "present", index: 4, forms: ["chantez", "chantès"] }],
      });
      const team = await signUp({ team: true });
      const profileId = await profileOf(team, "fr");
      models.queued.digest = [lessonWords(verb("chanter", "петь"))];
      await upload(team, profileId, ["one.txt"]);
      await work();
      models.reset();

      await build();

      const missing = "источники расходятся: Présent (vous): «chantez» и «chantès»";
      expect(await states()).toEqual([["chanter", "", "missing", missing]]);
      expect((await wordsOf(team, profileId)).get("chanter")).not.toHaveProperty("hasForms");
      const { items } = await team.json<TeamVerbList>("/team/verbs");
      expect(items).toEqual([
        { language: "fr", verb: "chanter", missing, triedAt: expect.any(String) },
      ]);

      // The files of a build with the correction, and the next start of the app.
      await writeChanter({}, Date.now());
      env.APP_STARTED_AT = String(Math.floor(Date.now() / 1000) + 60);
      await build();

      expect((await wordsOf(team, profileId)).get("chanter")).toMatchObject({ hasForms: true });
      expect(await team.json<TeamVerbList>("/team/verbs")).toEqual({ items: [] });
    });
  });

  describe("the window of a French or German verb", () => {
    /** Writes the group file of a verb; each row is its forms by commas. */
    async function writeForms(
      language: "fr" | "de",
      name: string,
      rows: Record<string, string>,
      aux: string,
    ) {
      const entry: RowsEntry = {
        meanings: [],
        source: "wiktionary",
        forms: Object.fromEntries(
          Object.entries(rows).map(([row, forms]) => [row, forms.split(",")]),
        ),
        aux: aux.split(","),
      };
      await bindings.FILES.put(
        verbGroupKey(language, verbGroup(name)),
        JSON.stringify({ [name]: [entry] }),
      );
      await bindings.FILES.put(verbBuiltKey(language), "1");
    }

    /** A new Profile of the language whose lesson gave these words. */
    async function lessonIn(learner: Learner, language: string, ...words: object[]) {
      const profileId = await profileOf(learner, language);
      models.queued.digest = [lessonWords(...words)];
      await upload(learner, profileId, ["one.txt"]);
      await work();
      models.reset();
      return profileId;
    }

    const windowOf = async (learner: Learner, profileId: string, word: string) =>
      learner.json<DictionaryWordForms>(
        formsPath(profileId, (await wordsOf(learner, profileId)).get(word)!.id),
      );

    it("gives the «я» form, the head, the marked forms and the passed tense", async () => {
      await writeForms(
        "fr",
        "lever",
        {
          gerund: "levant",
          participle: "levé",
          present: "lève,lèves,lève,levons,levez,lèvent",
          imperfect: "levais,levais,levait,levions,leviez,levaient",
          future: "lèverai,lèveras,lèvera,lèverons,lèverez,lèveront",
          conditional: "lèverais,lèverais,lèverait,lèverions,lèveriez,lèveraient",
          subjunctivePresent: "lève,lèves,lève,levions,leviez,lèvent",
          imperative: "lève,levons,levez",
        },
        "avoir",
      );
      // A verb in «-oir», which has no regular model.
      await writeForms(
        "fr",
        "revoir",
        {
          gerund: "revoyant",
          participle: "revu",
          present: "revois,revois,revoit,revoyons,revoyez,revoient",
          imperfect: "revoyais,revoyais,revoyait,revoyions,revoyiez,revoyaient",
          future: "reverrai,reverras,reverra,reverrons,reverrez,reverront",
          conditional: "reverrais,reverrais,reverrait,reverrions,reverriez,reverraient",
          subjunctivePresent: "revoie,revoies,revoie,revoyions,revoyiez,revoient",
          imperative: "revois,revoyons,revoyez",
        },
        "avoir",
      );
      // Rules that other tests left would be work too.
      await plainDb.prepare("UPDATE textbook_entry SET tenses = '[]'").run();
      const learner = await reusedLearner();
      models.queued.textbookEdit = [firstEdit];
      const profileId = await lessonIn(
        learner,
        "fr",
        verb("se lever", "вставать"),
        verb("revoir", "видеть снова"),
      );

      await build();

      const words = await wordsOf(learner, profileId);
      expect(words.get("se lever")).toMatchObject({ form: "je me lève", hasForms: true });
      expect(words.get("se lever")).not.toHaveProperty("regularForm");
      expect(words.get("revoir")).toMatchObject({ form: "je revois" });
      expect(words.get("revoir")).not.toHaveProperty("regularForm");

      models.queued.ruleTenses = [tensesOf(["Présent"])];
      await writeRuleTenses(env, jobStep);
      const translation = "Я встаю рано.";
      models.reset();
      // One card for each of the two verbs.
      models.queued.verbExamples = [
        JSON.stringify({
          examples: ["Je revois Paris.", "Je me lève tôt."].map((sentence, i) => ({
            number: i + 1,
            sentence,
            translation,
          })),
        }),
      ];
      await writeVerbExamples(env, jobStep);

      const window = await windowOf(learner, profileId, "se lever");
      expect(window.head).toEqual([
        { label: "Participes", form: { form: "se levant" } },
        { form: { form: "levé" } },
      ]);
      expect(window.groups.map((g) => g.title)).toEqual([
        "Настоящее и прошедшее",
        "Будущее и условие",
        "Желание и просьба",
      ]);
      const tenses = window.groups.flatMap((g) => g.tenses);
      // The stem changes where the ending is mute; the regular model keeps «lev».
      expect(tenses[0]).toMatchObject({ name: "Présent", passed: true });
      expect(tenses[0]!.forms.map((f) => [f.form, f.irregular ?? false])).toEqual([
        ["me lève", true],
        ["te lèves", true],
        ["se lève", true],
        ["nous levons", false],
        ["vous levez", false],
        ["se lèvent", true],
      ]);
      expect(tenses.filter((t) => t.passed).map((t) => t.name)).toEqual(["Présent"]);
      expect(tenses.filter((t) => t.example).map((t) => [t.name, t.example])).toEqual([
        ["Présent", { before: "Je ", form: "me lève", after: " tôt.", translation }],
      ]);

      const [present] = (await windowOf(learner, profileId, "revoir")).groups[0]!.tenses;
      expect(present!.forms.every((f) => f.irregular)).toBe(true);
    });

    it("has no button for a doubtful pronoun or helper verb, and tells the Team why", async () => {
      await writeForms(
        "de",
        "setzen",
        {
          participle: "gesetzt",
          present: "setze,setzt,setzt,setzen,setzt,setzen",
          preterite: "setzte,setztest,setzte,setzten,setztet,setzten",
          conditional: "setzte,setztest,setzte,setzten,setztet,setzten",
          imperative: "setze,setzt",
        },
        "haben",
      );
      await writeForms(
        "de",
        "verschaffen",
        {
          participle: "verschafft",
          present: "verschaffe,verschaffst,verschafft,verschaffen,verschafft,verschaffen",
          preterite: "verschaffte,verschafftest,verschaffte,verschafften,verschafftet,verschafften",
          conditional:
            "verschaffte,verschafftest,verschaffte,verschafften,verschafftet,verschafften",
          imperative: "verschaffe,verschafft",
        },
        "haben",
      );
      // A verb that names both helpers and is on no list of the app.
      await writeForms(
        "de",
        "biegen",
        {
          participle: "gebogen",
          present: "biege,biegst,biegt,biegen,biegt,biegen",
          preterite: "bog,bogst,bog,bogen,bogt,bogen",
          conditional: "böge,bögest,böge,bögen,böget,bögen",
          imperative: "bieg,biegt",
        },
        "haben,sein",
      );
      const team = await signUp({ team: true });
      const profileId = await lessonIn(
        team,
        "de",
        verb("sich setzen", "садиться"),
        verb("sich verschaffen", "добывать себе"),
        verb("biegen", "гнуть"),
      );

      await build();

      const words = await wordsOf(team, profileId);
      expect(words.get("sich setzen")).toMatchObject({
        form: "ich setze mich",
        regularForm: true,
        hasForms: true,
      });
      expect(words.get("sich verschaffen")).not.toHaveProperty("hasForms");
      expect(words.get("sich verschaffen")).not.toHaveProperty("form");
      expect((await windowOf(team, profileId, "sich setzen")).head).toEqual([
        { label: "Partizip II", form: { form: "gesetzt" } },
        { form: { form: "haben" } },
      ]);
      const { items } = await team.json<TeamVerbList>("/team/verbs");
      expect(items).toEqual([
        {
          language: "de",
          verb: "biegen",
          missing: "приложение не уверено во вспомогательном глаголе",
          triedAt: expect.any(String),
        },
        {
          language: "de",
          verb: "sich verschaffen",
          missing: "приложение не уверено в формах с возвратным местоимением",
          triedAt: expect.any(String),
        },
      ]);
    });
  });

  it.each([
    ["it", "correre"],
    ["pt", "correr"],
    ["tr", "koşmak"],
    ["ja", "走る"],
    ["ko", "달리다"],
    ["zh", "跑"],
  ])("gives a verb of «%s» no table and no button", async (language, word) => {
    const learner = await reusedLearner();
    const profileId = await profileOf(learner, language);
    models.queued.digest = [lessonWords(verb(word, "идти"))];
    await upload(learner, profileId, ["one.txt"]);
    await work();
    models.reset();

    expect(await hasVerbsWithoutTable(env)).toBe(false);
    await build();

    expect(await states()).toEqual([]);
    expect((await wordsOf(learner, profileId)).get(word)).not.toHaveProperty("hasForms");
  });

  it("gives the credits and licences of the sources once they are loaded", async () => {
    const ask = () => app.request("/languages/es/verb-credits", {}, env);
    expect((await ask()).status).toBe(404);
    await bindings.FILES.put(verbLicenceKey("es"), "Verb forms: …");
    expect(await (await ask()).json()).toEqual({ text: "Verb forms: …" });
  });
});

describe("Команда", () => {
  it("closes the Team pages to a Learner without the role", async () => {
    const learner = await signUp();
    expect((await learner.call("/team/flows")).status).toBe(403);
    expect((await learner.call("/team/checks")).status).toBe(403);
    expect((await learner.call("/team/costs")).status).toBe(403);
    expect((await learner.call("/team/standards")).status).toBe(403);
    expect((await learner.call("/team/verbs")).status).toBe(403);
  });

  describe("Стандарты текста", () => {
    const PATH = "/team/standards";
    let team: Learner;
    let learner: Learner;
    beforeAll(async () => {
      team = await signUp({ team: true });
      learner = await signUp();
    });
    afterEach(async () => {
      // The next read writes revision 1 again, so the other tests keep the built-in Edition.
      await env.DB.prepare("DELETE FROM playbook_standards").run();
    });

    /** The request the page sends for the standards it read, with one stop word added. */
    const saveOf = (read: Standards, stopWords = [...read.stopWords, "ещё слово"]) => ({
      baseRevision: read.revision,
      blocks: read.blocks.map(({ id, text, agents }) => ({ id, text, agents })),
      replyPacks: read.replyPacks.map(({ code, name, promptName, text, agents }) => ({
        code,
        name,
        promptName,
        text,
        agents,
      })),
      learnedPacks: read.learnedPacks.map(({ code, name, text, agents }) => ({
        code,
        name,
        text,
        agents,
      })),
      stopWords,
    });

    it("gives the Team the standards with revision 1 and the built-in Edition", async () => {
      const res = await team.call(PATH);
      expect(res.status).toBe(200);
      const read = (await res.json()) as Standards;
      expect(read.revision).toBe(1);
      expect(read.edition).toBe(PLAYBOOK_EDITION);
      expect(read.blocks.map((b) => b.id)).toEqual(["base", "revise", "strict"]);
      expect(read.blocks[0]!.tokens).toBeGreaterThan(0);
      expect(read.replyPacks.map((p) => p.code)).toEqual(["ru"]);
    });

    it("saves the next revision and gives its number and Edition", async () => {
      const read = await team.json<Standards>(PATH);
      const res = await team.call(PATH, put(saveOf(read)));
      expect(res.status).toBe(200);
      const saved = (await res.json()) as Standards;
      expect(saved.revision).toBe(2);
      expect(saved.edition).not.toBe(read.edition);
      expect(saved.stopWords).toContain("ещё слово");
      expect(await team.json(PATH)).toEqual(saved);
    });

    it("answers 200 with the current revision when nothing changed", async () => {
      const read = await team.json<Standards>(PATH);
      const res = await team.call(PATH, put(saveOf(read, read.stopWords)));
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual(read);
    });

    it("answers 409 to a save made on an old revision", async () => {
      const read = await team.json<Standards>(PATH);
      expect((await team.call(PATH, put(saveOf(read)))).status).toBe(200);
      const stale = await team.call(PATH, put(saveOf(read, ["другое"])));
      expect(stale.status).toBe(409);
      expect(((await stale.json()) as { message: string }).message).toContain("Обновите страницу");
    });

    it("answers 400 to a block with an empty text, and to a body of the wrong shape", async () => {
      const read = await team.json<Standards>(PATH);
      const empty = saveOf(read);
      empty.blocks[0]!.text = "";
      expect((await team.call(PATH, put(empty))).status).toBe(400);
      expect((await team.call(PATH, put({ baseRevision: "1" }))).status).toBe(400);
      expect((await team.json<Standards>(PATH)).revision).toBe(1);
    });

    it("answers 401 without a session", async () => {
      expect((await app.request(PATH, {}, env)).status).toBe(401);
      expect((await app.request(PATH, put({}), env)).status).toBe(401);
    });

    it("refuses a Learner and keeps the revision", async () => {
      const read = await team.json<Standards>(PATH);
      expect((await learner.call(PATH)).status).toBe(403);
      expect((await learner.call(PATH, put(saveOf(read)))).status).toBe(403);
      expect((await team.json<Standards>(PATH)).revision).toBe(1);
    });
  });

  describe("Провайдер расшифровки речи", () => {
    const PATH = "/team/settings/asr-provider";
    let team: Learner;
    let learner: Learner;
    beforeAll(async () => {
      team = await signUp({ team: true });
      learner = await signUp();
    });
    afterEach(async () => {
      await env.DB.prepare("DELETE FROM setting").run();
    });

    it("is Whisper on a database with no saved value", async () => {
      expect(await team.json(PATH)).toEqual({ provider: "whisper" });
    });

    it("returns the saved provider on the next read", async () => {
      const saved = await team.call(PATH, put({ provider: "tinyasr" }));
      expect(saved.status).toBe(200);
      expect(await saved.json()).toEqual({ provider: "tinyasr" });
      expect(await team.json(PATH)).toEqual({ provider: "tinyasr" });
      await team.call(PATH, put({ provider: "whisper" }));
      expect(await team.json(PATH)).toEqual({ provider: "whisper" });
    });

    it("refuses a provider it does not know", async () => {
      expect((await team.call(PATH, put({ provider: "other" }))).status).toBe(400);
      expect(await team.json(PATH)).toEqual({ provider: "whisper" });
    });

    it("answers 401 without a session", async () => {
      expect((await app.request(PATH, {}, env)).status).toBe(401);
      expect((await app.request(PATH, put({ provider: "tinyasr" }), env)).status).toBe(401);
    });

    it("answers 403 to a Learner without the role and keeps the value", async () => {
      expect((await learner.call(PATH)).status).toBe(403);
      expect((await learner.call(PATH, put({ provider: "tinyasr" }))).status).toBe(403);
      expect(await team.json(PATH)).toEqual({ provider: "whisper" });
    });
  });
});

describe("Главные фразы старых уроков", () => {
  /** The steps of the one-time job, each run once with no engine behind it. */
  const jobStep = {
    do: (_name: string, a: unknown, b?: unknown) => ((b ?? a) as () => Promise<unknown>)(),
  } as unknown as Parameters<typeof markOldLessons>[1];

  const asked = () => models.calls.filter((r) => r === "keyPhrases").length;

  const storedDigest = async (materialId: string) => {
    const row = await plainDb
      .prepare("SELECT digest FROM material_digest WHERE material_id = ?")
      .bind(materialId)
      .first<{ digest: string }>();
    return JSON.parse(row!.digest) as { about: string; keyPhrases?: string[] };
  };

  /** A lesson as it was stored before the yellow marker: with no list of main phrases. */
  async function oldLesson(learner: Learner, profileId: string) {
    const materialId = await upload(learner, profileId, ["lesson.txt"]);
    await work();
    await plainDb
      .prepare(
        "UPDATE material_digest SET digest = json_remove(digest, '$.keyPhrases') WHERE material_id = ?",
      )
      .bind(materialId)
      .run();
    return materialId;
  }

  /** One run of the job; the pauses between the tries of a refused request are skipped. */
  async function runJob() {
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    let done = false;
    const run = markOldLessons(env, jobStep).finally(() => (done = true));
    while (!done) {
      await vi.advanceTimersByTimeAsync(20_000);
      await new Promise((resolve) => setImmediate(resolve));
    }
    vi.useRealTimers();
    await run;
  }

  // Lessons that other tests left without a list, and rules without tenses, are no work of these
  // tests.
  beforeEach(async () => {
    await plainDb.prepare("UPDATE textbook_entry SET tenses = '[]'").run();
    await plainDb
      .prepare(
        "UPDATE material_digest SET digest = json_set(digest, '$.keyPhrases', json('[]')) WHERE json_type(digest, '$.keyPhrases') IS NULL",
      )
      .run();
  });

  it("asks once for each old lesson, keeps its text and only the phrases that stand in it", async () => {
    const team = await signUp({ team: true });
    const profileId = await profileOf(team);
    const lessons = [await oldLesson(team, profileId), await oldLesson(team, profileId)];
    const before = await Promise.all(lessons.map(storedDigest));
    models.reset();

    await runJob();

    expect(asked()).toBe(2);
    expect(models.requests[0]!.user).toContain("# О чём материал");
    expect(models.requests[0]!.user).toContain("У глаголов на -ar окончание -é.");
    for (const [i, materialId] of lessons.entries())
      expect(await storedDigest(materialId)).toEqual({
        ...before[i],
        keyPhrases: ["законченных действий", "окончание -é"],
      });
    const { items } = await team.json<MaterialCostList>("/team/costs");
    for (const materialId of lessons) {
      const { steps } = items.find((m) => m.materialId === materialId)!;
      expect(steps.find((s) => s.step === "keyPhrases")).toMatchObject({
        role: "tutor",
        calls: 1,
        costMicroUsd: 500,
      });
    }

    await runJob();
    expect(asked()).toBe(2);
  });

  it.each([
    ["an answer that is not JSON", "Главных фраз нет."],
    ["an answer outside the schema", JSON.stringify({ keyPhrases: "окончание" })],
    ["an empty answer", "  "],
    ["an error that is no refusal", "DOWN"],
  ])("does not ask again after %s", async (_what, reply) => {
    const learner = await reusedLearner();
    const materialId = await oldLesson(learner, await profileOf(learner));
    const before = await storedDigest(materialId);
    models.reset();
    models.answers.keyPhrases = () => reply;

    await runJob();
    await runJob();

    expect(asked()).toBe(1);
    expect(await storedDigest(materialId)).toEqual({ ...before, keyPhrases: [] });
  });

  it("takes the lesson again in a later run when the provider refused every try", async () => {
    const learner = await reusedLearner();
    const materialId = await oldLesson(learner, await profileOf(learner));
    const before = await storedDigest(materialId);
    models.reset();
    models.answers.keyPhrases = () => "REFUSED";

    await runJob();
    expect(asked()).toBe(4);
    expect(await storedDigest(materialId)).toEqual(before);

    models.reset();
    await runJob();
    expect(asked()).toBe(1);
    expect((await storedDigest(materialId)).keyPhrases).toHaveLength(2);
  });

  it.each([
    ["answers", PHRASES],
    ["refuses", "REFUSED"],
  ])(
    "leaves a lesson that was written again while the provider %s as it is",
    async (_what, reply) => {
      const learner = await reusedLearner();
      const materialId = await oldLesson(learner, await profileOf(learner));
      models.reset();
      // A new Processing stores a new Digest with a new time of the row.
      models.answers.keyPhrases = async () => {
        await plainDb
          .prepare(
            `UPDATE material_digest SET created_at = created_at + 1, digest = json_set(digest, '$.about', 'Новый пересказ урока.', '$.keyPhrases', json('["Новый пересказ"]')) WHERE material_id = ?`,
          )
          .bind(materialId)
          .run();
        return reply;
      };

      await runJob();

      expect(await storedDigest(materialId)).toMatchObject({
        about: "Новый пересказ урока.",
        keyPhrases: ["Новый пересказ"],
      });
    },
  );

  it("starts a run only when there is an old lesson, and one run at a time", async () => {
    let status = "running";
    const create = vi.fn(async () => ({ status: async () => ({ status }) }));
    const jobs = { ...env, ONE_TIME_JOBS: { create } as unknown as Env["ONE_TIME_JOBS"] };
    const LATER = 5 * 60 * 1000;
    const learner = await reusedLearner();
    const profileId = await profileOf(learner);
    // A word left by another test has no help yet, which is work of its own.
    await plainDb.prepare("DELETE FROM dictionary_word").run();
    // With no word, the saved words that are not clean yet are no work.
    await plainDb.prepare("DELETE FROM setting WHERE key = 'savedWordFieldsCleaned'").run();

    await lookForOneTimeJobs(jobs, Date.now() + LATER);
    expect(create).not.toHaveBeenCalled();

    await oldLesson(learner, profileId);
    // A request of the app starts the look, once the pause since the last look is over.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 2 * LATER);
    const waited: Promise<unknown>[] = [];
    await app.request("/me", {}, jobs, {
      waitUntil: (p) => void waited.push(p),
      passThroughOnException: () => {},
      props: {},
    });
    await Promise.all(waited);
    expect(create).toHaveBeenCalledTimes(1);

    await lookForOneTimeJobs(jobs, Date.now() + LATER);
    expect(create).toHaveBeenCalledTimes(1);

    status = "complete";
    await lookForOneTimeJobs(jobs, Date.now() + 2 * LATER);
    expect(create).toHaveBeenCalledTimes(2);
  });

  it("starts a run when only an old word Topic of the Textbook is left", async () => {
    const create = vi.fn(async () => ({ status: async () => ({ status: "complete" }) }));
    const jobs = { ...env, ONE_TIME_JOBS: { create } as unknown as Env["ONE_TIME_JOBS"] };
    const learner = await reusedLearner();
    const profileId = await profileOf(learner);
    models.queued.textbookEdit = [firstEdit];
    await upload(learner, profileId, ["one.txt"]);
    await work();
    await plainDb
      .prepare("UPDATE textbook_topic SET section = 'vocabulary' WHERE profile_id = ?")
      .bind(profileId)
      .run();
    await plainDb.prepare("DELETE FROM dictionary_word").run();

    await lookForOneTimeJobs(jobs, Date.now() + 60 * 60 * 1000);

    expect(create).toHaveBeenCalledTimes(1);
    await plainDb.prepare("DELETE FROM profile WHERE id = ?").bind(profileId).run();
  });

  it("starts a run for a word of «Словарь» with no form", async () => {
    const create = vi.fn(async () => ({ status: async () => ({ status: "complete" }) }));
    const jobs = { ...env, ONE_TIME_JOBS: { create } as unknown as Env["ONE_TIME_JOBS"] };
    const learner = await reusedLearner();
    // A word of a language with no «Тренажёр» gets no help: only its form is left.
    const profileId = await profileOf(learner, "pt");
    const materialId = await upload(learner, profileId, ["one.txt"]);
    await work();
    await plainDb.batch([
      plainDb.prepare("DELETE FROM dictionary_word"),
      plainDb.prepare(
        "INSERT OR IGNORE INTO setting (key, value) VALUES ('savedWordFieldsCleaned', 'true')",
      ),
      plainDb
        .prepare(
          "INSERT INTO dictionary_topic (id, profile_id, key, title, position) VALUES (?1, ?2, 'home', 'Дом и быт', 0)",
        )
        .bind(`${materialId}-t`, profileId),
      plainDb
        .prepare(
          "INSERT INTO dictionary_word (id, profile_id, topic_id, word, word_key, translation, part_of_speech) VALUES (?1, ?2, ?3, 'trazer', 'trazer', 'приносить', 'other')",
        )
        .bind(`${materialId}-w`, profileId, `${materialId}-t`),
      plainDb
        .prepare("INSERT INTO dictionary_word_source (word_id, material_id) VALUES (?1, ?2)")
        .bind(`${materialId}-w`, materialId),
    ]);

    // A look that a request above started may still be going on: a call then does nothing.
    await vi.waitFor(async () => {
      await lookForOneTimeJobs(jobs, Date.now() + 7 * 60 * 60 * 1000);
      expect(create).toHaveBeenCalledTimes(1);
    });

    await plainDb
      .prepare("UPDATE dictionary_word SET form = '' WHERE id = ?")
      .bind(`${materialId}-w`)
      .run();
    await lookForOneTimeJobs(jobs, Date.now() + 8 * 60 * 60 * 1000);
    expect(create).toHaveBeenCalledTimes(1);
    await plainDb.prepare("DELETE FROM profile WHERE id = ?").bind(profileId).run();
  });

  it("starts a run for a word of «Словарь» with no description", async () => {
    const create = vi.fn(async () => ({ status: async () => ({ status: "complete" }) }));
    const jobs = { ...env, ONE_TIME_JOBS: { create } as unknown as Env["ONE_TIME_JOBS"] };
    const learner = await reusedLearner();
    const profileId = await profileOf(learner);
    models.queued.textbookEdit = [firstEdit];
    const materialId = await upload(learner, profileId, ["one.txt"]);
    await work();
    await plainDb.prepare("DELETE FROM dictionary_word").run();
    // The saved words are clean, so the missing description is the only work.
    await plainDb
      .prepare(
        "INSERT OR IGNORE INTO setting (key, value) VALUES ('savedWordFieldsCleaned', 'true')",
      )
      .run();
    await plainDb.batch([
      plainDb
        .prepare(
          "INSERT INTO dictionary_topic (id, profile_id, key, title, position) VALUES (?1, ?2, 'home', 'Дом и быт', 0)",
        )
        .bind(`${materialId}-t`, profileId),
      plainDb
        .prepare(
          "INSERT INTO dictionary_word (id, profile_id, topic_id, word, word_key, translation, form, part_of_speech) VALUES (?1, ?2, ?3, 'manta', 'manta', 'одеяло', '', 'noun')",
        )
        .bind(`${materialId}-w`, profileId, `${materialId}-t`),
      plainDb
        .prepare("INSERT INTO dictionary_word_source (word_id, material_id) VALUES (?1, ?2)")
        .bind(`${materialId}-w`, materialId),
    ]);

    await lookForOneTimeJobs(jobs, Date.now() + 2 * 60 * 60 * 1000);

    expect(create).toHaveBeenCalledTimes(1);
    await plainDb.prepare("DELETE FROM profile WHERE id = ?").bind(profileId).run();
  });

  it("starts a run for a word of «Словарь» in an old Topic", async () => {
    const create = vi.fn(async () => ({ status: async () => ({ status: "complete" }) }));
    const jobs = { ...env, ONE_TIME_JOBS: { create } as unknown as Env["ONE_TIME_JOBS"] };
    const learner = await reusedLearner();
    // A word of a language with no «Тренажёр» gets no help, which is work of its own.
    const profileId = await profileOf(learner, "pt");
    const materialId = await upload(learner, profileId, ["one.txt"]);
    await work();
    await plainDb.batch([
      plainDb.prepare("DELETE FROM dictionary_word"),
      plainDb.prepare(
        "INSERT OR IGNORE INTO setting (key, value) VALUES ('savedWordFieldsCleaned', 'true')",
      ),
      plainDb
        .prepare(
          "INSERT INTO dictionary_topic (id, profile_id, title, position) VALUES (?1, ?2, 'Дом', 0)",
        )
        .bind(`${materialId}-t`, profileId),
      plainDb
        .prepare(
          "INSERT INTO dictionary_word (id, profile_id, topic_id, word, word_key, translation, form, part_of_speech) VALUES (?1, ?2, ?3, 'manta', 'manta', 'одеяло', '', 'noun')",
        )
        .bind(`${materialId}-w`, profileId, `${materialId}-t`),
      plainDb
        .prepare("INSERT INTO dictionary_word_source (word_id, material_id) VALUES (?1, ?2)")
        .bind(`${materialId}-w`, materialId),
    ]);

    // A look that a request above started may still be going on: a call then does nothing.
    await vi.waitFor(async () => {
      await lookForOneTimeJobs(jobs, Date.now() + 5 * 60 * 60 * 1000);
      expect(create).toHaveBeenCalledTimes(1);
    });

    await plainDb
      .prepare("UPDATE dictionary_topic SET key = 'home' WHERE id = ?")
      .bind(`${materialId}-t`)
      .run();
    await lookForOneTimeJobs(jobs, Date.now() + 6 * 60 * 60 * 1000);
    expect(create).toHaveBeenCalledTimes(1);
    await plainDb.prepare("DELETE FROM profile WHERE id = ?").bind(profileId).run();
  });

  it("starts a run for saved words that are not clean, and none once they are", async () => {
    const create = vi.fn(async () => ({ status: async () => ({ status: "complete" }) }));
    const jobs = { ...env, ONE_TIME_JOBS: { create } as unknown as Env["ONE_TIME_JOBS"] };
    const profileId = await profileOf(await reusedLearner(), "pt");
    // A word of a language with no «Тренажёр» gets no help: only the job of the saved words is left.
    await plainDb.batch([
      plainDb.prepare("DELETE FROM dictionary_word"),
      plainDb.prepare("DELETE FROM setting WHERE key = 'savedWordFieldsCleaned'"),
      plainDb
        .prepare(
          "INSERT INTO dictionary_topic (id, profile_id, title, position) VALUES (?1, ?2, 'Дом', 0)",
        )
        .bind(`${profileId}-t`, profileId),
      plainDb
        .prepare(
          "INSERT INTO dictionary_word (id, profile_id, topic_id, word, word_key, translation) VALUES (?1, ?2, ?3, 'manta', 'manta', 'одеяло')",
        )
        .bind(`${profileId}-w`, profileId, `${profileId}-t`),
    ]);

    // A look that a request above started may still be going on: a call then does nothing.
    await vi.waitFor(async () => {
      await lookForOneTimeJobs(jobs, Date.now() + 3 * 60 * 60 * 1000);
      expect(create).toHaveBeenCalledTimes(1);
    });

    await plainDb
      .prepare("INSERT INTO setting (key, value) VALUES ('savedWordFieldsCleaned', 'true')")
      .run();
    await lookForOneTimeJobs(jobs, Date.now() + 4 * 60 * 60 * 1000);
    expect(create).toHaveBeenCalledTimes(1);
    await plainDb.prepare("DELETE FROM profile WHERE id = ?").bind(profileId).run();
  });
});

describe("Кабинет преподавателя", () => {
  interface Member {
    id: string;
    learner: Learner;
  }
  interface Room {
    id: string;
    profileId: string;
  }

  /** An account that the product owner let in, as `mise run tutor:grant` does. */
  async function signUpTutor({ team = false } = {}) {
    const tutor = await signUp({ team });
    await plainDb.prepare("INSERT INTO tutor_access (email) VALUES (?)").bind(tutor.email).run();
    return tutor;
  }

  async function newClass(tutor: Learner): Promise<Room> {
    const res = await tutor.call("/tutor/classes", post({ name: "Вторник", language: "es" }));
    expect(res.status).toBe(201);
    return (await res.json()) as Room;
  }

  /** Adds a learner by name and lets them in: the entry by a link is not served yet. */
  async function addMember(tutor: Learner, room: Room, name: string, learner?: Learner) {
    const res = await tutor.call(`/tutor/classes/${room.id}/learners`, post({ name }));
    expect(res.status).toBe(201);
    const { id } = (await res.json()) as { id: string };
    const member: Member = { id, learner: learner ?? (await signUp()) };
    await enter(member);
    return member;
  }

  const enter = ({ id, learner }: Member) =>
    plainDb
      .prepare(
        "UPDATE class_member SET user_id = (SELECT id FROM user WHERE email = ?) WHERE id = ?",
      )
      .bind(learner.email, id)
      .run();

  /** The notebook of a learner in a class; undefined while they have none. */
  const notebookOf = async ({ learner }: Member, room: Room) =>
    (
      await plainDb
        .prepare(
          `SELECT p.id FROM profile p JOIN user u ON u.id = p.user_id
           WHERE u.email = ? AND p.classroom_id = ?`,
        )
        .bind(learner.email, room.id)
        .first<{ id: string }>()
    )?.id;

  const lessonsIn = async (profileId: string | undefined, { learner }: Member) =>
    profileId
      ? ((await learner.json(`/profiles/${profileId}/materials`)) as MaterialList).items
      : [];
  const lessonsOf = async (member: Member, room: Room) =>
    lessonsIn(await notebookOf(member, room), member);

  /** A lesson in the Tutor's notebook of the class, processed. */
  async function classLesson(tutor: Learner, room: Room) {
    const lessonId = await upload(tutor, room.profileId, ["lesson.txt"]);
    await work();
    return lessonId;
  }

  async function give(tutor: Learner, room: Room, lessonId: string, members: Member[]) {
    const res = await tutor.call(
      `/tutor/classes/${room.id}/lessons/${lessonId}/give`,
      post({ learnerIds: members.map((m) => m.id) }),
    );
    await workflows.settle();
    return res;
  }

  async function correct(tutor: Learner, room: Room, lessonId: string, topic: string) {
    const shown = (await tutor.json(`/materials/${lessonId}/digest`)) as Digest;
    const res = await tutor.call(
      `/tutor/classes/${room.id}/lessons/${lessonId}`,
      put({ topic, digest: { ...shown, about: `${topic}: исправлено.` } }),
    );
    expect(res.status).toBe(200);
    await workflows.settle();
  }

  const asked = (role: Role) => models.requests.filter((r) => r.role === role).length;
  const house = () =>
    lessonWords(
      oldWord({ topic: "Дом и быт", word: "la mesa", article: "la", translation: "стол" }),
    );
  const NEW_RULE = "Прошедшее время глаголов на -ar кончается на -é.";
  const correctedEdit = edit({
    updateEntries: [{ entry: "E1", rule: [NEW_RULE], view: sheetView, examples: [example] }],
    upsertAngles: [{ entry: "E1", heading: "По-новому", text: "Иначе." }],
  });

  it("processes a lesson one time and gives it to the ticked learners", async () => {
    models.queued.textbookEdit = [firstEdit];
    models.queued.digest = [house()];
    const tutor = await signUpTutor();
    const room = await newClass(tutor);
    const masha = await addMember(tutor, room, "Маша");
    const petya = await addMember(tutor, room, "Петя");
    const zhenya = await addMember(tutor, room, "Женя");
    const lessonId = await classLesson(tutor, room);

    // Not given yet: no learner sees it, and the class has no «Учебник» of it.
    const lessons = `/tutor/classes/${room.id}/lessons`;
    expect((await tutor.json(lessons)).items).toEqual([
      expect.not.objectContaining({ givenAt: expect.anything() }),
    ]);
    expect(await lessonsOf(masha, room)).toEqual([]);
    expect(asked("textbookEdit")).toBe(0);

    const nobody = await give(tutor, room, lessonId, []);
    expect(nobody.status).toBe(400);
    expect(await nobody.json()).toEqual({ message: NO_LEARNER_TICKED });
    expect(await lessonsOf(masha, room)).toEqual([]);

    const given = await give(tutor, room, lessonId, [masha, petya]);
    expect(given.status).toBe(200);
    expect(await given.json()).toMatchObject({ id: lessonId, givenAt: expect.any(String) });

    // Two learners and one upload: one Processing.
    expect([asked("digest"), asked("textbookEdit")]).toEqual([1, 1]);
    for (const member of [masha, petya]) {
      const profileId = (await notebookOf(member, room))!;
      expect(await lessonsOf(member, room)).toEqual([
        expect.objectContaining({ status: "digestReady" }),
      ]);
      expect(await entriesOf(member.learner, profileId)).toEqual(["Окончания: Через таблицу"]);
      expect(
        JSON.stringify(await member.learner.json(`/profiles/${profileId}/dictionary`)),
      ).toContain("mesa");
    }
    expect(await lessonsOf(zhenya, room)).toEqual([]);

    const again = await give(tutor, room, lessonId, [zhenya]);
    expect(again.status).toBe(400);
    expect(await again.json()).toEqual({ message: LESSON_ALREADY_GIVEN });
  });

  it("gives a later learner the lessons of the whole class and those ticked for them", async () => {
    const tutor = await signUpTutor();
    const room = await newClass(tutor);
    const masha = await addMember(tutor, room, "Маша");
    const petya = await addMember(tutor, room, "Петя");
    // Ticked before Петя entered.
    await plainDb
      .prepare("UPDATE class_member SET user_id = NULL WHERE id = ?")
      .bind(petya.id)
      .run();
    const forAll = await classLesson(tutor, room);
    expect((await give(tutor, room, forAll, [masha, petya])).status).toBe(200);
    const forPetya = await classLesson(tutor, room);
    expect((await give(tutor, room, forPetya, [petya])).status).toBe(200);
    // Not given to anyone.
    await classLesson(tutor, room);

    await enter(petya);
    await giveEarlierLessons(env, petya.id);
    expect(await lessonsOf(petya, room)).toHaveLength(2);
    // A repeat adds nothing.
    await giveEarlierLessons(env, petya.id);
    expect(await lessonsOf(petya, room)).toHaveLength(2);

    const zhenya = await addMember(tutor, room, "Женя");
    await giveEarlierLessons(env, zhenya.id);
    expect(await lessonsOf(zhenya, room)).toHaveLength(1);
  });

  it("corrects a given lesson of the learners who are in the class", async () => {
    models.queued.textbookEdit = [firstEdit];
    const tutor = await signUpTutor();
    const room = await newClass(tutor);
    const masha = await addMember(tutor, room, "Маша");
    const petya = await addMember(tutor, room, "Петя");
    const zhenya = await addMember(tutor, room, "Женя");
    const lessonId = await classLesson(tutor, room);
    await give(tutor, room, lessonId, [masha, petya, zhenya]);
    const own = (await notebookOf(zhenya, room))!;
    const before = (await lessonsIn(own, zhenya))[0]!;
    expect(
      (await tutor.call(`/tutor/classes/${room.id}/learners/${zhenya.id}`, { method: "DELETE" }))
        .status,
    ).toBe(204);
    // Маша started the homework of the lesson, Петя only opened it.
    const [started, opened] = [
      (await lessonsOf(masha, room))[0]!.id,
      (await lessonsOf(petya, room))[0]!.id,
    ];
    await plainDb.batch([
      plainDb
        .prepare("INSERT INTO homework (material_id, answers) VALUES (?, ?)")
        .bind(started, '{"gaps":[]}'),
      plainDb.prepare("INSERT INTO homework (material_id) VALUES (?)").bind(opened),
    ]);

    models.queued.textbookEdit = [correctedEdit];
    await correct(tutor, room, lessonId, "Тема");

    for (const member of [masha, petya]) {
      const [lesson] = await lessonsOf(member, room);
      expect(lesson).toMatchObject({ title: "Тема" });
      expect(await member.learner.json(`/materials/${lesson!.id}/digest`)).toMatchObject({
        about: "Тема: исправлено.",
      });
      const profileId = (await notebookOf(member, room))!;
      expect(await entriesOf(member.learner, profileId)).toEqual(["Окончания: По-новому"]);
    }
    const kept = await plainDb
      .prepare("SELECT material_id FROM homework WHERE material_id IN (?, ?)")
      .bind(started, opened)
      .all<{ material_id: string }>();
    expect(kept.results).toEqual([{ material_id: started }]);
    // Женя keeps the lesson as it was, in a notebook of their own.
    expect(await lessonsIn(own, zhenya)).toEqual([before]);
    expect(await entriesOf(zhenya.learner, own)).toEqual(["Окончания: Через таблицу"]);
  });

  it("keeps all of a removed learner, and gives them a new notebook when they are back", async () => {
    models.queued.textbookEdit = [firstEdit];
    const tutor = await signUpTutor();
    const room = await newClass(tutor);
    const masha = await addMember(tutor, room, "Маша");
    const lessonId = await classLesson(tutor, room);
    await give(tutor, room, lessonId, [masha]);
    const old = (await notebookOf(masha, room))!;

    const removed = await tutor.call(`/tutor/classes/${room.id}/learners/${masha.id}`, {
      method: "DELETE",
    });
    expect(removed.status).toBe(204);
    expect((await tutor.json("/tutor/classes")).items[0].learners).toEqual([]);
    expect(await notebookOf(masha, room)).toBeUndefined();
    expect(await lessonsIn(old, masha)).toHaveLength(1);
    expect(await entriesOf(masha.learner, old)).toHaveLength(1);

    const back = await addMember(tutor, room, "Маша", masha.learner);
    await giveEarlierLessons(env, back.id);
    const fresh = await notebookOf(back, room);
    expect(fresh).not.toBe(old);
    expect(await lessonsIn(fresh, back)).toHaveLength(1);
  });

  it("refuses all but the Tutor of the class, and uploads of a class learner", async () => {
    const tutor = await signUpTutor();
    const room = await newClass(tutor);
    const petya = await addMember(tutor, room, "Петя", await signUp({ team: true }));
    const lessonId = await classLesson(tutor, room);
    await give(tutor, room, lessonId, [petya]);
    const profileId = (await notebookOf(petya, room))!;
    const [copy] = await lessonsOf(petya, room);

    const base = `/tutor/classes/${room.id}`;
    const operations: [string, RequestInit?][] = [
      [`${base}/learners`, post({ name: "Оля" })],
      [`${base}/learners/${petya.id}`],
      [`${base}/learners/${petya.id}`, { method: "DELETE" }],
      [`${base}/lessons`],
      [
        `${base}/lessons/${lessonId}`,
        put({ topic: "", digest: await tutor.json(`/materials/${lessonId}/digest`) }),
      ],
      [`${base}/lessons/${lessonId}/give`, post({ learnerIds: [petya.id] })],
      [`${base}/journal`],
    ];
    const other = await signUpTutor();
    for (const [path, init] of operations) {
      const stranger = await petya.learner.call(path, init);
      expect([path, stranger.status]).toEqual([path, 403]);
      expect(await stranger.json()).toEqual({ message: TUTOR_ONLY });
      const res = await other.call(path, init);
      expect([path, res.status]).toEqual([path, 404]);
      expect(await res.json()).toEqual({ message: CLASS_NOT_FOUND });
    }
    expect(await other.json("/tutor/classes")).toEqual({ items: [] });

    const sources = [{ fileName: "own.txt", mimeType: "text/plain", size: BODY_BYTES }];
    const uploaded = await petya.learner.call(
      `/profiles/${profileId}/materials`,
      post({ sources }),
    );
    expect(uploaded.status).toBe(403);
    expect(await uploaded.json()).toEqual({ message: CLASS_NOTEBOOK_LESSONS });
    const redo = await petya.learner.call(`/team/materials/${copy!.id}/redo`, post());
    expect(redo.status).toBe(409);
    expect(await redo.json()).toEqual({ message: CLASS_NOTEBOOK_LESSONS });
  });

  /** «Сделать заново» of a given lesson, with the copy of the new lesson for Маша not going in. */
  async function redoneWithNoCopy() {
    models.queued.textbookEdit = [firstEdit];
    const tutor = await signUpTutor({ team: true });
    const room = await newClass(tutor);
    const masha = await addMember(tutor, room, "Маша");
    const lessonId = await classLesson(tutor, room);
    await give(tutor, room, lessonId, [masha]);
    const copyId = (await lessonsOf(masha, room))[0]!.id;
    await plainDb
      .prepare(
        `CREATE TRIGGER no_copy BEFORE UPDATE ON material_digest
         WHEN NEW.material_id = '${copyId}' BEGIN SELECT RAISE(ABORT, 'no copy'); END`,
      )
      .run();
    models.answers.textbookEdit = () => correctedEdit;
    expect((await tutor.call(`/team/materials/${lessonId}/redo`, post())).status).toBe(200);
    await workflows.settle();
    await work();
    expect((await materialOf(tutor, lessonId)).textbookStatus).toBe("failed");
    const runs = () =>
      [...workflows.instances].filter(([id]) => id.startsWith(`material-${lessonId}`));
    return { tutor, lessonId, runs };
  }

  const copiesGoIn = () => plainDb.prepare("DROP TRIGGER IF EXISTS no_copy").run();

  /** The look for runs to resume, after a time with no progress. */
  async function recoverLater() {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.advanceTimersByTime(6 * 60_000);
      await recoverProcessing(env);
      await workflows.settle();
    } finally {
      vi.useRealTimers();
    }
  }

  async function expectRedone(tutor: Learner, lessonId: string) {
    const shown = await materialOf(tutor, lessonId);
    expect(shown.textbookStatus).toBe("done");
    expect(shown.redoState).toBeUndefined();
    expect((await chatOf(tutor, lessonId)).at(-1)).toBe("Урок сделан заново.");
  }

  it("leaves the failed copies of a redone lesson to «Повторить»", async () => {
    try {
      const { tutor, lessonId, runs } = await redoneWithNoCopy();
      const before = runs().length;

      await recoverLater();
      expect(runs()).toHaveLength(before);

      await copiesGoIn();
      expect((await tutor.call(`/materials/${lessonId}/retry`, post())).status).toBe(200);
      await workflows.settle();
      await expectRedone(tutor, lessonId);
    } finally {
      await copiesGoIn();
    }
  });

  it("resumes the copies of a redone lesson whose run died", async () => {
    try {
      const { tutor, lessonId, runs } = await redoneWithNoCopy();
      await copiesGoIn();
      // The restart came before the run wrote that the copies wait for «Повторить».
      runs().at(-1)![1].kill();
      await plainDb
        .prepare("UPDATE material SET textbook_status = 'done' WHERE id = ?")
        .bind(lessonId)
        .run();

      await recoverLater();
      await expectRedone(tutor, lessonId);
    } finally {
      await copiesGoIn();
    }
  });

  it("shows in «Журнал» the mistakes that most of the class makes, and no letter", async () => {
    models.queued.textbookEdit = [firstEdit];
    models.queued.digest = [house()];
    const tutor = await signUpTutor();
    const room = await newClass(tutor);
    const masha = await addMember(tutor, room, "Маша");
    const petya = await addMember(tutor, room, "Петя");
    const lessonId = await classLesson(tutor, room);
    await give(tutor, room, lessonId, [masha, petya]);

    // Four rules of the class notebook of the Tutor; only the first has a short name.
    const rules = ["r1", "r2", "r3", "r4"].map((name) => `${room.id}-${name}`);
    const topicId = `${room.id}-topic`;
    const word = await plainDb
      .prepare("SELECT id FROM dictionary_word WHERE profile_id = ?")
      .bind(await notebookOf(masha, room))
      .first<{ id: string }>();
    let kept = 0;
    const mistake = (member: Member, ruleId: string | null, wordId: string | null = null) =>
      plainDb
        .prepare(
          `INSERT INTO mistake (id, member_id, rule_id, word_id, wrong_form, right_form)
           VALUES (?, ?, ?, ?, 'hable', 'hablé')`,
        )
        .bind(`${room.id}-${++kept}`, member.id, ruleId, wordId);
    await plainDb.batch([
      plainDb
        .prepare(
          `INSERT INTO textbook_topic (id, profile_id, section, title, position)
           VALUES (?, ?, 'grammar', 'Разное', 9)`,
        )
        .bind(topicId, room.profileId),
      ...rules.map((id, i) =>
        plainDb
          .prepare(
            `INSERT INTO textbook_entry (id, topic_id, title, rule, examples, position, mistake_name)
             VALUES (?, ?, ?, '[]', '[]', ?, ?)`,
          )
          .bind(id, topicId, `Правило ${i + 1}`, i, i === 0 ? "Путает el и la" : null),
      ),
      mistake(masha, rules[0]!),
      mistake(petya, rules[0]!),
      mistake(masha, rules[1]!),
      mistake(masha, rules[1]!),
      mistake(masha, rules[1]!),
      mistake(masha, rules[2]!),
      mistake(masha, rules[2]!),
      mistake(masha, rules[3]!),
      mistake(masha, null, word!.id),
      mistake(masha, null, word!.id),
    ]);

    const journal = await tutor.json<Journal>(`/tutor/classes/${room.id}/journal`);
    expect(journal.lessons).toEqual([expect.objectContaining({ id: lessonId })]);
    expect(journal.learners).toEqual(
      ["Маша", "Петя"].map((name) => expect.objectContaining({ name, homework: [false], days: 0 })),
    );
    expect(journal.mistakes.map((m) => [m.rule, m.learners.toSorted()])).toEqual([
      ["Путает el и la", ["Маша", "Петя"]],
      ["Правило 2", ["Маша"]],
      ["Правило 3", ["Маша"]],
    ]);

    const learner = await tutor.json<LearnerJournal>(
      `/tutor/classes/${room.id}/learners/${masha.id}`,
    );
    expect(learner.rules).toEqual([
      { rule: "Правило 2", wrong: "hable", right: "hablé", count: 3 },
      { rule: "Правило 3", wrong: "hable", right: "hablé", count: 2 },
    ]);
    expect(learner.words).toEqual(["la mesa"]);
  });
});
