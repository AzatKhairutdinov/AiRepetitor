// The words of a lesson for «Словарь» (ADR 0033): the Tutor collects them from the Digest and the
// Source texts, the Methodologist reads the list once, and code removes what breaks a rule. Nothing
// is rewritten. The words go into the Dictionary in the write of the Textbook edit (textbook.ts);
// after a failed word step, «Повторить» writes them alone.
import type { LessonWord } from "@airepetitor/flows";
import { cyrillicToLatin } from "@airepetitor/formats/serbian";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { z } from "zod";
import type { Digest, LanguageCode } from "../../../../../libs/contract/src/server/api.schemas.ts";
import { material, materialDigest, profile } from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import { parseJson } from "../../shared/models/chat.ts";
import { methodologistModel } from "../../shared/models/roles.ts";
import { structured } from "../../shared/structured.ts";
import {
  METHODOLOGIST_MAX_TOKENS,
  type SourceInput,
  ask,
  askStructured,
  digestText,
  fill,
  loadInput,
  sourcesBlock,
} from "../digest/index.ts";
import { embeddedPlaybook } from "../playbook/index.ts";
import { languageName } from "../profiles/index.ts";
import { BASIC_VERBS, isBasicVerb } from "./basicVerbs.ts";
import {
  addWordStatements,
  bareWord,
  chosenTopic,
  dictionaryStatements,
  folded,
  listedKeys,
} from "./dictionary.ts";
import {
  type ModelLessonWord,
  articlesOf,
  cleanLessonWord,
  heardOnly,
  modelLessonWordSchema,
} from "./wordFields.ts";

/** The answer of the Tutor: the words of the lesson. */
export const wordsShape = structured(
  "lesson_words",
  z.object({ words: z.array(modelLessonWordSchema) }),
);

/** The instruction from the current Playbook: the Editions of old Materials have no such file. */
const instruction = (agent: "tutor" | "methodologist", language: LanguageCode) =>
  fill(embeddedPlaybook().file(`content/${agent}/words.md`), languageName(language));

/** What the Tutor reads to collect the words. The run of the word set of «Словарь» sends the same. */
export const wordsPrompt = (
  language: LanguageCode,
  digest: Digest,
  sources: Parameters<typeof sourcesBlock>[0],
) => ({
  system: instruction("tutor", language).replace(
    "{{basicVerbs}}",
    BASIC_VERBS[language].join(", "),
  ),
  user: [`# Конспект материала\n\n${digestText(digest)}`, sourcesBlock(sources)].join("\n\n"),
});

/**
 * The Tutor's words as they go on: without empty ones, repeats and the simplest verbs, each with
 * the fields that pass the rules.
 */
function lessonWords(
  items: readonly ModelLessonWord[],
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

/** The words the Tutor finds in the lesson. Null when the model failed. */
export async function collectWords(env: Env, materialId: string): Promise<LessonWord[] | null> {
  const { sources, languageCode: language, digestJson } = await loadInput(env, materialId);
  if (!digestJson) throw new Error(`Material ${materialId} has no Digest`);
  const digest = JSON.parse(digestJson) as Digest;
  const prompt = wordsPrompt(language, digest, sources);
  try {
    const answer = await askStructured(
      env,
      materialId,
      "collectWords",
      wordsShape,
      "слов урока",
      prompt.system,
      prompt.user,
    );
    return lessonWords(answer.words, language, digest, sources);
  } catch (error) {
    console.error("Tutor could not collect the words of the lesson", materialId, error);
    return null;
  }
}

/** A word or a field of it that the Methodologist refuses, by the number of the word. */
const refusalSchema = z.object({
  number: z.coerce.number().int(),
  part: z.enum(["word", "translation", "preposition", "form", "example"]),
});

/** A refusal outside the schema is skipped; an answer with no list of them fails. */
const wordReviewSchema = z.object({ refused: z.array(z.unknown()) });

/** The words as the Methodologist reads them, each with its number. */
const numbered = (words: readonly LessonWord[]) =>
  words
    .map((w, i) => {
      const fields = [
        w.article && `артикль: ${w.article}`,
        w.preposition && `предлог: ${w.preposition}`,
        w.form && `форма «я»: ${w.form}`,
        w.example && `пример: ${w.example}`,
      ].filter(Boolean);
      return [`${i + 1}. ${w.word} — ${w.translation}`, ...fields].join("; ");
    })
    .join("\n");

/** The list without what the Methodologist refused. A refused form is left to verbForms.ts. */
function withoutRefused(words: readonly LessonWord[], answer: string): LessonWord[] {
  const refused = wordReviewSchema.parse(parseJson(answer)).refused.flatMap((item) => {
    const read = refusalSchema.safeParse(item);
    return read.success ? [read.data] : [];
  });
  return words.flatMap((word, i) => {
    const parts = refused.filter((r) => r.number === i + 1).map((r) => r.part);
    if (parts.includes("word") || parts.includes("translation")) return [];
    const kept = { ...word };
    for (const part of parts) if (part !== "word" && part !== "translation") delete kept[part];
    return [kept];
  });
}

/** The one review of the list by the Methodologist. Null when the model failed. */
export async function reviewWords(
  env: Env,
  materialId: string,
  words: readonly LessonWord[],
): Promise<LessonWord[] | null> {
  if (!words.length) return [];
  const { language, digest } = await loadLesson(env, materialId);
  try {
    const answer = await ask(
      env,
      methodologistModel(env),
      materialId,
      "reviewWords",
      [
        { role: "system", content: instruction("methodologist", language) },
        {
          role: "user",
          content: `# Конспект урока\n\n${digestText(digest)}\n\n# Слова\n\n${numbered(words)}`,
        },
      ],
      { json: true, maxTokens: METHODOLOGIST_MAX_TOKENS },
    );
    return withoutRefused(words, answer);
  } catch (error) {
    console.error("Methodologist could not review the words of the lesson", materialId, error);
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
