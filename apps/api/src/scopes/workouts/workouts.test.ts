// The HTTP API of «Тренажёр» with a real D1: the test runs inside workerd (apps/api/vitest.config.ts).
// The models that write and check the rule tasks, the new sentences and the questions, that judge
// written answers, replies and translations, and that write and check «Домашка», are faked, as is the
// model that hears speech.
import { env as workerEnv } from "cloudflare:workers";
import { and, eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  AnswerRequest,
  AnswerVerdict,
  Dictionary,
  Heard,
  Hint,
  Homework,
  HomeworkAnswers,
  HomeworkList,
  HomeworkPartName,
  LanguageCode,
  NextTask,
  Preparation,
  Profile,
  TrainerStart,
  Workout,
  WorkoutMinutes,
  WorkoutResult,
  WorkoutTask,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import { cheapPasswordHash } from "../../auth.testing.ts";
import {
  classMember,
  classroom,
  dictionaryTopic,
  dictionaryWord,
  dictionaryWordSource,
  homework,
  material,
  mistake,
  picture,
  profile,
  ruleProgress,
  ruleTask,
  textbookEntry,
  textbookEntrySource,
  textbookTopic,
  wordProgress,
  wordTask,
  workout,
  workoutAnswer,
  workoutModelCall,
} from "../../db/schema.ts";
import app from "../../index.ts";
import type { Env } from "../../shared/env.ts";
import {
  HOMEWORK_BROKEN,
  HOMEWORK_CHECKS_SPENT,
  HOMEWORK_CLOSED,
  HOMEWORK_NOT_CHECKED,
  HOMEWORK_NO_ANSWER,
  HOMEWORK_NO_MORE_TRIES,
  HOMEWORK_OTHER_LANGUAGE,
  HOMEWORK_PART_CHECKED,
  HOMEWORK_STALLED,
  TRAINER_CLOSED,
  TRAINER_LONG_RECORDING,
  TRAINER_NO_JUDGEMENT,
  TRAINER_NO_RULE_TASKS,
  TRAINER_NOT_HEARD,
  TRAINER_NOT_HEARD_AGAIN,
  TRAINER_NO_60_MINUTES,
  TRAINER_READ_ONLY,
  TRAINER_VOICE_FAILED,
  TRAINER_VOICE_SPENT,
  TRAINER_WRONG_MEANING,
} from "../../shared/reasons.ts";
import { sessionMoneyLeft } from "../economy/index.ts";
import { openClassProfile, releaseClassProfile } from "../profiles/index.ts";
import { UNSORTED_TOPIC, copyLessonContent } from "../textbook/index.ts";
import { sameGapAnswer } from "./homeworkCheck.ts";
import {
  classMistakes,
  classPractice,
  deleteOldMistakes,
  forgetMemberMistakes,
  remakeClassHomework,
} from "./index.ts";
import { sha256Hex, sourceHash } from "./rules.ts";

const ORIGIN = "http://localhost";
const MODELS = "https://models.test/v1";
const SPEECH = "https://api.deepinfra.com/v1/openai/audio/transcriptions";
const bindings = workerEnv as unknown as Pick<Env, "DB" | "FILES">;
const db = () => drizzle(bindings.DB);
let env: Env;

beforeAll(() => {
  env = {
    DB: bindings.DB,
    FILES: bindings.FILES,
    BETTER_AUTH_SECRET: crypto.randomUUID() + crypto.randomUUID(),
    BETTER_AUTH_URL: ORIGIN,
    TEST_PASSWORD_HASH: cheapPasswordHash,
    DEEPINFRA_API_KEY: "test",
    TUTOR_BASE_URL: MODELS,
    METHODOLOGIST_BASE_URL: MODELS,
    OPENAI_API_KEY: "test",
    LESSON_BASE_URL: MODELS,
  } as Env;
  globalThis.fetch = fakeFetch as typeof fetch;
});

afterAll(() => {
  globalThis.fetch = realFetch;
});

/** What the requests left to do after their answers: the writing of new sentences. */
const later: Promise<unknown>[] = [];
const settled = () => Promise.all(later.splice(0));
const context = {
  waitUntil: (work: Promise<unknown>) => void later.push(work),
  passThroughOnException: () => {},
  props: {},
};

/** A signed-in Learner: `call` sends a request with the session cookie. */
async function signUp() {
  const res = await app.request(
    "/api/auth/sign-up/email",
    {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({
        email: `${crypto.randomUUID()}@example.com`,
        password: crypto.randomUUID(),
        name: "Ученик",
      }),
    },
    env,
  );
  expect(res.status).toBe(200);
  const cookie = res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
  const call = async (path: string, body?: unknown, method = body === undefined ? "GET" : "POST") =>
    app.request(
      path,
      {
        method,
        // A recording goes as a form, which names its own content type.
        headers: {
          cookie,
          origin: ORIGIN,
          ...(!(body instanceof FormData) && { "content-type": "application/json" }),
        },
        ...(body !== undefined && {
          body: body instanceof FormData ? body : JSON.stringify(body),
        }),
      },
      env,
      context,
    );
  return call;
}
type Call = Awaited<ReturnType<typeof signUp>>;

const SPANISH = [
  { word: "manta", article: "la", translation: "одеяло; плед" },
  { word: "sábana", article: "la", translation: "простыня" },
  { word: "edredón", article: "el", translation: "пуховое одеяло" },
  { word: "almohada", article: "la", translation: "подушка" },
];
/** The right translation of each word a task can show. */
const RIGHT = new Map(SPANISH.map((w) => [`${w.article} ${w.word}`, w.translation]));
/** The word, with its article, that a task asks for by its translation. */
const headwordOf = (translation: string) =>
  [...RIGHT].find(([, right]) => right === translation)![0];
const bareOf = (translation: string) => SPANISH.find((w) => w.translation === translation)!.word;

async function addProfile(call: Call, language: LanguageCode) {
  const res = await call("/profiles", { language });
  expect(res.status).toBe(201);
  return ((await res.json()) as Profile).id;
}

async function addWords(
  profileId: string,
  words: { word: string; article?: string; translation: string; example?: string }[],
) {
  const topicId = crypto.randomUUID();
  await db().insert(dictionaryTopic).values({ id: topicId, profileId, title: "Дом", position: 0 });
  for (const w of words)
    await db()
      .insert(dictionaryWord)
      .values({ id: crypto.randomUUID(), profileId, topicId, wordKey: w.word, ...w });
}

/** A Material uploaded this many days from today, with its words and rules. */
async function addLesson(
  profileId: string,
  day: number,
  { words = [], rules = [] }: { words?: string[]; rules?: string[] },
) {
  const materialId = crypto.randomUUID();
  await db()
    .insert(material)
    .values({ id: materialId, profileId, status: "digestReady", createdAt: inDays(day) });
  const rows = await db()
    .select({ wordId: dictionaryWord.id })
    .from(dictionaryWord)
    .where(and(eq(dictionaryWord.profileId, profileId), inArray(dictionaryWord.word, words)));
  for (const { wordId } of rows)
    await db().insert(dictionaryWordSource).values({ wordId, materialId });
  for (const entryId of rules)
    await db().insert(textbookEntrySource).values({ entryId, materialId });
  return materialId;
}

/** A recording of «Переведите вслух», as the browser sends it. */
function recording(number: number, bytes = 1000) {
  const form = new FormData();
  form.set("number", String(number));
  form.set("recording", new Blob([new Uint8Array(bytes)], { type: "audio/webm" }), "speech.webm");
  return form;
}

/** Sends an answer. The check of heard speech has a recording before it. */
async function answerIn(call: Call, at: string, body: AnswerRequest) {
  if (body.checkHeard) await call(`${at}/heard`, recording(body.number));
  return call(`${at}/answer`, body);
}

/** A Learner with a Profile, its words and a started session of 10 minutes. */
async function session(
  words: Parameters<typeof addWords>[1] = SPANISH,
  language: LanguageCode = "es",
) {
  const call = await signUp();
  const profileId = await addProfile(call, language);
  await addWords(profileId, words);
  const base = `/profiles/${profileId}/trainer`;
  const res = await call(`${base}/workouts`, { minutes: 10 });
  expect(res.status).toBe(201);
  const { id } = (await res.json()) as Workout;
  const at = `${base}/workouts/${id}`;
  const next = async (activeSeconds: number) => {
    const { task } = (await (await call(`${at}/next`, { activeSeconds })).json()) as NextTask;
    await settled();
    return task;
  };
  const answer = async (body: AnswerRequest) => answerIn(call, at, body);
  const verdict = async (body: AnswerRequest) => (await answer(body)).json<AnswerVerdict>();
  const result = async () => (await call(at)).json<WorkoutResult>();
  const start = async () => (await call(base)).json<TrainerStart>();
  const hint = async (number: number) => call(`${at}/hint`, { number });
  return { call, profileId, base, at, id, next, answer, verdict, result, start, hint };
}

/** Another session of the same Profile, as the Learner starts it later. */
async function newSession(
  { call, base }: { call: Call; base: string },
  minutes: WorkoutMinutes = 10,
) {
  const start = async () => {
    // No session of 60 minutes starts now. One that was open before the change goes on.
    if (minutes === 60) {
      const id = crypto.randomUUID();
      await db()
        .insert(workout)
        .values({ id, profileId: base.split("/")[2]!, minutes });
      return { id };
    }
    return (await (await call(`${base}/workouts`, { minutes })).json()) as Workout;
  };
  const { id } = await start();
  const at = `${base}/workouts/${id}`;
  const prepare = async () => (await call(`${at}/rules`, {})).json<Preparation>();
  const next = async (activeSeconds: number) => {
    const { task } = (await (await call(`${at}/next`, { activeSeconds })).json()) as NextTask;
    await settled();
    return task;
  };
  const verdict = async (body: AnswerRequest) =>
    (await answerIn(call, at, body)).json<AnswerVerdict>();
  return { id, at, next, verdict, prepare };
}

/** What the server keeps about each word of the Profile, by the word without its article. */
async function progressOf(profileId: string) {
  const rows = await db()
    .select({ word: dictionaryWord.word, progress: wordProgress })
    .from(dictionaryWord)
    .innerJoin(wordProgress, eq(wordProgress.wordId, dictionaryWord.id))
    .where(eq(dictionaryWord.profileId, profileId));
  return new Map(rows.map((r) => [r.word, r.progress]));
}

/** Changes what the server keeps about a word: a test cannot wait for days. */
async function setProgress(
  profileId: string,
  word: string,
  progress: Omit<typeof wordProgress.$inferInsert, "wordId">,
) {
  const [row] = await db()
    .select({ id: dictionaryWord.id })
    .from(dictionaryWord)
    .where(and(eq(dictionaryWord.profileId, profileId), eq(dictionaryWord.word, word)));
  await db()
    .insert(wordProgress)
    .values({ wordId: row!.id, ...progress })
    .onConflictDoUpdate({ target: wordProgress.wordId, set: progress });
}

/** The ids of the words of the Profile, by the word without its article. */
async function idsOf(profileId: string) {
  const rows = await db()
    .select({ id: dictionaryWord.id, word: dictionaryWord.word })
    .from(dictionaryWord)
    .where(eq(dictionaryWord.profileId, profileId));
  return new Map(rows.map((r) => [r.word, r.id]));
}

const knownPath = (profileId: string, wordId: string) =>
  `/profiles/${profileId}/dictionary/words/${wordId}/known`;

/** Puts the mark «Знаю» on these words of the Profile, or removes it. */
async function mark(call: Call, profileId: string, words: string[], known = true) {
  const ids = await idsOf(profileId);
  for (const word of words) {
    const res = await call(knownPath(profileId, ids.get(word)!), { known }, "PUT");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ known });
  }
}

const DAY = 86_400_000;
/** The start of the day this many days from today, in UTC. */
const inDays = (days: number) => new Date(Math.floor(Date.now() / DAY + days) * DAY);
/** The word without its article that a task with one word asks about. */
const bareIn = (task: WorkoutTask) => bareOf(RIGHT.get(wordsOf(task)[0]!)!);

/**
 * The answer to a task: the right one, or a wrong one. For «Переведите вслух» it also sets what the
 * model hears.
 */
function answerTo(task: WorkoutTask, activeSeconds: number, right = true): AnswerRequest {
  const base = { number: task.number, activeSeconds };
  if (task.kind === "pairs") {
    const pairs = task.words.map((w) => RIGHT.get(w)!);
    return { ...base, pairs: right ? pairs : [...pairs.slice(1), pairs[0]!] };
  }
  if (task.kind === "speak") {
    models.hears = right ? headwordOf(task.text) : "nada";
    return { ...base, checkHeard: true };
  }
  if (task.kind === "letters") return { ...base, text: right ? bareOf(task.translation) : "x" };
  if (task.kind === "write") return { ...base, text: right ? headwordOf(task.translation) : "x" };
  // These words have no examples, and the tasks about rules have their own tests.
  if (task.kind !== "choice" && task.kind !== "trueFalse")
    throw new Error(`No ${task.kind} task here`);
  const translation = RIGHT.get(task.word)!;
  if (task.kind === "trueFalse")
    return { ...base, isTrue: (task.translation === translation) === right };
  return { ...base, choice: right ? translation : task.options.find((o) => o !== translation)! };
}

/** The words a task asks about, with their articles. */
function wordsOf(task: WorkoutTask): string[] {
  if (task.kind === "pairs") return task.words;
  // These words have no examples, so the Russian to say is the translation of the word.
  if (task.kind === "speak") return [headwordOf(task.text)];
  if (task.kind === "choice" || task.kind === "trueFalse") return [task.word];
  if (task.kind === "letters" || task.kind === "write") return [headwordOf(task.translation)];
  throw new Error(`No ${task.kind} task here`);
}

const CHOOSE = ["choice", "pairs", "trueFalse"];

describe("the check value of a rule", () => {
  const rule = {
    id: "e1",
    topicId: "t1",
    topic: "Глаголы",
    title: "Окончания",
    rule: ["Правило."],
    examples: [{ target: "Hablé.", translation: "Я говорил." }],
  };

  it("stays as before the views for an old sheet", async () => {
    expect(await sourceHash(rule, "es")).toBe(
      await sha256Hex(["es", rule.title, rule.rule, null, rule.examples]),
    );
  });

  it("changes with the view and the exceptions of a sheet", async () => {
    const view = { kind: "scale" as const, scale: [{ form: "a", caption: "раз" }] };
    const hashes = await Promise.all(
      [rule, { ...rule, view }, { ...rule, view, exceptions: ["mapa"] }].map((r) =>
        sourceHash(r, "es"),
      ),
    );
    expect(new Set(hashes).size).toBe(3);
  });
});

