// The texts of «Подсказка» that a job writes ahead: the code checks, and the job with a real D1: the
// test runs inside workerd (apps/api/vitest.config.ts). The models are faked.
import { env as workerEnv } from "cloudflare:workers";
import { eq, ne, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  dictionaryTopic,
  dictionaryWord,
  dictionaryWordSource,
  material,
  modelCall,
  profile,
  textbookEntry,
  textbookTopic,
  user,
  wordTask,
} from "../../db/schema.ts";
import { PLAYBOOK_CHECKS } from "../../playbook.generated.ts";
import type { Env } from "../../shared/env.ts";
import { currentEdition } from "../playbook/index.ts";
import {
  hasWordsWithoutHelp,
  passesDescription,
  passesLink,
  passesQuestion,
  storedHelp,
  writeWordHelp,
} from "./wordHelp.ts";
import type { Link } from "./tasks.ts";

const MODELS = "https://models.test/v1";
const db = () => drizzle((workerEnv as unknown as Pick<Env, "DB">).DB);
const env = {
  ...(workerEnv as object),
  DEEPINFRA_API_KEY: "test",
  TUTOR_BASE_URL: MODELS,
  METHODOLOGIST_BASE_URL: MODELS,
} as Env;

const MANTA = { bare: "manta", translation: "одеяло; плед" };
const GOOD = { text: "Está en la cama.", translation: "Это лежит на кровати." };
const passes = (text: string, translation = GOOD.translation, word = MANTA, language = "es") =>
  passesDescription({ text, translation }, word, language, PLAYBOOK_CHECKS);

describe("the code checks of a description", () => {
  it("allows two short sentences that do not give the word away", () => {
    expect(passes("Está en la cama. Con ella no tienes frío.")).toBe(true);
  });

  it("refuses more than two sentences, 16 words or 120 characters", () => {
    expect(passes("")).toBe(false);
    expect(passes("Es azul. Es suave. Es grande.")).toBe(false);
    expect(passes(`${"a ".repeat(16)}a.`)).toBe(false);
    expect(passes(`${"extraordinariamente ".repeat(6)}azul.`)).toBe(false);
  });

  it("refuses the word, a form of it and a word with the same root", () => {
    expect(passes("Una manta grande.")).toBe(false);
    expect(passes("Son las mantas.")).toBe(false);
    const dream = { bare: "soñar", translation: "мечтать" };
    expect(passes("Soñamos de noche.", "Это делают ночью.", dream)).toBe(false);
  });

  it("refuses a Russian text that names a translation of the word, or is not Russian", () => {
    expect(passes(GOOD.text, "Это тёплый плед.")).toBe(false);
    expect(passes(GOOD.text, "Под одеялом тепло.")).toBe(false);
    expect(passes(GOOD.text, "It is on the bed.")).toBe(false);
    expect(passes(GOOD.text, "")).toBe(false);
  });

  it("takes a Serbian description in Latin letters, against a word in either script", () => {
    const water = { bare: "вода", translation: "вода" };
    const drink = "Ovo pijemo kada je vruće.";
    expect(passes(drink, "Это пьют в жару.", water, "sr")).toBe(true);
    expect(passes("Ово пијемо.", "Это пьют.", water, "sr")).toBe(false);
    expect(passes("Čaša vode.", "Стакан.", water, "sr")).toBe(true);
    expect(passes("Voda je hladna.", "Она холодная.", water, "sr")).toBe(false);
  });
});

describe("the code checks of a question", () => {
  it("is a short Russian question with no foreign word", () => {
    expect(passesQuestion("Кто это делает? Что он делает?")).toBe(true);
    expect(passesQuestion("Опишите вещь.")).toBe(false);
    expect(passesQuestion("Какая эта manta?")).toBe(false);
    expect(passesQuestion("123?")).toBe(false);
    expect(passesQuestion(`${"Что ".repeat(60)}?`)).toBe(false);
  });
});

