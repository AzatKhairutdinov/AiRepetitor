// The HTTP API of «Тренажёр» with a real D1: the test runs inside workerd (apps/api/vitest.config.ts).
import { env as workerEnv } from "cloudflare:workers";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { beforeAll, describe, expect, it } from "vitest";
import type {
  AnswerRequest,
  AnswerVerdict,
  Hint,
  LanguageCode,
  NextTask,
  Profile,
  TrainerStart,
  Workout,
  WorkoutResult,
  WorkoutTask,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import { cheapPasswordHash } from "../../auth.testing.ts";
import {
  dictionaryTopic,
  dictionaryWord,
  profile,
  textbookEntry,
  textbookTopic,
  wordProgress,
  workoutAnswer,
} from "../../db/schema.ts";
import app from "../../index.ts";
import type { Env } from "../../shared/env.ts";

const ORIGIN = "http://localhost";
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
  } as Env;
});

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
  const call = async (path: string, body?: unknown) =>
    app.request(
      path,
      {
        method: body === undefined ? "GET" : "POST",
        headers: { cookie, origin: ORIGIN, "content-type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      },
      env,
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
  const next = async (activeSeconds: number) =>
    ((await (await call(`${at}/next`, { activeSeconds })).json()) as NextTask).task;
  const answer = async (body: AnswerRequest) => call(`${at}/answer`, body);
  const verdict = async (body: AnswerRequest) => (await answer(body)).json<AnswerVerdict>();
  const result = async () => (await call(at)).json<WorkoutResult>();
  const start = async () => (await call(base)).json<TrainerStart>();
  const hint = async (number: number) => call(`${at}/hint`, { number });
  return { call, profileId, base, at, id, next, answer, verdict, result, start, hint };
}

/** Another session of the same Profile, as the Learner starts it later. */
async function newSession({ call, base }: { call: Call; base: string }) {
  const { id } = (await (await call(`${base}/workouts`, { minutes: 10 })).json()) as Workout;
  const at = `${base}/workouts/${id}`;
  const next = async (activeSeconds: number) =>
    ((await (await call(`${at}/next`, { activeSeconds })).json()) as NextTask).task;
  const verdict = async (body: AnswerRequest) =>
    (await call(`${at}/answer`, body)).json<AnswerVerdict>();
  return { next, verdict };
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

const DAY = 86_400_000;
/** The start of the day this many days from today, in UTC. */
const inDays = (days: number) => new Date(Math.floor(Date.now() / DAY + days) * DAY);
/** The word without its article that a task with one word asks about. */
const bareIn = (task: WorkoutTask) => bareOf(RIGHT.get(wordsOf(task)[0]!)!);

/** The answer to a task: the right one, or a wrong one. */
function answerTo(task: WorkoutTask, activeSeconds: number, right = true): AnswerRequest {
  const base = { number: task.number, activeSeconds };
  if (task.kind === "pairs") {
    const pairs = task.words.map((w) => RIGHT.get(w)!);
    return { ...base, pairs: right ? pairs : [...pairs.slice(1), pairs[0]!] };
  }
  if (task.kind === "letters") return { ...base, text: right ? bareOf(task.translation) : "x" };
  if (task.kind === "write") return { ...base, text: right ? headwordOf(task.translation) : "x" };
  // These words have no examples.
  if (task.kind === "gap" || task.kind === "sentence") throw new Error(`No ${task.kind} task here`);
  const translation = RIGHT.get(task.word)!;
  if (task.kind === "trueFalse")
    return { ...base, isTrue: (task.translation === translation) === right };
  return { ...base, choice: right ? translation : task.options.find((o) => o !== translation)! };
}

/** The words a task asks about, with their articles. */
function wordsOf(task: WorkoutTask): string[] {
  if (task.kind === "pairs") return task.words;
  if (task.kind === "choice" || task.kind === "trueFalse") return [task.word];
  if (task.kind === "letters" || task.kind === "write") return [headwordOf(task.translation)];
  throw new Error(`No ${task.kind} task here`);
}

const CHOOSE = ["choice", "pairs", "trueFalse"];

describe("«Тренажёр»", () => {
  it("offers three times with their steps, and no session without words", async () => {
    const call = await signUp();
    const profileId = await addProfile(call, "es");
    const base = `/profiles/${profileId}/trainer`;

    const empty = (await (await call(base)).json()) as TrainerStart;
    expect(empty.ready).toBe(false);
    expect(empty.plans.map((p) => p.minutes)).toEqual([10, 30, 60]);
    for (const p of empty.plans)
      expect(p.steps.reduce((sum, s) => sum + s.minutes, 0)).toBe(p.minutes);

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
    // 10 minutes: 9 for tasks, shared as 2, 2 and 3.
    expect(CHOOSE).toContain(await at(0));
    expect(CHOOSE).toContain(await at(154));
    expect(await at(155)).toBe("letters");
    expect(await at(308)).toBe("letters");
    expect(await at(309)).toBe("write");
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
    const letters = (await next(200))!;
    expect(letters.kind).toBe("letters");
    await verdict({ number: letters.number, activeSeconds: 200, text: "manta" });
    const task = (await next(201))!;
    expect(task).toMatchObject({ kind: "sentence", translation: "Одеяло очень мягкое." });
    expect(
      await verdict({
        number: task.number,
        activeSeconds: 202,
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
      const task = (await next(320 + i))!;
      if (task.kind !== "write") throw new Error(`Got ${task.kind}`);
      const text = answers[task.translation as keyof typeof answers][i]!;
      expect((await verdict({ number: task.number, activeSeconds: 320 + i, text })).correct).toBe(
        true,
      );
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
    expect(await result()).toEqual({
      minutes: 10,
      tasks: 1,
      rightFirst: 1,
      written: 0,
      returns: wordsOf(task).map((word) => ({ word, translation: RIGHT.get(word), days: 1 })),
    });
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