describe("«Тренажёр»", () => {
  it("offers two times with their steps, words and rules, and no session without words", async () => {
    const call = await signUp();
    const profileId = await addProfile(call, "es");
    const base = `/profiles/${profileId}/trainer`;

    const empty = (await (await call(base)).json()) as TrainerStart;
    expect(empty.ready).toBe(false);
    expect(empty.plans.map((p) => p.minutes)).toEqual([10, 30]);
    for (const p of empty.plans)
      expect(p.steps.reduce((sum, s) => sum + s.minutes, 0)).toBe(p.minutes);
    expect(empty.plans.map((p) => p.steps.map((s) => s.minutes))).toEqual([
      [1, 2, 2, 4, 1],
      [4, 6, 7, 11, 2],
    ]);
    expect(empty.plans.map((p) => [p.words, p.minRules, p.maxRules])).toEqual([
      [15, 1, 2],
      [45, 3, 5],
    ]);

    const refused = await call(`${base}/workouts`, { minutes: 10 });
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({
      message: "Загрузите урок, и здесь появятся задания.",
    });

    await addWords(profileId, SPANISH);
    const ready = (await (await call(base)).json()) as TrainerStart;
    expect(ready.ready).toBe(true);
    expect(ready.levels).toEqual({ recognise: 4, build: 0, write: 0 });
  });

  it("goes through the word steps in order, each for its share of the chosen time", async () => {
    const { next, answer, result } = await session();
    /** The exercise at this second, answered so that the next call gets a new task. */
    const at = async (seconds: number) => {
      const task = (await next(seconds))!;
      await answer(answerTo(task, seconds));
      return task.kind;
    };
    // 10 minutes: 9 for tasks, shared as 1, 2 and 2.
    expect(CHOOSE).toContain(await at(0));
    expect(CHOOSE).toContain(await at(107));
    expect(await at(108)).toBe("letters");
    expect(await at(323)).toBe("letters");
    expect(await at(324)).toBe("write");
    // The sixth task is one to say.
    expect(await at(500)).toBe("speak");
    expect(await at(539)).toBe("write");
    expect(await next(540)).toBeUndefined();
    expect((await result()).minutes).toBe(10);
  });

  it.each([1, 3])("fills the chosen time with %i words, each repeat another way", async (count) => {
    const { next, verdict, result } = await session(SPANISH.slice(0, count));
    const had = new Map<string, string>();
    let tasks = 0;
    // A task every 20 seconds, through the 9 minutes for tasks.
    for (let seconds = 0; seconds < 540; seconds += 20, tasks++) {
      const task = (await next(seconds))!;
      // So the same task never comes twice in a row.
      for (const word of wordsOf(task)) {
        expect(task.kind).not.toBe(had.get(word));
        had.set(word, task.kind);
      }
      expect((await verdict(answerTo(task, seconds))).correct).toBe(true);
    }
    expect(had.size).toBe(count);
    expect(await next(540)).toBeUndefined();
    expect(await result()).toMatchObject({ minutes: 10, tasks });
  });

  it("moves a word one level up with each right answer, until the Learner writes it", async () => {
    const { next, answer, verdict, result, start } = await session();
    const wrong = (await next(0))!;
    await answer(answerTo(wrong, 0, false));
    expect((await start()).levels).toEqual({ recognise: 4, build: 0, write: 0 });

    const first = (await next(0))!;
    await answer(answerTo(first, 0));
    // Sent again: the word does not move twice.
    await answer(answerTo(first, 0));
    const moved = wordsOf(first).length;
    expect((await start()).levels).toEqual({ recognise: 4 - moved, build: moved, write: 0 });
    expect((await result()).written).toBe(0);

    for (let i = 0; i < 20 && (await start()).levels.write < 4; i++) {
      const task = (await next(0))!;
      expect((await verdict(answerTo(task, 0))).correct).toBe(true);
    }
    expect((await start()).levels).toEqual({ recognise: 0, build: 0, write: 4 });
    expect((await result()).written).toBe(4);
    // No word is left for a choice exercise.
    expect(CHOOSE).not.toContain((await next(0))!.kind);
  });

  it("builds a sentence with the Russian of the same phrase in the Textbook", async () => {
    const example = "La manta es muy suave.";
    const { profileId, next, verdict } = await session([{ ...SPANISH[0]!, example }]);
    const topicId = crypto.randomUUID();
    await db()
      .insert(textbookTopic)
      .values({ id: topicId, profileId, section: "grammar", title: "Дом", position: 0 });
    await db()
      .insert(textbookEntry)
      .values({
        id: crypto.randomUUID(),
        topicId,
        title: "Прилагательные",
        rule: "[]",
        examples: JSON.stringify([{ target: example, translation: "Одеяло очень мягкое." }]),
        position: 0,
      });

    // One word: «Слово из букв» and «Собери предложение» take turns.
    const letters = (await next(150))!;
    expect(letters.kind).toBe("letters");
    await verdict({ number: letters.number, activeSeconds: 150, text: "manta" });
    const task = (await next(151))!;
    expect(task).toMatchObject({ kind: "sentence", translation: "Одеяло очень мягкое." });
    expect(
      await verdict({
        number: task.number,
        activeSeconds: 152,
        text: "la manta  es MUY suave",
      }),
    ).toEqual({
      correct: true,
      rightAnswers: [{ word: example, translation: "Одеяло очень мягкое." }],
      days: 1,
    });
  });

  it("takes a Serbian answer in Latin or Cyrillic letters, and another right word", async () => {
    const { next, verdict } = await session(
      [
        { word: "voda", translation: "вода" },
        { word: "vodica", translation: "водичка; вода" },
      ],
      "sr",
    );
    const answers = { вода: ["Водица!", "voda"], "водичка; вода": ["вода", "Vodica."] };
    // One answer in each script; the other word with «вода» is right too.
    for (const i of [0, 1]) {
      const task = (await next(324 + i))!;
      if (task.kind !== "write") throw new Error(`Got ${task.kind}`);
      const text = answers[task.translation as keyof typeof answers][i]!;
      expect((await verdict({ number: task.number, activeSeconds: 324 + i, text })).correct).toBe(
        true,
      );
    }
  });

  it("names a wrong article in «Напишите слово», and no other wrong part", async () => {
    const { next, verdict } = await session();
    const written = async (seconds: number, typed: (bare: string) => string) => {
      const task = (await next(seconds))!;
      expect(task.kind).toBe("write");
      return verdict({ number: task.number, activeSeconds: seconds, text: typed(bareIn(task)) });
    };
    // An indefinite article is the article of no word.
    expect(await written(324, (bare) => `Una ${bare}`)).toMatchObject({
      correct: false,
      wrongWords: "Una",
    });
    for (const [i, typed] of [(bare: string) => bare, () => "x"].entries()) {
      const given = await written(325 + i, typed);
      expect(given.correct).toBe(false);
      expect(given.wrongWords).toBeUndefined();
    }
  });

  it("takes the words of the language of the Profile only", async () => {
    const { call, next, answer } = await session();
    const english = await addProfile(call, "en");
    await addWords(english, [
      { word: "blanket", translation: "одеяло" },
      { word: "pillow", translation: "подушка" },
    ]);

    for (let i = 0; i < 12; i++) {
      const task = (await next(i))!;
      for (const word of wordsOf(task)) expect(RIGHT.has(word)).toBe(true);
      await answer(answerTo(task, i));
    }
  });

  it("keeps a task until it has an answer, then keeps the first answer", async () => {
    const { next, answer, verdict, result } = await session();
    const task = (await next(0))!;
    expect(task.number).toBe(1);
    expect(await next(3)).toEqual(task);

    const wrong = await verdict(answerTo(task, 5, false));
    expect(wrong.correct).toBe(false);
    expect(wrong.rightAnswers).toEqual(
      wordsOf(task).map((word) => ({ word, translation: RIGHT.get(word) })),
    );
    // Sent again, also with another answer: the first one stays.
    expect(await verdict(answerTo(task, 6))).toEqual(wrong);

    const second = (await next(8))!;
    expect(second.number).toBe(2);
    expect((await answer(answerTo(task, 9))).status).toBe(409);
    expect((await verdict(answerTo(second, 20))).correct).toBe(true);
    // Left early: both answers are kept.
    expect(await result()).toMatchObject({ minutes: 1, tasks: 2, rightFirst: 1, written: 0 });
  });

  it("finishes the current task after the time is over, then gives no more", async () => {
    const { next, verdict, result } = await session();
    const task = (await next(539))!;
    expect(await next(640)).toEqual(task);
    expect((await verdict(answerTo(task, 650))).correct).toBe(true);
    expect(await next(650)).toBeUndefined();
    // The words of «Найди пары» come back in no order of their own.
    const { returns, ...totals } = await result();
    expect(totals).toEqual({ minutes: 10, tasks: 1, rightFirst: 1, written: 0, reread: [] });
    expect(returns).toHaveLength(wordsOf(task).length);
    expect(returns).toEqual(
      expect.arrayContaining(
        wordsOf(task).map((word) => ({ word, translation: RIGHT.get(word), days: 1 })),
      ),
    );
  });

  it("starts the next session with the words the last one did not reach", async () => {
    const { call, base, next, answer } = await session();
    const first = (await next(0))!;
    await answer(answerTo(first, 1));

    const started = (await (await call(`${base}/workouts`, { minutes: 10 })).json()) as Workout;
    const task = (
      (await (
        await call(`${base}/workouts/${started.id}/next`, { activeSeconds: 0 })
      ).json()) as NextTask
    ).task!;
    expect(wordsOf(task)).not.toContain(wordsOf(first)[0]);
  });

  it("keeps the level of a word answered right after its hint, and returns it tomorrow", async () => {
    const { profileId, id, next, hint, answer, verdict, result, start } = await session();
    const task = (await next(0))!;
    const shown = (await (await hint(task.number)).json()) as Hint;
    expect(shown.lines).toEqual([{ text: "Это слово из темы «Дом»." }]);
    expect(await (await hint(task.number)).json()).toEqual(shown);

    expect(await verdict(answerTo(task, 1))).toMatchObject({ correct: true, days: 1 });
    expect((await start()).levels).toEqual({ recognise: 4, build: 0, write: 0 });
    const kept = (await progressOf(profileId)).get(bareIn(task))!;
    expect(kept).toMatchObject({ level: "recognise", mistakes: 0, intervalStep: 0 });
    expect(kept.dueAt).toEqual(inDays(1));
    const rows = await db().select().from(workoutAnswer).where(eq(workoutAnswer.workoutId, id));
    expect(rows).toMatchObject([{ correct: true, hintUsed: true }]);
    expect(await result()).toMatchObject({ tasks: 1, rightFirst: 1 });
    // The task has its answer: it gives no hint and takes no other answer.
    expect((await hint(task.number)).status).toBe(409);
    await next(2);
    expect((await answer(answerTo(task, 3))).status).toBe(409);
    expect((await hint(task.number)).status).toBe(409);
  });

  it("names no topic in the hint of a word of «Разобрать»", async () => {
    const { profileId, next, hint } = await session();
    const { key, title } = UNSORTED_TOPIC;
    await db()
      .update(dictionaryTopic)
      .set({ key, title })
      .where(eq(dictionaryTopic.profileId, profileId));
    const task = (await next(0))!;
    expect(await (await hint(task.number)).json()).toMatchObject({
      lines: [{ text: "Для этого задания подсказки нет. Можно открыть ответ." }],
    });
  });

  it("counts a shown answer as a mistake, also when the right one comes with it", async () => {
    const { profileId, next, hint, verdict, result } = await session();
    const task = (await next(0))!;
    await hint(task.number);
    const shown = await verdict({ ...answerTo(task, 1), showAnswer: true });
    expect(shown).toMatchObject({ correct: false, again: true, days: 1 });
    expect(shown.explanation).toEqual([{ text: "Прочитайте слово и перевод ещё раз." }]);
    expect((await progressOf(profileId)).get(bareIn(task))).toMatchObject({ mistakes: 1 });
    expect(await result()).toMatchObject({ tasks: 1, rightFirst: 0 });
  });

  it("explains a mistake, and gives the word again at the end of the session", async () => {
    const { profileId, next, verdict, result } = await session();
    const task = (await next(0))!;
    const wrong = await verdict(answerTo(task, 0, false));
    expect(wrong).toMatchObject({ correct: false, again: true, days: 1 });
    expect(wrong.explanation![0]!.target).toBeDefined();
    expect((await progressOf(profileId)).get(bareIn(task))!.dueAt).toEqual(inDays(1));

    // The time is over: the word comes back once, then the session has no more.
    const repeat = (await next(540))!;
    expect(repeat.kind).not.toBe("pairs");
    expect(wordsOf(repeat)).toEqual(wordsOf(task));
    expect(await next(541)).toEqual(repeat);
    const right = await verdict(answerTo(repeat, 542));
    expect(right).toEqual({ correct: true, rightAnswers: right.rightAnswers, days: 1 });
    expect(await next(543)).toBeUndefined();
    // Every task counts; the word stands in the list once.
    expect(await result()).toMatchObject({
      tasks: 2,
      rightFirst: 0,
      returns: [{ word: wordsOf(task)[0], days: 1 }],
    });
  });

  it("asks the translation again after two mistakes in a row on a written word", async () => {
    const first = await session();
    const { profileId, next, verdict } = first;
    for (const w of SPANISH)
      await setProgress(profileId, w.word, { level: "write", intervalStep: 3 });

    const task = (await next(0))!;
    expect(CHOOSE).not.toContain(task.kind);
    await verdict(answerTo(task, 0, false));
    const word = bareIn(task);
    // One mistake keeps the word at writing.
    expect((await progressOf(profileId)).get(word)).toMatchObject({
      level: "write",
      mistakes: 1,
      intervalStep: 0,
    });

    const repeat = (await next(540))!;
    expect(CHOOSE).not.toContain(repeat.kind);
    // A wrong repeat does not come a third time.
    expect(await verdict(answerTo(repeat, 541, false))).toMatchObject({ again: false });
    expect(await next(542)).toBeUndefined();
    expect((await progressOf(profileId)).get(word)).toMatchObject({
      level: "recognise",
      mistakes: 2,
    });

    await setProgress(profileId, word, { level: "recognise", mistakes: 2, dueAt: inDays(0) });
    const later = await newSession(first);
    const chosen = (await later.next(0))!;
    expect(chosen.kind).toBe("choice");
    expect(bareIn(chosen)).toBe(word);
    await later.verdict(answerTo(chosen, 1));
    expect((await progressOf(profileId)).get(word)).toMatchObject({ level: "build", mistakes: 0 });
  });

  it("returns a known word after 1, 3, 7, 14 and 30 days, one step in a session", async () => {
    const first = await session([SPANISH[0]!]);
    let current: Pick<typeof first, "next" | "verdict"> = first;
    for (const days of [1, 3, 7, 14, 30, 30]) {
      const task = (await current.next(0))!;
      expect(await current.verdict(answerTo(task, 0))).toMatchObject({ days });
      // A second right answer of the same session does not move the date.
      const second = (await current.next(1))!;
      expect(await current.verdict(answerTo(second, 1))).toMatchObject({ days });
      expect((await progressOf(first.profileId)).get("manta")!.dueAt).toEqual(inDays(days));
      current = await newSession(first);
    }
    expect(await first.result()).toMatchObject({
      tasks: 2,
      returns: [{ word: "la manta", days: 30 }],
    });
  });

  it("takes what the last session did not reach, then due words, then new words", async () => {
    const first = await session();
    const { profileId } = first;
    const one = (await first.next(0))!;
    await first.verdict(answerTo(one, 0));
    const w1 = bareIn(one);
    await setProgress(profileId, w1, { level: "build", dueAt: new Date(1) });

    // Due before new.
    const second = await newSession(first);
    expect(bareIn((await second.next(0))!)).toBe(w1);

    // The second session left w1 open: a new word comes first only after it.
    const third = await newSession(first);
    const again = (await third.next(0))!;
    expect(bareIn(again)).toBe(w1);
    await third.verdict(answerTo(again, 0));

    // w1 is not due now: a new word comes.
    const fourth = await newSession(first);
    const two = (await fourth.next(0))!;
    const w2 = bareIn(two);
    expect(w2).not.toBe(w1);
    await fourth.verdict(answerTo(two, 0));

    // w1 was due when the fourth session started, w2 is due since: w1 was not reached.
    await setProgress(profileId, w1, { level: "build", dueAt: new Date(2) });
    await setProgress(profileId, w2, { level: "build", dueAt: new Date(1) });
    const fifth = await newSession(first);
    expect(bareIn((await fifth.next(0))!)).toBe(w1);
  });

  it("starts with a mistake that the last session did not give again", async () => {
    const first = await session();
    const task = (await first.next(0))!;
    await first.verdict(answerTo(task, 0, false));
    const later = await newSession(first);
    expect(bareIn((await later.next(0))!)).toBe(bareIn(task));
  });

  it("gives another Learner no data of the Profile", async () => {
    const owner = await session();
    const task = (await owner.next(0))!;
    const stranger = await signUp();

    const calls = [
      stranger(owner.base),
      stranger(`${owner.base}/workouts`, { minutes: 10 }),
      stranger(`${owner.at}/next`, { activeSeconds: 0 }),
      stranger(`${owner.at}/hint`, { number: task.number }),
      stranger(`${owner.at}/answer`, answerTo(task, 1)),
      stranger(owner.at),
    ];
    for (const res of await Promise.all(calls)) expect(res.status).toBe(404);

    // Nor through a Profile of their own.
    const own = await addProfile(stranger, "es");
    const through = `/profiles/${own}/trainer/workouts/${owner.id}`;
    expect((await stranger(through)).status).toBe(404);
    expect((await stranger(`${through}/next`, { activeSeconds: 0 })).status).toBe(404);
  });

  it("drops the answers with their word and with the Profile", async () => {
    const { profileId, id, next, answer } = await session();
    const task = (await next(0))!;
    await answer(answerTo(task, 1));
    const rows = () => db().select().from(workoutAnswer).where(eq(workoutAnswer.workoutId, id));
    expect((await rows()).length).toBe(wordsOf(task).length);

    // A word goes away while its task is on the screen: the answer still gets a verdict.
    const current = (await next(2))!;
    await db().delete(dictionaryWord).where(eq(dictionaryWord.profileId, profileId));
    expect((await answer(answerTo(current, 3))).status).toBe(200);
    expect(await rows()).toEqual([]);

    await db().delete(profile).where(eq(profile.id, profileId));
    expect(await next(4)).toBeUndefined();
  });
});

// --- The last lesson -----------------------------------------------------------------------------

describe("the words of a 60-minute session", () => {
  /**
   * A Learner with four words. The last session had «edredón» wrong and then right, «sábana» has a
   * wrong last answer, and the other two are new.
   */
  async function learner() {
    const first = await session([SPANISH[2]!]);
    await first.verdict(answerTo((await first.next(0))!, 0, false));
    await first.verdict(answerTo((await first.next(540))!, 540));
    await addWords(first.profileId, [SPANISH[0]!, SPANISH[1]!, SPANISH[3]!]);
    await setProgress(first.profileId, "sábana", {
      level: "recognise",
      mistakes: 1,
      // Just before «edredón», due tomorrow: with one date for both, chance orders them.
      dueAt: new Date(inDays(1).getTime() - 1),
    });
    return first;
  }

  /** The words in the order «Напиши слово» asks for them, at this second of the session. */
  async function writingOrder(
    profileId: string,
    { next, verdict }: Awaited<ReturnType<typeof newSession>>,
    seconds: number,
  ) {
    // A word at writing is not in «Найди пары», which a session gives to reach its number of words.
    for (const wordId of (await idsOf(profileId)).values())
      await db()
        .insert(wordProgress)
        .values({ wordId, level: "write" })
        .onConflictDoUpdate({ target: wordProgress.wordId, set: { level: "write" } });
    const words: string[] = [];
    for (let i = 0; i < SPANISH.length; i++) {
      const task = (await next(seconds))!;
      expect(task.kind).toBe("write");
      words.push(bareIn(task));
      await verdict(answerTo(task, seconds));
    }
    return words;
  }

  it("takes the last lesson first, then the hard earlier words, then the others", async () => {
    const first = await learner();
    // The upload time decides, and a Material with no words is no last lesson.
    await addLesson(first.profileId, -1, { words: ["almohada"] });
    await addLesson(first.profileId, -2, { words: SPANISH.map((w) => w.word) });
    await addLesson(first.profileId, 0, {});
    expect(await writingOrder(first.profileId, await newSession(first, 60), 2000)).toEqual([
      "almohada",
      "sábana",
      "edredón",
      "manta",
    ]);
  });

  it.each([
    ["a 10-minute session", 10, 400, ["manta"]],
    ["a 60-minute session with no lesson", 60, 2000, []],
  ] as const)("takes the words as before in %s", async (_, minutes, seconds, words) => {
    const first = await learner();
    await addLesson(first.profileId, -1, { words: [...words] });
    // «edredón» is the one word learned before and not due: one word in three is such a word, so it
    // comes third, before the new words are all taken.
    const later = await newSession(first, minutes);
    expect((await writingOrder(first.profileId, later, seconds))[2]).toBe("edredón");
  });

  it("gives a word of the last lesson that the Learner writes in the first step", async () => {
    const first = await session();
    await setProgress(first.profileId, "manta", { level: "write" });
    await addLesson(first.profileId, -1, { words: ["manta"] });
    const task = (await (await newSession(first, 60)).next(0))!;
    expect(task.kind).toBe("letters");
    expect(bareIn(task)).toBe("manta");
  });
});

// --- Rule tasks ----------------------------------------------------------------------------------

/** Two rules of one topic of «Учебник». */
const RULES = [
  { title: "Глагол tener", rule: ["yo — tengo, tú — tienes."] },
  { title: "Артикли el и la", rule: ["el — мужской род, la — женский род."] },
];

const HELP = { hint: "Вспомните правило.", explanation: "Так говорит правило." };

const form = (cue: string, answer: string) => ({
  cue,
  answers: [answer],
  translation: "у меня есть",
});

const error = (wrong: string, right: string) => ({ wrong, right, translation: "У меня плед." });

const GROUPS = [
  { name: "el", words: ["dormitorio", "radiador"] },
  { name: "la", words: ["manta", "sábana"] },
];

/** What the fake Tutor writes for a rule, by its title. */
interface Writing {
  form?: object[];
  sort?: object[];
  error?: object[];
  change?: object[];
}
const CHANGE = {
  sentence: "Me gusta la manta.",
  change: "много пледов",
  answers: ["Me gustan las mantas."],
  translation: "Мне нравятся пледы.",
};
const WRITINGS: Record<string, Writing> = {
  "Глагол tener": {
    form: [form("tener · yo", "tengo"), form("tener · tú", "tienes")],
    error: [error("Yo tiene una manta.", "Yo tengo una manta.")],
  },
  "Артикли el и la": {
    sort: [{ groups: GROUPS }],
    error: [error("El manta es suave.", "La manta es suave.")],
  },
};

const FORMS: Record<string, string> = { "tener · yo": "tengo", "tener · tú": "tienes" };
const GROUP_OF = new Map(GROUPS.flatMap((g) => g.words.map((w) => [w, g.name])));
/** The place of the wrong word, by the sentence the Learner reads. */
const WRONG_AT: Record<string, number> = { "Yo tiene una manta": 1, "El manta es suave": 0 };

/** The answer to a rule task: the right one, or a wrong one. */
function ruleAnswer(task: WorkoutTask, activeSeconds: number, right = true): AnswerRequest {
  const base = { number: task.number, activeSeconds };
  if (task.kind === "form") return { ...base, text: right ? FORMS[task.cue]! : "x" };
  if (task.kind === "sort")
    return { ...base, groups: task.words.map((w) => (right ? GROUP_OF.get(w)! : "?")) };
  if (task.kind === "error") {
    const place = WRONG_AT[task.words.join(" ")]!;
    return { ...base, wrongWord: right ? place : place + 1 };
  }
  if (task.kind === "change") return { ...base, text: right ? CHANGE.answers[0]! : "x" };
  throw new Error(`${task.kind} is not a rule task`);
}

interface ModelRequest {
  role: "tutor" | "methodologist" | "judge" | "writer" | "checker";
  system: string;
  user: string;
  maxTokens: number;
}

const realFetch = globalThis.fetch;
const models = {
  calls: [] as ModelRequest[],
  down: false,
  /** What the Tutor writes about each rule of the request. */
  write: (title: string): Writing => WRITINGS[title]!,
  /** Whether the Methodologist passes a task or a sentence, by its text. */
  passes: (_task: string) => true,
  /** The new sentences the Tutor writes for a word. */
  sentences: (): object[] | Promise<object[]> => [],
  /** Whether the judge calls an answer right, by the request about it. */
  right: (_request: string) => false,
  /** The line the judge writes about a wrong translation. */
  mistake: undefined as string | undefined,
  /** The right form and the reason the judge writes with a reply or a translation. */
  slip: {} as { corrected?: unknown; reason?: string },
  /** The question the Tutor writes about a word. */
  question: (word: string): object => questionOf(word),
  /** What the speech model hears in a recording, its length and the status it answers with. */
  hears: "",
  seconds: 3,
  speechStatus: 200,
  /** The language of each recording the speech model got. */
  heard: [] as string[],
  /** What the lesson model writes as «Домашка», or as its fix, by the request. */
  homework: (_request: string): object => HOMEWORK,
  /** What the Tutor says about a part of «Домашка». */
  checked: (_request: string): object => ({}),
};

/** A question of «Ответьте собеседнику» about a word, with its article. */
const questionOf = (word: string) => ({
  question: `¿Dónde está ${word}?`,
  translation: "Где это?",
  sample: "Está en la cama.",
});

const questions = (request: string) => ({
  questions: [...request.matchAll(/## Слово (\d+)\nСлово: (.+)/g)].map(([, number, word]) => ({
    number: Number(number),
    ...models.question(word!),
  })),
});

