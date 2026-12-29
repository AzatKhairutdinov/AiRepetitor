// What the app keeps of the wrong answers of the learners of a class (ADR 0075): for each one the
// short phrase with the mistake, the right one, and the rule or the word. Only work in the class
// notebook of a current member is kept, so a person without a Tutor has none. The Tutor reads them
// through journal.ts.
import { and, eq, inArray, isNull } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import type { AnswerRequest } from "../../../../../libs/contract/src/server/api.schemas.ts";
import { classMember, dictionaryWord, mistake, profile, textbookEntry } from "../../db/schema.ts";
import type { BuiltTask } from "./tasks.ts";

/** The most characters of one kept form: none is longer than a short answer. */
const MOST_CHARACTERS = 200;
/** A longer quote of a letter is no short phrase. */
const PHRASE_CHARACTERS = 80;

export interface Mistake {
  /** Set when one answer must not be kept twice. */
  id?: string;
  wordId?: string | undefined;
  ruleId?: string | undefined;
  wrong: string;
  right: string;
}

/** The member whose class notebook this is; nothing for any other notebook. */
export async function memberOf(
  d: DrizzleD1Database,
  profileId: string,
): Promise<string | undefined> {
  const [row] = await d
    .select({ id: classMember.id })
    .from(profile)
    .innerJoin(
      classMember,
      and(eq(classMember.classroomId, profile.classroomId), eq(classMember.userId, profile.userId)),
    )
    .where(and(eq(profile.id, profileId), isNull(classMember.removedAt)));
  return row?.id;
}

/**
 * The writes that keep these mistakes of a notebook: none when it is no class notebook of a member.
 * The mistake of a word or a rule that is gone is not kept.
 */
export async function mistakeStatements(
  d: DrizzleD1Database,
  profileId: string,
  mistakes: readonly Mistake[],
): Promise<BatchItem<"sqlite">[]> {
  if (mistakes.length === 0) return [];
  const memberId = await memberOf(d, profileId);
  if (!memberId) return [];
  const [words, rules] = await d.batch([
    d
      .select({ id: dictionaryWord.id })
      .from(dictionaryWord)
      .where(
        inArray(
          dictionaryWord.id,
          mistakes.flatMap((m) => m.wordId ?? []),
        ),
      ),
    d
      .select({ id: textbookEntry.id })
      .from(textbookEntry)
      .where(
        inArray(
          textbookEntry.id,
          mistakes.flatMap((m) => m.ruleId ?? []),
        ),
      ),
  ]);
  const kept = new Set([...words, ...rules].map((r) => r.id));
  return mistakes
    .filter((m) => [m.wordId, m.ruleId].every((id) => !id || kept.has(id)))
    .map(({ id = crypto.randomUUID(), wordId, ruleId, wrong, right }) =>
      d
        .insert(mistake)
        .values({
          id,
          memberId,
          wordId,
          ruleId,
          wrong: wrong.slice(0, MOST_CHARACTERS),
          right: right.slice(0, MOST_CHARACTERS),
        })
        .onConflictDoNothing(),
    );
}

/** What the Learner answered about the part `i` of a task, and what is right there. */
function forms(
  { task, right, shown, pictures, reply }: BuiltTask,
  answer: AnswerRequest,
  i: number,
  words: readonly { id: string; word: string }[],
): [wrong: string | undefined, right: string] {
  if (task.kind === "choice") return [answer.choice, right[0]!];
  if (task.kind === "pairs") return [answer.pairs?.[i], right[i]!];
  if (task.kind === "trueFalse") {
    const said = answer.isTrue === undefined ? undefined : answer.isTrue ? "верно" : "неверно";
    return [said && `${task.translation}: ${said}`, right[0]!];
  }
  if (task.kind === "picture") {
    const chosen = pictures!.find((p) => p.id === answer.choice)?.wordId;
    return [words.find((w) => w.id === chosen)?.word, shown[0]!];
  }
  if (task.kind === "sort") {
    const misplaced = task.words
      .map((word, j) => ({ word, own: answer.groups?.[j], group: right[j]! }))
      .filter(({ own, group }) => own !== undefined && own !== group);
    return [
      misplaced.map(({ word, own }) => `${word} → ${own}`).join(", "),
      misplaced.map(({ word, group }) => `${word} → ${group}`).join(", "),
    ];
  }
  // The learner did not find the wrong word: the sentence with it is what they took for right.
  if (task.kind === "error") return [task.words.join(" "), shown[0]!];
  if (task.kind === "gap") return [answer.choice, shown[0]!];
  return [answer.text, reply ? reply.sample : shown[0]!];
}

/**
 * The mistakes of one answered task of «Тренажёр»: one for each wrong part of it. «Показать ответ»
 * is no wrong answer. `answerId` is one for each task, so an answer sent twice adds nothing.
 */
export function taskMistakes(
  built: BuiltTask,
  answer: AnswerRequest,
  results: readonly boolean[],
  words: readonly { id: string; word: string }[],
  answerId: string,
): Mistake[] {
  if (answer.showAnswer) return [];
  return results.flatMap((correct, i) => {
    if (correct) return [];
    const [wrong, right] = forms(built, answer, i, words);
    if (!wrong?.trim()) return [];
    const about = built.rule ? { ruleId: built.rule.entryId } : { wordId: built.wordIds[i] };
    return [{ id: `${answerId}:${i}`, ...about, wrong: wrong.trim(), right }];
  });
}

/**
 * The mistakes that the check of «Написать» found: the short phrase of each fix, its correction and
 * its rule, never the letter. `rule` counts the rules of the lesson from 1. A change that the check
 * of the text before already found, `before`, is not kept again.
 */
export function writtenMistakes(
  letter: string,
  fixes: readonly { was: string; now: string; rule?: number | undefined }[],
  rules: readonly { id: string }[],
  before: readonly { was?: string; now?: string }[] = [],
): Mistake[] {
  return fixes.flatMap((fix) => {
    const [wrong, right] = [fix.was.trim(), fix.now.trim()];
    // A quote as long as the letter is the letter.
    const phrase = wrong.length <= PHRASE_CHARACTERS && wrong.length < letter.trim().length;
    if (!wrong || !right || !phrase || right.length > PHRASE_CHARACTERS) return [];
    if (before.some((p) => p.was && p.now && wrong.includes(p.was) && right.includes(p.now)))
      return [];
    return [{ ruleId: rules[(fix.rule ?? 0) - 1]?.id, wrong, right }];
  });
}
