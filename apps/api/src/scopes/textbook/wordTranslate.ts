// The translation of a word that a Learner taps in «Конспект» or «Учебник»: the stored answer, the
// meaning the app already has for a word that stands alone on its line, or one short call of the
// Tutor model (content/tutor/word-translate.md). With no answer, «Словарь» gives the usual meaning.
// An answer is stored for each Profile, line and place of the word, so it is paid for once.
import { phraseStarts } from "@airepetitor/formats/phrases";
import { lineWords } from "@airepetitor/formats/tapped-words";
import { and, asc, eq, inArray, or, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { WordTranslationAnswer as AnswerSchema } from "../../../../../libs/contract/src/models/models.zod.ts";
import type {
  LanguageCode,
  WordTranslateRequest,
  WordTranslation,
  WordTranslationAnswer,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import {
  dictionaryWord,
  dictionaryWordSource,
  material,
  materialDigest,
  profile,
  textbookAngle,
  textbookEntrySource,
  wordTranslation,
} from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import { ModelUnavailable, chat } from "../../shared/models/chat.ts";
import { tutorModel } from "../../shared/models/roles.ts";
import { TRANSLATE_CLOSED, TRANSLATE_FAILED, TRANSLATE_LIMIT } from "../../shared/reasons.ts";
import { structured } from "../../shared/structured.ts";
import { fill, readDigest } from "../digest/index.ts";
import { costMicroUsd, recordCall } from "../economy/index.ts";
import { embeddedPlaybook, withVariants } from "../playbook/index.ts";
import { languageName } from "../profiles/index.ts";
import { classLessonsClosed } from "./closedLessons.ts";
import { bareWord, folded, holdsKey, nameKeys, titleKey } from "./dictionary.ts";
import { readyTables } from "./readyTables.ts";
import { verbLanguage } from "./verbLanguages.ts";
import { articlesOf } from "./wordFields.ts";

/** Calls of the model for the words of a Profile between two midnights UTC. */
export const DAY_LIMIT = 200;
/** The Learner waits for the window, so one attempt is short. */
const CALL_TIMEOUT_MS = 10 * 1000;
/** Room for the answer about one word. */
const MAX_TOKENS = 1_000;

const shape = structured<WordTranslationAnswer>("WordTranslation", AnswerSchema);

type Line = typeof dictionaryWord.$inferSelect;

/** A lesson that a tapped word stands in, with its stored «Конспект». */
interface Lesson {
  id: string;
  digest: string | null;
}

/** Where a tapped word stands: its lesson, or all lessons of its rule, the first uploaded first. */
export interface TapSource {
  language: LanguageCode;
  /** The notebook takes no change. */
  readOnly: boolean;
  lessons: [Lesson, ...Lesson[]];
}

/** The lessons of the «Конспект» or of the «Учебник» rule that a request names. */
export async function tapSource(
  env: Env,
  userId: string,
  profileId: string,
  { materialId, entryId }: { materialId?: string; entryId?: string },
): Promise<TapSource | "notFound" | "badRequest"> {
  if (!materialId === !entryId) return "badRequest";
  const d = drizzle(env.DB);
  const [owned] = await d
    .select({ language: profile.language, readOnly: profile.readOnly })
    .from(profile)
    .where(and(eq(profile.id, profileId), eq(profile.userId, userId)));
  if (!owned) return "notFound";
  const named = materialId
    ? eq(material.id, materialId)
    : or(
        inArray(
          material.id,
          d
            .select({ id: textbookEntrySource.materialId })
            .from(textbookEntrySource)
            .where(eq(textbookEntrySource.entryId, entryId!)),
        ),
        inArray(
          material.id,
          d
            .select({ id: textbookAngle.materialId })
            .from(textbookAngle)
            .where(eq(textbookAngle.entryId, entryId!)),
        ),
      );
  // A lesson or a rule of another Profile has no lesson of this one.
  const [first, ...rest] = await d
    .select({ id: material.id, digest: materialDigest.digest })
    .from(material)
    .leftJoin(materialDigest, eq(materialDigest.materialId, material.id))
    .where(and(eq(material.profileId, profileId), named))
    .orderBy(asc(material.createdAt));
  if (!first) return "notFound";
  return {
    language: owned.language as LanguageCode,
    readOnly: owned.readOnly,
    lessons: [first, ...rest],
  };
}

/** The word number `position` of a line, with the line as answers are stored by it. */
export function tappedWord(phrase: string, position: number) {
  const key = phrase.normalize("NFC").trim().replace(/\s+/g, " ");
  const word = lineWords(key)[position];
  return word && { key, position, ...word };
}

type Tap = NonNullable<ReturnType<typeof tappedWord>>;

const sameWord = (profileId: string, tap: Tap) =>
  and(
    eq(wordTranslation.profileId, profileId),
    eq(wordTranslation.phraseKey, tap.key),
    eq(wordTranslation.wordPosition, tap.position),
  );

/** The answer stored for this place of the word, if the Profile has one. */
export async function storedAnswer(
  env: Env,
  profileId: string,
  tap: Tap,
): Promise<WordTranslationAnswer | undefined> {
  const [row] = await drizzle(env.DB)
    .select({ answer: wordTranslation.answer })
    .from(wordTranslation)
    .where(sameWord(profileId, tap));
  return row?.answer ? (JSON.parse(row.answer) as WordTranslationAnswer) : undefined;
}

async function keep(
  env: Env,
  profileId: string,
  materialId: string,
  tap: Tap,
  answer: WordTranslationAnswer,
) {
  const json = JSON.stringify(answer);
  await drizzle(env.DB)
    .insert(wordTranslation)
    .values({
      id: crypto.randomUUID(),
      profileId,
      materialId,
      phraseKey: tap.key,
      wordPosition: tap.position,
      answer: json,
    })
    .onConflictDoUpdate({
      target: [wordTranslation.profileId, wordTranslation.phraseKey, wordTranslation.wordPosition],
      set: { answer: json },
    });
}

/**
 * The line of «Словарь» that holds the word of an answer. A pair needs a line of its own, or a line
 * of its first word with that preposition: the line of the first word alone is another word.
 */
export function lineOf(
  words: readonly Line[],
  { base, article, pair }: Pick<WordTranslationAnswer, "base" | "article" | "pair">,
): Line | undefined {
  const key = folded(bareWord(base, article));
  return words.find((w) =>
    pair ? holdsKey(new Set([key]), folded(w.wordKey), w.preposition) : folded(w.wordKey) === key,
  );
}

/** What the window shows of an answer. */
function shownAnswer(
  state: "translated" | "usual",
  { shown, base, article, translation, formNote, pair }: WordTranslationAnswer,
  words: readonly Line[],
): WordTranslation {
  const bare = bareWord(base, article);
  const changed = folded(bareWord(shown, article)) !== folded(bare);
  return {
    state,
    shown,
    base: bare,
    ...(article ? { article } : {}),
    translation,
    ...(changed && formNote ? { formNote } : {}),
    inDictionary: !!lineOf(words, { base, article, pair }),
  };
}

/**
 * The meaning that «Слова» of the lesson or «Словарь» has for a word that is the whole of its line,
 * with at most its article. Such a word has no context for a model to read.
 */
function loneAnswer(
  tap: Tap,
  { language, lessons }: TapSource,
  words: readonly Line[],
): WordTranslationAnswer | undefined {
  // Russian beside the word is context too.
  if (/\p{Script=Cyrillic}/u.test(tap.key)) return undefined;
  const all = lineWords(tap.key);
  const article = all.length === 2 && tap.position === 1 ? all[0]!.word : undefined;
  if (all.length > (article ? 2 : 1)) return undefined;
  if (article && !articlesOf(language).includes(folded(article))) return undefined;

  const key = folded(tap.word);
  for (const { digest } of lessons) {
    const listed = digest
      ? readDigest(digest).words.find((w) => nameKeys([w.word], language).has(key))
      : undefined;
    if (!listed) continue;
    const written = listed.word.replace(/[*_]/g, "").trim();
    const own = article ?? articlesOf(language).find((a) => bareWord(written, a) !== written);
    return {
      shown: tap.word,
      base: bareWord(written, own),
      ...(own ? { article: own } : {}),
      translation: listed.translation,
    };
  }
  const line = words.find((w) => folded(w.wordKey) === key);
  return (
    line && {
      shown: tap.word,
      base: line.word,
      ...(line.article ? { article: line.article } : {}),
      translation: line.translation,
    }
  );
}

/** The line of «Словарь» for a word as written, else for the verb that it is a form of. */
async function usualLine(
  env: Env,
  language: LanguageCode,
  words: readonly Line[],
  tapped: string,
): Promise<Line | undefined> {
  const key = folded(tapped);
  const written = words.find((w) => folded(w.wordKey) === key);
  if (written) return written;
  const rules = verbLanguage(language);
  if (!rules) return undefined;
  const verbs = words.filter((w) => w.partOfSpeech === "verb");
  const tables = await readyTables(
    env,
    language,
    verbs.map((w) => w.wordKey),
  );
  // A form stands with its helpers, e.g. «me pongo»: its longest word is the verb.
  const verbOf = (form: string) =>
    lineWords(folded(form))
      .map((w) => w.word)
      .sort((a, b) => b.length - a.length)[0];
  return verbs.find((verb) => {
    const ready = tables(verb.wordKey, titleKey(verb.translation));
    return (
      !!ready &&
      Object.keys(ready.table).some((row) =>
        rules
          .exampleForms(ready.table, row)
          .some((form) => folded(form).includes(key) && verbOf(form) === key),
      )
    );
  });
}

/** Takes a place among the calls of the day, in one statement; false when none is left. */
async function claim(env: Env, profileId: string, materialId: string, tap: Tap) {
  const now = Date.now();
  const midnight = now - (now % 86_400_000);
  const today = sql`(select coalesce(sum(${wordTranslation.calls}), 0) from ${wordTranslation} where ${wordTranslation.profileId} = ${profileId} and ${wordTranslation.createdAt} >= ${midnight})`;
  const taken = await drizzle(env.DB).run(
    sql`insert into ${wordTranslation} (id, profile_id, material_id, phrase_key, word_position, calls, created_at) select ${crypto.randomUUID()}, ${profileId}, ${materialId}, ${tap.key}, ${tap.position}, 1, ${now} where ${today} < ${DAY_LIMIT} on conflict (profile_id, phrase_key, word_position) do update set calls = case when created_at >= ${midnight} then calls + 1 else 1 end, created_at = ${now}, material_id = ${materialId}`,
  );
  return taken.meta.changes > 0;
}

/**
 * The answer of the model as it is used: the words it translates stand in the line and hold the
 * tapped one, else they are the tapped word. Nothing when it names no word or no translation.
 */
function checked(answer: WordTranslationAnswer, tap: Tap): WordTranslationAnswer | undefined {
  const base = answer.base.trim();
  const translation = answer.translation.trim();
  if (!base || !translation) return undefined;
  const written = answer.shown.normalize("NFC").trim();
  const holds = phraseStarts(tap.key, written).some(
    (at) => at <= tap.start && tap.start + tap.word.length <= at + written.length,
  );
  return { ...answer, shown: holds ? written : tap.word, base, translation };
}

/** One call of the Tutor model; nothing when it gives no answer that can be read. */
async function ask(
  env: Env,
  materialId: string,
  language: LanguageCode,
  tap: Tap,
  { topic, translation }: WordTranslateRequest,
): Promise<WordTranslationAnswer | undefined> {
  // The built-in Playbook: older Editions have no instruction for this step.
  const system = fill(
    withVariants(embeddedPlaybook(), "content/tutor/word-translate.md"),
    languageName(language),
  );
  const user = [
    ...(topic ? [`Тема урока: ${topic}`] : []),
    `Строка: ${tap.key}`,
    ...(translation ? [`Перевод строки: ${translation}`] : []),
    `Нажатое слово: «${tap.word}», номер ${tap.position + 1} среди слов латиницей.`,
  ].join("\n");
  const model = tutorModel(env);
  const format = shape.responseFormat();
  const record = { step: "translateWord" as const, model: model.model };
  try {
    const answer = await chat(
      model,
      [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      {
        json: format,
        maxTokens: MAX_TOKENS,
        temperature: 0,
        timeoutMs: CALL_TIMEOUT_MS,
        retryRefusalsOnly: true,
        retries: 1,
      },
    );
    await recordCall(env, materialId, {
      ...record,
      inputTokens: answer.inputTokens,
      outputTokens: answer.outputTokens,
      reasoningTokens: answer.reasoningTokens,
      costMicroUsd: costMicroUsd(model.model, answer.inputTokens, answer.outputTokens, answer),
    });
    const read = shape.read(answer.text);
    if (read.ok) return checked(read.value, tap);
    console.warn("A word translation that cannot be read", materialId, read.errors);
  } catch (error) {
    if (!(error instanceof ModelUnavailable)) throw error;
    console.warn("No word translation from the model", materialId, error.message);
    // The provider may bill a call that gave nothing: it is written at the most it can cost.
    if (!error.refused) {
      const inputTokens = Math.ceil((system + user + JSON.stringify(format.schema)).length / 2);
      await recordCall(env, materialId, {
        ...record,
        costMicroUsd: costMicroUsd(model.model, inputTokens, MAX_TOKENS),
      });
    }
  }
  return undefined;
}

/** The lessons that gave a line of «Словарь». */
async function lessonsOf(env: Env, wordId: string): Promise<string[]> {
  const rows = await drizzle(env.DB)
    .select({ materialId: dictionaryWordSource.materialId })
    .from(dictionaryWordSource)
    .where(eq(dictionaryWordSource.wordId, wordId));
  return rows.map((r) => r.materialId);
}

/** The translation of a tapped word of the Profile. */
export async function translateWord(
  env: Env,
  userId: string,
  profileId: string,
  request: WordTranslateRequest,
): Promise<WordTranslation | "notFound" | "badRequest"> {
  const tap = tappedWord(request.phrase, request.position);
  if (!tap) return "badRequest";
  const source = await tapSource(env, userId, profileId, request);
  if (typeof source === "string") return source;
  const words = await drizzle(env.DB)
    .select()
    .from(dictionaryWord)
    .where(eq(dictionaryWord.profileId, profileId));
  const stored = await storedAnswer(env, profileId, tap);
  if (stored) return shownAnswer("translated", stored, words);

  // The cost of the call counts on this lesson, and the answer goes with it.
  const lesson = source.lessons[0].id;
  const lone = loneAnswer(tap, source, words);
  if (lone) {
    await keep(env, profileId, lesson, tap, lone);
    return shownAnswer("translated", lone, words);
  }
  const isClosed = await classLessonsClosed(env, profileId);
  let closed = isClosed(source.lessons.map((l) => l.id));
  let usual: Line | undefined;
  if (closed) {
    usual = await usualLine(env, source.language, words, tap.word);
    // A word that an open lesson also holds keeps all help.
    closed = !usual || isClosed(await lessonsOf(env, usual.id));
  }

  const taken = !closed && (await claim(env, profileId, lesson, tap));
  const answer = taken ? await ask(env, lesson, source.language, tap, request) : undefined;
  if (answer) {
    await keep(env, profileId, lesson, tap, answer);
    return shownAnswer("translated", answer, words);
  }
  usual ??= await usualLine(env, source.language, words, tap.word);
  if (usual)
    return shownAnswer(
      "usual",
      {
        shown: tap.word,
        base: usual.word,
        ...(usual.article ? { article: usual.article } : {}),
        translation: usual.translation,
      },
      words,
    );
  if (closed) return { state: "closed", shown: tap.word, text: TRANSLATE_CLOSED };
  return {
    state: taken ? "failed" : "limit",
    shown: tap.word,
    text: taken ? TRANSLATE_FAILED : TRANSLATE_LIMIT,
  };
}
