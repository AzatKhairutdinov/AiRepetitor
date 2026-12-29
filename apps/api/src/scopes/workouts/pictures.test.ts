// The jobs that make the pictures of word meanings and draw the old ones again, with a real D1 and R2: the test runs inside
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
  pictureRedraw,
  profile,
  user,
  wordTask,
} from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import { drawWordPictures, hasPicturesToDraw, redrawWordPictures } from "./pictures.ts";

const MODELS = "https://models.test/v1";
const DEEPINFRA = "https://api.deepinfra.com/v1";
const STYLE =
  "Simple hand-drawn doodle drawn with a very thick dark navy blue felt-tip marker, the same extra bold line everywhere, for the big shapes and for the details. Rounded line ends, slightly uneven like a real hand, natural proportions, only a few details. Any person has solid navy blue hair, a simple face and clothes. The subject is large and fills the square, with no scenery beyond what is named. Flat pale blue shade on the right side of the objects. No hatching, no thin lines, no gradients, no texture, no frame, no text, no letters.";
const NO_WRITING =
  "The drawing has no writing at all: no title, no caption, no words, no letters and no numbers.";
const BLANK = "Every object in the picture is blank, with nothing written or printed on it.";
const BLUE_ONLY =
  "Two colors only: dark navy blue lines and pale blue shade, everything else pure white. A thing named in another color is drawn in blue too.";
const NAMED_COLOUR =
  "Dark navy blue lines and pale blue shade, everything else pure white. Only the named color may differ from blue.";
const largest = (thing: string) => `The ${thing} is the largest and clearest thing in the drawing.`;
/** A text for the picture service: the sentence of a meaning, the lines about it and the style. */
const prompt = (sentence: string, ...lines: string[]) =>
  [`${sentence}.`, ...lines, STYLE].join("\n");