describe("the code checks of a link", () => {
  const link = (of: Link["language"], word: string, bare: string, language = "es") =>
    passesLink({ language: of, word }, { bare }, language);

  it("keeps a word with the root of the answer that is not almost the answer", () => {
    expect(link("learned", "dormir", "dormitorio")).toBe(true);
    expect(link("ru", "вентиляция", "ventana")).toBe(true);
    expect(link("en", "library", "libro")).toBe(true);
    expect(link("learned", "bed", "bedroom", "en")).toBe(true);
    expect(link("ru", "спальня", "bedroom", "en")).toBe(true);
  });

  it("refuses the word itself and a word that is almost it, in either alphabet", () => {
    expect(link("learned", "Dormitorio", "dormitorio")).toBe(false);
    expect(link("en", "dormitory", "dormitorio")).toBe(false);
    expect(link("ru", "лампа", "lámpara")).toBe(false);
    expect(link("ru", "вода", "voda", "sr")).toBe(false);
    expect(link("ru", "вода", "вода", "sr")).toBe(false);
    // Serbian writes «ж» as «ž», which counts as «z».
    expect(link("ru", "жаба", "žaba", "sr")).toBe(false);
    // Also almost one word of the answer.
    expect(link("learned", "gana", "tener ganas")).toBe(false);
  });

  it("refuses more than one word, other letters and an English word for English", () => {
    expect(link("learned", "el sueño", "dormitorio")).toBe(false);
    expect(link("learned", "", "dormitorio")).toBe(false);
    expect(link("learned", "сон", "dormitorio")).toBe(false);
    expect(link("ru", "son", "dormitorio")).toBe(false);
    expect(link("en", "library", "libro", "en")).toBe(false);
  });
});

// --- The job -------------------------------------------------------------------------------------

/** The words the fake Tutor gets a text for: the texts it writes, and what the Methodologist says. */
const models = {
  calls: [] as { role: "tutor" | "methodologist"; user: string }[],
  down: false,
  description: (_word: string, _again: boolean) => GOOD,
  question: (_sentence: string) => "О чём это и какое оно?",
  links: (_word: string): { bases: string[]; related?: Link } => ({ bases: [] }),
  passes: (_block: string) => true,
};

/** The numbered blocks of a request, after its first line. */
const blocksOf = (request: string) =>
  request
    .split("\n\n")
    .slice(1)
    .map((block) => {
      const lines = block.split("\n");
      const [, kind, number] = /^## (\S+) (\d+)$/.exec(lines[0]!)!;
      return { kind, number: Number(number), lines, block };
    });

function written(request: string) {
  const blocks = blocksOf(request);
  return {
    descriptions: blocks
      .filter((b) => b.kind === "Слово")
      .map(({ number, lines, block }) => ({
        number,
        ...models.description(lines[1]!.replace("Слово: ", ""), block.includes("Прошлый вариант")),
      })),
    questions: blocks
      .filter((b) => b.kind === "Предложение")
      .map(({ number, lines }) => ({ number, question: models.question(lines[1]!) })),
    links: blocks
      .filter((b) => b.kind === "Слово")
      .map(({ number, lines }) => ({
        number,
        ...models.links(lines[1]!.replace("Слово: ", "")),
      })),
  };
}

const reviewed = (request: string) => ({
  checks: blocksOf(request).map(({ number, block }) => ({ number, ok: models.passes(block) })),
});

const realFetch = globalThis.fetch;
async function fakeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = input instanceof Request ? input.url : String(input);
  if (!url.startsWith(MODELS)) return realFetch(input, init);
  const body = JSON.parse(String(init?.body)) as { messages: { content: string }[] };
  const [system, request] = body.messages.map((m) => m.content);
  const role = system!.startsWith("# Методист") ? "methodologist" : "tutor";
  models.calls.push({ role, user: request! });
  if (models.down) return new Response("unavailable", { status: 400 });
  const answer = role === "tutor" ? written(request!) : reviewed(request!);
  return Response.json({
    choices: [{ message: { content: JSON.stringify(answer) } }],
    usage: { prompt_tokens: 1000, completion_tokens: 500 },
  });
}

beforeAll(() => {
  globalThis.fetch = fakeFetch as typeof fetch;
});
afterAll(() => {
  globalThis.fetch = realFetch;
});

/** Runs the job as the Workflow does, each step once. */
const run = () =>
  writeWordHelp(env, {
    do: ((_name: string, a: unknown, b?: () => unknown) => (b ?? (a as () => unknown))()) as never,
  });

const EXAMPLE = "La manta es muy suave.";
const STORED = "Mi sábana es blanca.";

