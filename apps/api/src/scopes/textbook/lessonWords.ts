// The words of a lesson for «Словарь» (ADR 0033, 0059): the writer of «Конспект» answers them with it
// (ADR 0044), and the lesson model is asked for them only when that answer is gone. Code removes
// what breaks a rule and keeps at most 50 new words of the lesson; its «Слова» shows the same words.
// The words go into the Dictionary in the write of the Textbook edit (textbook.ts); after a failed
// word step, «Повторить» writes them alone.
import type { DigestDraft, LessonWord } from "@airepetitor/flows";
import { cyrillicToLatin } from "@airepetitor/formats/serbian";
import { eq } from "drizzle-orm";
import { type DrizzleD1Database, drizzle } from "drizzle-orm/d1";
import { z } from "zod";
import type {
  Digest,
  LanguageCode,
  LessonWordAnswer,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import { dictionaryWordSource, material, materialDigest, profile } from "../../db/schema.ts";
import { isBasicVerb } from "../../shared/basicVerbs.ts";
import type { Env } from "../../shared/env.ts";
import { heardOnly } from "../../shared/heardOnly.ts";
import { lessonModel } from "../../shared/models/roles.ts";
import { structured } from "../../shared/structured.ts";
import {
  type SourceInput,
  askStructured,
  digestText,
  lessonWordSchema,
  loadInput,
  readDigest,
  sourcesBlock,
  wordList,
  wordRules,
} from "../digest/index.ts";
import { embeddedPlaybook, withVariants } from "../playbook/index.ts";
import {
  type DictionaryRows,
  addWordStatements,
  bareWord,
  chosenTopic,
  dictionaryStatements,
  folded,
  holdsKey,
  knownWordsOf,
  linkStatements,
  listedKeys,
  nameKeys,
} from "./dictionary.ts";
import { articlesOf, cleanLessonWord } from "./wordFields.ts";

/** The answer of the word step: the words of the lesson. */
export const wordsShape = structured<{ words: LessonWordAnswer[] }>(
  "lesson_words",
  z.object({ words: z.array(lessonWordSchema) }),
);

/** A lesson gives «Словарь» at most so many new words. */
export const MAX_NEW_WORDS = 50;

/** The key of a word of a lesson, as the Dictionary holds it. */
const keyOf = ({ word, article }: Pick<LessonWord, "word" | "article">) =>
  folded(bareWord(word, article));

/**
 * What the model reads to collect the words: it gives the fields of the words of «Слова». The run of
 * the word set of «Словарь» sends the same.
 */
export const wordsPrompt = (
  language: LanguageCode,
  digest: Digest,
  sources: Parameters<typeof sourcesBlock>[0],
) => ({
  system: wordRules(language, withVariants(embeddedPlaybook(), "content/tutor/words.md")),
  user: [
    `# Конспект материала\n\n${digestText(digest)}`,
    sourcesBlock(sources),
    "Дайте только слова из раздела «Слова» Конспекта, каждое из них. Других слов не берите.",
  ].join("\n\n"),
});

/**
 * The words of the model as they go on: without empty ones, repeats and the simplest verbs, each with
 * the fields that pass the rules.
 */
function lessonWords(
  items: readonly LessonWordAnswer[],
  language: LanguageCode,
  digest: Digest,
  sources: readonly SourceInput[],
): LessonWord[] {
  const texts = sources.map((s) => s.text);
  const isHeardOnly = heardOnly(language, sources);
  const seen = new Set<string>();
  return items.flatMap((item) => {
    const word = bareWord(item.word, item.article);
    const key = folded(word);
    if (!word || !item.translation.trim() || seen.has(key)) return [];
    // With no part of speech and no article, a basic verb is taken for one.
    const verb = item.partOfSpeech ? item.partOfSpeech === "verb" : !item.article;
    if (verb && isBasicVerb(word, language)) return [];
    seen.add(key);
    return [cleanLessonWord(item, language, digest, texts, isHeardOnly)];
  });
}

/**
 * The words of the «Слова» list of a «Конспект», which go into «Словарь» when the word step failed.
 * The job of verbForms.ts gives their verbs a form later.
 */
export function digestWords(digest: Digest, language: LanguageCode): LessonWord[] {
  const seen = new Set<string>();
  return digest.words.flatMap(({ word, translation, note, group }) => {
    const plain = word.replace(/[*_]/g, "").normalize("NFC").trim();
    const written = language === "sr" ? cyrillicToLatin(plain) : plain;
    const article = articlesOf(language).find((a) => bareWord(written, a) !== bareWord(written));
    const bare = bareWord(written, article);
    const key = folded(bare);
    if (!bare || !translation.trim() || seen.has(key)) return [];
    if (!article && isBasicVerb(bare, language)) return [];
    seen.add(key);
    return [
      {
        word: bare,
        translation: translation.trim(),
        ...(article ? { article } : {}),
        ...(note ? { note } : {}),
        ...(group ? { group } : {}),
      },
    ];
  });
}

/**
 * The new words of a lesson: those that «Словарь» does not have from other lessons (`known`, their
 * keys), the first `MAX_NEW_WORDS` in the order given, the most important first. `used` are the keys
 * of the known words among them. A word with its preposition is one pair when «Словарь» has a line
 * for the pair, e.g. «dejar de».
 */
export function newWords(words: readonly LessonWord[], known: ReadonlySet<string>) {
  const used = new Set<string>();
  const fresh = words.filter((w) => {
    const key = keyOf(w);
    const pair = w.preposition ? `${key} ${folded(w.preposition)}` : "";
    const held = known.has(pair) ? pair : key;
    if (!known.has(held)) return true;
    used.add(held);
    return false;
  });
  return { words: fresh.slice(0, MAX_NEW_WORDS), used };
}

const wordKeys = (words: DictionaryRows["words"]) => new Set(words.map((w) => folded(w.wordKey)));

/**
 * What the words of a lesson change at the end, for one D1 batch: the new words and «Слова» of its
 * «Конспект» with them, and the known words that it uses, which the writer named (`named`) or gave
 * again. `links` mark the lesson on those that a lesson uploaded before it has.
 */
export function lessonChange(
  d: DrizzleD1Database,
  {
    rows,
    links,
    materialId,
    language,
    digest,
    words,
    named,
  }: {
    rows: DictionaryRows;
    /** The answers of `linkStatements`. */
    links: Parameters<typeof knownWordsOf>[2];
    materialId: string;
    language: LanguageCode;
    digest: Digest;
    words: readonly LessonWord[];
    named: readonly string[];
  },
) {
  const { known, earlier } = knownWordsOf(materialId, rows.words, links);
  const fresh = newWords(words, wordKeys(known));
  const keys = new Set([...nameKeys(named, language), ...fresh.used]);
  const used = known.filter((w) => holdsKey(keys, folded(w.wordKey), w.preposition));
  return {
    words: fresh.words,
    digest: { ...digest, words: wordList(fresh.words) },
    used,
    links: used
      .filter((w) => earlier.has(w.id))
      .map((w) =>
        d.insert(dictionaryWordSource).values({ wordId: w.id, materialId }).onConflictDoNothing(),
      ),
  };
}

/** The words of «Словарь» that a lesson has from other lessons, as stored. */
async function loadKnown(env: Env, materialId: string) {
  const d = drizzle(env.DB);
  const [row] = await d
    .select({ profileId: material.profileId })
    .from(material)
    .where(eq(material.id, materialId));
  if (!row) throw new Error(`Material ${materialId} not found`);
  const [, words, ...links] = await d.batch([
    ...dictionaryStatements(d, row.profileId),
    ...linkStatements(d, materialId),
  ]);
  return knownWordsOf(materialId, words, links).known;
}

/** The known words, which the writer of «Конспект» names and does not write again. */
export async function knownWords(env: Env, materialId: string): Promise<string[]> {
  const known = await loadKnown(env, materialId);
  // One order, so the fix of a draft reads the same request as the writing call.
  return known.toSorted((a, b) => a.wordKey.localeCompare(b.wordKey)).map((w) => w.word);
}

/** The new words of the lesson words of a draft, which «Слова» of its «Конспект» shows. */
export async function keptWords(
  env: Env,
  materialId: string,
  draft: DigestDraft,
): Promise<LessonWord[]> {
  const { sources, languageCode } = await loadInput(env, materialId);
  const words = lessonWords(draft.lessonWords, languageCode, draft, sources);
  return newWords(words, wordKeys(await loadKnown(env, materialId))).words;
}

/** The stored Digest of a Material, with its Profile and the language of the Profile. */
async function loadLesson(env: Env, materialId: string) {
  const [row] = await drizzle(env.DB)
    .select({
      profileId: material.profileId,
      language: profile.language,
      digest: materialDigest.digest,
      redoDigest: material.redoDigest,
    })
    .from(materialDigest)
    .innerJoin(material, eq(material.id, materialDigest.materialId))
    .innerJoin(profile, eq(profile.id, material.profileId))
    .where(eq(materialDigest.materialId, materialId));
  if (!row) throw new Error(`Material ${materialId} has no Digest`);
  return {
    profileId: row.profileId,
    language: row.language as LanguageCode,
    // A redo collects the words of its new Digest, which is not in place yet.
    digest: readDigest(row.redoDigest ?? row.digest),
  };
}

/**
 * The words of the lesson: those of the writer's answer, or, when there is no such answer, as after
 * a restart, those of «Слова» with the fields the lesson model finds now. Null when the model
 * failed.
 */
export async function collectWords(
  env: Env,
  materialId: string,
  answered: readonly LessonWordAnswer[] | null,
): Promise<LessonWord[] | null> {
  const { sources, languageCode: language, digestJson } = await loadInput(env, materialId);
  if (!digestJson) throw new Error(`Material ${materialId} has no Digest`);
  const digest = readDigest(digestJson);
  if (answered) return lessonWords(answered, language, digest, sources);
  const listed = digestWords(digest, language);
  if (!listed.length) return [];
  const prompt = wordsPrompt(language, digest, sources);
  try {
    const answer = await askStructured(
      env,
      lessonModel(env),
      materialId,
      "collectWords",
      wordsShape,
      "слов урока",
      prompt.system,
      prompt.user,
    );
    const found = new Map(
      lessonWords(answer.words, language, digest, sources).map((w) => [keyOf(w), w]),
    );
    return listed.map((w) => ({ ...found.get(keyOf(w)), ...w }));
  } catch (error) {
    console.error("The lesson model could not collect the words", materialId, error);
    return null;
  }
}

/**
 * Adds the words of a lesson whose Textbook edit went in without them, and «Слова» of its «Конспект»
 * with them. `named` are the known words the writer named. A run again adds nothing: it reads what
 * the first one wrote.
 */
export async function saveWords(
  env: Env,
  materialId: string,
  words: readonly LessonWord[],
  named: readonly string[],
): Promise<void> {
  const d = drizzle(env.DB);
  const { profileId, language, digest } = await loadLesson(env, materialId);
  const [topics, stored, ...links] = await d.batch([
    ...dictionaryStatements(d, profileId),
    ...linkStatements(d, materialId),
  ]);
  const rows = { topics, words: stored };
  const change = lessonChange(d, {
    rows,
    links,
    materialId,
    language,
    digest,
    words,
    named,
  });
  await d.batch([
    d
      .update(materialDigest)
      .set({ digest: JSON.stringify(change.digest) })
      .where(eq(materialDigest.materialId, materialId)),
    ...addWordStatements(
      d,
      rows,
      change.words.map((w) => ({ ...w, topic: chosenTopic(w.topic), materialIds: [materialId] })),
      { profileId, listed: listedKeys(change.digest, language) },
    ),
    ...change.links,
  ]);
}
