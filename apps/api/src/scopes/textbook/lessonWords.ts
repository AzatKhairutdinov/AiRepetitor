// The words of a lesson for «Словарь» (ADR 0033): the writer of «Конспект» answers them with it
// (ADR 0044), and the lesson model is asked for them only when that answer is gone. Code removes
// what breaks a rule. The words go into the Dictionary in the write of the Textbook edit
// (textbook.ts); after a failed word step, «Повторить» writes them alone.
import type { LessonWord } from "@airepetitor/flows";
import { cyrillicToLatin } from "@airepetitor/formats/serbian";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { z } from "zod";
import type {
  Digest,
  LanguageCode,
  LessonWordAnswer,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import { material, materialDigest, profile } from "../../db/schema.ts";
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
  sourcesBlock,
  wordRules,
} from "../digest/index.ts";
import {
  addWordStatements,
  bareWord,
  chosenTopic,
  dictionaryStatements,
  folded,
  listedKeys,
} from "./dictionary.ts";
import { articlesOf, cleanLessonWord } from "./wordFields.ts";

/** The answer of the word step: the words of the lesson. */
export const wordsShape = structured<{ words: LessonWordAnswer[] }>(
  "lesson_words",
  z.object({ words: z.array(lessonWordSchema) }),
);

/** What the model reads to collect the words. The run of the word set of «Словарь» sends the same. */
export const wordsPrompt = (
  language: LanguageCode,
  digest: Digest,
  sources: Parameters<typeof sourcesBlock>[0],
) => ({
  system: wordRules(language),
  user: [`# Конспект материала\n\n${digestText(digest)}`, sourcesBlock(sources)].join("\n\n"),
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
  return digest.words.flatMap(({ word, translation }) => {
    const plain = word.replace(/[*_]/g, "").normalize("NFC").trim();
    const written = language === "sr" ? cyrillicToLatin(plain) : plain;
    const article = articlesOf(language).find((a) => bareWord(written, a) !== bareWord(written));
    const bare = bareWord(written, article);
    const key = folded(bare);
    if (!bare || !translation.trim() || seen.has(key)) return [];
    if (!article && isBasicVerb(bare, language)) return [];
    seen.add(key);
    return [{ word: bare, translation: translation.trim(), ...(article ? { article } : {}) }];
  });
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
    digest: JSON.parse(row.redoDigest ?? row.digest) as Digest,
  };
}

/**
 * The words of the lesson: those of the writer's answer, or, when there is no such answer, as after
 * a restart, those the lesson model finds now. Null when the model failed.
 */
export async function collectWords(
  env: Env,
  materialId: string,
  answered: readonly LessonWordAnswer[] | null,
): Promise<LessonWord[] | null> {
  const { sources, languageCode: language, digestJson } = await loadInput(env, materialId);
  if (!digestJson) throw new Error(`Material ${materialId} has no Digest`);
  const digest = JSON.parse(digestJson) as Digest;
  if (answered) return lessonWords(answered, language, digest, sources);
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
    return lessonWords(answer.words, language, digest, sources);
  } catch (error) {
    console.error("The lesson model could not collect the words", materialId, error);
    return null;
  }
}

/**
 * Adds the words of a lesson whose Textbook edit went in without them. A run again adds nothing:
 * it reads what the first one wrote.
 */
export async function saveWords(
  env: Env,
  materialId: string,
  words: readonly LessonWord[],
): Promise<void> {
  const d = drizzle(env.DB);
  const { profileId, language, digest } = await loadLesson(env, materialId);
  const [topics, known] = await d.batch(dictionaryStatements(d, profileId));
  const [first, ...rest] = addWordStatements(
    d,
    { topics, words: known },
    words.map((w) => ({ ...w, topic: chosenTopic(w.topic), materialIds: [materialId] })),
    { profileId, listed: listedKeys(digest, language) },
  );
  if (first) await d.batch([first, ...rest]);
}