/** A Profile with two words: one with an example of the Textbook, one with a stored sentence. */
async function learner() {
  const id = crypto.randomUUID();
  const [userId, profileId, materialId, topicId] = [`${id}-u`, `${id}-p`, `${id}-m`, `${id}-t`];
  const [manta, sabana] = [`${id}-1`, `${id}-2`];
  await db()
    .insert(user)
    .values({ id: userId, name: "Ученик", email: `${id}@example.com` });
  await db().insert(profile).values({ id: profileId, userId, language: "es" });
  await db().insert(material).values({ id: materialId, profileId, status: "ready" });
  await db().insert(dictionaryTopic).values({ id: topicId, profileId, title: "Дом", position: 0 });
  const common = { profileId, topicId, article: "la" };
  await db()
    .insert(dictionaryWord)
    .values({
      ...common,
      id: manta,
      word: "manta",
      wordKey: "manta",
      translation: MANTA.translation,
      example: EXAMPLE,
    });
  await db()
    .insert(dictionaryWord)
    .values({
      ...common,
      id: sabana,
      word: "sábana",
      wordKey: "sábana",
      translation: "простыня",
    });
  for (const wordId of [manta, sabana])
    await db().insert(dictionaryWordSource).values({ wordId, materialId });
  await db()
    .insert(textbookTopic)
    .values({ id: `${id}-tt`, profileId, section: "grammar", title: "Дом", position: 0 });
  await db()
    .insert(textbookEntry)
    .values({
      id: `${id}-e`,
      topicId: `${id}-tt`,
      title: "Прилагательные",
      rule: "[]",
      examples: JSON.stringify([{ target: EXAMPLE, translation: "Одеяло очень мягкое." }]),
      position: 0,
    });
  await db()
    .insert(wordTask)
    .values({
      id: `${id}-s`,
      wordId: sabana,
      kind: "sentence",
      body: JSON.stringify({ sentence: STORED, translation: "Моя простыня белая." }),
      sourceHash: "h",
      playbookEdition: await currentEdition(env),
    });
  return { materialId, manta, sabana };
}

const help = ({ manta, sabana }: { manta: string; sabana: string }) =>
  storedHelp(db(), [manta, sabana]);

