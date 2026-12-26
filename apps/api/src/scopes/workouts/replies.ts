// The questions of «Ответьте собеседнику»: a short question in the learned language with one word of
// the Dictionary, its Russian and a sample reply. The Tutor writes them as a session starts, code
// checks them and the Methodologist reviews them; a doubtful one is dropped. A good one is stored and
// used again while the word and the instructions stay the same. The calls are paid for by the session
// that asks, within its cost limit. judge.ts judges the reply of the Learner.
import { and, eq } from "drizzle-orm";
import { type DrizzleD1Database, drizzle } from "drizzle-orm/d1";
import { z } from "zod";
import type {
  CodeChecks,
  LanguageCode,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import { dictionaryWord, wordTask } from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import { plainRussianViolations, structured } from "../../shared/structured.ts";
import { wholeWord } from "../../shared/wholeWord.ts";
import { askStructured } from "../digest/index.ts";
import { tutorModel } from "../../shared/models/roles.ts";
import { currentEdition, loadPlaybook } from "../playbook/index.ts";
import { languageName } from "../profiles/index.ts";
import type { TextbookRule } from "../textbook/index.ts";
import { type Writing, instructions, review, rulesBlock, sha256Hex, sizeWriting } from "./rules.ts";
import { wordBlock, wordHash } from "./sentences.ts";
import { type BuiltTask, type Word, tokens } from "./tasks.ts";

/** The most tokens one answer of each call gets; the limit of the session can give it fewer. */
const WRITER_MAX_TOKENS = 4_000;
const CHECKER_MAX_TOKENS = 6_000;

/** What one question takes to write and to review. */
const ITEM = { written: 200, candidate: 400, checked: 100 };

/** A short question and a short reply fit the screen of a phone. */
const QUESTION = { words: 10, length: 80 };
const SAMPLE = { words: 12, length: 120 };
const TRANSLATION_LENGTH = 200;

/** What `word_task.kind` says about a stored question. */
const REPLY_KIND = "reply";

/** The first line of both requests. */
const REQUEST = "Вопросы собеседника.";

interface Question {
  question: string;
  translation: string;
  sample: string;
}

/** The Tutor's answer. `number` is the number of a word in the request. */
const written = structured(
  "ReplyQuestions",
  z.object({
    questions: z.array(
      z.object({
        number: z.number().int(),
        question: z.string(),
        translation: z.string(),
        sample: z.string(),
      }),
    ),
  }),
);

/**
 * The stored question of each of these words of the Profile that fits what the word says now and the
 * current instructions.
 */
async function storedQuestions(
  env: Env,
  d: DrizzleD1Database,
  profileId: string,
  words: readonly Word[],
  language: string,
): Promise<Map<string, Question>> {
  const rows = await d
    .select({ wordId: wordTask.wordId, body: wordTask.body, hash: wordTask.sourceHash })
    .from(wordTask)
    .innerJoin(dictionaryWord, eq(dictionaryWord.id, wordTask.wordId))
    .where(
      and(
        eq(dictionaryWord.profileId, profileId),
        eq(wordTask.kind, REPLY_KIND),
        eq(wordTask.playbookEdition, await currentEdition(env)),
      ),
    )
    .orderBy(wordTask.id);
  const byId = new Map(words.map((w) => [w.id, w]));
  const out = new Map<string, Question>();
  for (const { wordId, body, hash } of rows) {
    const word = byId.get(wordId);
    if (word && hash === (await wordHash(word, language)))
      out.set(wordId, JSON.parse(body) as Question);
  }
  return out;
}

/** The words among these that have a stored question for «Ответьте собеседнику». */
export async function wordsWithQuestion(
  env: Env,
  d: DrizzleD1Database,
  profileId: string,
  words: readonly Word[],
  language: string,
): Promise<ReadonlySet<string>> {
  return new Set((await storedQuestions(env, d, profileId, words, language)).keys());
}

/**
 * «Ответьте собеседнику» about the first of these words that has a question; null when none has one.
 */
export async function replyTask(
  env: Env,
  d: DrizzleD1Database,
  profileId: string,
  words: readonly Word[],
  language: string,
  number: number,
): Promise<BuiltTask | null> {
  const stored = await storedQuestions(env, d, profileId, words, language);
  const word = words.find((w) => stored.has(w.id));
  if (!word) return null;
  const { question, translation, sample } = stored.get(word.id)!;
  return {
    task: { kind: "reply", number, question },
    wordIds: [word.id],
    right: [word.translation],
    shown: [word.word],
    levels: [word.level],
    reply: { translation, sample },
  };
}

/** Whether a written question passes the code checks. One that fails is not shown. */
function passesCodeChecks(
  { question, translation, sample }: Question,
  word: Word,
  checks: CodeChecks,
): boolean {
  const answered = tokens(sample).length;
  return (
    question.trim().endsWith("?") &&
    tokens(question).length <= QUESTION.words &&
    question.length <= QUESTION.length &&
    wholeWord(question, word.bare) !== null &&
    answered > 0 &&
    answered <= SAMPLE.words &&
    sample.length <= SAMPLE.length &&
    /\p{Script=Cyrillic}/u.test(translation) &&
    translation.length <= TRANSLATION_LENGTH &&
    plainRussianViolations([{ text: translation, target: false }], checks).length === 0
  );
}

const questionText = (word: Word, { question, translation, sample }: Question, number: number) =>
  [
    `## Вопрос ${number}`,
    wordBlock(word),
    `Вопрос: ${question}`,
    `Перевод вопроса: ${translation}`,
    `Образец ответа: ${sample}`,
  ].join("\n");

/**
 * Writes a question for each of these words that has none, with one call of the Tutor and one of the
 * Methodologist, and stores the good ones: for the first of the words only, or none, when the session
 * cannot pay for all. `rules` are those of the session: each question uses one of them. Throws when
 * a model gives no answer.
 */
export async function writeQuestions(
  env: Env,
  workoutId: string,
  profileId: string,
  language: string,
  words: readonly Word[],
  rules: readonly TextbookRule[],
): Promise<void> {
  const d = drizzle(env.DB);
  const stored = await storedQuestions(env, d, profileId, words, language);
  const lacking = words.filter((w) => !stored.has(w.id));
  if (lacking.length === 0) return;
  const edition = await currentEdition(env);
  const p = await loadPlaybook(env, edition);
  const name = languageName(language as LanguageCode);
  const about = [REQUEST, ...(rules.length > 0 ? [rulesBlock(rules)] : [])];
  const request = (count: number) =>
    [...about, ...lacking.slice(0, count).map((w, i) => `## Слово ${i + 1}\n${wordBlock(w)}`)].join(
      "\n\n",
    );
  const work: Writing = {
    writer: "writeReplies",
    reviewer: "reviewReplies",
    maxTokens: WRITER_MAX_TOKENS,
    item: ITEM,
    request,
  };
  const sized = await sizeWriting(env, workoutId, p, name, work, lacking.length);
  if (!sized) return;
  const answer = await askStructured(
    env,
    tutorModel(env),
    { workoutId, maxTokens: sized.maxTokens },
    "writeReplies",
    written,
    "вопросов",
    instructions(p, "tutor", name),
    request(sized.count),
  );
  const candidates = answer.questions.flatMap(({ number, ...body }) => {
    const word = lacking[number - 1];
    return word && passesCodeChecks(body, word, p.checks) ? [{ word, body }] : [];
  });
  if (candidates.length === 0) return;
  const passed = await review(
    env,
    { workoutId, maxTokens: CHECKER_MAX_TOKENS },
    "reviewReplies",
    p,
    name,
    [...about, ...candidates.map((c, i) => questionText(c.word, c.body, i + 1))].join("\n\n"),
  );
  const rows = await Promise.all(
    candidates
      .filter((_, i) => passed.has(i + 1))
      .map(async ({ word, body }) => {
        const hash = await wordHash(word, language);
        return {
          id: await sha256Hex([word.id, hash, edition, body]),
          wordId: word.id,
          kind: REPLY_KIND,
          body: JSON.stringify(body),
          sourceHash: hash,
          playbookEdition: edition,
        };
      }),
  );
  const [first, ...rest] = rows.map((row) => d.insert(wordTask).values(row).onConflictDoNothing());
  if (first) await d.batch([first, ...rest]);
}
