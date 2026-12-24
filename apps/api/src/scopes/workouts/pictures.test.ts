// The job that makes the pictures of word meanings, with a real D1 and R2: the test runs inside
// workerd (apps/api/vitest.config.ts). The models and the picture service are faked.
import { env as workerEnv } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  dictionaryTopic,
  dictionaryWord,
  dictionaryWordSource,
  material,
  modelCall,
  picture,
  profile,
  user,
  wordTask,
} from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import { drawWordPictures, hasPicturesToDraw } from "./pictures.ts";

const MODELS = "https://models.test/v1";
const DEEPINFRA = "https://api.deepinfra.com/v1";
const STYLE =
  "Simple hand-drawn sketch in blue ballpoint pen ink, clean confident lines, light hatching, plain white background, single centered subject. No text, no letters.";

const bindings = workerEnv as unknown as Pick<Env, "DB" | "FILES">;
const db = () => drizzle(bindings.DB);
const env = {
  ...(workerEnv as object),
  DEEPINFRA_API_KEY: "test",
  TUTOR_BASE_URL: MODELS,
} as Env;

const meaningOf = (meaning: string, sentence: string) => ({
  meaning,
  sentence,
  similar: [] as string[],
});
const CAT = meaningOf("cat (animal)", "a sitting cat with pointed ears and long whiskers");
const BANK = meaningOf("bank (building for money)", "a stone building with columns and a coin");
const BENCH = meaningOf("bench (seat in a park)", "a long wooden bench with a back under a tree");

/** A call with no answer. */
const lost = () => {
  throw new TypeError("fetch failed");
};

const models = {
  naming: [] as string[],
  drawings: [] as Record<string, unknown>[],
  checks: [] as { prompt: string; image: string }[],
  /** The meanings the fake Tutor names for a block of the request. */
  meanings: async (_block: string): Promise<object[]> => [],
  draw: (): Response | undefined => undefined,
  check: (): Response | undefined => undefined,
  /** Whether the fake checking model recognises the meaning, and whether it sees letters. */
  sees: (_meaning: string) => ({ shown: true, letters: false }),
};

const chatAnswer = (content: object, prompt: number, completion: number) =>
  Response.json({
    choices: [{ message: { content: JSON.stringify(content) } }],
    usage: { prompt_tokens: prompt, completion_tokens: completion },
  });

async function named(body: { messages: { content: string }[] }) {
  const request = body.messages[1]!.content;
  models.naming.push(request);
  const words = [];
  for (const [i, block] of request.split("\n\n").slice(1).entries())
    words.push({ number: i + 1, meanings: await models.meanings(block) });
  return chatAnswer({ words }, 1000, 500);
}

/** The fake picture is the prompt it was drawn from, so the fake check knows what it shows. */
function drawn(body: Record<string, unknown>) {
  models.drawings.push(body);
  return (
    models.draw() ??
    Response.json({ images: [`data:image/jpeg;base64,${btoa(String(body.prompt))}`] })
  );
}

function checked(body: {
  messages: { content: [{ text: string }, { image_url: { url: string } }] }[];
}) {
  const [{ text }, { image_url }] = body.messages[0]!.content;
  models.checks.push({ prompt: text, image: image_url.url });
  const failed = models.check();
  if (failed) return failed;
  const shown = atob(image_url.url.split(",")[1]!);
  const { meaning } = [CAT, BANK, BENCH].find((m) => shown.startsWith(m.sentence))!;
  const sees = models.sees(meaning);
  const choice = parseInt(
    text.split("\n").find((line) => line.endsWith(`. ${meaning}`))!,
    10,
  );
  return chatAnswer({ choice: sees.shown ? choice : 0, letters: sees.letters }, 500, 20);
}

const realFetch = globalThis.fetch;
async function fakeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = input instanceof Request ? input.url : String(input);
  if (url.startsWith(MODELS)) return named(JSON.parse(String(init?.body)));
  if (url === `${DEEPINFRA}/inference/PrunaAI/p-image-2`)
    return drawn(JSON.parse(String(init?.body)));
  if (url === `${DEEPINFRA}/openai/chat/completions`)
    return checked(JSON.parse(String(init?.body)));
  return realFetch(input, init);
}

beforeAll(() => {
  globalThis.fetch = fakeFetch as typeof fetch;
});
afterAll(() => {
  globalThis.fetch = realFetch;
});

/** Runs the job as the Workflow does, each step once. */
const run = () =>
  drawWordPictures(env, {
    do: ((_name: string, a: unknown, b?: () => unknown) => (b ?? (a as () => unknown))()) as never,
  });