describe("the job that writes the help of words", () => {
  beforeEach(async () => {
    await db().delete(dictionaryWord);
    models.calls = [];
    models.down = false;
    models.description = () => GOOD;
    models.question = () => "О чём это и какое оно?";
    models.links = () => ({ bases: [] });
    models.passes = () => true;
  });

  const linkOf = async (words: { manta: string; sabana: string }) =>
    (await help(words)).get(words.manta)!.link;
  const linksOfManta = (named: { bases: string[]; related?: Link }) => (word: string) =>
    word === "la manta" ? named : { bases: [] };

  it("keeps one link, a base that is in «Словарь» before another one", async () => {
    models.links = linksOfManta({ bases: ["mantel", "sábana"] });
    const words = await learner();
    await run();

    expect(await linkOf(words)).toEqual({ language: "learned", word: "sábana" });
    // The descriptions and the links are written and reviewed in the same two calls.
    expect(models.calls.map((c) => c.role)).toEqual(["tutor", "methodologist"]);
    const marked = blocksOf(models.calls[1]!.user)
      .filter((b) => b.kind === "Ссылка")
      .map((b) => b.block.includes("есть в «Словаре»"));
    expect(marked).toEqual([false, true]);
    expect((await help(words)).get(words.sabana)!.link).toBeUndefined();
  });

  it("keeps the first base that passes, else the related word", async () => {
    models.links = linksOfManta({ bases: ["mantel", "mantón"] });
    const first = await learner();
    await run();
    expect(await linkOf(first)).toEqual({ language: "learned", word: "mantel" });

    await db().delete(dictionaryWord);
    // One base is almost the word, the Methodologist refuses the other.
    const related: Link = { language: "en", word: "mantle" };
    models.links = linksOfManta({ bases: ["mantas", "mantón"], related });
    models.passes = (block) => !block.includes("mantón");
    const second = await learner();
    await run();
    expect(await linkOf(second)).toEqual(related);
  });

  it("asks for a link once: a word with no good one keeps an empty row", async () => {
    models.links = linksOfManta({ bases: ["mantel"], related: { language: "ru", word: "мантия" } });
    models.passes = (block) => !block.startsWith("## Ссылка");
    const words = await learner();
    await run();

    // No second try.
    expect(models.calls.map((c) => c.role)).toEqual(["tutor", "methodologist"]);
    expect(await linkOf(words)).toBeUndefined();
    const rows = await db().select().from(wordTask).where(eq(wordTask.kind, "link"));
    expect(rows.map((r) => JSON.parse(r.body) as Link)).toEqual([
      { language: "learned", word: "" },
      { language: "learned", word: "" },
    ]);
    expect(await hasWordsWithoutHelp(env)).toBe(false);
  });

  it("asks only for the link of a word that has its other texts", async () => {
    const words = await learner();
    await run();
    await db().delete(wordTask).where(eq(wordTask.kind, "link"));
    models.calls = [];
    models.links = linksOfManta({ bases: ["mantel"] });
    models.description = () => ({ ...GOOD, text: "Otra cosa." });
    await run();

    const only = "Нужна только ссылка на слово.";
    expect(models.calls[0]!.user).toBe(
      `Описания слов.\n\n## Слово 1\nСлово: la manta\nПеревод: ${MANTA.translation}\n${only}\n\n## Слово 2\nСлово: la sábana\nПеревод: простыня\n${only}`,
    );
    expect((await help(words)).get(words.manta)).toMatchObject({
      description: GOOD,
      link: { language: "learned", word: "mantel" },
    });
  });

  it("writes a description of each word and a question about each sentence, once", async () => {
    const words = await learner();
    expect(await hasWordsWithoutHelp(env)).toBe(true);
    await run();

    expect(models.calls.map((c) => c.role)).toEqual(["tutor", "methodologist"]);
    for (const part of ["Слово: la manta", "Слово: la sábana", EXAMPLE, STORED])
      expect(models.calls[0]!.user).toContain(part);
    const stored = await help(words);
    expect(stored.get(words.manta)!.description).toEqual(GOOD);
    expect([...stored.get(words.manta)!.questions.keys()]).toEqual([EXAMPLE]);
    expect([...stored.get(words.sabana)!.questions.keys()]).toEqual([STORED]);
    // A Material that gave the words pays.
    const calls = await db()
      .select()
      .from(modelCall)
      .where(eq(modelCall.materialId, words.materialId));
    expect(calls.map((c) => c.step).sort()).toEqual(["describeWords", "reviewDescriptions"]);
    expect(await hasWordsWithoutHelp(env)).toBe(false);
  });

  it("writes no text about a word marked «Знаю»", async () => {
    const words = await learner();
    await db()
      .update(dictionaryWord)
      .set({ knownAt: new Date() })
      .where(eq(dictionaryWord.id, words.manta));
    await run();
    expect(models.calls[0]!.user).not.toContain("Слово: la manta");
    expect((await help(words)).get(words.manta)).toBeUndefined();
    expect((await help(words)).get(words.sabana)!.description).toEqual(GOOD);
    expect(await hasWordsWithoutHelp(env)).toBe(false);
  });

  it("writes a refused text once more, and keeps the good ones", async () => {
    models.description = (word, again) =>
      word === "la sábana" && !again ? { ...GOOD, text: "Es una sábana." } : GOOD;
    const words = await learner();
    await run();

    expect(models.calls.map((c) => c.role)).toEqual([
      "tutor",
      "methodologist",
      "tutor",
      "methodologist",
    ]);
    // The text that failed a code check is not reviewed, and is the only one written again.
    expect(models.calls[1]!.user).not.toContain("Es una sábana.");
    expect(models.calls[2]!.user).toBe(
      "Описания слов.\n\n## Слово 1\nСлово: la sábana\nПеревод: простыня\nПрошлый вариант не прошёл проверку: Es una sábana.",
    );
    expect((await help(words)).get(words.sabana)!.description).toEqual(GOOD);
  });

  it("leaves a text refused twice until the instructions change", async () => {
    models.passes = (block) => !block.includes(STORED);
    const words = await learner();
    await run();
    expect((await help(words)).get(words.sabana)!.questions.size).toBe(0);
    expect((await help(words)).get(words.manta)!.questions.size).toBe(1);

    models.calls = [];
    expect(await hasWordsWithoutHelp(env)).toBe(false);
    await run();
    expect(models.calls).toEqual([]);

    // The texts are of other instructions now. A new edition has other row ids too.
    await db()
      .update(wordTask)
      .set({ id: sql`${wordTask.id} || '-old'`, playbookEdition: "old" })
      .where(ne(wordTask.kind, "sentence"));
    models.passes = () => true;
    await run();
    // Only the refused question is written again: a good text stays.
    expect(models.calls[0]!.user).toBe(`Описания слов.\n\n## Предложение 1\n${STORED}`);
    expect((await help(words)).get(words.sabana)!.questions.size).toBe(1);
  });

  it("stores nothing without an answer, and stops after three tries", async () => {
    models.down = true;
    const words = await learner();
    for (let i = 0; i < 3; i++) await run();
    expect((await help(words)).size).toBe(0);
    expect(await hasWordsWithoutHelp(env)).toBe(false);

    const asked = models.calls.length;
    const log = vi.spyOn(console, "error");
    await run();
    expect(models.calls).toHaveLength(asked);
    expect(log).not.toHaveBeenCalled();
  });
});
