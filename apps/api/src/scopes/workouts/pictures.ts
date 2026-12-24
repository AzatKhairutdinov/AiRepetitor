// The ink pictures of the meanings of words, drawn ahead by a job (orchestration/workflow.ts) for
// «Выберите картинку» of «Тренажёр». One meaning has one picture for all Learners and languages. The
// Tutor names the meanings of a word that can be drawn, a picture service draws each one and a
// second model checks it. A word costs at most $0.005, all its meanings together: before each
// drawing and each check its highest price is added to the money spent on the picture, in one
// statement that keeps the limit. A passed or refused picture is final.
//
// A `word_task` of the kind `picture` links a word to its pictures. An ADR says why (docs/adr/0030).
import type { WorkflowStep } from "cloudflare:workers";
import { and, asc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { type DrizzleD1Database, drizzle } from "drizzle-orm/d1";
import { z } from "zod";
import type { LanguageCode } from "../../../../../libs/contract/src/server/api.schemas.ts";
import {
  dictionaryWord,
  dictionaryWordSource,
  picture,
  profile,
  wordTask,
} from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import { type ChatMessage, ModelUnavailable, chat } from "../../shared/models/chat.ts";
import { drawImage } from "../../shared/models/image.ts";
import { drawingModel, pictureCheckModel, tutorModel } from "../../shared/models/roles.ts";
import { objectStoreFor } from "../../shared/storage.ts";
import { structured } from "../../shared/structured.ts";
import { fill } from "../digest/index.ts";
import {
  type ModelCallRecord,
  costMicroUsd,
  pictureCostMicroUsd,
  recordCall,
} from "../economy/index.ts";
import { type Playbook, currentEdition, loadPlaybook } from "../playbook/index.ts";
import { languageName } from "../profiles/index.ts";
import { sha256Hex } from "./rules.ts";
import { type WordPicture, headword, looksLike, noun, variants } from "./tasks.ts";
import { TRAINER_LANGUAGES, batched } from "./wordHelp.ts";

/** What `word_task.kind` says about the link of a word to its pictures. */
const KIND = "picture";

/** What the picture service gets after the sentence of a meaning. It gets nothing else. */
const STYLE =
  "Simple hand-drawn sketch in blue ballpoint pen ink, clean confident lines, light hatching, plain white background, single centered subject. No text, no letters.";

/** A meaning is drawn once and at most two more times. */
const DRAWINGS = 3;
/** All the meanings of one word together, with the calls that named them. */
const WORD_LIMIT_MICRO_USD = 5_000;
/** The drawings and checks of one word; the rest is room for its share of the naming call. */
const DRAWING_LIMIT_MICRO_USD = 4_800;
/** More than a check takes: a picture of 512 × 512 is about 260 tokens, the question about 200. */
const CHECK_INPUT_TOKENS = 1_500;
const CHECK_ANSWER_TOKENS = 100;
const CHECK_TIMEOUT_MS = 2 * 60 * 1000;
/** Tries of one word or picture after each start of the app: every try can cost money. */
const TRIES = 3;
/** By the word and its texts, or by the id of a picture. */
const tries = new Map<string, number>();
const tried = (key: string) => tries.get(key) ?? 0;

/** How many known meanings a word of the naming call is offered. */
const KNOWN_LIMIT = 10;
const MEANING = /^[a-z][a-z0-9 ,'()-]{0,79}$/;
const SENTENCE_LENGTH = 200;

/** The meanings offered beside the right one while there are too few pictures. */
const SPARE_MEANINGS = [
  "apple (fruit)",
  "tree (plant)",
  "chair (seat)",
  "fish (animal)",
  "house (building)",
  "key (for a lock)",
  "shoe (footwear)",
  "cup (for drinking)",
  "car (vehicle)",
  "sun (star)",
];

// --- Words and their meanings --------------------------------------------------------------------

/** A word of «Словарь» whose meanings are still to be named. */
interface Unread {
  id: string;
  profileId: string;
  language: string;
  /** One of the Materials that gave the word. */
  materialId: string;
  /** With its article. */
  word: string;
  translation: string;
  example: string | null;
  /** Of the texts the meanings are read from. A new translation is read again. */
  hash: string;
  /** Its share of the naming calls so far. */
  namingMicroUsd: number;
}

/** `word_task.body` of a word. `pictures` is null until its meanings are named. */
interface Link {
  pictures: string[] | null;
  namingMicroUsd: number;
}

const triesKey = (word: Pick<Unread, "id" | "hash">) => `${word.id} ${word.hash}`;

/** The words with no answer about their pictures, of all Profiles or of `ids`. */
async function wordsToRead(env: Env, ids?: readonly string[]): Promise<Unread[]> {
  const d = drizzle(env.DB);
  const rows = await d
    .select({
      id: dictionaryWord.id,
      profileId: dictionaryWord.profileId,
      language: profile.language,
      bare: dictionaryWord.word,
      article: dictionaryWord.article,
      translation: dictionaryWord.translation,
      example: dictionaryWord.example,
      materialId: sql<string>`min(${dictionaryWordSource.materialId})`,
    })
    .from(dictionaryWord)
    .innerJoin(profile, eq(profile.id, dictionaryWord.profileId))
    .innerJoin(dictionaryWordSource, eq(dictionaryWordSource.wordId, dictionaryWord.id))
    .where(
      and(
        inArray(profile.language, TRAINER_LANGUAGES),
        // «Тренажёр» does not ask a word marked «Знаю».
        isNull(dictionaryWord.knownAt),
        // A word no «Конспект» lists is asked with hints only, never with pictures (ADR 0033).
        eq(dictionaryWord.extra, false),
        ids && inArray(dictionaryWord.id, [...ids]),
      ),
    )
    .groupBy(dictionaryWord.id)
    .orderBy(asc(dictionaryWord.profileId), asc(dictionaryWord.id));
  const links = await d
    .select({ wordId: wordTask.wordId, body: wordTask.body, hash: wordTask.sourceHash })
    .from(wordTask)
    .where(and(eq(wordTask.kind, KIND), ids && inArray(wordTask.wordId, [...ids])));
  const linked = new Map(links.map((l) => [l.wordId, l]));

  const out: Unread[] = [];
  for (const { bare, article, ...row } of rows) {
    const hash = await sha256Hex([row.language, bare, row.translation]);
    const link = linked.get(row.id);
    const body = link?.hash === hash ? (JSON.parse(link.body) as Link) : null;
    if (body?.pictures || tried(triesKey({ id: row.id, hash })) >= TRIES) continue;
    out.push({
      ...row,
      word: headword(bare, article),
      hash,
      namingMicroUsd: body?.namingMicroUsd ?? 0,
    });
  }
  return out;
}

/** The Tutor's answer. `number` is the number of a word in the request. */
const named = structured(
  "PictureMeanings",
  z.object({
    words: z.array(
      z.object({
        number: z.number().int(),
        meanings: z.array(
          z.object({ meaning: z.string(), sentence: z.string(), similar: z.array(z.string()) }),
        ),
      }),
    ),
  }),
);

interface Meaning {
  meaning: string;
  /** Empty for a known meaning. */
  sentence: string;
  similar: string[];
}

/** The meanings of one word as they are kept, or nothing when one of them cannot be used. */
function usable(found: readonly Meaning[], known: ReadonlySet<string>): Meaning[] | undefined {
  const out = new Map<string, Meaning>();
  for (const { meaning, sentence, similar } of found) {
    const name = meaning.trim().toLowerCase();
    const drawn = sentence.trim();
    // The picture service gets English only.
    const english = drawn !== "" && !/[^\p{Script=Latin}\p{N}\p{P}\p{Zs}]/u.test(drawn);
    if (!MEANING.test(name)) return undefined;
    if (!known.has(name) && (!english || drawn.length > SENTENCE_LENGTH)) return undefined;
    out.set(name, {
      meaning: name,
      sentence: drawn,
      similar: similar.map((l) => l.trim().toLowerCase()).filter(Boolean),
    });
  }
  return [...out.values()];
}

/** For each word, the meanings that have a picture and share a translation with it. */
async function knownMeanings(env: Env, words: readonly Unread[]): Promise<string[][]> {
  const rows = await drizzle(env.DB)
    .select({ meaning: picture.meaning, translations: picture.translations })
    .from(picture)
    .orderBy(picture.meaning);
  const known = rows.map((r) => ({
    meaning: r.meaning,
    means: new Set(JSON.parse(r.translations) as string[]),
  }));
  return words.map(({ translation }) => {
    const said = variants(translation);
    return known
      .filter((k) => said.some((v) => k.means.has(v)))
      .slice(0, KNOWN_LIMIT)
      .map((k) => k.meaning);
  });
}

const wordBlock = ({ word, translation, example }: Unread, known: string[], number: number) =>
  [
    `## Слово ${number}`,
    `Слово: ${word}`,
    `Перевод: ${translation}`,
    ...(example ? [`Пример: ${example}`] : []),
    ...(known.length > 0 ? [`Известные значения: ${known.join("; ")}`] : []),
  ].join("\n");

/** The naming call for these words, and the most it can cost. */
async function namingCall(env: Env, p: Playbook, words: readonly Unread[]) {
  const known = await knownMeanings(env, words);
  const messages: ChatMessage[] = [
    {
      role: "system",
      content: fill(
        p.file("content/tutor/pictures.md"),
        languageName(words[0]!.language as LanguageCode),
      ),
    },
    {
      role: "user",
      content: `Значения для рисунков.\n\n${words.map((w, i) => wordBlock(w, known[i]!, i + 1)).join("\n\n")}`,
    },
  ];
  const model = tutorModel(env);
  const format = named.responseFormat();
  const maxTokens = 2_000 + 300 * words.length;
  // A token is at least one character, so this is never less than what is billed.
  const highest = costMicroUsd(model.model, JSON.stringify([messages, format]).length, maxTokens);
  return { model, messages, format, maxTokens, highest, known: new Set(known.flat()) };
}

/** Records a call for the costs of the Team. The Material may be deleted while a model works. */
async function pay(env: Env, materialId: string, call: ModelCallRecord) {
  try {
    await recordCall(env, materialId, call);
  } catch (error) {
    console.error("Could not record a call about a picture", materialId, call, error);
  }
}

/** What the answer says about one word; `meanings` is absent when it says nothing usable. */
interface Answered {
  word: Unread;
  meanings?: Meaning[];
  namingMicroUsd: number;
}

/** Keeps the new meanings and links each word to its pictures. A deleted word is skipped. */
async function save(env: Env, edition: string, answered: readonly Answered[]): Promise<void> {
  const d = drizzle(env.DB);
  const left = await d
    .select({ id: dictionaryWord.id })
    .from(dictionaryWord)
    .where(
      inArray(
        dictionaryWord.id,
        answered.map((a) => a.word.id),
      ),
    );
  const kept = new Set(left.map((w) => w.id));
  for (const { word, meanings, namingMicroUsd } of answered) {
    if (!kept.has(word.id)) continue;
    const pictures: string[] = [];
    for (const { meaning, sentence, similar } of meanings ?? []) {
      if (sentence)
        await d
          .insert(picture)
          .values({
            id: crypto.randomUUID(),
            meaning,
            sentence,
            similar: JSON.stringify(similar),
            translations: "[]",
          })
          .onConflictDoNothing();
      const [row] = await d
        .select({ id: picture.id, translations: picture.translations })
        .from(picture)
        .where(eq(picture.meaning, meaning));
      if (!row) continue;
      const translations = new Set([
        ...(JSON.parse(row.translations) as string[]),
        ...variants(word.translation),
      ]);
      await d
        .update(picture)
        .set({ translations: JSON.stringify([...translations]) })
        .where(eq(picture.id, row.id));
      pictures.push(row.id);
    }
    const link: Link = { pictures: meanings ? pictures : null, namingMicroUsd };
    const text = {
      body: JSON.stringify(link),
      sourceHash: word.hash,
      playbookEdition: edition,
    };
    await d
      .insert(wordTask)
      .values({ id: await sha256Hex([word.id, KIND]), wordId: word.id, kind: KIND, ...text })
      .onConflictDoUpdate({ target: wordTask.id, set: text });
  }
}

/** One call of the Tutor about the words of one Profile. Throws when the model gives no answer. */
async function nameBatch(env: Env, ids: readonly string[]): Promise<void> {
  let words = await wordsToRead(env, ids);
  if (words.length === 0) return;
  for (const word of words) tries.set(triesKey(word), tried(triesKey(word)) + 1);
  const edition = await currentEdition(env);
  const p = await loadPlaybook(env, edition);
  let call = await namingCall(env, p, words);
  // A word whose naming would leave no money for one drawing and its check gets no picture.
  const service = drawingModel(env);
  const room =
    WORD_LIMIT_MICRO_USD - pictureCostMicroUsd(service.model) - highestCheckMicroUsd(env);
  const share = () => Math.ceil(call.highest / words.length);
  const spent = words.filter((w) => w.namingMicroUsd + share() > room);
  if (spent.length > 0) {
    await save(
      env,
      edition,
      spent.map((word) => ({ word, meanings: [], namingMicroUsd: word.namingMicroUsd })),
    );
    words = words.filter((w) => !spent.includes(w));
    if (words.length === 0) return;
    call = await namingCall(env, p, words);
  }

  const { model, messages, format, maxTokens, highest, known } = call;
  const { materialId } = words[0]!;
  const record = { step: "describePictures", model: model.model } as const;
  const answered = (cost: number, meanings: (number: number) => Meaning[] | undefined) =>
    words.map((word, i): Answered => {
      const found = meanings(i + 1);
      return {
        word,
        ...(found ? { meanings: found } : {}),
        namingMicroUsd: word.namingMicroUsd + Math.ceil(cost / words.length),
      };
    });
  let result;
  try {
    // Once only: a call with no answer may be billed, and only a refusal is tried again.
    result = await chat(model, messages, { json: format, maxTokens, retryRefusalsOnly: true });
  } catch (error) {
    if (!(error instanceof ModelUnavailable && error.refused)) {
      await pay(env, materialId, { ...record, costMicroUsd: highest });
      await save(
        env,
        edition,
        answered(highest, () => undefined),
      );
    }
    throw error;
  }
  const { inputTokens, outputTokens, reasoningTokens } = result;
  const cost =
    inputTokens || outputTokens ? costMicroUsd(model.model, inputTokens, outputTokens) : highest;
  await pay(env, materialId, {
    ...record,
    inputTokens,
    outputTokens,
    reasoningTokens,
    costMicroUsd: cost,
  });
  const read = named.read(result.text);
  const found = read.ok ? read.value.words : [];
  await save(
    env,
    edition,
    answered(cost, (number) => {
      const word = found.find((w) => w.number === number);
      return word && usable(word.meanings, known);
    }),
  );
}

// --- Drawings and checks ---------------------------------------------------------------------------

/**
 * The waiting pictures that can be worked on now, those with fewer drawings first. A picture is drawn
 * again only after each meaning of its words was drawn once.
 */
async function picturesDue(env: Env): Promise<string[]> {
  const d = drizzle(env.DB);
  const waiting = await d
    .select({ id: picture.id, drawings: picture.drawings, fileKey: picture.fileKey })
    .from(picture)
    .where(eq(picture.state, "waiting"))
    .orderBy(asc(picture.drawings), asc(picture.createdAt));
  if (waiting.length === 0) return [];
  const links = await d.all<{ wordId: string; pictureId: string }>(sql`
    select w.word_id as wordId, j.value as pictureId
    from word_task w, json_each(w.body, '$.pictures') j
    join dictionary_word d on d.id = w.word_id
    join profile p on p.id = d.profile_id
    where w.kind = ${KIND} and p.language in ${TRAINER_LANGUAGES} and d.known_at is null
      and exists (select 1 from dictionary_word_source s where s.word_id = w.word_id)`);
  const byWord = new Map<string, string[]>();
  const byPicture = new Map<string, string[]>();
  for (const { wordId, pictureId } of links) {
    byWord.set(wordId, [...(byWord.get(wordId) ?? []), pictureId]);
    byPicture.set(pictureId, [...(byPicture.get(pictureId) ?? []), wordId]);
  }
  const undrawn = new Set(waiting.filter((p) => p.drawings === 0).map((p) => p.id));
  return waiting
    .filter(({ id, drawings, fileKey }) => {
      const words = byPicture.get(id);
      if (!words || tried(id) >= TRIES) return false;
      if (fileKey !== null || drawings === 0) return true;
      return !words.some((wordId) => byWord.get(wordId)!.some((other) => undrawn.has(other)));
    })
    .map((p) => p.id);
}

export const hasPicturesToDraw = async (env: Env) =>
  (await wordsToRead(env)).length > 0 || (await picturesDue(env)).length > 0;

const highestCheckMicroUsd = (env: Env) =>
  costMicroUsd(pictureCheckModel(env).model, CHECK_INPUT_TOKENS, CHECK_ANSWER_TOKENS);

/** Adds to the money spent on a picture; a negative amount gives money back. */
async function add(env: Env, id: string, microUsd: number) {
  await drizzle(env.DB)
    .update(picture)
    .set({ spentMicroUsd: sql`${picture.spentMicroUsd} + ${microUsd}` })
    .where(eq(picture.id, id));
}

/**
 * Takes the highest price of a call before it is made. False when a word of this picture has not
 * `need` left: its pictures and its share of the naming calls count together.
 */
async function take(env: Env, id: string, price: number, need: number): Promise<boolean> {
  // One statement checks and takes, so two calls at once cannot share the same money.
  const taken = await drizzle(env.DB).run(sql`
    update picture set spent_micro_usd = spent_micro_usd + ${price}
    where id = ${id} and not exists (
      select 1 from word_task w
      where w.kind = ${KIND}
        and exists (select 1 from json_each(w.body, '$.pictures') where value = ${id})
        and (select sum(p.spent_micro_usd)
             from json_each(w.body, '$.pictures') j join picture p on p.id = j.value) + ${need}
          > min(${DRAWING_LIMIT_MICRO_USD},
                ${WORD_LIMIT_MICRO_USD} - json_extract(w.body, '$.namingMicroUsd')))`);
  return taken.meta.changes > 0;
}

type Picture = typeof picture.$inferSelect;

interface File {
  key: string;
  bytes: Uint8Array;
}

/** Draws a picture and stores its file. Nothing when its words are out of money. */
async function draw(env: Env, row: Picture, materialId: string): Promise<File | undefined> {
  const service = drawingModel(env);
  const price = pictureCostMicroUsd(service.model);
  // Money for the check is left too: a picture that cannot be checked is not drawn.
  if (!(await take(env, row.id, price, price + highestCheckMicroUsd(env)))) return undefined;
  const record = { step: "drawPicture", model: service.model, costMicroUsd: price } as const;
  let bytes;
  try {
    bytes = await drawImage(service, `${row.sentence} ${STYLE}`);
  } catch (error) {
    if (error instanceof ModelUnavailable && error.refused) await add(env, row.id, -price);
    else await pay(env, materialId, record);
    throw error;
  }
  await pay(env, materialId, record);
  const d = drizzle(env.DB);
  // Counted before the file is written: a drawing that is lost is one of the three too.
  await d
    .update(picture)
    .set({ drawings: row.drawings + 1 })
    .where(eq(picture.id, row.id));
  const key = `pictures/${crypto.randomUUID()}.jpg`;
  await objectStoreFor(env).write(key, bytes, "image/jpeg");
  await d.update(picture).set({ fileKey: key }).where(eq(picture.id, row.id));
  return { key, bytes };
}

/** The right meaning among three that do not look like it, in a random place. */
async function choicesFor(env: Env, { id, meaning, similar }: Picture): Promise<string[]> {
  const others = await drizzle(env.DB)
    .select({ meaning: picture.meaning, similar: picture.similar })
    .from(picture)
    .where(ne(picture.id, id))
    .orderBy(sql`random()`)
    .limit(20);
  const alike = (names: string, other: string) => looksLike(JSON.parse(names) as string[], other);
  const taken = new Set([noun(meaning)]);
  const choices: string[] = [];
  for (const other of [
    ...others,
    ...SPARE_MEANINGS.map((spare) => ({ meaning: spare, similar: "[]" })),
  ]) {
    if (choices.length === 3) break;
    if (taken.has(noun(other.meaning))) continue;
    if (alike(similar, other.meaning) || alike(other.similar, meaning)) continue;
    taken.add(noun(other.meaning));
    choices.push(other.meaning);
  }
  choices.splice(Math.floor(Math.random() * (choices.length + 1)), 0, meaning);
  return choices;
}

const pictureCheck = structured(
  "PictureCheck",
  z.object({ choice: z.number().int(), letters: z.boolean() }),
);

const checkPrompt = (choices: readonly string[]) =>
  [
    "Look at the picture. Which one of these does it show? Answer 0 when it shows none of them.",
    "Say also whether the picture has any letters or words.",
    "",
    ...choices.map((choice, i) => `${i + 1}. ${choice}`),
    "",
    'Answer only JSON: {"choice": 1, "letters": false}',
  ].join("\n");

function dataUrl(bytes: Uint8Array): string {
  let binary = "";
  // In parts: a call takes only so many arguments.
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:image/jpeg;base64,${btoa(binary)}`;
}

/** Whether the second model sees the meaning and no letters. Nothing when the words are out of money. */
async function check(
  env: Env,
  row: Picture,
  bytes: Uint8Array,
  materialId: string,
): Promise<boolean | undefined> {
  const model = pictureCheckModel(env);
  const highest = highestCheckMicroUsd(env);
  const choices = await choicesFor(env, row);
  if (!(await take(env, row.id, highest, highest))) return undefined;
  const record = { step: "checkPicture", model: model.model } as const;
  let result;
  try {
    result = await chat(
      model,
      [{ role: "user", content: checkPrompt(choices), image: dataUrl(bytes) }],
      {
        json: true,
        maxTokens: CHECK_ANSWER_TOKENS,
        timeoutMs: CHECK_TIMEOUT_MS,
        retryRefusalsOnly: true,
      },
    );
  } catch (error) {
    if (error instanceof ModelUnavailable && error.refused) await add(env, row.id, -highest);
    else await pay(env, materialId, { ...record, costMicroUsd: highest });
    throw error;
  }
  const { inputTokens, outputTokens } = result;
  const cost =
    inputTokens || outputTokens ? costMicroUsd(model.model, inputTokens, outputTokens) : highest;
  await add(env, row.id, cost - highest);
  await pay(env, materialId, { ...record, inputTokens, outputTokens, costMicroUsd: cost });
  const read = pictureCheck.read(result.text);
  if (!read.ok) throw new Error(`The check of a picture gave no answer: ${read.errors.join(" ")}`);
  return read.value.choice === choices.indexOf(row.meaning) + 1 && !read.value.letters;
}

/** Ends one drawing of a picture: keeps it, or deletes its file and leaves the meaning with none. */
async function settle(env: Env, id: string, state: Picture["state"], key: string | null) {
  await drizzle(env.DB)
    .update(picture)
    .set({ state, fileKey: state === "passed" ? key : null })
    .where(eq(picture.id, id));
  if (key && state !== "passed") await objectStoreFor(env).delete([key]);
}

/** One drawing of a picture, or the check of the drawing that waits for one. */
async function advance(env: Env, id: string): Promise<void> {
  const d = drizzle(env.DB);
  const [row] = await d.select().from(picture).where(eq(picture.id, id));
  // A Material that gave a word of this meaning pays. With no such word left, nobody does.
  const [payer] = await d.all<{ materialId: string | null }>(sql`
    select min(s.material_id) as materialId
    from word_task w, json_each(w.body, '$.pictures') j
    join dictionary_word_source s on s.word_id = w.word_id
    where w.kind = ${KIND} and j.value = ${id}`);
  if (row?.state !== "waiting" || !payer?.materialId) return;
  const stored = row.fileKey ? await objectStoreFor(env).readBytes(row.fileKey) : null;
  let file = stored ? { key: row.fileKey!, bytes: stored } : undefined;
  if (!file && row.drawings < DRAWINGS) file = await draw(env, row, payer.materialId);
  if (!file) return settle(env, id, "refused", row.fileKey);
  const passed = await check(env, row, file.bytes, payer.materialId);
  if (passed) return settle(env, id, "passed", file.key);
  const [after] = await d
    .select({ drawings: picture.drawings })
    .from(picture)
    .where(eq(picture.id, id));
  const over = passed === undefined || after!.drawings >= DRAWINGS;
  await settle(env, id, over ? "refused" : "waiting", file.key);
}

/**
 * The pictures of the words of one Profile, by the word. A picture that did not pass its check has no
 * file: it still tells what the word means.
 */
export async function wordPictures(
  d: DrizzleD1Database,
  profileId: string,
): Promise<Map<string, WordPicture[]>> {
  const rows = await d.all<Omit<WordPicture, "similar"> & { similar: string; wordId: string }>(sql`
    select w.word_id as wordId, p.id, p.meaning, p.similar,
      case p.state when 'passed' then p.file_key end as fileKey
    from word_task w
    join dictionary_word d on d.id = w.word_id
    join json_each(w.body, '$.pictures') j
    join picture p on p.id = j.value
    where w.kind = ${KIND} and d.profile_id = ${profileId}`);
  const found = new Map<string, WordPicture[]>();
  for (const { wordId, similar, ...rest } of rows) {
    const own = found.get(wordId) ?? [];
    own.push({ ...rest, similar: JSON.parse(similar) as string[] });
    found.set(wordId, own);
  }
  return found;
}

// --- The job -------------------------------------------------------------------------------------

/** A step is never retried: a later run takes a failed item again. */
const ONCE = { retries: { limit: 0, delay: 0 } };

/**
 * Names the meanings of every new or changed word, then draws and checks every waiting picture, one
 * durable step for each call of the Tutor and for each drawing. Each meaning gets its first drawing
 * before any gets a second one. It does not throw on a failure, so one item does not stop the others.
 */
export async function drawWordPictures(env: Env, step: Pick<WorkflowStep, "do">): Promise<void> {
  const batches = await step.do("words without pictures", async () =>
    batched(await wordsToRead(env)),
  );
  for (const ids of batches)
    await step.do(`meanings of ${ids[0]}`, ONCE, async () => {
      try {
        await nameBatch(env, ids);
      } catch (error) {
        console.error("Could not name the meanings of words", ids, error);
      }
    });
  const failed = new Set<string>();
  for (let round = 1; round <= DRAWINGS; round++) {
    const due = await step.do(`pictures of round ${round}`, async () =>
      (await picturesDue(env)).filter((id) => !failed.has(id)),
    );
    for (const id of due) {
      const done = await step.do(`picture ${id}, round ${round}`, ONCE, async () => {
        try {
          await advance(env, id);
          tries.delete(id);
          return true;
        } catch (error) {
          tries.set(id, tried(id) + 1);
          console.error("Could not make a picture", id, error);
          return false;
        }
      });
      if (!done) failed.add(id);
    }
  }
}