/** A Profile with one word of «Словарь» from one Material. */
async function learner(word: string, translation: string, language = "es") {
  const id = crypto.randomUUID();
  const [userId, profileId, materialId, topicId] = [`${id}-u`, `${id}-p`, `${id}-m`, `${id}-t`];
  await db()
    .insert(user)
    .values({ id: userId, name: "Ученик", email: `${id}@example.com` });
  await db().insert(profile).values({ id: profileId, userId, language });
  await db().insert(material).values({ id: materialId, profileId, status: "ready" });
  await db().insert(dictionaryTopic).values({ id: topicId, profileId, title: "Дом", position: 0 });
  await db()
    .insert(dictionaryWord)
    .values({ id, profileId, topicId, word, wordKey: word, translation });
  await db().insert(dictionaryWordSource).values({ wordId: id, materialId });
  return { wordId: id, materialId };
}

const pictures = () => db().select().from(picture).orderBy(picture.meaning);
const files = async () => (await bindings.FILES.list({ prefix: "pictures/" })).objects;
const costs = (materialId: string) =>
  db().select().from(modelCall).where(eq(modelCall.materialId, materialId));
const linkOf = async (wordId: string) => {
  const [row] = await db().select().from(wordTask).where(eq(wordTask.wordId, wordId));
  return row && (JSON.parse(row.body) as { pictures: string[] | null; namingMicroUsd: number });
};
const drawnMeanings = () =>
  models.drawings.map(
    (d) => [CAT, BANK, BENCH].find((m) => String(d.prompt).startsWith(m.sentence))!.meaning,
  );

beforeEach(async () => {
  await db().delete(dictionaryWord);
  await db().delete(picture);
  for (const { key } of await files()) await bindings.FILES.delete(key);
  models.naming = [];
  models.drawings = [];
  models.checks = [];
  models.meanings = async () => [CAT];
  models.draw = () => undefined;
  models.check = () => undefined;
  models.sees = () => ({ shown: true, letters: false });
});

