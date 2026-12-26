// New sentences for a word the session has no other task for. The Tutor writes them, code checks
// them and the Methodologist reviews them; a doubtful one is dropped. A good one is stored and used
// again while the word and the instructions stay the same. The calls are paid for by the session
// that asks, within its cost limit.
import { and, eq } from "drizzle-orm";
import { type DrizzleD1Database, drizzle } from "drizzle-orm/d1";
import { z } from "zod";
import type {
  CodeChecks,
  LanguageCode,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import { wordTask } from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import { plainRussianViolations, structured } from "../../shared/structured.ts";
import { wholeWord } from "../../shared/wholeWord.ts";
import { askStructured } from "../digest/index.ts";
import { tutorModel } from "../../shared/models/roles.ts";
import { currentEdition, loadPlaybook } from "../playbook/index.ts";
import { languageName } from "../profiles/index.ts";
import { type Writing, instructions, review, sha256Hex, sizeWriting } from "./rules.ts";
import { type Sentence, type Word, plain, tokens } from "./tasks.ts";

/** The most tokens one answer of each call gets; the limit of the session can give it fewer. */
const WRITER_MAX_TOKENS = 4_000;
const CHECKER_MAX_TOKENS = 6_000;

/** What the sentences of one word take to write and to review. */
const ITEM = { written: 500, candidate: 1_000, checked: 200 };

/** Longer sentences and translations do not fit the screen of a phone. */
const SENTENCE_WORDS = { min: 3, max: 10 };
const SENTENCE_LENGTH = 120;
const TRANSLATION_LENGTH = 300;

/** What `word_task.kind` says about a stored sentence. */
export const SENTENCE_KIND = "sentence";

const written = structured(
  "WordSentences",
  z.object({ sentences: z.array(z.object({ sentence: z.string(), translation: z.string() })) }),
);

/** A word with no other task, and the sentences stored for it, which are not written again. */
export interface Lacking {
  word: Word;
  known: readonly Sentence[];
}

/** What a sentence or a question about a word is written from. A word that changes gets new ones. */
export const wordHash = ({ bare, article, preposition, translation }: Word, language: string) =>
  sha256Hex([language, bare, article ?? null, preposition ?? null, translation]);

/** The stored sentences that fit what the word says now and the current instructions. */
export async function storedSentences(
  env: Env,
  d: DrizzleD1Database,
  word: Word,
  language: string,
): Promise<Sentence[]> {
  const rows = await d
    .select({ body: wordTask.body })
    .from(wordTask)
    .where(
      and(
        eq(wordTask.wordId, word.id),
        eq(wordTask.kind, SENTENCE_KIND),
        eq(wordTask.sourceHash, await wordHash(word, language)),
        eq(wordTask.playbookEdition, await currentEdition(env)),
      ),
    )
    .orderBy(wordTask.id);
  return rows.map((r) => JSON.parse(r.body) as Sentence);
}

/** Whether a written sentence passes the code checks. One that fails is not shown. */
function passesCodeChecks(
  { sentence, translation }: Sentence,
  word: Word,
  checks: CodeChecks,
): boolean {
  const count = tokens(sentence).length;
  return (
    count >= SENTENCE_WORDS.min &&
    count <= SENTENCE_WORDS.max &&
    sentence.length <= SENTENCE_LENGTH &&
    wholeWord(sentence, word.bare) !== null &&
    /\p{Script=Cyrillic}/u.test(translation) &&
    translation.length <= TRANSLATION_LENGTH &&
    plainRussianViolations([{ text: translation, target: false }], checks).length === 0
  );
}

export const wordBlock = ({ word, translation }: Word) => `Слово: ${word}\nПеревод: ${translation}`;

const sentenceText = ({ sentence, translation }: Sentence, number: number) =>
  `## Предложение ${number}\n${sentence}\nПеревод: ${translation}`;

/**
 * Writes new sentences with a word with one call of the Tutor and one of the Methodologist, and
 * stores the good ones: none when the session cannot pay for both calls. Throws when a model gives no
 * answer.
 */
async function writeFor(
  env: Env,
  workoutId: string,
  language: string,
  { word, known }: Lacking,
): Promise<void> {
  const edition = await currentEdition(env);
  const p = await loadPlaybook(env, edition);
  const name = languageName(language as LanguageCode);
  const old = [...(word.example ? [word.example] : []), ...known.map((s) => s.sentence)];
  const request = [
    wordBlock(word),
    ...(old.length > 0 ? ["Уже есть:", ...old.map((s) => `- ${s}`)] : []),
  ].join("\n");
  const work: Writing = {
    writer: "writeSentences",
    reviewer: "reviewSentences",
    maxTokens: WRITER_MAX_TOKENS,
    item: ITEM,
    request: () => request,
  };
  const sized = await sizeWriting(env, workoutId, p, name, work, 1);
  if (!sized) return;
  const answer = await askStructured(
    env,
    tutorModel(env),
    { workoutId, maxTokens: sized.maxTokens },
    "writeSentences",
    written,
    "предложений",
    instructions(p, "tutor", name),
    request,
  );
  // The texts the Learner has: each new sentence differs from them and from the ones before it.
  const taken = new Set(old.map((s) => plain(s, language)));
  const candidates = answer.sentences.filter((s) => {
    const text = plain(s.sentence, language);
    if (taken.has(text) || !passesCodeChecks(s, word, p.checks)) return false;
    taken.add(text);
    return true;
  });
  if (candidates.length === 0) return;
  const passed = await review(
    env,
    { workoutId, maxTokens: CHECKER_MAX_TOKENS },
    "reviewSentences",
    p,
    name,
    `${wordBlock(word)}\n\n${candidates.map((s, i) => sentenceText(s, i + 1)).join("\n\n")}`,
  );
  const hash = await wordHash(word, language);
  const rows = await Promise.all(
    candidates
      .filter((_, i) => passed.has(i + 1))
      .map(async (body) => ({
        id: await sha256Hex([word.id, hash, edition, body]),
        wordId: word.id,
        kind: SENTENCE_KIND,
        body: JSON.stringify(body),
        sourceHash: hash,
        playbookEdition: edition,
      })),
  );
  const d = drizzle(env.DB);
  const [first, ...rest] = rows.map((row) => d.insert(wordTask).values(row).onConflictDoNothing());
  if (first) await d.batch([first, ...rest]);
}

/**
 * Writes new sentences for these words. A failure leaves the session with the tasks it has, so it
 * does not throw.
 */
export async function writeSentences(
  env: Env,
  workoutId: string,
  language: string,
  lacking: readonly Lacking[],
): Promise<void> {
  // One word after another, so their calls do not take the money of each other.
  for (const word of lacking) {
    try {
      await writeFor(env, workoutId, language, word);
    } catch (error) {
      console.error("No new sentences for the session", workoutId, error);
    }
  }
}
