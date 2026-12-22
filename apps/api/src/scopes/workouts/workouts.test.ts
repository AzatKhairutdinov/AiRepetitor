// The HTTP API of «Тренажёр» with a real D1: the test runs inside workerd (apps/api/vitest.config.ts).
import { env as workerEnv } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { beforeAll, describe, expect, it } from "vitest";
import type {
  AnswerRequest,
  AnswerVerdict,
  LanguageCode,
  NextTask,
  Profile,
  TrainerStart,
  Workout,
  WorkoutResult,
  WorkoutTask,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import { cheapPasswordHash } from "../../auth.testing.ts";
import { dictionaryTopic, dictionaryWord, profile, workoutAnswer } from "../../db/schema.ts";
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

async function addProfile(call: Call, language: LanguageCode) {
  const res = await call("/profiles", { language });
  expect(res.status).toBe(201);
  return ((await res.json()) as Profile).id;
}

async function addWords(
  profileId: string,
  words: { word: string; article?: string; translation: string }[],
) {
  const topicId = crypto.randomUUID();
  await db().insert(dictionaryTopic).values({ id: topicId, profileId, title: "Дом", position: 0 });
  for (const w of words)
    await db()
      .insert(dictionaryWord)
      .values({ id: crypto.randomUUID(), profileId, topicId, wordKey: w.word, ...w });
}

/** A Learner with a Spanish Profile, its words and a started session of 10 minutes. */
async function session(words = SPANISH) {
  const call = await signUp();
  const profileId = await addProfile(call, "es");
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
  return { call, profileId, base, at, id, next, answer, verdict, result };
}

/** The answer to a task: the right one, or a wrong one. */
function answerTo(task: WorkoutTask, activeSeconds: number, right = true): AnswerRequest {
  const base = { number: task.number, activeSeconds };
  if (task.kind === "pairs") {
    const pairs = task.words.map((w) => RIGHT.get(w)!);
    return { ...base, pairs: right ? pairs : [...pairs.slice(1), pairs[0]!] };
  }
  const translation = RIGHT.get(task.word)!;
  if (task.kind === "trueFalse")
    return { ...base, isTrue: (task.translation === translation) === right };
  return { ...base, choice: right ? translation : task.options.find((o) => o !== translation)! };
}

const wordsOf = (task: WorkoutTask) => (task.kind === "pairs" ? task.words : [task.word]);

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
    expect(((await (await call(base)).json()) as TrainerStart).ready).toBe(true);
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
    expect(await result()).toEqual({ minutes: 1, tasks: 2, rightFirst: 1 });
  });

  it("finishes the current task after the time is over, then gives no more", async () => {
    const { next, verdict, result } = await session();
    const task = (await next(599))!;
    expect(await next(640)).toEqual(task);
    expect((await verdict(answerTo(task, 650))).correct).toBe(true);
    expect(await next(650)).toBeUndefined();
    expect(await result()).toEqual({ minutes: 10, tasks: 1, rightFirst: 1 });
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

  it("gives another Learner no data of the Profile", async () => {
    const owner = await session();
    const task = (await owner.next(0))!;
    const stranger = await signUp();

    const calls = [
      stranger(owner.base),
      stranger(`${owner.base}/workouts`, { minutes: 10 }),
      stranger(`${owner.at}/next`, { activeSeconds: 0 }),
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