describe("the pictures of word meanings", () => {
  it("keeps one picture for a meaning that words of two languages share", async () => {
    models.meanings = async (block) => [
      block.includes("Известные значения: cat (animal)")
        ? { meaning: CAT.meaning, sentence: "", similar: [] }
        : CAT,
    ];
    const es = await learner("gato", "кот");
    const sr = await learner("mačka", "кот", "sr");
    expect(await hasPicturesToDraw(env)).toBe(true);
    await run();

    const [only, ...rest] = await pictures();
    expect(rest).toEqual([]);
    expect(only).toMatchObject({ meaning: CAT.meaning, state: "passed", drawings: 1 });
    expect((await linkOf(es.wordId))!.pictures).toEqual([only!.id]);
    expect((await linkOf(sr.wordId))!.pictures).toEqual([only!.id]);
    expect((await files()).map((f) => f.key)).toEqual([only!.fileKey]);
    // The service gets the description and the style text only.
    expect(models.drawings).toEqual([
      { prompt: `${CAT.sentence} ${STYLE}`, mode: "cost", megapixels: 0.25, aspect_ratio: "1:1" },
    ]);
    expect(models.checks).toHaveLength(1);
    expect(models.checks[0]!.image).toMatch(/^data:image\/jpeg;base64,/);
    expect(models.checks[0]!.prompt.match(/^\d\. .+$/gm)).toHaveLength(4);
    expect(await hasPicturesToDraw(env)).toBe(false);
  });

  it("makes a picture for each meaning of a word, and records the cost", async () => {
    models.meanings = async () => [BANK, BENCH];
    const banco = await learner("banco", "банк; скамейка");
    await run();

    expect((await pictures()).map((p) => [p.meaning, p.state])).toEqual([
      [BANK.meaning, "passed"],
      [BENCH.meaning, "passed"],
    ]);
    const calls = await costs(banco.materialId);
    expect(calls.map((c) => c.step).sort()).toEqual([
      "checkPicture",
      "checkPicture",
      "describePictures",
      "drawPicture",
      "drawPicture",
    ]);
    const [paid] = await db().select().from(material).where(eq(material.id, banco.materialId));
    // 500 for the naming, then 1000 for each drawing and 87 for each check.
    expect(paid!.costMicroUsd).toBe(2674);

    // With no new or changed word, nothing is drawn and nothing is paid.
    await run();
    expect(models.naming).toHaveLength(1);
    expect(models.drawings).toHaveLength(2);
    expect(await costs(banco.materialId)).toHaveLength(5);
  });

  it("makes no picture of a word marked «Знаю», until the mark is removed", async () => {
    const gato = await learner("gato", "кот");
    const mark = (knownAt: Date | null) =>
      db().update(dictionaryWord).set({ knownAt }).where(eq(dictionaryWord.id, gato.wordId));
    await mark(new Date());
    expect(await hasPicturesToDraw(env)).toBe(false);
    await run();
    expect(models.naming).toEqual([]);
    expect(await pictures()).toEqual([]);

    // A picture named before the mark waits for its drawing.
    await mark(null);
    models.draw = () => new Response("busy", { status: 503 });
    await run();
    models.draw = () => undefined;
    await mark(new Date());
    expect(await hasPicturesToDraw(env)).toBe(false);
    await mark(null);
    expect(await hasPicturesToDraw(env)).toBe(true);
    await run();
    expect((await pictures())[0]).toMatchObject({ state: "passed" });
  });

  it("makes no picture of a word that cannot be drawn, or in a language with no «Тренажёр»", async () => {
    models.meanings = async () => [];
    const word = await learner("libertad", "свобода");
    await learner("gato", "кот", "pt");
    await run();
    expect((await linkOf(word.wordId))!.pictures).toEqual([]);
    expect(await pictures()).toEqual([]);
    expect(models.drawings).toEqual([]);
    expect(await hasPicturesToDraw(env)).toBe(false);
    expect(models.naming).toHaveLength(1);
  });

  it.each([
    ["is not recognised", { shown: false, letters: false }],
    ["has letters", { shown: true, letters: true }],
  ])("keeps no picture after three drawings when each %s", async (_why, seen) => {
    models.sees = () => seen;
    await learner("gato", "кот");
    await run();
    expect((await pictures())[0]).toMatchObject({ state: "refused", drawings: 3, fileKey: null });
    expect(await files()).toEqual([]);
    await run();
    expect(models.drawings).toHaveLength(3);
    expect(models.checks).toHaveLength(3);
  });

  it("draws each meaning once before any again, within the limit of the word", async () => {
    models.meanings = async () => [BANK, BENCH];
    models.sees = () => ({ shown: false, letters: false });
    const banco = await learner("banco", "банк; скамейка");
    await run();

    const [first, second, third, ...more] = drawnMeanings();
    expect(second).not.toBe(first);
    expect([first, second]).toContain(third);
    expect(more).toEqual([]);
    const made = await pictures();
    expect(made.map((p) => p.state)).toEqual(["refused", "refused"]);
    const { namingMicroUsd } = (await linkOf(banco.wordId))!;
    const spent = made.reduce((sum, p) => sum + p.spentMicroUsd, namingMicroUsd);
    expect(spent).toBeLessThanOrEqual(5000);
    const [paid] = await db().select().from(material).where(eq(material.id, banco.materialId));
    expect(paid!.costMicroUsd).toBe(spent);
  });

  it("counts no price for a refused drawing, and stops after three tries", async () => {
    models.draw = () => new Response("busy", { status: 503 });
    const gato = await learner("gato", "кот");
    for (let i = 0; i < 4; i++) await run();
    expect(models.drawings).toHaveLength(3);
    expect((await pictures())[0]).toMatchObject({ state: "waiting", spentMicroUsd: 0 });
    expect((await costs(gato.materialId)).map((c) => c.step)).toEqual(["describePictures"]);
    expect(await hasPicturesToDraw(env)).toBe(false);
  });

  it("counts the highest price of a call with no answer, and checks the same drawing later", async () => {
    models.check = lost;
    const gato = await learner("gato", "кот");
    await run();
    // 1000 for the drawing and 285, the highest price of a check.
    expect((await pictures())[0]).toMatchObject({ state: "waiting", spentMicroUsd: 1285 });
    expect((await costs(gato.materialId)).map((c) => c.costMicroUsd).sort()).toEqual([
      1000, 285, 500,
    ]);

    models.check = () => undefined;
    await run();
    expect(models.drawings).toHaveLength(1);
    expect((await pictures())[0]).toMatchObject({ state: "passed", spentMicroUsd: 1372 });
  });

  it("skips a word that is deleted while the Tutor names its meanings", async () => {
    models.meanings = async () => {
      await db().delete(dictionaryWord);
      return [CAT];
    };
    await learner("gato", "кот");
    const log = vi.spyOn(console, "error");
    await run();
    expect(await pictures()).toEqual([]);
    expect(models.drawings).toEqual([]);
    expect(log).not.toHaveBeenCalled();
    log.mockRestore();
  });

  it("draws nothing for a word of no «Конспект» list until a lesson lists it", async () => {
    const gato = await learner("gato", "кот");
    const extra = (value: boolean) =>
      db().update(dictionaryWord).set({ extra: value }).where(eq(dictionaryWord.id, gato.wordId));
    await extra(true);
    expect(await hasPicturesToDraw(env)).toBe(false);
    await run();
    expect(models.naming).toEqual([]);
    expect(await pictures()).toEqual([]);

    await extra(false);
    await run();
    expect(await pictures()).toHaveLength(1);
  });

  it("reads the meanings of a changed translation again, and pays no picture twice", async () => {
    const gato = await learner("gato", "кот");
    await run();
    await db()
      .update(dictionaryWord)
      .set({ translation: "кошка" })
      .where(eq(dictionaryWord.id, gato.wordId));
    expect(await hasPicturesToDraw(env)).toBe(true);
    await run();
    expect(models.naming).toHaveLength(2);
    expect(models.drawings).toHaveLength(1);
    expect(await pictures()).toHaveLength(1);
  });
});