const thingPrompt = (sentence: string, thing: string) =>
  prompt(sentence, largest(thing), BLANK, BLUE_ONLY);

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
  subject: "thing",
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
  const known = [CAT, BANK, BENCH].find((m) => shown.startsWith(m.sentence));
  // A picture of any other meaning is not recognised and has letters.
  const sees = known ? models.sees(known.meaning) : { shown: false, letters: true };
  const choice = parseInt(
    text.split("\n").find((line) => line.endsWith(`. ${known?.meaning}`)) ?? "0",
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

/** Runs a step as the Workflow does, once. */
const step = {
  do: ((_name: string, a: unknown, b?: () => unknown) => (b ?? (a as () => unknown))()) as never,
};
const run = () => drawWordPictures(env, step);
const redraw = () => redrawWordPictures(env, step);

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
    // The service gets the description, the lines about it and the style text only.
    expect(models.drawings).toEqual([
      {
        prompt: thingPrompt(CAT.sentence, "cat"),
        mode: "cost",
        megapixels: 0.25,
        aspect_ratio: "1:1",
      },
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
    expect((await pictures())[0]).toMatchObject({
      state: "refused",
      drawings: 3,
      fileKey: null,
      refusedForLetters: seen.letters,
    });
    expect(await files()).toEqual([]);
    await run();
    expect(models.drawings).toHaveLength(3);
    expect(models.checks).toHaveLength(3);
  });

  it.each([
    ["a thing", "thing", "thing", [largest("cat"), BLANK, BLUE_ONLY]],
    ["an action", "action", "action", [BLANK, BLUE_ONLY]],
    ["a colour", "colour", "colour", [BLANK, NAMED_COLOUR]],
    ["another kind", "other", "other", [BLANK, BLUE_ONLY]],
    ["no mark", undefined, null, [BLANK, BLUE_ONLY]],
    ["an unknown mark", "sound", null, [BLANK, BLUE_ONLY]],
  ])("keeps a meaning of %s and asks for its drawing", async (_kind, said, kept, lines) => {
    models.meanings = async () => [{ ...CAT, subject: said }];
    await learner("gato", "кот");
    await run();
    expect(models.drawings.map((d) => d.prompt)).toEqual([prompt(CAT.sentence, ...lines)]);
    expect((await pictures())[0]).toMatchObject({ state: "passed", subject: kept });
  });

  it("asks for the next drawing with no writing after a check saw letters", async () => {
    let checks = 0;
    models.sees = () => ({ shown: true, letters: checks++ === 0 });
    await learner("gato", "кот");
    await run();
    expect(models.drawings.map((d) => d.prompt)).toEqual([
      thingPrompt(CAT.sentence, "cat"),
      prompt(CAT.sentence, NO_WRITING, BLANK, BLUE_ONLY),
    ]);
    expect((await pictures())[0]).toMatchObject({ state: "passed", refusedForLetters: true });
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

/** A picture as it was before the pen style, of no word unless a word is linked to its meaning. */
async function oldPicture(
  { meaning, sentence }: { meaning: string; sentence: string },
  values: Partial<typeof picture.$inferInsert> = {},
) {
  const id = crypto.randomUUID();
  const fileKey = `pictures/${id}.jpg`;
  await bindings.FILES.put(fileKey, `${sentence} In ballpoint pen.`);
  await db()
    .insert(picture)
    .values({
      id,
      meaning,
      sentence,
      similar: "[]",
      translations: "[]",
      fileKey,
      state: "passed",
      drawings: 1,
      ...values,
    });
  return { id, fileKey };
}

const queriesOf = (name: string) =>
  (
    workerEnv as unknown as { TEST_MIGRATIONS: { name: string; queries: string[] }[] }
  ).TEST_MIGRATIONS.find((m) => m.name === name)!.queries;

/** What the release does to the pictures of before: the last statement of the redraw's migration. */
async function release() {
  await bindings.DB.prepare(queriesOf("0044_picture_redraw.sql").at(-1)!).run();
}

/** The data statements of the migration that opens 14 redraws again: its last three. */
async function releaseOfMarks() {
  for (const query of queriesOf("0045_picture_without_words.sql").slice(-3))
    await bindings.DB.prepare(query).run();
}

const THINGS = ["son (male child)", "dye (for coloring)"];
const ACTIONS = [
  "fix (to repair)",
  "continue (keep doing)",
  "go out (leave a place)",
  "sleep (be asleep)",
  "eat breakfast (morning meal)",
  "run (move fast on foot)",
  "wake up (stop sleeping)",
  "camp (sleep in a tent)",
  "leave (action)",
  "keep (action)",
  "call (to phone someone)",
  "search (look for something)",
];

const rowOf = async (id: string) => {
  const [row] = await db().select().from(pictureRedraw).where(eq(pictureRedraw.pictureId, id));
  return row;
};
const fileOf = async (id: string) => {
  const [row] = await db().select().from(picture).where(eq(picture.id, id));
  return row!.fileKey;
};
const fileKeys = async () => (await files()).map((f) => f.key).sort();

describe("the one redraw of the old pictures", () => {
  it("draws each picture with a file again, once, and keeps the old file", async () => {
    const gato = await learner("gato", "кот");
    await run();
    const cat = (await pictures())[0]!;
    const bench = await oldPicture({ ...BENCH, sentence: `${BENCH.sentence}.` });
    await oldPicture(BANK, { state: "refused", fileKey: null });
    await release();
    expect(await db().select().from(pictureRedraw)).toHaveLength(2);
    const before = await fileKeys();
    models.drawings = [];
    const log = vi.spyOn(console, "warn").mockImplementation(() => {});

    expect(await hasPicturesToDraw(env)).toBe(true);
    await redraw();
    await redraw();

    expect(models.drawings.map((d) => d.prompt).sort()).toEqual([
      prompt(BENCH.sentence, BLANK, BLUE_ONLY),
      thingPrompt(CAT.sentence, "cat"),
    ]);
    const now = [await fileOf(cat.id), await fileOf(bench.id)];
    expect(now).not.toContain(cat.fileKey);
    expect(now).not.toContain(bench.fileKey);
    expect(await fileKeys()).toEqual([...before, ...now].sort());
    for (const { id } of [cat, bench])
      expect(await rowOf(id)).toMatchObject({
        fileKey: null,
        drawings: 1,
        spentMicroUsd: 1087,
        done: true,
      });
    expect(await hasPicturesToDraw(env)).toBe(false);
    // A word pays for the cat; no word uses the bench, so a log line says each of its calls.
    expect((await costs(gato.materialId)).map((c) => c.step).sort()).toEqual([
      "checkPicture",
      "checkPicture",
      "describePictures",
      "drawPicture",
      "drawPicture",
    ]);
    expect(log.mock.calls.map(([, id]) => id)).toEqual([bench.id, bench.id]);
    log.mockRestore();
  });

  it("keeps the old picture when three new drawings fail, and deletes their files", async () => {
    models.sees = () => ({ shown: false, letters: false });
    const cat = await oldPicture(CAT);
    await release();
    await redraw();
    await redraw();

    expect(models.drawings).toHaveLength(3);
    expect(await fileOf(cat.id)).toBe(cat.fileKey);
    expect(await fileKeys()).toEqual([cat.fileKey]);
    expect(await rowOf(cat.id)).toMatchObject({ fileKey: null, drawings: 3, done: true });
  });

  it("gives the 14 pictures two more drawings each, and changes no other", async () => {
    const meanings = [...THINGS, ...ACTIONS];
    const fourteen = [];
    for (const [i, meaning] of meanings.entries()) {
      const sentence = `scene number ${i}`;
      fourteen.push({ meaning, sentence, ...(await oldPicture({ meaning, sentence })) });
    }
    const bench = await oldPicture(BENCH);
    await release();
    // Each had its redraw, with no passing drawing.
    await db().update(pictureRedraw).set({ drawings: 2, spentMicroUsd: 4_000, done: true });
    await releaseOfMarks();

    for (const { id } of fourteen)
      expect(await rowOf(id)).toMatchObject({
        drawings: 1,
        spentMicroUsd: 0,
        earlierMicroUsd: 4_000,
        done: false,
      });
    expect(await rowOf(bench.id)).toMatchObject({
      drawings: 2,
      spentMicroUsd: 4_000,
      earlierMicroUsd: 0,
      done: true,
    });
    expect(Object.fromEntries((await pictures()).map((p) => [p.meaning, p.subject]))).toEqual({
      ...Object.fromEntries(THINGS.map((meaning) => [meaning, "thing"])),
      ...Object.fromEntries(ACTIONS.map((meaning) => [meaning, "action"])),
      [BENCH.meaning]: null,
    });

    const log = vi.spyOn(console, "warn").mockImplementation(() => {});
    await redraw();
    await redraw();
    log.mockRestore();

    expect(models.drawings).toHaveLength(28);
    for (const { id, meaning, sentence, fileKey } of fourteen) {
      const thing = THINGS.includes(meaning) ? [largest(meaning.split(" (")[0]!)] : [];
      expect(
        models.drawings.map((d) => d.prompt).filter((t) => String(t).startsWith(`${sentence}.`)),
      ).toEqual([
        prompt(sentence, ...thing, BLANK, BLUE_ONLY),
        prompt(sentence, NO_WRITING, BLANK, BLUE_ONLY),
      ]);
      expect(await rowOf(id)).toMatchObject({ drawings: 3, spentMicroUsd: 2_174, done: true });
      expect(await fileOf(id)).toBe(fileKey);
    }
  });

  // A drawing is 1000 and the highest price of its check is 285.
  it.each([
    ["$0.005 on one picture", 3_715, 0, 0, 1],
    ["$0.005 on one picture", 3_716, 0, 0, 0],
    ["$1.20 on all pictures", 0, 1_198_715, 0, 1],
    ["$1.20 on all pictures", 0, 1_198_716, 0, 0],
    ["$1.20 with an earlier try", 0, 0, 1_198_715, 1],
    ["$1.20 with an earlier try", 0, 0, 1_198_716, 0],
  ])("spends at most %s: %i, %i and %i spent", async (_limit, own, others, earlier, drawings) => {
    const cat = await oldPicture(CAT);
    const bench = await oldPicture(BENCH);
    await release();
    const spend = (id: string, values: Partial<typeof pictureRedraw.$inferInsert>) =>
      db().update(pictureRedraw).set(values).where(eq(pictureRedraw.pictureId, id));
    await spend(cat.id, { spentMicroUsd: own });
    await spend(bench.id, { spentMicroUsd: others, earlierMicroUsd: earlier, done: true });
    await redraw();

    expect(models.drawings).toHaveLength(drawings);
    expect(await rowOf(cat.id)).toMatchObject({ done: true });
    expect((await fileOf(cat.id)) === cat.fileKey).toBe(drawings === 0);
  });

  it("checks a drawing that waits after a restart, and pays for no other", async () => {
    models.check = lost;
    const cat = await oldPicture(CAT);
    await release();
    await redraw();
    expect(await fileOf(cat.id)).toBe(cat.fileKey);
    expect(await rowOf(cat.id)).toMatchObject({ drawings: 1, spentMicroUsd: 1285, done: false });
    const { fileKey } = (await rowOf(cat.id))!;

    models.check = () => undefined;
    await redraw();
    expect(models.drawings).toHaveLength(1);
    expect(await fileOf(cat.id)).toBe(fileKey);
    expect(await rowOf(cat.id)).toMatchObject({ drawings: 1, spentMicroUsd: 1372, done: true });
  });

  it("gives back what a refused drawing took, and stops after three tries", async () => {
    models.draw = () => new Response("busy", { status: 503 });
    const cat = await oldPicture(CAT);
    await release();
    for (let i = 0; i < 4; i++) await redraw();

    expect(models.drawings).toHaveLength(3);
    expect(await rowOf(cat.id)).toMatchObject({ drawings: 0, spentMicroUsd: 0, done: false });
    expect(await hasPicturesToDraw(env)).toBe(false);
  });

  it("checks an old file that waits before its redraw, also with no word", async () => {
    const cat = await oldPicture(CAT, { state: "waiting" });
    await release();
    await redraw();
    expect(models.drawings).toEqual([]);

    expect(await hasPicturesToDraw(env)).toBe(true);
    await run();
    expect((await pictures())[0]).toMatchObject({ state: "passed", fileKey: cat.fileKey });
    await redraw();
    expect(models.drawings).toHaveLength(1);
    expect(await fileOf(cat.id)).not.toBe(cat.fileKey);
  });

  it("draws no picture again that got its drawing after the release", async () => {
    // Its old file fails the first check, so the normal job draws it in the pen style.
    await learner("gato", "кот");
    models.draw = () => new Response("busy", { status: 503 });
    await run();
    models.draw = () => undefined;
    const { id } = (await pictures())[0]!;
    await bindings.FILES.put("pictures/old.jpg", `${CAT.sentence} In ballpoint pen.`);
    await db().update(picture).set({ fileKey: "pictures/old.jpg" }).where(eq(picture.id, id));
    await release();
    models.drawings = [];
    let checks = 0;
    models.sees = () => ({ shown: checks++ > 0, letters: false });
    await run();
    expect(await rowOf(id)).toMatchObject({ done: true });

    // A word named after the release gets its first drawing and no other.
    models.meanings = async () => [BENCH];
    await learner("banco", "скамейка");
    await run();
    await redraw();
    expect(drawnMeanings()).toEqual([CAT.meaning, BENCH.meaning]);
    expect(await db().select().from(pictureRedraw)).toHaveLength(1);
  });
});