function written(request: string) {
  const out = {
    form: [] as object[],
    sort: [] as object[],
    error: [] as object[],
    change: [] as object[],
  };
  for (const [, number, title] of request.matchAll(/## Пункт (\d+)\. (.+?) \(тема/g)) {
    const tasks = models.write(title!);
    for (const kind of RULE_KINDS)
      for (const task of tasks[kind] ?? [])
        out[kind].push({ rule: Number(number), ...HELP, ...task });
  }
  return out;
}

const reviewed = (request: string) => ({
  checks: request
    .split(/(?=## (?:Задание|Предложение|Вопрос) )/)
    .slice(1)
    .map((task, i) => ({ number: i + 1, ok: models.passes(task), problem: "" })),
});

async function fakeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = input instanceof Request ? input.url : String(input);
  if (url === SPEECH) {
    models.heard.push(String((init!.body as FormData).get("language")));
    if (models.speechStatus !== 200) return new Response("no", { status: models.speechStatus });
    return Response.json({ text: models.hears, duration: models.seconds });
  }
  if (!url.startsWith(MODELS)) return realFetch(input, init);
  const body = JSON.parse(String(init?.body)) as {
    max_tokens?: number;
    max_completion_tokens?: number;
    messages: { content: string }[];
  };
  const [system, user] = body.messages.map((m) => m.content);
  const role = system!.startsWith("# Методист")
    ? "methodologist"
    : /^# Репетитор: (проверка ответа|ответ собеседнику|перевод вслух)/.test(system!)
      ? "judge"
      : system!.startsWith("# Репетитор: домашка")
        ? "writer"
        : system!.startsWith("# Репетитор: проверка домашки")
          ? "checker"
          : "tutor";
  const maxTokens = body.max_tokens ?? body.max_completion_tokens!;
  models.calls.push({ role, system: system!, user: user!, maxTokens });
  if (models.down) return new Response("unavailable", { status: 400 });
  const answer =
    role === "judge"
      ? { right: models.right(user!), mistake: models.mistake, ...models.slip }
      : role === "methodologist"
        ? reviewed(user!)
        : role === "writer"
          ? models.homework(user!)
          : role === "checker"
            ? models.checked(user!)
            : user!.startsWith("Слово:")
              ? { sentences: await models.sentences() }
              : user!.startsWith("Вопросы собеседника.")
                ? questions(user!)
                : written(user!);
  return Response.json({
    choices: [{ message: { content: JSON.stringify(answer) } }],
    usage: { prompt_tokens: 1000, completion_tokens: 500 },
  });
}

async function addRules(profileId: string, rules = RULES) {
  const topicId = crypto.randomUUID();
  await db()
    .insert(textbookTopic)
    .values({ id: topicId, profileId, section: "grammar", title: "Основы", position: 0 });
  const ids: string[] = [];
  for (const [position, { title, rule }] of rules.entries()) {
    const id = crypto.randomUUID();
    ids.push(id);
    await db()
      .insert(textbookEntry)
      .values({ id, topicId, title, rule: JSON.stringify(rule), examples: "[]", position });
  }
  return { topicId, ids };
}

/** A Learner with rules in «Учебник», and with words unless the test says otherwise. */
async function ruleLearner({ words = true, rules = RULES } = {}) {
  const call = await signUp();
  const profileId = await addProfile(call, "es");
  if (words) await addWords(profileId, SPANISH);
  const { topicId, ids } = await addRules(profileId, rules);
  const base = `/profiles/${profileId}/trainer`;
  return { call, base, profileId, topicId, ids };
}

const callsOf = async (workoutId: string) =>
  db().select().from(workoutModelCall).where(eq(workoutModelCall.workoutId, workoutId));

const tasksOf = async (entryIds: string[]) => {
  const rows = await db().select().from(ruleTask);
  return rows.filter((r) => entryIds.includes(r.entryId));
};

const RULE_KINDS = ["form", "sort", "error", "change"] as const;

/** The models as a test finds them: they answer, pass each task and refuse each answer. */
function resetModels() {
  models.calls = [];
  models.down = false;
  models.write = (title) => WRITINGS[title]!;
  models.passes = () => true;
  models.right = () => false;
  models.question = questionOf;
  models.mistake = undefined;
  models.slip = {};
  models.hears = "";
  models.seconds = 3;
  models.speechStatus = 200;
  models.heard = [];
  models.homework = () => HOMEWORK;
  models.checked = () => ({});
}

/** The calls to the judge of written answers. */
const judgeCalls = () => models.calls.filter((c) => c.role === "judge");

/** Leaves the session almost no money for the models. */
const spend = (workoutId: string) =>
  db().insert(workoutModelCall).values({
    id: crypto.randomUUID(),
    workoutId,
    role: "tutor",
    step: "writeRuleTasks",
    model: "deepseek-ai/DeepSeek-V4.1-Flash",
    costMicroUsd: 34_999,
  });

describe("«Потренировать правило»", () => {
  beforeEach(resetModels);

  it("gives word tasks first and rule tasks after the word steps", async () => {
    const learner = await ruleLearner();
    const first = await newSession(learner);
    expect(RULE_KINDS).not.toContain((await first.next(0))!.kind);
    // The first word task came before any call of a model.
    expect(models.calls).toEqual([]);
    expect(await first.prepare()).toEqual({});
    // Rule tasks first, then the questions of «Ответьте собеседнику».
    const bothSteps = ["tutor", "methodologist", "tutor", "methodologist"];
    expect(models.calls.map((c) => c.role)).toEqual(bothSteps);
    expect(models.calls[0]!.system).toContain("# Репетитор: задания по правилам");
    for (const c of models.calls) expect(c.system).toContain("## Местные варианты языка");
    expect((await tasksOf(learner.ids)).map((t) => t.kind).sort()).toEqual([
      "error",
      "error",
      "form",
      "form",
      "sort",
    ]);
    const calls = await callsOf(first.id);
    expect(calls.map((c) => [c.step, c.costMicroUsd]).sort()).toEqual([
      ["reviewReplies", 1920],
      ["reviewRuleTasks", 1920],
      ["writeReplies", 500],
      ["writeRuleTasks", 500],
    ]);
    // Even a whole answer of each call stays within $0.035.
    expect(models.calls[1]!.maxTokens * 3.2).toBeLessThan(35_000);

    // The two rules store 5 tasks, and 4 rule minutes need 12: the next session asks again. The
    // stored questions serve it.
    const second = await newSession(learner);
    expect(await second.prepare()).toEqual({});
    expect(models.calls).toHaveLength(6);
    // Five minutes are the word steps.
    expect(RULE_KINDS).toContain((await second.next(5 * 60))!.kind);
    const third = await newSession(learner);
    expect(RULE_KINDS).not.toContain((await third.next(5 * 60 - 1))!.kind);
  });

  it("writes new tasks for a rule that changed", async () => {
    const learner = await ruleLearner();
    await (await newSession(learner)).prepare();
    await db()
      .update(textbookEntry)
      .set({ rule: JSON.stringify(["yo — tengo."]) })
      .where(eq(textbookEntry.id, learner.ids[0]!));
    models.calls = [];
    await (await newSession(learner)).prepare();
    // The changed rule has no task and comes first; the other one comes for more tasks.
    expect(rulesAsked()).toEqual(["Глагол tener", "Артикли el и la"]);
  });

  /** The titles of the rules in the first request to the Tutor, in its order. */
  const rulesAsked = () =>
    [...models.calls[0]!.user.matchAll(/## Пункт \d+\. (.+?) \(тема/g)].map((m) => m[1]!);

  /** Rules by their titles, for a Tutor that writes as many tasks as `tasksFor` says. */
  const titled = (...titles: string[]) => titles.map((title) => ({ title, rule: ["yo — tengo."] }));
  const tasksFor = (count: (title: string) => number) => {
    const tasks = [
      form("tener · yo", "tengo"),
      form("tener · tú", "tienes"),
      form("tener · él", "tiene"),
    ];
    models.write = (title) => ({ form: tasks.slice(0, count(title)) });
  };
  const SEVEN = ["Один", "Два", "Три", "Четыре", "Пять", "Шесть", "Семь"];

  it.each([
    [10, 2, true],
    [30, 5, true],
    // The session holds $0.0192 for its 30 voice tasks, so less is left to write with. With the
    // protocol of local variants in the prompts (ADR 0064), it pays for two rules and no questions.
    [60, 2, false],
  ] as const)(
    "writes tasks for more rules in a session of %i minutes with no stored task: %i",
    async (minutes, count, questions) => {
      tasksFor(() => 3);
      const learner = await ruleLearner({ rules: titled(...SEVEN) });
      await (await newSession(learner, minutes)).prepare();
      expect(new Set(rulesAsked()).size).toBe(count);
      const writing = ["tutor", "methodologist"];
      expect(models.calls.map((c) => c.role)).toEqual(
        questions ? [...writing, ...writing] : writing,
      );
    },
  );

  it("writes tasks for the rules of the session only, though new rules have none", async () => {
    tasksFor(() => 2);
    const learner = await ruleLearner({ rules: titled("Один", "Два") });
    await (await newSession(learner)).prepare();
    // The two rules are due, so they are the rules of the next session of 10 minutes.
    for (const entryId of learner.ids)
      await db()
        .insert(ruleProgress)
        .values({ entryId, intervalStep: 1, dueAt: inDays(-1) });
    await addRules(learner.profileId, titled("Три", "Четыре", "Пять"));
    models.calls = [];
    await (await newSession(learner)).prepare();
    expect(rulesAsked().sort()).toEqual(["Два", "Один"]);
  });

  it("calls no model while the stored tasks are enough for the rule time", async () => {
    let writing = 0;
    // Each writing has other sentences, so none takes the place of a stored one.
    models.write = () => {
      const i = writing++;
      return { form: ["yo", "tú", "él"].map((who) => form(`tener · ${who} ${i}`, "tengo")) };
    };
    const learner = await ruleLearner({ rules: titled("Один", "Два") });
    // 4 rule minutes need 12 tasks, and one writing stores 3 for each of the 2 rules.
    await (await newSession(learner)).prepare();
    await (await newSession(learner)).prepare();
    expect(await tasksOf(learner.ids)).toHaveLength(12);
    models.calls = [];
    await (await newSession(learner)).prepare();
    expect(models.calls).toEqual([]);
  });

  it("picks the rules of a Learner without words by the first rules only", async () => {
    tasksFor(() => 3);
    const learner = await ruleLearner({ words: false, rules: titled(...SEVEN) });
    await (await newSession(learner)).prepare();
    // 9 minutes of rules: one rule for each 3 minutes.
    expect(rulesAsked()).toHaveLength(3);
  });

  /** A Tutor that writes 16 sentences for each rule, all with the answer «tengo». */
  const manySentences = () => {
    models.write = (title) => ({
      form: Array.from({ length: 16 }, (_, i) => ({
        ...form(`${title} · ${i}`, "tengo"),
        translation: `предложение ${i} про «${title}»`,
      })),
    });
  };

  /**
   * A Learner with 400 words whose rules all have stored tasks. Two preparations of `minutes` write
   * them, as each writes only for the rules its session can ask about: the second for the rules
   * that the first left, which are due by then.
   */
  async function storedRules(minutes: 10 | 30, count: number) {
    manySentences();
    const words = manyWords(400);
    const learner = await ruleLearner({ words: false, rules: titled(...SEVEN.slice(0, count)) });
    await addWords(learner.profileId, words);
    await (await newSession(learner, minutes)).prepare();
    const written = new Set((await tasksOf(learner.ids)).map((t) => t.entryId));
    for (const entryId of learner.ids.filter((id) => !written.has(id)))
      await db()
        .insert(ruleProgress)
        .values({ entryId, intervalStep: 1, dueAt: inDays(-1) });
    await (await newSession(learner, minutes)).prepare();
    expect(new Set((await tasksOf(learner.ids)).map((t) => t.entryId)).size).toBe(count);
    return { ...learner, words };
  }

  it.each([
    ["2 rules of 4", 10, 10, 4, 2],
    ["5 rules of 7", 30, 30, 7, 5],
    ["all 4 rules, as an open one has no limit,", 60, 10, 4, 4],
  ] as const)(
    "asks about %s in a session of %i minutes with words",
    async (_, minutes, writtenBy, count, asked) => {
      const made = await storedRules(writtenBy, count);
      // Some rule tasks have a wrong answer, so a rule comes back.
      const wrong = Array.from({ length: 30 }, (_, i) => 3 * i + 2);
      const given = await play(made, made.words, minutes, { wrong });
      expect(new Set(rulesIn(given).map((t) => t.about[0])).size).toBe(asked);
    },
    120_000,
  );

  it("asks about every rule in a session with no words", async () => {
    manySentences();
    const learner = await ruleLearner({ words: false, rules: titled(...SEVEN.slice(0, 3)) });
    const given = await play(learner, [], 10);
    expect(new Set(rulesIn(given).map((t) => t.about[0])).size).toBe(3);
  }, 120_000);

  it("refuses to start a session of 60 minutes", async () => {
    const learner = await ruleLearner();
    const res = await learner.call(`${learner.base}/workouts`, { minutes: 60 });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ message: TRAINER_NO_60_MINUTES });
    expect(
      await db().select().from(workout).where(eq(workout.profileId, learner.profileId)),
    ).toEqual([]);
  });

  /** A Learner with words and three rules. «Два» had an answer before and is due. */
  async function dueRuleLearner() {
    tasksFor(() => 1);
    const learner = await ruleLearner({ rules: titled("Один", "Два", "Три") });
    const workoutId = crypto.randomUUID();
    const entryId = learner.ids[1]!;
    await db()
      .insert(workout)
      .values({ id: workoutId, profileId: learner.profileId, minutes: 10, createdAt: inDays(-1) });
    await db().insert(workoutAnswer).values({
      id: crypto.randomUUID(),
      workoutId,
      entryId,
      taskNo: 1,
      exercise: "form",
      correct: true,
      hintUsed: false,
    });
    await db()
      .insert(ruleProgress)
      .values({ entryId, intervalStep: 1, dueAt: inDays(-1) });
    return learner;
  }

  it("takes the rules of the last lesson first in a 60-minute session, then the due ones", async () => {
    const learner = await dueRuleLearner();
    await addLesson(learner.profileId, -1, { words: ["manta"], rules: [learner.ids[2]!] });
    const s = await newSession(learner, 60);
    await s.prepare();
    // The session pays to write for two rules: the third one is left for a later session.
    expect(rulesAsked()).toEqual(["Три", "Два"]);
    // The word steps take 33 minutes.
    const task = (await s.next(33 * 60))!;
    expect((await s.verdict(ruleAnswer(task, 33 * 60))).rule!.entryId).toBe(learner.ids[2]);
  });

  it.each([
    ["a 10-minute session", 10, true],
    ["a 60-minute session whose last lesson has no rules", 60, false],
  ] as const)("takes the rules as before in %s", async (_, minutes, hasRules) => {
    const learner = await dueRuleLearner();
    const rules = hasRules ? [learner.ids[2]!] : [];
    await addLesson(learner.profileId, -1, { words: ["manta"], rules });
    await (await newSession(learner, minutes)).prepare();
    expect(rulesAsked()[0]).toBe("Два");
  });

  it("does not keep a task that fails a code check or the review", async () => {
    models.write = (title) =>
      title === "Глагол tener"
        ? {
            form: [
              form("tener · yo", "tengo"),
              // The cue gives the answer away.
              form("yo tengo", "tengo"),
            ],
            // Two words differ.
            error: [error("Tú tiene una manta.", "Yo tengo una manta.")],
          }
        : { sort: [{ groups: GROUPS }] };
    models.passes = (task) => !task.includes("Разложи");
    const learner = await ruleLearner();
    await (await newSession(learner)).prepare();
    expect(models.calls[1]!.user.match(/## Задание/g)).toHaveLength(2);
    expect((await tasksOf(learner.ids)).map((t) => t.kind)).toEqual(["form"]);
  });

  it("does not store an opposite or a missing word that is no preposition", async () => {
    const phone = "de mi teléfono.";
    models.write = (title) => ({
      error:
        title === "Глагол tener"
          ? [
              error(`El cuaderno está debajo ${phone}`, `El cuaderno está encima ${phone}`),
              error("Yo tiene una manta.", "Yo tengo una manta."),
            ]
          : [
              error("El libro está encima la mesa.", "El libro está encima de la mesa."),
              error("La manta es.", "La manta es suave."),
            ],
    });
    const learner = await ruleLearner();
    await (await newSession(learner)).prepare();
    // The review sees only the tasks that pass the code checks.
    expect(models.calls[1]!.user.match(/## Задание/g)).toHaveLength(2);
    const stored = (await tasksOf(learner.ids)).map(
      (t) => (JSON.parse(t.body) as { wrong: string }).wrong,
    );
    expect(stored.sort()).toEqual(["El libro está encima la mesa.", "Yo tiene una manta."]);
  });

  it.each([
    ["the word before the gap", "encima", true],
    ["the word after the gap", "la", true],
    ["another word", "mesa", false],
  ])("judges a tap on %s of a missing preposition", async (_, word, correct) => {
    const right = "El libro está encima de la mesa.";
    models.write = () => ({ error: [error("El libro está encima la mesa.", right)] });
    const learner = await ruleLearner({ words: false, rules: [RULES[0]!] });
    const s = await newSession(learner);
    await s.prepare();
    const task = (await s.next(0))!;
    if (task.kind !== "error") throw new Error(`${task.kind} is not «Найди ошибку»`);
    const verdict = await s.verdict({
      number: task.number,
      activeSeconds: 10,
      wrongWord: task.words.indexOf(word),
    });
    expect(verdict).toMatchObject({ correct, rightAnswers: [{ word: right }] });
  });

  it.each([
    ["pocas", true, "pocas"],
    ["Pocas tapas.", true, "pocas"],
    ["pocas las tapas", false, "pocas tapas"],
    ["pocos tapas", false, "pocas tapas"],
    ["pocas tapa", false, "pocas tapas"],
    ["tapas pocas", false, "pocas tapas"],
    ["pocos", false, "pocas"],
    [undefined, false, "pocas"],
  ])("checks a form written as %s without a model", async (text, correct, shown) => {
    models.write = () => ({
      form: [{ ...form("poco · tapas", "pocas"), phrases: ["pocas tapas", "pocas las tapas"] }],
    });
    const learner = await ruleLearner({ words: false, rules: [RULES[0]!] });
    const s = await newSession(learner);
    await s.prepare();
    // The review and the stored task have only the phrase that code takes.
    expect(models.calls[1]!.user).toContain("Фразы с ответом: pocas tapas\n");
    const [stored] = await tasksOf(learner.ids);
    expect(JSON.parse(stored!.body)).toMatchObject({ phrases: ["pocas tapas"] });
    const { number } = (await s.next(0))!;
    const answer = text === undefined ? { showAnswer: true } : { text };
    const verdict = await s.verdict({ number, activeSeconds: 10, ...answer });
    expect(verdict).toMatchObject({ correct, rightAnswers: [{ word: shown }] });
    expect(judgeCalls()).toEqual([]);
  });

  it.each([
    ["hemos hablado", true],
    ["Nosotros hemos hablado.", true],
    ["hablamos", false],
  ])("shows the tense of a form and checks %s without it", async (text, correct) => {
    const tense = "pretérito perfecto";
    const written = { ...form("hablar · nosotros", "hemos hablado"), tense };
    const phrases = [`nosotros hemos hablado ${tense}`, "nosotros hemos hablado"];
    models.write = () => ({ form: [{ ...written, phrases }] });
    const learner = await ruleLearner({ words: false, rules: [RULES[0]!] });
    const s = await newSession(learner);
    await s.prepare();
    const cue = "hablar · nosotros · pretérito perfecto";
    expect(models.calls[1]!.user).toContain(`Впиши форму: ${cue}\n`);
    // Code drops the phrase with the name of the tense.
    expect(models.calls[1]!.user).toContain("Фразы с ответом: nosotros hemos hablado\n");
    const task = (await s.next(0))!;
    expect(task).toMatchObject({ kind: "form", cue });
    const verdict = await s.verdict({ number: task.number, activeSeconds: 10, text });
    expect(verdict).toMatchObject({ correct });
    expect(judgeCalls()).toEqual([]);
  });

  it("fills the rule minutes with words when the model gives no task", async () => {
    models.write = () => ({});
    const learner = await ruleLearner();
    const s = await newSession(learner);
    expect(await s.prepare()).toEqual({});
    // No rule task to review; then the questions.
    expect(models.calls.map((c) => c.role)).toEqual(["tutor", "tutor", "methodologist"]);
    const task = (await s.next(8 * 60))!;
    expect(RULE_KINDS).not.toContain(task.kind);
  });

  it("calls no model when the session has no money left", async () => {
    const learner = await ruleLearner();
    const s = await newSession(learner);
    await db().insert(workoutModelCall).values({
      id: crypto.randomUUID(),
      workoutId: s.id,
      role: "tutor",
      step: "writeRuleTasks",
      model: "deepseek-ai/DeepSeek-V4.1-Flash",
      costMicroUsd: 34_500,
    });
    expect(await s.prepare()).toEqual({});
    expect(models.calls).toEqual([]);
    expect(RULE_KINDS).not.toContain((await s.next(8 * 60))!.kind);
  });

  it("gives all the time to the rules of a Learner without words", async () => {
    const learner = await ruleLearner({ words: false });
    expect(((await (await learner.call(learner.base)).json()) as TrainerStart).ready).toBe(true);
    models.down = true;
    const failed = await newSession(learner);
    expect(await failed.prepare()).toEqual({ reason: TRAINER_NO_RULE_TASKS });
    expect(await failed.next(0)).toBeUndefined();

    models.down = false;
    const s = await newSession(learner);
    expect(await s.next(0)).toBeUndefined();
    expect(await s.prepare()).toEqual({});
    expect(RULE_KINDS).toContain((await s.next(0))!.kind);
  });

  it("repeats a wrong rule at the end, returns it tomorrow and names its topic", async () => {
    const learner = await ruleLearner({ words: false });
    const s = await newSession(learner);
    await s.prepare();
    const task = (await s.next(0))!;
    const hinted = (await (
      await learner.call(`${s.at}/hint`, { number: task.number })
    ).json()) as Hint;
    expect(hinted.lines).toEqual([{ text: HELP.hint }]);

    const wrong = await s.verdict(ruleAnswer(task, 10, false));
    // New rules come in any order.
    const failedId = wrong.rule!.entryId;
    const otherId = learner.ids.find((id) => id !== failedId)!;
    expect(wrong).toMatchObject({
      correct: false,
      rule: { topicId: learner.topicId },
      explanation: [{ text: HELP.explanation }],
      again: true,
      days: 1,
    });
    // The same answer sent again changes nothing.
    expect(await s.verdict(ruleAnswer(task, 10, false))).toEqual(wrong);

    // The next task is about the other rule.
    const other = (await s.next(20))!;
    expect((await s.verdict(ruleAnswer(other, 30))).rule!.entryId).toBe(otherId);

    // The time is over: the wrong rule comes once more, with another task.
    const repeat = (await s.next(9 * 60))!;
    expect({ ...repeat, number: 0 }).not.toEqual({ ...task, number: 0 });
    expect(await s.verdict(ruleAnswer(repeat, 9 * 60, false))).toMatchObject({
      rule: { entryId: failedId },
      again: false,
    });
    expect(await s.next(9 * 60)).toBeUndefined();

    const result = (await (await learner.call(s.at)).json()) as WorkoutResult;
    expect(result).toMatchObject({ tasks: 3, rightFirst: 1, written: 0, reread: ["Основы"] });
    expect(result.returns.map((r) => [r.word, r.translation, r.days]).sort()).toEqual(
      RULES.map((r) => [r.title, "Основы", 1]).sort(),
    );
  });

  it("takes a new rule before one that is not due, and a due one before both", async () => {
    const learner = await ruleLearner({ words: false });
    const first = await newSession(learner);
    await first.prepare();
    /** The rule of the first task of a session, answered right. */
    const firstRule = async (s: Awaited<ReturnType<typeof newSession>>) =>
      (await s.verdict(ruleAnswer((await s.next(0))!, 10))).rule!.entryId;
    const answered = await firstRule(first);
    const other = learner.ids.find((id) => id !== answered)!;

    // The other rule is new: it goes before the one that comes back tomorrow.
    expect(await firstRule(await newSession(learner))).toBe(other);

    await db()
      .update(ruleProgress)
      .set({ dueAt: inDays(-1) })
      .where(eq(ruleProgress.entryId, answered));
    expect(await firstRule(await newSession(learner))).toBe(answered);
  });
});

describe("a written answer that code refuses", () => {
  beforeEach(resetModels);

  /** A Learner without words whose two rules each have one «Измени предложение» task. */
  async function changeLearner() {
    models.write = () => ({ change: [CHANGE] });
    const learner = await ruleLearner({ words: false });
    const s = await newSession(learner);
    await s.prepare();
    models.calls = [];
    return { learner, s };
  }

  it("gives «Измени предложение» tasks that passed the checks", async () => {
    models.write = (title) =>
      title === "Глагол tener"
        ? // The second right answer is the sentence itself.
          { change: [CHANGE, { ...CHANGE, answers: [CHANGE.sentence] }] }
        : {};
    const learner = await ruleLearner({ words: false });
    const s = await newSession(learner);
    await s.prepare();
    expect(models.calls[1]!.user).toContain("Измени предложение");
    expect((await tasksOf(learner.ids)).map((t) => t.kind)).toEqual(["change"]);
    expect(await s.next(0)).toEqual({
      kind: "change",
      number: 1,
      sentence: CHANGE.sentence,
      change: CHANGE.change,
    });
  });

  it("does not ask the model about an answer that code accepts", async () => {
    const { s } = await changeLearner();
    const task = (await s.next(0))!;
    const given = { number: task.number, activeSeconds: 10, text: "me gustan las mantas" };
    const verdict = await s.verdict(given);
    expect(verdict).toMatchObject({
      correct: true,
      rightAnswers: [{ word: CHANGE.answers[0], translation: CHANGE.translation }],
    });
    // A whole sentence is no part.
    expect(verdict.part).toBeUndefined();
    expect(models.calls).toEqual([]);
  });

  it("counts a right part, shows the whole sentence and does not bring the rule back tomorrow", async () => {
    const { learner, s } = await changeLearner();
    // Each rule had one right answer before, so another one moves it past tomorrow.
    await db()
      .insert(ruleProgress)
      .values(learner.ids.map((entryId) => ({ entryId, intervalStep: 1, dueAt: inDays(0) })));
    const task = (await s.next(0))!;
    // Code decides it, also with no money left for the model.
    await spend(s.id);
    const given = { number: task.number, activeSeconds: 10, text: "gustan las mantas" };
    expect(await s.verdict(given)).toMatchObject({
      correct: true,
      part: true,
      rightAnswers: [{ word: CHANGE.answers[0], translation: CHANGE.translation }],
      days: 3,
    });
    expect(models.calls).toEqual([]);
  });

  it("names the changed words that a part does not have", async () => {
    const { s } = await changeLearner();
    const task = (await s.next(0))!;
    const given = { number: task.number, activeSeconds: 10, text: "las mantas" };
    const verdict = await s.verdict(given);
    expect(verdict).toMatchObject({
      correct: false,
      explanation: [{ text: "Не хватает:", target: "gustan" }, { text: HELP.explanation }],
    });
    expect(verdict.part).toBeUndefined();
    expect(models.calls).toEqual([]);

    const second = (await s.next(20))!;
    expect(await s.verdict({ number: second.number, activeSeconds: 30, text: "Me" })).toMatchObject(
      {
        correct: false,
        explanation: [
          { text: "Не хватает:", target: "gustan, las, mantas" },
          { text: HELP.explanation },
        ],
      },
    );
  });

  it("asks the model about a part with another word form, with the words that must change", async () => {
    const { s } = await changeLearner();
    const task = (await s.next(0))!;
    const given = { number: task.number, activeSeconds: 10, text: "gustan las manta" };
    const verdict = await s.verdict(given);
    expect(verdict).toMatchObject({ correct: false, explanation: [{ text: HELP.explanation }] });
    expect(verdict.part).toBeUndefined();
    expect(judgeCalls()).toHaveLength(1);
    expect(judgeCalls()[0]!.user).toContain("Должны измениться слова: gustan las mantas");
  });

  it("asks the model about a part without the first word of the sentence", async () => {
    const we = {
      ...CHANGE,
      sentence: "Yo quiero la manta.",
      change: "мы",
      answers: ["Nosotros queremos la manta."],
    };
    models.write = () => ({ change: [we] });
    models.right = () => true;
    const s = await newSession(await ruleLearner({ words: false }));
    await s.prepare();
    const task = (await s.next(0))!;
    const given = { number: task.number, activeSeconds: 10, text: "queremos la manta" };
    expect(await s.verdict(given)).toMatchObject({
      correct: true,
      part: true,
      rightAnswers: [{ word: we.answers[0], translation: we.translation }],
    });
    expect(judgeCalls()).toHaveLength(1);
  });

  it("counts a changed sentence as the model judges it", async () => {
    const { s } = await changeLearner();
    models.right = (request) => request.includes("encantan");
    const first = (await s.next(0))!;
    const text = "Me encantan las mantas.";
    const given = { number: first.number, activeSeconds: 10, text };
    expect(await s.verdict(given)).toMatchObject({ correct: true });
    expect(judgeCalls()).toHaveLength(1);
    for (const part of [CHANGE.sentence, CHANGE.change, CHANGE.answers[0]!, text])
      expect(judgeCalls()[0]!.user).toContain(part);
    expect((await callsOf(s.id)).filter((c) => c.step === "judgeAnswer")).toHaveLength(1);

    const second = (await s.next(20))!;
    expect(await s.verdict(ruleAnswer(second, 30, false))).toMatchObject({
      correct: false,
      again: true,
    });
  });

  it("asks the model about a refused «Напиши слово», and about no other word exercise", async () => {
    const { next, verdict, id } = await session();
    const built = (await next(155))!;
    expect(built.kind).toBe("letters");
    await verdict(answerTo(built, 160, false));
    expect(models.calls).toEqual([]);

    models.right = () => true;
    const task = (await next(324))!;
    if (task.kind !== "write") throw new Error(`Got ${task.kind}`);
    const given = { number: task.number, activeSeconds: 330, text: "una cosa así" };
    expect(await verdict(given)).toMatchObject({ correct: true });
    expect(judgeCalls()).toHaveLength(1);
    expect(judgeCalls()[0]!.user).toContain(task.translation);
    expect((await callsOf(id)).map((c) => c.step)).toEqual(["judgeAnswer"]);
  });

  it("counts no mistake when the model does not answer", async () => {
    const { learner, s } = await changeLearner();
    models.down = true;
    const task = (await s.next(0))!;
    const given = ruleAnswer(task, 10, false);
    const unjudged = { correct: false, rightAnswers: [], reason: TRAINER_NO_JUDGEMENT };
    expect(await s.verdict(given)).toEqual(unjudged);
    // The same answer sent again asks nothing.
    expect(await s.verdict(given)).toEqual(unjudged);
    expect(judgeCalls()).toHaveLength(1);
    expect(
      await db().select().from(workoutAnswer).where(eq(workoutAnswer.workoutId, s.id)),
    ).toEqual([]);
    const progress = await db().select().from(ruleProgress);
    expect(progress.filter((p) => learner.ids.includes(p.entryId))).toEqual([]);
    // «Дальше» brings the next task.
    expect(await s.next(20)).toMatchObject({ kind: "change", number: 2 });
  });

  it("is judged by code only when the session has no money left", async () => {
    const { learner, s } = await changeLearner();
    const task = (await s.next(0))!;
    await spend(s.id);
    const verdict = await s.verdict(ruleAnswer(task, 10, false));
    expect(verdict).toMatchObject({ correct: false, again: true });
    expect(verdict.reason).toBeUndefined();
    expect(models.calls).toEqual([]);

    // A session at the limit does not start an exercise that only the model can check fairly.
    const spent = await newSession(learner);
    await spend(spent.id);
    expect(await spent.next(0)).toBeUndefined();
    expect((await (await newSession(learner)).next(0))!.kind).toBe("change");
  });
});

// --- New sentences -------------------------------------------------------------------------------

const SOFT = { sentence: "La manta es muy suave.", translation: "Одеяло очень мягкое." };
const RED = { sentence: "Mi manta es roja.", translation: "Мой плед красный." };

/** A session of one word with no example: code has «Слово из букв» and «Напиши слово» for it. */
const oneWord = () => session(SPANISH.slice(0, 1));

/** Gives the next task and answers it right. */
async function done({
  next,
  verdict,
}: Pick<Awaited<ReturnType<typeof newSession>>, "next" | "verdict">) {
  const task = (await next(0))!;
  const base = { number: task.number, activeSeconds: 0 };
  const answer =
    task.kind === "sentence"
      ? { ...base, text: task.translation === RED.translation ? RED.sentence : SOFT.sentence }
      : answerTo(task, 0);
  expect((await verdict(answer)).correct).toBe(true);
  return task;
}

/** Gives every word of the Profile a word with the same root, as the job of the help does. */
async function linkWords(profileId: string) {
  const rows = await db()
    .select({ id: dictionaryWord.id })
    .from(dictionaryWord)
    .where(eq(dictionaryWord.profileId, profileId));
  for (const { id: wordId } of rows)
    await db()
      .insert(wordTask)
      .values({
        id: crypto.randomUUID(),
        wordId,
        kind: "link",
        body: JSON.stringify({ language: "learned", word: "mantel" }),
        sourceHash: "h",
        playbookEdition: "e",
      });
}

const storedFor = async (profileId: string) => {
  const rows = await db()
    .select({ body: wordTask.body })
    .from(wordTask)
    .innerJoin(dictionaryWord, eq(dictionaryWord.id, wordTask.wordId))
    .where(eq(dictionaryWord.profileId, profileId));
  return rows.map((r) => JSON.parse(r.body) as typeof SOFT);
};

describe("new sentences for a word with no other task", () => {
  beforeEach(() => {
    models.calls = [];
    models.down = false;
    models.passes = () => true;
    models.sentences = () => [SOFT];
  });

  it("asks the model only when the session has given every task of the word", async () => {
    const s = await oneWord();
    expect((await done(s)).kind).toBe("letters");
    // «Напиши слово» is left, so no sentence is needed.
    expect(models.calls).toEqual([]);

    expect((await done(s)).kind).toBe("write");
    expect(models.calls.map((c) => c.role)).toEqual(["tutor", "methodologist"]);
    expect(models.calls[0]!.system).toContain("## Новые предложения для слова");
    expect(models.calls[0]!.user).toBe("Слово: la manta\nПеревод: одеяло; плед");
    expect(await storedFor(s.profileId)).toEqual([SOFT]);
    expect((await callsOf(s.id)).map((c) => [c.step, c.costMicroUsd]).sort()).toEqual([
      ["reviewSentences", 1920],
      ["writeSentences", 500],
    ]);

    // The new sentence comes instead of a task the session gave before.
    models.calls = [];
    models.sentences = () => [RED];
    expect(await done(s)).toMatchObject({ kind: "sentence", translation: SOFT.translation });
    // It was the last task of the word, so the model writes again, and not the same sentences.
    expect(models.calls[0]!.user).toContain(`Уже есть:\n- ${SOFT.sentence}`);
    expect(await done(s)).toMatchObject({ kind: "sentence", translation: RED.translation });
  });

  it("asks only after the sentence task of the word's own example", async () => {
    const s = await session([{ ...SPANISH[0]!, example: SOFT.sentence }]);
    const topicId = crypto.randomUUID();
    await db().insert(textbookTopic).values({
      id: topicId,
      profileId: s.profileId,
      section: "grammar",
      title: "Дом",
      position: 0,
    });
    await db()
      .insert(textbookEntry)
      .values({
        id: crypto.randomUUID(),
        topicId,
        title: "Прилагательные",
        rule: "[]",
        examples: JSON.stringify([{ target: SOFT.sentence, translation: SOFT.translation }]),
        position: 0,
      });
    models.sentences = () => [RED];

    expect((await done(s)).kind).toBe("letters");
    expect((await done(s)).kind).toBe("write");
    expect(models.calls).toEqual([]);
    expect(await done(s)).toMatchObject({ kind: "sentence", translation: SOFT.translation });
    expect(models.calls.map((c) => c.role)).toEqual(["tutor", "methodologist"]);
  });

  it("uses a stored sentence again, until the word changes", async () => {
    const first = await oneWord();
    await done(first);
    await done(first);
    models.calls = [];

    const second = await newSession(first);
    await done(second);
    await done(second);
    // The stored sentence is still left, so no model is called.
    expect(models.calls).toEqual([]);
    expect(await done(second)).toMatchObject({ kind: "sentence", translation: SOFT.translation });

    await db()
      .update(dictionaryWord)
      .set({ translation: "плед" })
      .where(eq(dictionaryWord.profileId, first.profileId));
    models.sentences = () => [];
    const third = await newSession(first);
    const kinds = [];
    for (let i = 0; i < 3; i++) {
      const task = (await third.next(0))!;
      kinds.push(task.kind);
      await third.verdict({ number: task.number, activeSeconds: 0, showAnswer: true });
    }
    expect(kinds).not.toContain("sentence");
  });

  it("gives a word with the same root as the hint of a word to build", async () => {
    const s = await oneWord();
    await linkWords(s.profileId);
    const task = (await s.next(0))!;
    expect(task.kind).toBe("letters");
    expect(task).not.toHaveProperty("noHint");
    expect((await (await s.hint(task.number)).json<Hint>()).lines).toEqual([
      { text: "От слова", target: "mantel" },
      { text: "Артикль:", target: "la" },
    ]);
    expect(models.calls).toEqual([]);
  });

  it("says that a task has no hint until its word has a link, and never for a sentence", async () => {
    const s = await oneWord();
    expect(await done(s)).toMatchObject({ kind: "letters", noHint: true });
    await linkWords(s.profileId);
    const write = await done(s);
    expect(write.kind).toBe("write");
    expect(write).not.toHaveProperty("noHint");
    expect(await done(s)).toMatchObject({ kind: "sentence", noHint: true });
  });

  it("says the same of a gap, and nothing of a task to choose", async () => {
    const s = await session(SPANISH.map((w) => ({ ...w, example: `Aquí está ${w.word} azul.` })));
    /** Whether each kind of task says that it has no hint, over the first tasks of a session. */
    const told = async ({ next, verdict }: Pick<typeof s, "next" | "verdict">, seconds: number) => {
      const out = new Map<string, boolean>();
      for (let i = 0; i < 12; i++) {
        const task = (await next(seconds))!;
        out.set(task.kind, "noHint" in task && task.noHint === true);
        await verdict({ number: task.number, activeSeconds: seconds, showAnswer: true });
      }
      return out;
    };
    // The first step gives tasks to choose, the second one tasks to build.
    expect(new Set((await told(s, 0)).values())).toContain(false);
    const bare = await told(await newSession(s), 200);
    expect(bare.get("gap")).toBe(true);
    await linkWords(s.profileId);
    expect((await told(await newSession(s), 200)).get("gap")).toBe(false);
  });

  it("shows no sentence that fails a code check or the review", async () => {
    models.sentences = () => [
      // Without the word.
      { sentence: "La sábana es blanca.", translation: "Простыня белая." },
      // Too short.
      { sentence: "La manta.", translation: "Плед." },
      // Not Russian.
      { sentence: "La manta es nueva.", translation: "The blanket is new." },
      RED,
    ];
    models.passes = () => false;
    const s = await oneWord();
    await done(s);
    await done(s);
    expect(models.calls[1]!.user.match(/## Предложение/g)).toHaveLength(1);
    expect(models.calls[1]!.user).toContain(RED.sentence);
    expect(await storedFor(s.profileId)).toEqual([]);
    // The session goes on with its tasks, and does not pay for the same request again.
    expect(["letters", "write"]).toContain((await done(s)).kind);
    expect(["letters", "write"]).toContain((await done(s)).kind);
    expect(models.calls).toHaveLength(2);
  });

  it("calls no model for a sentence when the session has no money left", async () => {
    const s = await oneWord();
    await db().insert(workoutModelCall).values({
      id: crypto.randomUUID(),
      workoutId: s.id,
      role: "tutor",
      step: "writeRuleTasks",
      model: "deepseek-ai/DeepSeek-V4.1-Flash",
      costMicroUsd: 34_500,
    });
    for (let i = 0; i < 3; i++) expect(["letters", "write"]).toContain((await done(s)).kind);
    expect(models.calls).toEqual([]);
  });

  it("gives tasks while the model writes the sentence", async () => {
    let write = (_sentences: object[]) => {};
    models.sentences = () => new Promise((resolve) => (write = resolve));
    const s = await oneWord();
    await done(s);
    /** The next task, without a wait for what the request left to do. */
    const next = async () =>
      ((await (await s.call(`${s.at}/next`, { activeSeconds: 0 })).json()) as NextTask).task!;
    for (let i = 0; i < 2; i++) {
      const task = await next();
      expect(["letters", "write"]).toContain(task.kind);
      await s.verdict(answerTo(task, 0));
    }
    await vi.waitFor(() => expect(models.calls).toHaveLength(1));
    write([SOFT]);
    await settled();
    // One request for the word, however many tasks came meanwhile.
    expect(models.calls.map((c) => c.role)).toEqual(["tutor", "methodologist"]);
    models.sentences = () => [];
    expect((await next()).kind).toBe("sentence");
    await settled();
  });
});

describe("a stored task of «Выберите картинку»", () => {
  /** Gives each word the stored picture that the app drew before (ADR 0074). */
  async function addPictures(profileId: string) {
    for (const [word, wordId] of await idsOf(profileId)) {
      const id = crypto.randomUUID();
      await db()
        .insert(picture)
        .values({
          id,
          meaning: `${word} (${id})`,
          sentence: word,
          similar: "[]",
          translations: "[]",
          fileKey: `pictures/${id}.jpg`,
          state: "passed",
        });
      await db()
        .insert(wordTask)
        .values({
          id: crypto.randomUUID(),
          wordId,
          kind: "picture",
          body: JSON.stringify({ pictures: [id], namingMicroUsd: 0 }),
          sourceHash: "",
          playbookEdition: "",
        });
    }
  }

  /** A session whose unanswered task is a task of pictures, as the app stored it before. */
  async function atPictureTask() {
    const s = await session();
    await addPictures(s.profileId);
    const { number } = (await s.next(0))!;
    const [row] = await db().select().from(workout).where(eq(workout.id, s.id));
    const stored = JSON.parse(row!.task!) as { wordIds: string[] };
    const wordId = stored.wordIds[0]!;
    const word = [...(await idsOf(s.profileId))].find(([, id]) => id === wordId)![0];
    const headword = [...RIGHT.keys()].find((w) => w.endsWith(word))!;
    const picture = {
      ...stored,
      task: { kind: "picture", number, word: headword, pictures: [] },
      wordIds: [wordId],
      shown: [headword],
      right: [RIGHT.get(headword)!],
      levels: ["recognise"],
    };
    const store = async (more: object = {}) =>
      db()
        .update(workout)
        .set({ task: JSON.stringify({ ...picture, ...more }) })
        .where(eq(workout.id, s.id));
    await store();
    return { ...s, number, wordId, headword, store };
  }

  const countedPictures = async (workoutId: string) =>
    db()
      .select()
      .from(workoutAnswer)
      .where(and(eq(workoutAnswer.workoutId, workoutId), eq(workoutAnswer.exercise, "picture")));

  it("is not given in a new session, also for a word with stored pictures", async () => {
    const s = await session();
    await addPictures(s.profileId);
    for (let i = 0; i < 12; i++) {
      const task = (await s.next(0))!;
      expect(task.kind).not.toBe("picture");
      await s.verdict(answerTo(task, 0, false));
    }
  });

  it.each([
    ["in the time of the session", 0],
    ["after the time", 600],
  ])("makes way for a word task %s, with no mistake", async (_, activeSeconds) => {
    const s = await atPictureTask();
    expect((await s.hint(s.number)).status).toBe(409);
    const choice = { number: s.number, activeSeconds, choice: "x" };
    expect((await s.answer(choice)).status).toBe(409);

    const task = (await s.next(activeSeconds))!;
    expect(task.number).toBe(s.number + 1);
    expect(() => wordsOf(task)).not.toThrow();
    expect(await countedPictures(s.id)).toEqual([]);
  });

  it("leaves the repeat of its word to come", async () => {
    const s = await atPictureTask();
    // The picture task is the repeat of a mistake.
    await db().insert(workoutAnswer).values({
      id: crypto.randomUUID(),
      workoutId: s.id,
      wordId: s.wordId,
      taskNo: 0,
      exercise: "choice",
      correct: false,
      hintUsed: false,
      reachedWriting: false,
    });
    await s.store({ repeat: true, repeated: [s.wordId] });

    const task = (await s.next(600))!;
    expect(wordsOf(task)).toEqual([s.headword]);
  });

  it("keeps its saved verdict and its place in the result when it has an answer", async () => {
    const s = await atPictureTask();
    const verdict = { correct: true, rightAnswers: [] };
    await s.store({ verdict });
    await db().insert(workoutAnswer).values({
      id: crypto.randomUUID(),
      workoutId: s.id,
      wordId: s.wordId,
      taskNo: s.number,
      exercise: "picture",
      correct: true,
      hintUsed: false,
      reachedWriting: false,
    });
    const again = { number: s.number, activeSeconds: 0, choice: "x" };
    expect(await s.verdict(again)).toEqual(verdict);
    expect(await s.result()).toMatchObject({ tasks: 1, rightFirst: 1 });
  });
});

// --- «Ответьте собеседнику» ----------------------------------------------------------------------

describe("«Ответьте собеседнику»", () => {
  beforeEach(() => {
    resetModels();
    models.sentences = () => [];
  });

  type Session = Awaited<ReturnType<typeof newSession>>;

  /** A Learner with words whose session has its questions. */
  async function replyLearner(words: Parameters<typeof addWords>[1] = SPANISH) {
    const first = await session(words);
    const s = await newSession(first);
    await s.prepare();
    models.calls = [];
    return { call: first.call, profileId: first.profileId, s };
  }

  /** Answers two word tasks; the third task is returned as it comes. */
  async function third(s: Session, answer = (task: WorkoutTask) => answerTo(task, 0)) {
    for (let i = 0; i < 2; i++) await s.verdict(answer((await s.next(0))!));
    return (await s.next(0))!;
  }

  async function replyOf(s: Session, answer?: (task: WorkoutTask) => AnswerRequest) {
    const task = await third(s, answer);
    if (task.kind !== "reply") throw new Error(`Got ${task.kind}`);
    return task;
  }

  /** The word of the Dictionary a question was written about. */
  const askedAbout = (question: string) => SPANISH.find((w) => question.includes(w.word))!;

  /** The id of the word of the Profile. */
  async function idOf(profileId: string, word: string) {
    const [row] = await db()
      .select({ id: dictionaryWord.id })
      .from(dictionaryWord)
      .where(and(eq(dictionaryWord.profileId, profileId), eq(dictionaryWord.word, word)));
    return row!.id;
  }

  const markKnown = async (profileId: string, words: string[]) =>
    db()
      .update(dictionaryWord)
      .set({ knownAt: new Date() })
      .where(and(eq(dictionaryWord.profileId, profileId), inArray(dictionaryWord.word, words)));

  const reply = (task: { number: number }, text = "Sí, claro.") => ({
    number: task.number,
    activeSeconds: 0,
    text,
  });

  const answersAt = async (workoutId: string, taskNo: number) =>
    db()
      .select()
      .from(workoutAnswer)
      .where(and(eq(workoutAnswer.workoutId, workoutId), eq(workoutAnswer.taskNo, taskNo)));

  const questionsOf = async (profileId: string) =>
    (await storedFor(profileId)) as unknown as ReturnType<typeof questionOf>[];

  it("writes and reviews a question for each word as the session starts", async () => {
    const first = await session();
    const s = await newSession(first);
    await s.prepare();
    expect(models.calls.map((c) => c.role)).toEqual(["tutor", "methodologist"]);
    const [writer, checker] = models.calls;
    expect(writer!.system).toContain("## Вопросы собеседника");
    expect(writer!.user.match(/## Слово/g)).toHaveLength(4);
    expect(checker!.user.match(/## Вопрос \d/g)).toHaveLength(4);
    // Even a whole answer of the review stays within $0.035.
    expect(checker!.maxTokens * 3.2).toBeLessThan(35_000);
    expect(await questionsOf(first.profileId)).toHaveLength(4);

    // The stored questions serve the next session, until a word changes.
    models.calls = [];
    await (await newSession(first)).prepare();
    expect(models.calls).toEqual([]);
    await db()
      .update(dictionaryWord)
      .set({ translation: "плед" })
      .where(and(eq(dictionaryWord.profileId, first.profileId), eq(dictionaryWord.word, "manta")));
    await (await newSession(first)).prepare();
    expect(models.calls[0]!.user.match(/## Слово/g)).toHaveLength(1);
    expect(models.calls[0]!.user).toContain("la manta");
  });

  it("writes the questions with the rules of the session", async () => {
    const learner = await ruleLearner();
    await (await newSession(learner)).prepare();
    const writer = models.calls.find((c) => c.user.startsWith("Вопросы собеседника."))!;
    for (const { title } of RULES) expect(writer.user).toContain(title);
  });

  it("takes turns with «Переведите вслух», about another word each time", async () => {
    const { profileId, s } = await replyLearner();
    models.right = () => true;
    const kinds = [];
    const words = [];
    for (let i = 0; i < 12; i++) {
      const task = (await s.next(0))!;
      if (task.kind === "reply" || task.kind === "speak") kinds.push([i + 1, task.kind]);
      if (task.kind === "reply") {
        const { word } = askedAbout(task.question);
        const wordId = await idOf(profileId, word);
        expect(task).toEqual({ kind: "reply", number: i + 1, question: task.question, wordId });
        words.push(word);
        await s.verdict(reply(task));
      } else await s.verdict(answerTo(task, 0));
    }
    expect(kinds).toEqual([
      [3, "reply"],
      [6, "speak"],
      [9, "reply"],
      [12, "speak"],
    ]);
    expect(new Set(words).size).toBe(2);
  });

  it("gives none in the rule part", async () => {
    const learner = await ruleLearner();
    const s = await newSession(learner);
    await s.prepare();
    for (let i = 0; i < 2; i++) await s.verdict(answerTo((await s.next(0))!, 0));
    expect(RULE_KINDS).toContain((await s.next(5 * 60))!.kind);
  });

  it("gives none in the closing repeat round", async () => {
    const { s } = await replyLearner();
    for (let i = 0; i < 2; i++) await s.verdict(answerTo((await s.next(0))!, 0, false));
    expect((await s.next(540))!.kind).not.toBe("reply");
  });

  it("gives none to a Learner without words", async () => {
    const learner = await ruleLearner({ words: false });
    const s = await newSession(learner);
    await s.prepare();
    expect(models.calls.filter((c) => c.user.startsWith("Вопросы"))).toEqual([]);
    for (let i = 0; i < 3; i++) {
      const task = (await s.next(0))!;
      expect(RULE_KINDS).toContain(task.kind);
      await s.verdict(ruleAnswer(task, 0));
    }
  });

  it("shows no question that fails a code check or the review", async () => {
    const good = questionOf("la almohada");
    const written: Record<string, object> = {
      // No question mark.
      "la manta": { ...questionOf("la manta"), question: "La manta." },
      // Without the word.
      "la sábana": questionOf("la cama"),
      // Not Russian.
      "el edredón": { ...questionOf("el edredón"), translation: "Where is it?" },
      "la almohada": good,
    };
    models.question = (word) => written[word]!;
    models.passes = () => false;
    const first = await session();
    const s = await newSession(first);
    await s.prepare();
    expect(models.calls[1]!.user.match(/## Вопрос \d/g)).toHaveLength(1);
    expect(models.calls[1]!.user).toContain(good.question);
    expect(await questionsOf(first.profileId)).toEqual([]);
    // No question is ready: the third task is a word task.
    expect((await third(s)).kind).not.toBe("reply");
  });

  it("never asks a stored question about a word marked «Знаю»", async () => {
    const { profileId, s } = await replyLearner();
    models.right = () => true;
    await markKnown(profileId, ["manta", "sábana"]);
    expect(await questionsOf(profileId)).toHaveLength(4);
    const asked = [];
    for (let i = 0; i < 9; i++) {
      const task = (await s.next(0))!;
      if (task.kind === "reply") {
        asked.push(askedAbout(task.question).word);
        await s.verdict(reply(task));
      } else await s.verdict(answerTo(task, 0));
    }
    // Both tasks that can be a reply have a word left to ask, and no word twice.
    expect(asked.toSorted()).toEqual(["almohada", "edredón"]);
  });

  it("gives another task for a reply whose word got the mark before the answer", async () => {
    const { profileId, s } = await replyLearner();
    const task = await replyOf(s);
    const { article, word } = askedAbout(task.question);
    await markKnown(profileId, [word]);
    const after = (await s.next(0))!;
    expect(after.number).toBe(task.number + 1);
    expect(wordsOf(after)).not.toContain(`${article} ${word}`);
    expect(await answersAt(s.id, task.number)).toEqual([]);
  });

  it("gives a word task when the money cannot pay for the check of a reply", async () => {
    const { s } = await replyLearner();
    await spend(s.id);
    expect((await third(s)).kind).not.toBe("reply");
  });

  it("keeps the money of a judgement for the reply", async () => {
    const { s } = await replyLearner();
    models.right = () => true;
    // The questions cost 2420: the session has spent all it gives to other calls.
    await db().insert(workoutModelCall).values({
      id: crypto.randomUUID(),
      workoutId: s.id,
      role: "tutor",
      step: "writeRuleTasks",
      model: "deepseek-ai/DeepSeek-V4.1-Flash",
      costMicroUsd: 29_580,
    });
    expect(await s.verdict(reply(await replyOf(s)))).toMatchObject({ correct: true });
  });

  it("counts a right answer for a reply that fits, also without the word", async () => {
    const { profileId, s } = await replyLearner();
    const task = await replyOf(s);
    const word = askedAbout(task.question);
    const before = (await progressOf(profileId)).get(word.word)?.level ?? "recognise";
    models.right = () => true;
    const verdict = await s.verdict(reply(task));
    expect(verdict).toMatchObject({
      correct: true,
      rightAnswers: [{ word: `${word.article} ${word.word}`, translation: word.translation }],
      sample: "Está en la cama.",
    });
    const [judge] = judgeCalls();
    // Spelling and grammar do not fail a reply: the judge looks at the meaning only.
    expect(judge!.system).toContain("Оценивайте только смысл.");
    expect(judge!.system).toContain("## Местные варианты языка");
    for (const part of [task.question, "Está en la cama.", "Sí, claro."])
      expect(judge!.user).toContain(part);
    expect((await callsOf(s.id)).map((c) => c.step)).toContain("judgeReply");
    expect(await answersAt(s.id, task.number)).toMatchObject([
      { exercise: "reply", correct: true, reachedWriting: false },
    ]);
    expect((await progressOf(profileId)).get(word.word)!.level).not.toBe(before);
  });

  it("shows a reply with a slip in its right form, as a right answer", async () => {
    const { profileId, s } = await replyLearner();
    const task = await replyOf(s);
    const word = askedAbout(task.question).word;
    const level = (await progressOf(profileId)).get(word)?.level ?? "recognise";
    models.right = () => true;
    models.slip = {
      corrected: "Sí, está en la cama.",
      reason: "Слово «está» пишется со знаком над буквой.",
    };
    const verdict = await s.verdict(reply(task, "Sí, esta en la cama"));
    expect(verdict).toMatchObject({
      correct: true,
      correction: [
        { text: "Sí, ", changed: false },
        { text: "está", changed: true },
        { text: " en la cama.", changed: false },
      ],
      note: "Слово «está» пишется со знаком над буквой.",
    });
    // One request gives the judgement and the right form.
    expect(judgeCalls()).toHaveLength(1);
    expect(judgeCalls()[0]!.user).toContain("Ответ написан.");
    expect((await progressOf(profileId)).get(word)!.level).not.toBe(level);
    expect(await s.verdict(reply(task))).toEqual(verdict);
    // The next task takes the place of the check: no record of the right form stays.
    await s.next(0);
    const [row] = await db().select().from(workout).where(eq(workout.id, s.id));
    expect(row!.task).not.toContain("correction");
  });

  it.each([
    ["no right form", {}, "está en la cama", { sameAsAnswer: true }],
    ["another sentence than the sample", {}, "Sí, claro.", {}],
    ["a right form that cannot be read", { corrected: 5 }, "Sí, claro.", {}],
  ])("has no correction with %s", async (_, slip, text, more) => {
    const { s } = await replyLearner();
    const task = await replyOf(s);
    models.right = () => true;
    models.slip = slip;
    const verdict = await s.verdict(reply(task, text));
    expect(verdict).toMatchObject({ correct: true, sample: "Está en la cama.", ...more });
    expect(verdict.correction).toBeUndefined();
    expect(Boolean(verdict.sameAsAnswer)).toBe("sameAsAnswer" in more);
  });

  it("has no correction for a reply that does not fit", async () => {
    const { s } = await replyLearner();
    models.slip = { corrected: "Sí, está en la cama." };
    const verdict = await s.verdict(reply(await replyOf(s), "Sí, esta en la cama"));
    expect(verdict.correct).toBe(false);
    expect(verdict.correction).toBeUndefined();
  });

  it("does not count a word as written for a reply", async () => {
    const { profileId, call, s } = await replyLearner();
    for (const w of SPANISH) await setProgress(profileId, w.word, { level: "build" });
    models.right = () => true;
    const task = await replyOf(s, (t) => ({ ...answerTo(t, 0), showAnswer: true }));
    expect((await s.verdict(reply(task))).correct).toBe(true);
    expect((await progressOf(profileId)).get(askedAbout(task.question).word)!.level).toBe("write");
    expect((await (await call(s.at)).json<WorkoutResult>()).written).toBe(0);
  });

  it("counts a mistake for a reply that does not fit, and gives the word again", async () => {
    const { profileId, s } = await replyLearner();
    const task = await replyOf(s);
    const word = askedAbout(task.question);
    const verdict = await s.verdict(reply(task));
    expect(verdict).toMatchObject({ correct: false, again: true, sample: "Está en la cama." });
    expect(verdict.explanation).toBeUndefined();
    expect((await progressOf(profileId)).get(word.word)).toMatchObject({ mistakes: 1 });

    const repeat = (await s.next(540))!;
    expect(repeat.kind).not.toBe("reply");
    expect(wordsOf(repeat)).toEqual([`${word.article} ${word.word}`]);
  });

  it("shows the sample reply without a model when the Learner asks for the answer", async () => {
    const { s } = await replyLearner();
    const task = await replyOf(s);
    const shown = await s.verdict({ number: task.number, activeSeconds: 0, showAnswer: true });
    expect(shown).toMatchObject({ correct: false, sample: "Está en la cama." });
    expect(judgeCalls()).toEqual([]);
  });

  it("gives the question in Russian as the hint, and then does not raise the word", async () => {
    const { call, profileId, s } = await replyLearner();
    const task = await replyOf(s);
    const word = askedAbout(task.question).word;
    const level = (await progressOf(profileId)).get(word)?.level ?? "recognise";
    const shown = await call(`${s.at}/hint`, { number: task.number });
    expect((await shown.json<Hint>()).lines).toEqual([{ text: "Где это?" }]);
    models.right = () => true;
    expect(await s.verdict(reply(task))).toMatchObject({ correct: true, days: 1 });
    expect((await progressOf(profileId)).get(word)!.level).toBe(level);
  });

  it("keeps the return date of a rule", async () => {
    const learner = await ruleLearner();
    await db()
      .insert(ruleProgress)
      .values(learner.ids.map((entryId) => ({ entryId, intervalStep: 1, dueAt: inDays(2) })));
    const s = await newSession(learner);
    await s.prepare();
    models.right = () => true;
    await s.verdict(reply(await replyOf(s)));
    const rows = await db()
      .select()
      .from(ruleProgress)
      .where(inArray(ruleProgress.entryId, learner.ids));
    expect(rows.map((r) => [r.intervalStep, r.dueAt])).toEqual([
      [1, inDays(2)],
      [1, inDays(2)],
    ]);
  });

  it("counts nothing and says why when the model does not judge", async () => {
    const { profileId, s } = await replyLearner();
    const task = await replyOf(s);
    const before = await progressOf(profileId);
    models.down = true;
    expect(await s.verdict(reply(task))).toEqual({
      correct: false,
      rightAnswers: [],
      reason: TRAINER_NO_JUDGEMENT,
    });
    expect(await answersAt(s.id, task.number)).toEqual([]);
    expect(await progressOf(profileId)).toEqual(before);
    expect((await s.next(0))!.number).toBe(task.number + 1);
  });

  /** Sends a recording in which the model hears `text`. */
  async function say(call: Call, s: Session, { number }: { number: number }, text: string) {
    models.hears = text;
    return (await call(`${s.at}/heard`, recording(number))).json<Heard>();
  }

  /** «Проверить» after a recording, with no new recording. */
  const checkHeard = (call: Call, s: Session, { number }: { number: number }, more = {}) =>
    call(`${s.at}/answer`, { number, activeSeconds: 0, checkHeard: true, ...more });

  const withoutVoice = async (call: Call, s: Session) =>
    ((await (await call(`${s.at}/next`, { activeSeconds: 0, noVoice: true })).json()) as NextTask)
      .task!;

  it("judges a said reply by exactly the heard text it showed", async () => {
    const { call, profileId, s } = await replyLearner();
    const task = await replyOf(s);
    const word = askedAbout(task.question).word;
    const before = await progressOf(profileId);
    const level = before.get(word)?.level ?? "recognise";
    expect(await say(call, s, task, "nada")).toEqual({ text: "nada", again: true });
    // «Сказать ещё раз» takes the place of the text, and nothing counts yet.
    expect(await say(call, s, task, " Está aquí. ")).toEqual({ text: "Está aquí.", again: true });
    expect(await answersAt(s.id, task.number)).toEqual([]);
    expect(await progressOf(profileId)).toEqual(before);
    expect(judgeCalls()).toEqual([]);

    models.right = () => true;
    const res = await checkHeard(call, s, task, { text: "otra cosa" });
    // The reply does not use the word, and the word of the question still gets the right answer.
    expect(await res.json()).toMatchObject({ correct: true, days: 1, sample: "Está en la cama." });
    expect(judgeCalls()).toHaveLength(1);
    expect(judgeCalls()[0]!.user).toContain('"Está aquí."');
    expect(judgeCalls()[0]!.user).not.toContain("otra cosa");
    expect(await answersAt(s.id, task.number)).toMatchObject([
      { exercise: "reply", correct: true, reachedWriting: false },
    ]);
    expect((await progressOf(profileId)).get(word)!.level).not.toBe(level);
    const steps = (await callsOf(s.id)).map((c) => c.step);
    expect(steps.filter((step) => step === "recognizeSpeech")).toHaveLength(2);
  });

  it("counts no accent as a slip of a said reply", async () => {
    const { call, s } = await replyLearner();
    const task = await replyOf(s);
    models.right = () => true;
    models.slip = { corrected: "Sí, está en la cama." };
    await say(call, s, task, "Sí, esta en la cama");
    const verdict = await (await checkHeard(call, s, task)).json<AnswerVerdict>();
    expect(verdict.correct).toBe(true);
    expect(verdict.correction).toBeUndefined();
    expect(judgeCalls()[0]!.user).toContain("Ответ сказан вслух.");
  });

  it("counts a mistake for the word of the question after a said reply that does not fit", async () => {
    const { call, profileId, s } = await replyLearner();
    const task = await replyOf(s);
    const word = askedAbout(task.question).word;
    await say(call, s, task, "Tengo un gato.");
    expect(await (await checkHeard(call, s, task)).json()).toMatchObject({
      correct: false,
      again: true,
      sample: "Está en la cama.",
    });
    expect((await progressOf(profileId)).get(word)).toMatchObject({ mistakes: 1 });
  });

  it("counts nothing when it hears nothing in a reply", async () => {
    const { call, profileId, s } = await replyLearner();
    const task = await replyOf(s);
    const before = await progressOf(profileId);
    await say(call, s, task, "nada");
    // A new recording with no words leaves nothing to check.
    expect(await say(call, s, task, " ... ")).toEqual({ text: "", again: true });
    expect((await checkHeard(call, s, task)).status).toBe(409);
    expect(await answersAt(s.id, task.number)).toEqual([]);
    expect(await progressOf(profileId)).toEqual(before);
    expect(judgeCalls()).toEqual([]);
  });

  it("keeps the question, to be written, when the Learner cannot speak", async () => {
    const { call, s } = await replyLearner();
    const task = await replyOf(s);
    expect(await withoutVoice(call, s)).toEqual({ ...task, noRecording: true });
    expect((await call(`${s.at}/heard`, recording(task.number))).status).toBe(409);
    expect(models.heard).toEqual([]);
    models.right = () => true;
    expect(await s.verdict(reply(task))).toMatchObject({ correct: true });
  });

  it("keeps the question, to be written, after two failures of the recognition", async () => {
    const { call, s } = await replyLearner();
    const task = await replyOf(s);
    models.speechStatus = 401;
    expect(await say(call, s, task, "")).toEqual({ text: "", retry: TRAINER_NOT_HEARD });
    expect((await s.next(0))!).toEqual(task);
    expect(await say(call, s, task, "")).toEqual({ text: "", voiceOff: TRAINER_NOT_HEARD_AGAIN });
    expect((await s.next(0))!).toEqual({ ...task, noRecording: true });
    expect(await answersAt(s.id, task.number)).toEqual([]);
    models.right = () => true;
    expect(await s.verdict(reply(task))).toMatchObject({ correct: true });
  });

  it("refuses no offered recording for money, and then offers no other one", async () => {
    const { call, s } = await replyLearner();
    const task = await replyOf(s);
    await spend(s.id);
    const heard = { text: "Está aquí.", again: false };
    expect(await say(call, s, task, "Está aquí.")).toEqual(heard);
    // The same recording, sent again after a lost answer, is not heard again.
    expect(await say(call, s, task, "otra cosa")).toEqual(heard);
    expect(models.heard).toEqual(["es"]);
  });
});

describe("«Уже знаю»", () => {
  /** The words of «Словарь», each with its mark. */
  async function dictionaryOf(call: Call, profileId: string) {
    const res = await call(`/profiles/${profileId}/dictionary`);
    const { topics } = (await res.json()) as Dictionary;
    return topics.flatMap((t) => t.words.map((w) => [w.word, Boolean(w.known)]));
  }

  const wordIdOf = (task: WorkoutTask) => ("wordId" in task ? task.wordId : undefined);

  it("marks a word for its Learner only, keeps it in «Словарь» and removes the mark", async () => {
    const { call, profileId } = await session();
    const path = knownPath(profileId, (await idsOf(profileId)).get("manta")!);
    const headers = { "content-type": "application/json" };
    const init = { method: "PUT", headers, body: JSON.stringify({ known: true }) };
    const unsigned = await app.request(path, init, env);
    expect(unsigned.status).toBe(401);
    const stranger = await signUp();
    const strangerProfileId = await addProfile(stranger, "es");
    expect((await stranger(path, { known: true }, "PUT")).status).toBe(404);
    const own = knownPath(strangerProfileId, (await idsOf(profileId)).get("manta")!);
    expect((await stranger(own, { known: true }, "PUT")).status).toBe(404);

    const marked = async () =>
      (await dictionaryOf(call, profileId)).filter(([, known]) => known).map(([word]) => word);
    expect(await marked()).toEqual([]);
    await mark(call, profileId, ["manta"]);
    expect(await dictionaryOf(call, profileId)).toHaveLength(SPANISH.length);
    expect(await marked()).toEqual(["manta"]);
    await mark(call, profileId, ["manta"], false);
    expect(await marked()).toEqual([]);
  });

  it("never asks a known word, and still offers it as a wrong answer", async () => {
    const { call, profileId, next, verdict } = await session();
    await mark(call, profileId, ["manta"]);
    const manta = (await idsOf(profileId)).get("manta")!;
    let offered = false;
    for (let seconds = 0; seconds < 540; seconds += 20) {
      const task = (await next(seconds))!;
      expect(wordIdOf(task)).not.toBe(manta);
      expect(wordsOf(task)).not.toContain("la manta");
      // A task about one word names it for the button; «Найди пары» names none.
      expect(wordIdOf(task) === undefined).toBe(task.kind === "pairs");
      if (task.kind === "choice") offered ||= task.options.includes(RIGHT.get("la manta")!);
      if (task.kind === "trueFalse") offered ||= task.translation === RIGHT.get("la manta");
      await verdict(answerTo(task, seconds));
    }
    expect(offered).toBe(true);
  });

  it("gives another task for one with no answer, and counts no mistake", async () => {
    const { call, profileId, id, next, answer } = await session();
    // Second 108 is past the tasks of choice: the task is about one word.
    const task = (await next(108))!;
    const wordId = wordIdOf(task)!;
    const word = bareIn(task);
    await mark(call, profileId, [word]);
    const after = (await next(108))!;
    expect(after.number).toBe(task.number + 1);
    expect(wordIdOf(after)).not.toBe(wordId);
    expect((await answer(answerTo(task, 108))).status).toBe(409);
    expect(await db().select().from(workoutAnswer).where(eq(workoutAnswer.workoutId, id))).toEqual(
      [],
    );
  });

  it("leaves a known word out of the levels, the repeats and the returns, and keeps its level", async () => {
    const { call, profileId, next, verdict, result, start } = await session();
    const task = (await next(108))!;
    const word = bareIn(task);
    await verdict(answerTo(task, 108, false));
    await setProgress(profileId, word, { level: "write" });
    await mark(call, profileId, [word]);

    expect((await start()).levels).toEqual({ recognise: 3, build: 0, write: 0 });
    // The time for tasks is over: the word with the mistake does not come again.
    expect(await next(540)).toBeUndefined();
    expect((await result()).returns).toEqual([]);

    await mark(call, profileId, [word], false);
    expect((await start()).levels).toEqual({ recognise: 3, build: 0, write: 1 });
    expect((await result()).returns).toHaveLength(1);
  });

  it("has nothing to train when every word is known and there are no rules", async () => {
    const { call, profileId, base, next, start } = await session();
    await mark(call, profileId, ["manta", "sábana", "edredón"]);
    expect(await start()).toMatchObject({ ready: true });
    expect((await start()).allKnown).toBeUndefined();

    await mark(call, profileId, ["almohada"]);
    expect(await start()).toMatchObject({
      ready: false,
      allKnown: true,
      levels: { recognise: 0, build: 0, write: 0 },
    });
    expect((await call(`${base}/workouts`, { minutes: 10 })).status).toBe(409);
    expect(await next(0)).toBeUndefined();
  });
});

describe("«Переведите вслух»", () => {
  beforeEach(() => {
    resetModels();
    models.sentences = () => [];
  });

  type Session = Awaited<ReturnType<typeof newSession>>;
  type Speak = Extract<WorkoutTask, { kind: "speak" }>;

  /** A Learner and a session of theirs that has its questions. */
  async function speakLearner(
    words: Parameters<typeof addWords>[1] = SPANISH,
    language: LanguageCode = "es",
  ) {
    const first = await session(words, language);
    const s = await newSession(first);
    await s.prepare();
    models.calls = [];
    return { call: first.call, profileId: first.profileId, base: first.base, s };
  }

  /** Goes past five tasks, whatever their exercise; the sixth is the first one to say. */
  async function sixth(s: Session, seconds = 0) {
    for (let i = 0; i < 5; i++) {
      const task = (await s.next(0))!;
      await s.verdict({ number: task.number, activeSeconds: 0, showAnswer: true });
    }
    return (await s.next(seconds))!;
  }

  async function speakOf(s: Session): Promise<Speak> {
    const task = await sixth(s);
    if (task.kind !== "speak") throw new Error(`Got ${task.kind}`);
    return task;
  }

  const check = ({ number }: { number: number }) => ({
    number,
    activeSeconds: 0,
    checkHeard: true,
  });

  /** Sends a recording in which the model hears `text`. */
  async function say(call: Call, s: Session, { number }: { number: number }, text: string) {
    models.hears = text;
    return (await call(`${s.at}/heard`, recording(number))).json<Heard>();
  }

  const nextWith = async (call: Call, s: Session, body: object) =>
    ((await (await call(`${s.at}/next`, { activeSeconds: 0, ...body })).json()) as NextTask).task!;

  const answersAt = async (workoutId: string, taskNo: number) =>
    db()
      .select()
      .from(workoutAnswer)
      .where(and(eq(workoutAnswer.workoutId, workoutId), eq(workoutAnswer.taskNo, taskNo)));

  const speechCalls = async (workoutId: string) =>
    (await callsOf(workoutId)).filter((c) => c.step === "recognizeSpeech");

  /** The lesson phrase of the word a task asks about, and its Russian, as a verdict gives them. */
  const lesson = ({ text }: Speak) => [{ word: headwordOf(text), translation: text }];

  /** Gives the examples their Russian, as «Учебник» keeps it. */
  async function translate(profileId: string, examples: { target: string; translation: string }[]) {
    const topicId = crypto.randomUUID();
    await db()
      .insert(textbookTopic)
      .values({ id: topicId, profileId, section: "grammar", title: "Дом", position: 0 });
    await db()
      .insert(textbookEntry)
      .values({
        id: crypto.randomUUID(),
        topicId,
        title: "Прилагательные",
        rule: "[]",
        examples: JSON.stringify(examples),
        position: 0,
      });
  }

  const counted = async (call: Call, s: Session) =>
    (await (await call(s.at)).json<WorkoutResult>()).tasks;

  it("shows the Russian of a word, and no text in the learned language", async () => {
    const { s } = await speakLearner();
    const task = await speakOf(s);
    const wordId = expect.any(String);
    expect(task).toEqual({ kind: "speak", number: 6, text: task.text, wordId, noHint: true });
    expect([...RIGHT.values()]).toContain(task.text);
  });

  it("asks a lesson example of 8 words or fewer by its Russian", async () => {
    const example = "La manta es muy roja.";
    const russian = "Одеяло очень красное.";
    const { call, profileId, s } = await speakLearner([{ ...SPANISH[0]!, example }]);
    await translate(profileId, [{ target: example, translation: russian }]);
    const task = await speakOf(s);
    const wordId = expect.any(String);
    expect(task).toEqual({ kind: "speak", number: 6, text: russian, wordId, noHint: true });
    await say(call, s, task, "La manta es muy roja");
    expect(await s.verdict(check(task))).toEqual({
      correct: true,
      rightAnswers: [{ word: example, translation: russian }],
      sameAsAnswer: true,
    });
    expect(judgeCalls()).toEqual([]);
  });

  it.each([
    ["is longer than 8 words", "La manta de mi abuela es muy roja y grande.", true],
    ["has no Russian", "La manta es muy roja.", false],
  ])("asks the word when its example %s", async (_, example, translated) => {
    const { profileId, s } = await speakLearner([{ ...SPANISH[0]!, example }]);
    if (translated) await translate(profileId, [{ target: example, translation: "Одеяло." }]);
    expect((await speakOf(s)).text).toBe("одеяло; плед");
  });

  it("asks no word marked «Знаю»", async () => {
    const { call, profileId, s } = await speakLearner();
    await mark(call, profileId, ["manta", "sábana", "edredón"]);
    expect((await speakOf(s)).text).toBe("подушка");
  });

  it("shows the heard text first, and accepts the lesson phrase with no model call", async () => {
    const { call, profileId, s } = await speakLearner();
    const task = await speakOf(s);
    const before = await progressOf(profileId);
    expect(await say(call, s, task, "nada")).toEqual({ text: "nada", again: true });
    expect(await answersAt(s.id, task.number)).toEqual([]);
    // «Сказать ещё раз» replaces the text. Capitals and punctuation do not count.
    const text = `¡${headwordOf(task.text).toUpperCase()}!`;
    expect(await say(call, s, task, ` ${text} `)).toEqual({ text, again: true });
    expect(models.heard).toEqual(["es", "es"]);
    expect(await s.verdict(check(task))).toEqual({
      correct: true,
      rightAnswers: lesson(task),
      sameAsAnswer: true,
    });
    expect(judgeCalls()).toEqual([]);
    expect(await answersAt(s.id, task.number)).toMatchObject([
      { exercise: "speak", correct: true, wordId: null, entryId: null },
    ]);
    expect(await progressOf(profileId)).toEqual(before);
  });

  it("accepts another word of «Словарь» with the same translation by code", async () => {
    const frazada = { word: "frazada", article: "la", translation: "плед" };
    const { call, profileId, s } = await speakLearner([SPANISH[0]!, frazada]);
    await mark(call, profileId, ["frazada"]);
    const task = await speakOf(s);
    await say(call, s, task, "La frazada.");
    expect(await s.verdict(check(task))).toEqual({
      correct: true,
      rightAnswers: [{ word: "la manta", translation: "одеяло; плед" }],
    });
    expect(judgeCalls()).toEqual([]);
  });

  it("lets the model judge other words, and says what was wrong", async () => {
    const { call, profileId, s } = await speakLearner();
    const task = await speakOf(s);
    const before = await progressOf(profileId);
    const tasks = await counted(call, s);
    models.mistake = "Это другое слово.";
    models.slip = { corrected: "No lo sé." };
    await say(call, s, task, "no sé");
    expect(await s.verdict(check(task))).toEqual({
      correct: false,
      rightAnswers: lesson(task),
      explanation: [{ text: "Это другое слово." }],
    });
    const [asked] = judgeCalls();
    expect(asked!.system).toContain("# Репетитор: перевод вслух");
    expect(asked!.system).toContain("## Местные варианты языка");
    for (const part of [task.text, headwordOf(task.text), '"no sé"'])
      expect(asked!.user).toContain(part);
    expect((await callsOf(s.id)).map((c) => c.step)).toContain("judgeTranslation");
    // Sent twice, it counts once.
    await s.verdict(check(task));
    expect(judgeCalls()).toHaveLength(1);
    expect(await counted(call, s)).toBe(tasks + 1);
    expect(await progressOf(profileId)).toEqual(before);
    // The mistake brings no word back at the end.
    expect((await s.next(0))!.number).toBe(task.number + 1);
  });

  it("takes the answer the model accepts, with no line about a mistake", async () => {
    const { call, s } = await speakLearner();
    const task = await speakOf(s);
    models.right = () => true;
    models.mistake = "Не тот артикль.";
    await say(call, s, task, "una manta");
    expect(await s.verdict(check(task))).toEqual({ correct: true, rightAnswers: lesson(task) });
  });

  it("shows a translation with a slip in its right form", async () => {
    const { call, s } = await speakLearner();
    const task = await speakOf(s);
    models.right = () => true;
    models.slip = { corrected: "Quiero una manta.", reason: "Нужен артикль «una»." };
    await say(call, s, task, "quiero manta");
    expect(await s.verdict(check(task))).toEqual({
      correct: true,
      rightAnswers: lesson(task),
      correction: [
        { text: "Quiero ", changed: false },
        { text: "una", changed: true },
        { text: " manta.", changed: false },
      ],
      note: "Нужен артикль «una».",
    });
    expect(judgeCalls()).toHaveLength(1);
  });

  it("has its own line for a wrong answer the model does not explain", async () => {
    const { call, s } = await speakLearner();
    const task = await speakOf(s);
    await say(call, s, task, "nada");
    expect(await s.verdict(check(task))).toMatchObject({
      correct: false,
      explanation: [{ text: TRAINER_WRONG_MEANING }],
    });
  });

  it("counts nothing when the model cannot judge, and says why", async () => {
    const { call, s } = await speakLearner();
    const task = await speakOf(s);
    const tasks = await counted(call, s);
    models.down = true;
    await say(call, s, task, "nada");
    expect(await s.verdict(check(task))).toEqual({
      correct: false,
      rightAnswers: [],
      reason: TRAINER_NO_JUDGEMENT,
    });
    expect(await answersAt(s.id, task.number)).toEqual([]);
    expect(await counted(call, s)).toBe(tasks);
  });

  it("shows the lesson phrase on «Показать ответ», with no model call", async () => {
    const { s } = await speakLearner();
    const task = await speakOf(s);
    expect(await s.verdict({ number: task.number, activeSeconds: 0, showAnswer: true })).toEqual({
      correct: false,
      rightAnswers: lesson(task),
    });
    expect(judgeCalls()).toEqual([]);
  });

  it("gives a word task when the session cannot pay for a judgement", async () => {
    const { s } = await speakLearner();
    await spend(s.id);
    expect((await sixth(s)).kind).not.toBe("speak");
  });

  it("gives a new task for a stored one of «Повторите вслух», and counts nothing", async () => {
    const { call, s } = await speakLearner();
    const task = await speakOf(s);
    const [row] = await db().select().from(workout).where(eq(workout.id, s.id));
    const stored = JSON.parse(row!.task!) as { task: object };
    stored.task = { kind: "speak", number: task.number, phrase: "la manta" };
    await db()
      .update(workout)
      .set({ task: JSON.stringify(stored) })
      .where(eq(workout.id, s.id));
    const shown = { number: task.number, activeSeconds: 0, showAnswer: true };
    expect((await call(`${s.at}/answer`, shown)).status).toBe(409);
    expect((await s.next(0))!.number).toBe(task.number + 1);
    expect(await answersAt(s.id, task.number)).toEqual([]);
  });

  it("counts nothing when the app hears nothing", async () => {
    const { call, s } = await speakLearner();
    const task = await speakOf(s);
    await say(call, s, task, "nada");
    expect(await say(call, s, task, " ... ")).toEqual({ text: "", again: true });
    // The text of the recording before is gone with it.
    expect((await call(`${s.at}/answer`, check(task))).status).toBe(409);
    expect(await answersAt(s.id, task.number)).toEqual([]);
  });

  it("records the cost and the minutes of each recognition", async () => {
    const { call, s } = await speakLearner();
    const task = await speakOf(s);
    await say(call, s, task, headwordOf(task.text));
    expect(await speechCalls(s.id)).toMatchObject([
      { model: "openai/whisper-large-v3-turbo", audioMinutes: 0.05, costMicroUsd: 10 },
    ]);
  });

  it("shows Serbian heard in Cyrillic in Latin script", async () => {
    const { call, s } = await speakLearner([{ word: "ćebe", translation: "одеяло" }], "sr");
    const task = await speakOf(s);
    expect(await say(call, s, task, "Ћебе.")).toEqual({ text: "Ćebe.", again: true });
    expect(await s.verdict(check(task))).toMatchObject({ correct: true });
  });

  it("gives the word with the same root and the article as the hint", async () => {
    const { call, profileId, s } = await speakLearner();
    await linkWords(profileId);
    const task = await speakOf(s);
    expect(task).not.toHaveProperty("noHint");
    // The hint keeps what the app heard.
    await say(call, s, task, headwordOf(task.text));
    const shown = await call(`${s.at}/hint`, { number: task.number });
    expect((await shown.json<Hint>()).lines).toEqual([
      { text: "От слова", target: "mantel" },
      { text: "Артикль:", target: headwordOf(task.text).split(" ")[0] },
    ]);
    expect(await s.verdict(check(task))).toMatchObject({ correct: true });
    expect(await answersAt(s.id, task.number)).toMatchObject([{ hintUsed: true }]);
  });

  it("says that it has no hint when no word has the same root", async () => {
    const { s } = await speakLearner();
    expect(await speakOf(s)).toMatchObject({ noHint: true });
  });

  it("gives word tasks for it after «Сейчас не могу говорить», and keeps typed replies", async () => {
    const { call, s } = await speakLearner();
    models.right = () => true;
    const task = await speakOf(s);
    const instead = await nextWith(call, s, { noVoice: true });
    expect(instead.number).toBe(task.number + 1);
    expect(["speak", "reply"]).not.toContain(instead.kind);
    expect(await answersAt(s.id, task.number)).toEqual([]);
    // Voice stays off without the mark in later requests.
    const kinds = new Map<number, string>();
    let current = instead;
    for (let i = 0; i < 12 && current.number < 12; i++) {
      await s.verdict({ number: current.number, activeSeconds: 0, showAnswer: true });
      current = (await s.next(0))!;
      kinds.set(current.number, current.kind);
    }
    expect(kinds.get(9)).toBe("reply");
    expect([...kinds.values()]).not.toContain("speak");
    expect(models.heard).toEqual([]);
  });

  it("gives none from the start when the browser cannot record", async () => {
    const { call, s } = await speakLearner();
    let task = await nextWith(call, s, { noVoice: true });
    for (let i = 0; i < 6 && task.number < 6; i++) {
      await s.verdict({ number: task.number, activeSeconds: 0, showAnswer: true });
      task = (await s.next(0))!;
    }
    expect(task.kind).not.toBe("speak");
  });

  /** The answer of `next`: the task, and why voice ended when the task says it. */
  const nextAnswer = async (call: Call, s: Session) => {
    const answer = (await (await call(`${s.at}/next`, { activeSeconds: 0 })).json()) as NextTask;
    await settled();
    return answer;
  };

  /** A translation that the Learner types, as after a failed recognition. */
  const typed = ({ number }: { number: number }, text: string) => ({
    number,
    activeSeconds: 0,
    text,
  });

  it("counts a failure as the first one again after a success", async () => {
    const { call, s } = await speakLearner();
    const task = await speakOf(s);
    // Nothing is typed before a recognition fails.
    const early = typed(task, headwordOf(task.text));
    expect((await call(`${s.at}/answer`, early)).status).toBe(409);
    const retry = { text: "", retry: TRAINER_NOT_HEARD };
    // The service refuses the call, and the app does not try it again by itself.
    models.speechStatus = 401;
    expect(await say(call, s, task, "")).toEqual(retry);
    // The same recording goes again.
    models.speechStatus = 200;
    expect(await say(call, s, task, "nada")).toEqual({ text: "nada", again: true });
    models.speechStatus = 401;
    expect(await say(call, s, task, "")).toEqual(retry);
    expect((await s.next(0))!).toEqual(task);
  });

  it("checks a typed translation after a failed recognition", async () => {
    const { call, s } = await speakLearner();
    const task = await speakOf(s);
    models.speechStatus = 401;
    await say(call, s, task, "");
    models.right = () => true;
    expect(await s.verdict(typed(task, "no sé"))).toEqual({
      correct: true,
      rightAnswers: lesson(task),
    });
    expect(judgeCalls()).toHaveLength(1);
    expect(judgeCalls()[0]!.user).toContain('"no sé"');
  });

  it("turns voice off after two failures in a row, and says why with the next task", async () => {
    const { call, s } = await speakLearner();
    const task = await speakOf(s);
    models.speechStatus = 401;
    await say(call, s, task, "");
    expect(await say(call, s, task, "")).toEqual({ text: "", voiceOff: TRAINER_NOT_HEARD_AGAIN });
    // A refused call costs nothing.
    expect(await speechCalls(s.id)).toMatchObject([{ costMicroUsd: 0 }, { costMicroUsd: 0 }]);
    expect((await call(`${s.at}/heard`, recording(task.number))).status).toBe(409);
    // The task stays, to be typed.
    expect((await s.next(0))!).toEqual({ ...task, noRecording: true });
    expect(await s.verdict(typed(task, headwordOf(task.text)))).toMatchObject({ correct: true });
    const after = await nextAnswer(call, s);
    expect(after.voiceOff).toBe(TRAINER_VOICE_FAILED);
    expect(after.task!.number).toBe(task.number + 1);
    await s.verdict({ number: after.task!.number, activeSeconds: 0, showAnswer: true });
    expect((await nextAnswer(call, s)).voiceOff).toBeUndefined();
  });

  it("refuses no offered recording for money", async () => {
    const { call, s } = await speakLearner();
    const task = await speakOf(s);
    await spend(s.id);
    expect(await say(call, s, task, "nada")).toEqual({ text: "nada", again: false });
    expect(models.heard).toEqual(["es"]);
  });

  it("holds voice money only while the Profile has a word to say", async () => {
    const { call, profileId, id } = await session();
    const left = () => sessionMoneyLeft(env, id, "writeRuleTasks");
    // $0.035, without $0.003 for a judgement and $0.0042 for 5 voice tasks.
    expect(await left()).toBe(27_800);
    await mark(call, profileId, ["manta", "sábana", "edredón", "almohada"]);
    expect(await left()).toBe(32_000);
  });

  /** Words beside those of `SPANISH`, so that each reply is about another one. */
  const MORE = ["cama", "mesa", "silla", "puerta", "ventana", "lámpara", "alfombra", "cortina"].map(
    (word) => ({ word, article: "la", translation: `вещь ${word}` }),
  );

  it.each([
    [10, 5],
    [30, 15],
    [60, 30],
  ] as const)(
    "recognises and checks every recording of %i minutes after preparation spent all it may: %i",
    async (minutes, voiceTasks) => {
      const first = await session([...SPANISH, ...MORE]);
      const s = await newSession(first, minutes);
      await s.prepare();
      // Preparation takes the rest of what it may: all but the judgement room and the voice money.
      const spent = (await callsOf(s.id)).reduce((sum, c) => sum + c.costMicroUsd, 0);
      await db()
        .insert(workoutModelCall)
        .values({
          id: crypto.randomUUID(),
          workoutId: s.id,
          role: "tutor",
          step: "writeRuleTasks",
          model: "deepseek-ai/DeepSeek-V4.1-Flash",
          costMicroUsd: 35_000 - 3_000 - (voiceTasks * 600 + 1_200) - spent,
        });
      expect(await sessionMoneyLeft(env, s.id, "writeRuleTasks")).toBe(0);
      models.calls = [];
      // The longest recording.
      models.seconds = 30;

      const said: string[] = [];
      let ended: string | undefined;
      /** Takes the next task; says it when it offers a recording, else asks for the answer. */
      const take = async () => {
        const answer = await nextAnswer(first.call, s);
        const task = answer.task!;
        const talk = task.kind === "reply" || task.kind === "speak" ? task : undefined;
        if (talk && !talk.noRecording) {
          expect(await say(first.call, s, talk, "Está aquí.")).toMatchObject({
            text: "Está aquí.",
          });
          const body = { number: talk.number, activeSeconds: 0, checkHeard: true };
          const res = await first.call(`${s.at}/answer`, body);
          expect((await res.json<AnswerVerdict>()).reason).toBeUndefined();
          said.push(talk.kind);
        } else await s.verdict({ number: task.number, activeSeconds: 0, showAnswer: true });
        return { task, voiceOff: answer.voiceOff };
      };
      // A reply or a translation comes every third task, a translation at least every sixth.
      const most = 6 * (voiceTasks + 1);
      for (let i = 0; i < most && ended === undefined; i++) ended = (await take()).voiceOff;
      expect(ended).toBe(TRAINER_VOICE_SPENT);
      expect(said).toHaveLength(voiceTasks);
      expect(new Set(said)).toEqual(new Set(["reply", "speak"]));
      expect(judgeCalls()).toHaveLength(voiceTasks);

      // The message comes once. A reply is now to be typed, and no translation comes.
      for (let i = 0; i < 6; i++) {
        const { task, voiceOff } = await take();
        expect(voiceOff).toBeUndefined();
        expect(task.kind).not.toBe("speak");
        if (task.kind === "reply") expect(task.noRecording).toBe(true);
      }
      expect(said).toHaveLength(voiceTasks);
    },
    60_000,
  );

  it("refuses a long recording, another task and another Learner", async () => {
    const { call, s } = await speakLearner();
    const task = await speakOf(s);
    const long = await call(`${s.at}/heard`, recording(task.number, 1_000_001));
    expect([long.status, await long.json()]).toEqual([400, { message: TRAINER_LONG_RECORDING }]);
    expect((await call(`${s.at}/heard`, recording(task.number - 1))).status).toBe(409);
    const stranger = await signUp();
    expect((await stranger(`${s.at}/heard`, recording(task.number))).status).toBe(404);
    expect(models.heard).toEqual([]);
  });

  it("gives none in the rule part", async () => {
    const learner = await ruleLearner();
    const s = await newSession(learner);
    await s.prepare();
    expect(RULE_KINDS).toContain((await sixth(s, 5 * 60)).kind);
  });

  it("gives none in the closing repeat round", async () => {
    const { s } = await speakLearner();
    expect((await sixth(s, 540)).kind).not.toBe("speak");
  });

  it("gives none to a Learner without words", async () => {
    const learner = await ruleLearner({ words: false });
    const s = await newSession(learner);
    await s.prepare();
    expect(RULE_KINDS).toContain((await sixth(s)).kind);
  });
});

// --- Many different words ------------------------------------------------------------------------

/** A wrong answer to each task with one of these numbers. */
interface Mistakes {
  wrong?: readonly number[];
}

/** A task of a whole session: what it was about, and what the screen said after its answer. */
interface Given {
  kind: string;
  /** The words of a word task, or the rule of a rule task. */
  about: string[];
  /** What a rule task is about: its cue, its words or its sentence. */
  text?: string;
  correct: boolean;
  again?: boolean;
}

/** Words with no examples: «слово 7» is «palabra7». */
const manyWords = (count: number) =>
  Array.from({ length: count }, (_, i) => ({ word: `palabra${i}`, translation: `слово ${i}` }));

/** Ten tasks to fill in for the first rule, each with another sentence. */
const manyForms = (title: string) =>
  Array.from({ length: 16 }, (_, i) => ({
    ...form(`${title} · ${i}`, "tengo"),
    translation: `предложение ${i} про ${title === RULES[0]!.title ? "первое" : "второе"}`,
  }));

/**
 * Plays a whole session, one task every 30 seconds, until it has no more. Each answer is right,
 * except to the tasks of `wrong`.
 */
async function play(
  learner: { call: Call; base: string },
  words: ReturnType<typeof manyWords>,
  minutes: WorkoutMinutes,
  { wrong = [] }: Mistakes = {},
) {
  const s = await newSession(learner, minutes);
  await s.prepare();
  const translations = new Map(words.map((w) => [w.word, w.translation]));
  const headwords = new Map(words.map((w) => [w.translation, w.word]));
  const given: Given[] = [];
  for (let seconds = 0; given.length < 300; seconds += 30) {
    const task = await s.next(seconds);
    if (!task) break;
    const right = !wrong.includes(task.number);
    const base = { number: task.number, activeSeconds: seconds };
    let answer: AnswerRequest;
    let about: string[] = [];
    let text: string | undefined;
    if (task.kind === "pairs") {
      about = task.words;
      const pairs = task.words.map((w) => translations.get(w)!);
      answer = { ...base, pairs: right ? pairs : [...pairs.slice(1), pairs[0]!] };
    } else if (task.kind === "choice" || task.kind === "trueFalse") {
      about = [task.word];
      const translation = translations.get(task.word)!;
      answer =
        task.kind === "trueFalse"
          ? { ...base, isTrue: (task.translation === translation) === right }
          : {
              ...base,
              choice: right ? translation : task.options.find((o) => o !== translation)!,
            };
    } else if (task.kind === "letters" || task.kind === "write") {
      about = [headwords.get(task.translation)!];
      answer = { ...base, text: right ? about[0]! : "x" };
    } else if (task.kind === "speak") {
      about = [headwords.get(task.text)!];
      models.hears = right ? about[0]! : "nada";
      answer = { ...base, checkHeard: true };
    } else if (task.kind === "reply") {
      // The fake Tutor asks «¿Dónde está palabra7?».
      about = [/está (\S+)\?/.exec(task.question)![1]!];
      models.right = () => right;
      answer = { ...base, text: "Está en la cama." };
    } else if (task.kind === "form") {
      text = task.cue;
      answer = { ...base, text: right ? "tengo" : "x" };
    } else throw new Error(`No ${task.kind} task here`);
    const verdict = await s.verdict(answer);
    models.right = () => false;
    expect(verdict.correct).toBe(right);
    given.push({
      kind: task.kind,
      about: verdict.rule ? [verdict.rule.entryId] : about,
      ...(text && { text }),
      correct: verdict.correct,
      ...(verdict.again !== undefined && { again: verdict.again }),
    });
  }
  return given;
}

const wordsIn = (given: Given[]) => given.filter((t) => !t.text).flatMap((t) => t.about);
const rulesIn = (given: Given[]) => given.filter((t) => t.text);

describe("the different words of a session", () => {
  beforeEach(() => {
    resetModels();
    models.write = (title) => ({ form: manyForms(title) });
  });

  /** A Learner with this many words, and with rules when the test gives some. */
  async function learner(count: number, rules: typeof RULES = []) {
    const words = manyWords(count);
    const made = await ruleLearner({ words: false, rules });
    await addWords(made.profileId, words);
    return { ...made, words };
  }

  it.each([
    [10, 15, 2],
    [30, 45, 6],
    [60, 90, 12],
  ] as const)(
    "asks about many different words in %i minutes, each once, a mistaken one twice",
    async (minutes, target, limit) => {
      const made = await learner(400, RULES);
      // Every ninth task has a wrong answer, and so has its return.
      const wrong = Array.from({ length: 30 }, (_, i) => 9 * i + 2);
      const given = await play(made, made.words, minutes, { wrong });

      const words = wordsIn(given);
      expect(new Set(words).size).toBeGreaterThanOrEqual(target);
      // A mistake in «Переведите вслух» brings no word back.
      const mistaken = new Set(wordsIn(given.filter((t) => !t.correct && t.kind !== "speak")));
      for (const word of new Set(words)) {
        const times = words.filter((w) => w === word).length;
        expect(times).toBe(mistaken.has(word) ? 2 : 1);
      }

      const rules = rulesIn(given);
      expect(new Set(rules.map((t) => t.text)).size).toBe(rules.length);
      for (const id of made.ids)
        expect(rules.filter((t) => t.about[0] === id).length).toBeLessThanOrEqual(limit);
      // The rules take turns.
      const [one, two] = rules;
      expect(one!.about).not.toEqual(two!.about);
    },
    120_000,
  );

  it("asks about as many words when the due ones at the front are at «пишет сам»", async () => {
    const made = await learner(400, RULES);
    for (const { word } of made.words.slice(0, 40))
      await setProgress(made.profileId, word, { level: "write", dueAt: inDays(-1) });
    const given = await play(made, made.words, 30);
    expect(new Set(wordsIn(given)).size).toBeGreaterThanOrEqual(45);
    expect(given.map((t) => t.kind)).toContain("pairs");
  }, 120_000);

  it("gives all 10 words before it gives one again", async () => {
    const made = await learner(10);
    const given = await play(made, made.words, 10);
    const words = wordsIn(given);
    expect(words.length).toBeGreaterThan(10);
    expect(new Set(words.slice(0, 10)).size).toBe(10);
  }, 120_000);

  it("gives a mistaken word once more at the end, the latest mistake last, then no more", async () => {
    const made = await learner(400);
    // 10 minutes with no rules have 18 tasks of 30 seconds: the last two are mistakes.
    const given = await play(made, made.words, 10, { wrong: [17, 18] });
    expect(given).toHaveLength(20);
    expect(given[18]!.about).toEqual(expect.arrayContaining([given[16]!.about[0]!]));
    expect(given[19]!.about).toEqual(expect.arrayContaining([given[17]!.about[0]!]));
    expect(given[19]!.kind).not.toBe(given[17]!.kind);
    expect(given[16]!.again).toBe(true);
  }, 120_000);

  it("returns a word with a second mistake only tomorrow", async () => {
    const made = await learner(400);
    // The first task, and its return as the first task after the time is over.
    const given = await play(made, made.words, 10, { wrong: [1, 19] });
    expect(given).toHaveLength(19);
    expect(given[0]!.again).toBe(true);
    expect(given[18]!.again).toBe(false);
  }, 120_000);

  it("uses the one return of a word that comes again before the end", async () => {
    // A word of letters alone, so that «Слово из букв» and «Напиши слово» can take turns.
    const words = [{ word: "manta", translation: "одеяло" }];
    const made = await ruleLearner({ words: false, rules: [] });
    await addWords(made.profileId, words);
    const given = await play(made, words, 10, { wrong: [1] });
    // The one word fills the time; the end gives it no more.
    expect(given).toHaveLength(18);
    expect(given[1]!.about).toEqual(given[0]!.about);
    expect(given[1]!.kind).not.toBe(given[0]!.kind);
  }, 120_000);

  it("gives words learned before as one word in three at least", async () => {
    const made = await learner(400);
    const learned = new Set(wordsIn(await play(made, made.words, 10)));
    // Tomorrow's words are not due yet, and new words are many.
    const given = await play(made, made.words, 10);
    // Counted after each whole task: the screen shows the words of «Найди пары» in a random order.
    for (let tasks = 1; tasks <= given.length; tasks++) {
      const words = wordsIn(given.slice(0, tasks));
      expect(words.filter((w) => learned.has(w)).length).toBeGreaterThanOrEqual(
        Math.floor(words.length / 3),
      );
    }
  }, 120_000);

  it("gives a rule with no more sentences its turn to the words", async () => {
    models.write = (title) => ({ form: manyForms(title).slice(0, 2) });
    const made = await learner(400, RULES.slice(0, 1));
    const given = await play(made, made.words, 60);
    expect(rulesIn(given)).toHaveLength(2);
    expect(new Set(wordsIn(given)).size).toBeGreaterThanOrEqual(90);
  }, 120_000);

  it("shows «завтра» alone for a rule that has no other sentence", async () => {
    models.write = (title) => ({ form: manyForms(title).slice(0, 1) });
    const made = await learner(4, RULES.slice(0, 1));
    const s = await newSession(made);
    await s.prepare();
    // The rule step of 10 minutes starts after the word steps.
    const task = (await s.next(400))!;
    if (task.kind !== "form") throw new Error(`Got ${task.kind}`);
    const verdict = await s.verdict({ number: task.number, activeSeconds: 400, text: "x" });
    expect(verdict).toMatchObject({ correct: false, again: false });
    expect((await s.next(401))!.kind).not.toBe("form");
  });
});

// --- «Домашка» ------------------------------------------------------------------------------------

/** The right answers of the 12 gaps. */
const GAP_ANSWERS = ["está", "año", ...Array.from({ length: 10 }, () => "estoy")];

/** What the fake lesson model writes. The second gap checks the first rule, the others a word. */
const HOMEWORK = {
  reading: {
    title: "Письмо от Lucía",
    text: `${Array.from({ length: 150 }, () => "casa").join(" ")}.`,
    choices: ["¿Uno?", "¿Dos?", "¿Tres?", "¿Cuatro?"].map((question) => ({
      question,
      options: ["a", "b", "c"],
      answer: 1,
    })),
    open: [
      { question: "¿Qué hay en la cocina?", sample: "Hay mucha luz." },
      { question: "¿Cómo es la casa?", sample: "Es grande." },
    ],
  },
  gaps: {
    title: "Ответ Marta",
    text: GAP_ANSWERS.map((_, i) => `Yo {${i + 1}} aquí.`).join(" "),
    gaps: GAP_ANSWERS.map((answer, i) => ({
      hint: "estar",
      answers: [answer],
      word: i === 1 ? null : 1,
      rule: i === 1 ? 1 : null,
      reason: "Так говорит правило.",
    })),
  },
  writing: { topic: "Ваша комната", points: ["Что в ней есть.", "Где это.", "Что изменить."] },
};

describe("a gap of «Заполнить»", () => {
  it.each([
    ["Esta", "está", "es", true],
    ["ano", "año", "es", false],
    ["uber", "über", "de", false],
    ["Ecole", "école", "fr", true],
    ["sesir", "šešir", "sr", false],
    ["Шешир", "šešir", "sr", true],
  ] as const)("takes «%s» for «%s»: %s, %s", (own, right, language, same) => {
    expect(sameGapAnswer(own, right, language)).toBe(same);
  });
});

describe("«Домашка»", () => {
  beforeEach(resetModels);

  /** A Learner with one lesson of one word and one rule, and the requests about its homework. */
  async function lesson() {
    const learner = await ruleLearner({ rules: [RULES[0]!] });
    const { call, base, profileId, ids } = learner;
    const materialId = await addLesson(profileId, -1, { words: ["manta"], rules: ids });
    const at = `${base}/homework/${materialId}`;
    const open = async (retry = false) => (await call(at, { retry })).json<Homework>();
    const save = (answers: HomeworkAnswers) => call(`${at}/answers`, answers, "PUT");
    const check = (part: HomeworkPartName) => call(`${at}/check`, { part });
    const checked = async (part: HomeworkPartName) => (await check(part)).json<Homework>();
    const list = async () => (await call(`${base}/homework`)).json<HomeworkList>();
    const row = async () =>
      (await db().select().from(homework).where(eq(homework.materialId, materialId)))[0];
    return { ...learner, materialId, at, open, save, check, checked, list, row };
  }

  it("makes the homework at its first opening, once, with no right answer in it", async () => {
    const made = await lesson();
    await db()
      .update(textbookEntry)
      .set({ examples: JSON.stringify([{ target: "Tengo un secreto.", translation: "секрет" }]) })
      .where(eq(textbookEntry.id, made.ids[0]!));
    expect((await made.list()).items).toMatchObject([
      { materialId: made.materialId, state: "new" },
    ]);
    expect(models.calls).toEqual([]);

    const opened = await made.open();
    expect(opened).toMatchObject({ status: "ready", done: false });
    expect(opened.read!.choices).toHaveLength(4);
    expect(opened.gaps!.pieces).toHaveLength(13);
    expect(JSON.stringify(opened)).not.toMatch(/"answer"|"sample"|"reason"|"right"|año|estoy/);
    expect(models.calls.map((c) => c.role)).toEqual(["writer"]);
    const [request] = models.calls;
    expect(request!.user).toContain("Глагол tener");
    expect(request!.user).toContain("la manta — одеяло; плед");
    // No example of «Конспект» leaves the app.
    expect(request!.user).not.toContain("secreto");
    expect(request!.system).toContain("## Местные варианты языка");

    expect((await made.open()).status).toBe("ready");
    expect(models.calls).toHaveLength(1);
    expect((await made.list()).items[0]!.state).toBe("started");
  });

  it("asks once for a fix of the part that fails the checks", async () => {
    const made = await lesson();
    models.homework = (request) =>
      request.startsWith("Исправьте")
        ? { reading: HOMEWORK.reading, gaps: null, writing: null }
        : { ...HOMEWORK, reading: { ...HOMEWORK.reading, text: "Corto." } };
    expect((await made.open()).status).toBe("ready");
    expect(models.calls).toHaveLength(2);
    expect(models.calls[1]!.user).toContain("Исправьте только эти части домашки: reading.");
  });

  it("shows no homework that still fails after its fix", async () => {
    const made = await lesson();
    models.homework = () => ({ ...HOMEWORK, writing: { topic: "", points: [] } });
    expect(await made.open()).toMatchObject({
      status: "failed",
      reason: HOMEWORK_BROKEN,
      retry: true,
    });
  });

  it("pays for three tries at most, and starts one only for «Повторить»", async () => {
    const made = await lesson();
    models.down = true;
    expect(await made.open()).toMatchObject({
      status: "failed",
      reason: HOMEWORK_NO_ANSWER,
      retry: true,
    });
    await made.open();
    expect(models.calls).toHaveLength(1);
    await made.open(true);
    expect(await made.open(true)).toMatchObject({
      status: "failed",
      reason: `${HOMEWORK_NO_ANSWER} ${HOMEWORK_NO_MORE_TRIES}`,
      retry: false,
    });
    await made.open(true);
    expect(models.calls).toHaveLength(3);
  });

  it("does not count a try that the provider did not bill", async () => {
    const made = await lesson();
    env.OPENAI_API_KEY = "";
    try {
      expect(await made.open()).toMatchObject({ status: "failed", retry: true });
    } finally {
      env.OPENAI_API_KEY = "test";
    }
    expect((await made.row())!.makeTries).toBe(0);
  });

  it("waits for a try that runs, and takes over one that did not end", async () => {
    const made = await lesson();
    await db()
      .insert(homework)
      .values({ materialId: made.materialId, makeTries: 1, makingSince: new Date() });
    expect((await made.open(true)).status).toBe("making");
    expect(models.calls).toEqual([]);
    await db()
      .update(homework)
      .set({ makingSince: new Date(Date.now() - 4 * 60 * 1000) })
      .where(eq(homework.materialId, made.materialId));
    expect(await made.open()).toMatchObject({ status: "failed", reason: HOMEWORK_STALLED });
    expect((await made.open(true)).status).toBe("ready");
  });

  it("checks the three parts, keeps the wrong gap answers and brings failed gaps back", async () => {
    const made = await lesson();
    await made.open();

    await made.save({ choices: [1, 1, 1, 0], questions: ["Hay mucho luz", ""] });
    models.checked = () => ({ answers: [{ right: true, corrected: "Hay mucha luz" }] });
    const { read } = await made.checked("read");
    expect(models.calls.at(-1)!.system).toContain("## Местные варианты языка");
    expect(read!.choices.map((c) => [c.chosen, c.answer])).toEqual([
      [1, 1],
      [1, 1],
      [1, 1],
      [0, 1],
    ]);
    expect(read!.questions).toMatchObject([
      { right: true, text: "Hay mucha luz", corrected: true },
      { right: false, sample: "Es grande." },
    ]);

    await made.save({ gaps: ["Esta", "ano", "no", ...GAP_ANSWERS.slice(3)] });
    models.calls = [];
    models.checked = () => ({
      gaps: [
        { fits: false, form: null },
        { fits: false, form: null },
      ],
    });
    const second = await made.checked("gaps");
    // Code takes the answer with no accent, so the model judges the other two only.
    expect(models.calls[0]!.user).not.toContain("Пропуск 1.");
    expect(second.gaps!.gaps.slice(0, 3)).toMatchObject([
      { right: true, text: "está" },
      { right: false, text: "año", wrong: "ano", reason: "Так говорит правило." },
      { right: false, text: "estoy", wrong: "no" },
    ]);
    expect(second.gaps!.gaps[0]).not.toHaveProperty("wrong");
    expect(second.returns).toEqual(["la manta", "Глагол tener"]);
    expect((await progressOf(made.profileId)).get("manta")).toMatchObject({
      mistakes: 1,
      dueAt: inDays(1),
    });
    expect(
      await db().select().from(ruleProgress).where(eq(ruleProgress.entryId, made.ids[0]!)),
    ).toMatchObject([{ intervalStep: 0, dueAt: inDays(1) }]);

    await made.save({ text: "Yo tener una manta." });
    const self = "Tengo значит «у меня есть». Вы говорите о себе.";
    models.checked = () => ({
      otherLanguage: false,
      corrected: "Yo tengo una manta.",
      fixes: [{ was: "tener", now: "tengo", reason: self, meaning: "у меня есть" }],
    });
    const timeout = vi.spyOn(AbortSignal, "timeout");
    const third = await made.checked("write");
    // The letter comes back with an explanation of each fix, so its check gets more room and time.
    expect(models.calls.at(-1)!.maxTokens).toBe(6000);
    expect(timeout).toHaveBeenCalledWith(60_000);
    timeout.mockRestore();
    expect(third.done).toBe(true);
    expect(third.write).toMatchObject({ checked: true, editable: true });
    expect(third.write).not.toHaveProperty("tips");
    expect(third.write!.result).toEqual([
      { text: "Yo ", changed: false },
      { text: "tengo", changed: true, number: 1, was: "tener", now: "tengo", reason: self },
      { text: " una manta.", changed: false },
    ]);
    const stored = (await made.row())!;
    // An own answer of «Прочитать» is not kept in its wrong wording.
    expect(stored.answers + stored.results).not.toMatch(/mucho/);
    expect((await made.list()).items[0]).toMatchObject({ state: "done" });

    // A checked part takes no new answer and no new check.
    expect((await made.save({ gaps: ["x"] })).status).toBe(409);
    const again = await made.check("read");
    expect(again.status).toBe(409);
    expect(await again.json()).toEqual({ message: HOMEWORK_PART_CHECKED });

    // «Изменить текст».
    await made.save({ text: "Yo tengo dos mantas." });
    models.checked = () => ({ otherLanguage: false, corrected: "Yo tengo dos mantas.", fixes: [] });
    expect((await made.checked("write")).write!.result).toEqual([
      { text: "Yo tengo dos mantas.", changed: false },
    ]);

    await made.save({ text: "У меня два одеяла." });
    models.checked = () => ({ otherLanguage: true, corrected: "", fixes: [] });
    expect((await made.checked("write")).write).toMatchObject({
      result: [{ text: "У меня два одеяла.", changed: false }],
      reason: HOMEWORK_OTHER_LANGUAGE,
    });
  });

  it("reads a homework that was checked before the wrong wording was kept", async () => {
    const made = await lesson();
    await made.open();
    const parts = [
      { text: "Yo ", changed: false },
      { text: "tengo", changed: true },
    ];
    const tips = ["Следите за формой глагола.", "Добавьте ещё одно предложение."];
    const gaps = GAP_ANSWERS.map((form) => ({ right: false, form }));
    await db()
      .update(homework)
      .set({
        results: JSON.stringify({ gaps: { gaps, returns: [] }, write: { parts, tips } }),
      })
      .where(eq(homework.materialId, made.materialId));
    const opened = await made.open();
    expect(opened.gaps!.gaps[0]).toEqual({
      hint: "estar",
      text: "está",
      right: false,
      reason: "Так говорит правило.",
    });
    expect(opened.write).toMatchObject({ result: parts, tips });
  });

  it("finishes with no model when the money for checks is used up", async () => {
    const made = await lesson();
    await made.open();
    await db()
      .update(homework)
      .set({ checkCostMicroUsd: 20_000 })
      .where(eq(homework.materialId, made.materialId));
    await made.save({ questions: ["Hay luz", ""] });
    expect((await made.checked("read")).read!.questions[0]).toEqual({
      question: "¿Qué hay en la cocina?",
      text: "Hay luz",
      sample: "Hay mucha luz.",
    });
    await made.save({ gaps: ["esta", "ano"] });
    const gaps = (await made.checked("gaps")).gaps!.gaps;
    expect(gaps.slice(0, 2)).toMatchObject([{ right: true }, { right: false, wrong: "ano" }]);
    // A gap that was left empty has no answer to show.
    expect(gaps[2]).not.toHaveProperty("wrong");
    await made.save({ text: "Yo tener una manta." });
    const last = await made.checked("write");
    expect(last.done).toBe(true);
    expect(last.write).toMatchObject({
      result: [{ text: "Yo tener una manta.", changed: false }],
      reason: HOMEWORK_CHECKS_SPENT,
      editable: false,
    });
    expect(models.calls.map((c) => c.role)).toEqual(["writer"]);
  });

  it("keeps the answers when the model gives no check", async () => {
    const made = await lesson();
    await made.open();
    await made.save({ questions: ["Hay luz", ""] });
    models.down = true;
    const res = await made.check("read");
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ message: HOMEWORK_NOT_CHECKED });
    const { read } = await made.open();
    expect(read).toMatchObject({ checked: false });
    expect(read!.questions[0]!.text).toBe("Hay luz");
  });

  it("goes with its lesson", async () => {
    const made = await lesson();
    await made.open();
    const res = await made.call(`/materials/${made.materialId}`, undefined, "DELETE");
    expect(res.status).toBe(204);
    expect(await made.row()).toBeUndefined();
    expect((await made.list()).items).toEqual([]);
  });

  it("is not there for a language with no sessions", async () => {
    const call = await signUp();
    const profileId = await addProfile(call, "pt");
    await addWords(profileId, SPANISH);
    const materialId = await addLesson(profileId, -1, { words: ["manta"] });
    const base = `/profiles/${profileId}/trainer`;
    expect(await (await call(`${base}/homework`)).json()).toEqual({ items: [] });
    expect((await call(`${base}/homework/${materialId}`, { retry: false })).status).toBe(404);
  });
});

// --- The practice of a class ----------------------------------------------------------------------

/** A signed-in person with the id of their account. */
async function person() {
  const call = await signUp();
  const session = await (await call("/api/auth/get-session")).json<{ user: { id: string } }>();
  return { call, userId: session.user.id };
}

/** A class of Spanish with one lesson of these words and one rule in the notebook of its Tutor. */
async function spanishClass(words = ["manta"]) {
  const tutor = await person();
  const classroomId = crypto.randomUUID();
  await db()
    .insert(classroom)
    .values({ id: classroomId, tutorId: tutor.userId, name: "Вторник", language: "es" });
  const source = (await openClassProfile(env, tutor.userId, classroomId))!.id;
  await addWords(source, SPANISH);
  const { ids } = await addRules(source, [RULES[0]!]);
  const lesson = await addLesson(source, -1, { words, rules: ids });
  return { classroomId, source, lesson, ruleId: ids[0]!, wordIds: await idsOf(source) };
}

/** A member of the class with a copy of its lesson. `own`: they had an own notebook before. */
async function member(
  { classroomId, lesson }: { classroomId: string; lesson: string },
  { own = false } = {},
) {
  const { call, userId } = await person();
  const ownId = own ? await addProfile(call, "es") : undefined;
  const memberId = crypto.randomUUID();
  await db().insert(classMember).values({ id: memberId, classroomId, userId, name: "Марта" });
  const profileId = (await openClassProfile(env, userId, classroomId))!.id;
  const copy = await addLesson(profileId, -1, {});
  await db().update(material).set({ originId: lesson }).where(eq(material.id, copy));
  await copyLessonContent(env, copy, () => []);

  const base = `/profiles/${profileId}/trainer`;
  const at = `${base}/homework/${copy}`;
  const open = async () => (await call(at, { retry: false })).json<Homework>();
  const save = (answers: HomeworkAnswers) => call(`${at}/answers`, answers, "PUT");
  const check = async (part: HomeworkPartName) =>
    (await call(`${at}/check`, { part })).json<Homework>();
  const start = async () => (await call(base)).json<TrainerStart>();
  const row = async () =>
    (await db().select().from(homework).where(eq(homework.materialId, copy)))[0]!;
  /** What the Tutor does at a removal. */
  const remove = async () => {
    await db()
      .update(classMember)
      .set({ removedAt: new Date() })
      .where(eq(classMember.id, memberId));
    await releaseClassProfile(env, userId, classroomId);
    await forgetMemberMistakes(env, memberId, profileId);
  };
  return {
    call,
    memberId,
    profileId,
    ownId,
    copy,
    base,
    at,
    open,
    save,
    check,
    start,
    row,
    remove,
  };
}

const mistakesOf = (memberId: string) =>
  db().select().from(mistake).where(eq(mistake.memberId, memberId));

/** A letter with one mistake, and its check. */
const LETTER = "Hola. Yo tener una manta muy suave y la quiero mucho.";
const checkedLetter = () => ({
  otherLanguage: false,
  corrected: LETTER.replace("tener", "tengo"),
  fixes: [
    { was: "tener", now: "tengo", reason: "Вы говорите о себе.", meaning: null, rule: 1 },
    // A quote of the whole letter is never kept.
    { was: LETTER, now: LETTER, reason: "Всё письмо.", meaning: null, rule: null },
  ],
});

describe("the practice of a class", () => {
  beforeEach(resetModels);

  it("makes one homework for the class, with separate answers", async () => {
    const room = await spanishClass();
    const first = await member(room);
    const second = await member(room);

    const opened = await first.open();
    expect(opened).toMatchObject({ status: "ready" });
    await first.save({ questions: ["Hay luz", ""] });
    const other = await second.open();
    expect(models.calls.map((c) => c.role)).toEqual(["writer"]);
    expect(other.read!.text).toBe(opened.read!.text);
    expect(other.gaps!.pieces).toEqual(opened.gaps!.pieces);
    expect(other.read!.questions[0]).not.toHaveProperty("text");
    expect((await first.open()).read!.questions[0]!.text).toBe("Hay luz");
  });

  it("makes a homework again one time, for those who have not started it", async () => {
    const room = await spanishClass();
    const started = await member(room);
    const waiting = await member(room);
    await started.open();
    await waiting.open();
    await started.save({ questions: ["Hay luz", ""] });
    models.homework = () => ({
      ...HOMEWORK,
      writing: { ...HOMEWORK.writing, topic: "Ваша кухня" },
    });
    models.calls = [];

    expect(await remakeClassHomework(env, room.lesson)).toBeUndefined();
    expect((await started.open()).write!.topic).toBe("Ваша комната");
    expect((await waiting.open()).write!.topic).toBe("Ваша кухня");
    expect(models.calls.map((c) => c.role)).toEqual(["writer"]);
  });

  it("keeps the mistakes of the gaps and of the letter, and never the letter", async () => {
    const room = await spanishClass();
    const learner = await member(room);
    await learner.open();
    await learner.save({ gaps: ["estas", "ano"] });
    models.checked = () => ({
      gaps: [
        { fits: false, form: null },
        { fits: false, form: null },
      ],
    });
    await learner.check("gaps");
    await learner.save({ text: LETTER });
    models.checked = checkedLetter;
    await learner.check("write");
    expect(models.calls.at(-1)!.user).toContain("Правила урока:\n1. Глагол tener");

    const word = { id: room.wordIds.get("manta"), text: "la manta" };
    const rule = { id: room.ruleId, name: "Глагол tener" };
    const kept = await classMistakes(env, room.classroomId);
    expect(kept).toHaveLength(3);
    expect(kept).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ word, wrong: "estas", right: "está" }),
        expect.objectContaining({ rule, wrong: "ano", right: "año" }),
        expect.objectContaining({ rule, wrong: "tener", right: "tengo" }),
      ]),
    );
    expect(JSON.stringify(await mistakesOf(learner.memberId))).not.toContain("suave");

    // A new check of a changed text does not keep the same fix again.
    await learner.save({ text: LETTER });
    await learner.check("write");
    expect(await mistakesOf(learner.memberId)).toHaveLength(3);
  });

  it("keeps a wrong answer of «Тренажёр» and counts the day and the homework", async () => {
    const room = await spanishClass(SPANISH.map((w) => w.word));
    const learner = await member(room);
    const idle = await member(room);
    const trainer = await newSession(learner);
    const task = (await trainer.next(0))!;
    expect((await trainer.verdict(answerTo(task, 0, false))).correct).toBe(false);

    const kept = await mistakesOf(learner.memberId);
    expect(kept.length).toBeGreaterThan(0);
    expect(kept.every((m) => m.wordId && m.wrong && m.right)).toBe(true);
    expect(await classPractice(env, room.classroomId, [room.lesson])).toEqual(
      expect.arrayContaining([
        { memberId: learner.memberId, homework: [false], days: 1 },
        { memberId: idle.memberId, homework: [false], days: 0 },
      ]),
    );

    // A check of «Домашка» is practice too, with no session.
    await idle.open();
    for (const part of ["read", "gaps", "write"] as const) await idle.check(part);
    expect(await classPractice(env, room.classroomId, [room.lesson])).toContainEqual({
      memberId: idle.memberId,
      homework: [true],
      days: 1,
    });
  });

  it("keeps no mistake of a person without a Tutor", async () => {
    const before = (await db().select().from(mistake)).length;
    const { call, base, profileId, ids } = await ruleLearner({ rules: [RULES[0]!] });
    const materialId = await addLesson(profileId, -1, { words: ["manta"], rules: ids });
    const at = `${base}/homework/${materialId}`;
    await call(at, { retry: false });
    await call(`${at}/answers`, { gaps: ["estas", "ano"], text: LETTER }, "PUT");
    models.checked = () => ({
      gaps: [
        { fits: false, form: null },
        { fits: false, form: null },
      ],
    });
    await call(`${at}/check`, { part: "gaps" });
    models.checked = checkedLetter;
    await call(`${at}/check`, { part: "write" });
    expect(models.calls.at(-1)!.user).not.toContain("Правила урока");
    const trainer = await newSession({ call, base });
    await trainer.verdict(answerTo((await trainer.next(0))!, 0, false));
    expect(await db().select().from(mistake)).toHaveLength(before);
  });

  it("deletes the mistakes and the wrong forms after 60 days", async () => {
    const room = await spanishClass();
    const learner = await member(room);
    await learner.open();
    const old = Date.now() - 61 * DAY;
    const gaps = [{ right: false, form: "está", wrong: "estas" }];
    const parts = [{ text: "tengo", changed: true, number: 1, was: "tener", now: "tengo" }];
    await db()
      .update(homework)
      .set({
        results: JSON.stringify({
          gaps: { gaps, returns: [], at: old },
          write: { parts, at: Date.now() },
        }),
      })
      .where(eq(homework.materialId, learner.copy));
    const row = (days: number) => ({
      id: crypto.randomUUID(),
      memberId: learner.memberId,
      wrong: `${days}`,
      right: "está",
      createdAt: new Date(Date.now() - days * DAY),
    });
    await db()
      .insert(mistake)
      .values([row(61), row(59)]);

    await deleteOldMistakes(env);
    expect((await mistakesOf(learner.memberId)).map((m) => m.wrong)).toEqual(["59"]);
    const { results } = await learner.row();
    expect(results).not.toContain("estas");
    expect(results).toContain('"was":"tener"');
    expect(results).toContain('"form":"está"');
  });

  it("closes «Тренажёр» and «Домашка» on class lessons after removal, with no model", async () => {
    const room = await spanishClass(SPANISH.map((w) => w.word));
    const learner = await member(room);
    await learner.open();
    await learner.save({ gaps: ["estas"] });
    models.checked = () => ({ gaps: [{ fits: false, form: null }] });
    await learner.check("gaps");
    const trainer = await newSession(learner);
    const task = (await trainer.next(0))!;
    models.calls = [];

    await learner.remove();

    expect(await mistakesOf(learner.memberId)).toEqual([]);
    expect((await learner.row()).results).not.toContain("estas");
    expect((await learner.row()).results).toContain('"form":"está"');
    expect(await trainer.next(1)).toBeUndefined();
    const late = await learner.call(`${trainer.at}/answer`, answerTo(task, 1));
    expect(late.status).toBe(409);

    expect(await learner.start()).toMatchObject({ ready: false, closed: true });
    const refused = await learner.call(`${learner.base}/workouts`, { minutes: 10 });
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({ message: TRAINER_CLOSED });
    expect(await (await learner.call(`${learner.base}/homework`)).json()).toEqual({ items: [] });
    for (const res of [
      await learner.call(learner.at, { retry: false }),
      await learner.save({ text: LETTER }),
      await learner.call(`${learner.at}/check`, { part: "write" }),
    ]) {
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ message: HOMEWORK_CLOSED });
    }
    expect(models.calls).toEqual([]);
  });

  it("practises the own lessons only of a removed person", async () => {
    const room = await spanishClass(SPANISH.map((w) => w.word));
    const learner = await member(room);
    await learner.remove();
    const own = [
      { word: "mesa", article: "la", translation: "стол" },
      { word: "silla", article: "la", translation: "стул" },
      { word: "cama", article: "la", translation: "кровать" },
      { word: "puerta", article: "la", translation: "дверь" },
    ];
    await addWords(learner.profileId, own);
    const lesson = await addLesson(learner.profileId, 0, { words: own.map((w) => w.word) });

    expect(await learner.start()).toMatchObject({ ready: true });
    const trainer = await newSession(learner);
    const task = JSON.stringify(await trainer.next(0));
    expect(task).not.toMatch(/manta|sábana|edredón|almohada|одеяло|простыня|подушка/);
    const at = `${learner.base}/homework`;
    expect((await (await learner.call(at)).json<HomeworkList>()).items).toMatchObject([
      { materialId: lesson },
    ]);
    models.calls = [];
    await learner.call(`${at}/${lesson}`, { retry: false });
    expect(models.calls[0]!.user).toContain("la mesa");
    expect(models.calls[0]!.user).not.toContain("la manta");
  });

  it("turns «Тренажёр» off in a read-only notebook while the own one has a lesson", async () => {
    const room = await spanishClass();
    const learner = await member(room, { own: true });
    await learner.remove();
    const start = async () => learner.call(`${learner.base}/workouts`, { minutes: 10 });
    expect(await (await start()).json()).toEqual({ message: TRAINER_CLOSED });

    await addWords(learner.ownId!, SPANISH);
    await addLesson(learner.ownId!, 0, { words: ["manta"] });
    const refused = await start();
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({ message: TRAINER_READ_ONLY });
    expect(await learner.start()).toMatchObject({ ready: false, closed: true });
  });
});
