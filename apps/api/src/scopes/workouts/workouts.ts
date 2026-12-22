// The sessions of «Тренажёр»: start, the next task, the answer and the result. Every function reads
// only a Profile of the signed-in Learner. A session takes its words from the Dictionary of that
// Profile. The server keeps the right answer of a task, so the browser never gets it before. A right
// answer moves the word one level up: it is recognised, then built from parts, then written. A word
// with a mistake comes again at the end of the session; progress.ts says when a word comes back.
import { and, desc, eq, getTableColumns, inArray, ne } from "drizzle-orm";
import { type DrizzleD1Database, drizzle } from "drizzle-orm/d1";
import type {
  AnswerRequest,
  AnswerVerdict,
  Hint,
  NextTask,
  TrainerStart,
  Workout,
  WorkoutMinutes,
  WorkoutResult,
  WorkoutStep,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import {
  dictionaryTopic,
  dictionaryWord,
  profile,
  wordProgress,
  workout,
  workoutAnswer,
} from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import { findProfile } from "../profiles/index.ts";
import { exampleTranslations } from "../textbook/index.ts";
import { explanation, hint } from "./hints.ts";
import { NEW_WORD, afterAnswer, daysUntil, startOfDay } from "./progress.ts";
import {
  type Asked,
  type BuiltTask,
  type Exercise,
  type Level,
  type Step,
  type Word,
  buildTask,
  plain,
  shuffled,
} from "./tasks.ts";

const STEPS = [
  "recallWords",
  "buildPhrase",
  "writeFromMemory",
  "practiceRule",
  "showResult",
] as const;

const plan = (minutes: WorkoutMinutes, each: number[]) => ({
  minutes,
  steps: STEPS.map((step, i): WorkoutStep => ({ step, minutes: each[i]! })),
});

/**
 * The minutes of each step. «Закрепить правило» has no tasks yet, so the word steps share its
 * minutes. «Посмотреть итог» is the result screen.
 */
const PLANS: TrainerStart["plans"] = [
  plan(10, [2, 2, 3, 2, 1]),
  plan(30, [4, 7, 9, 8, 2]),
  plan(60, [6, 14, 18, 17, 5]),
];

const WORD_STEPS: readonly Step[] = ["recallWords", "buildPhrase", "writeFromMemory"];

/** The step whose exercises fit a level. */
const STEP_OF: Record<Level, Step> = {
  recognise: "recallWords",
  build: "buildPhrase",
  write: "writeFromMemory",
};

/**
 * The word step at this second of a session, or null when the time for tasks is over. The word steps
 * share the minutes of «Закрепить правило» in proportion to their own.
 */
function wordStep(minutes: number, seconds: number): Step | null {
  const { steps } = PLANS.find((p) => p.minutes === minutes)!;
  const of = (names: readonly string[]) =>
    steps.filter((s) => names.includes(s.step)).reduce((sum, s) => sum + s.minutes, 0);
  const words = of(WORD_STEPS);
  const tasks = words + of(["practiceRule"]);
  // Whole numbers: the step ends at its share of the minutes for tasks.
  const step = WORD_STEPS.find(
    (_, i) => seconds * words < of(WORD_STEPS.slice(0, i + 1)) * tasks * 60,
  );
  return step ?? null;
}

/** The last task given, as `workout.task` keeps it. */
type LastTask = BuiltTask & {
  verdict?: AnswerVerdict;
  /** The Learner saw the hint of this task. */
  hinted?: boolean;
  /** The task gives a word again after a mistake. */
  repeat?: boolean;
  /** The words the session gave again so far. */
  repeated?: string[];
};

function storedTask(json: string): LastTask {
  const last = JSON.parse(json) as LastTask;
  // A task stored before the words had levels: it chooses a translation and names its words itself.
  const { task } = last;
  if (task.kind === "pairs") last.shown ??= task.words;
  else if (task.kind === "choice" || task.kind === "trueFalse") last.shown ??= [task.word];
  last.levels ??= last.wordIds.map(() => "recognise");
  return last;
}

/** The word with its article: «la manta», «l’amico». */
const headword = (word: string, article: string | null) =>
  !article ? word : /['’]$/.test(article) ? `${article}${word}` : `${article} ${word}`;

async function dictionaryWords(d: DrizzleD1Database, profileId: string) {
  const rows = await d
    .select({
      entry: dictionaryWord,
      topic: dictionaryTopic.title,
      level: wordProgress.level,
      dueAt: wordProgress.dueAt,
    })
    .from(dictionaryWord)
    .innerJoin(dictionaryTopic, eq(dictionaryTopic.id, dictionaryWord.topicId))
    .leftJoin(wordProgress, eq(wordProgress.wordId, dictionaryWord.id))
    .where(eq(dictionaryWord.profileId, profileId));
  return rows.map(({ entry, topic, level, dueAt }): Word & { dueAt: Date | null } => ({
    id: entry.id,
    word: headword(entry.word, entry.article),
    bare: entry.word,
    translation: entry.translation,
    level: level ?? "recognise",
    topic,
    dueAt,
    ...(entry.article && { article: entry.article }),
    ...(entry.preposition && { preposition: entry.preposition }),
    ...(entry.example && { example: entry.example }),
  }));
}

/** A session as `ownWorkout` reads it. */
type Session = NonNullable<Awaited<ReturnType<typeof ownWorkout>>>;

/**
 * The words in the order a session takes them: first what the last session did not reach (the words
 * due at its start and the mistakes it did not give again), then due words, then new words. Words
 * that are not due yet fill the time after them.
 */
async function queue(d: DrizzleD1Database, { id, profileId }: Session): Promise<Word[]> {
  const words = await dictionaryWords(d, profileId);
  const rows = await d
    .selectDistinct({ wordId: workoutAnswer.wordId })
    .from(workoutAnswer)
    .innerJoin(workout, eq(workout.id, workoutAnswer.workoutId))
    .where(eq(workout.profileId, profileId));
  const answered = new Set(rows.map((a) => a.wordId));
  const [before] = await d
    .select()
    .from(workout)
    .where(and(eq(workout.profileId, profileId), ne(workout.id, id)))
    .orderBy(desc(workout.createdAt))
    .limit(1);
  const its = before
    ? await d
        .select({ wordId: workoutAnswer.wordId, correct: workoutAnswer.correct })
        .from(workoutAnswer)
        .where(eq(workoutAnswer.workoutId, before.id))
    : [];
  const reached = new Set(its.map((a) => a.wordId));
  const repeated = new Set(before?.task ? storedTask(before.task).repeated : []);
  const owed = new Set(its.filter((a) => !a.correct).map((a) => a.wordId));
  const now = Date.now();
  /** The group of a word, and the date that orders the words of a group. */
  const rank = (w: (typeof words)[number]): [number, number] => {
    const due = w.dueAt?.getTime() ?? 0;
    const missed = before && !reached.has(w.id) && due <= before.createdAt.getTime();
    if ((owed.has(w.id) && !repeated.has(w.id)) || (missed && answered.has(w.id))) return [0, 0];
    if (!answered.has(w.id)) return [2, 0];
    return [due <= now ? 1 : 3, due];
  };
  // The sort is stable: words of the same rank stay shuffled.
  return shuffled(words, Math.random).sort((a, b) => {
    const [aGroup, aDue] = rank(a);
    const [bGroup, bDue] = rank(b);
    return aGroup - bGroup || aDue - bDue;
  });
}

/** A session of this Profile of this Learner, or null. */
async function ownWorkout(
  d: DrizzleD1Database,
  userId: string,
  profileId: string,
  workoutId: string,
) {
  const [row] = await d
    .select({ ...getTableColumns(workout), language: profile.language })
    .from(workout)
    .innerJoin(profile, eq(profile.id, workout.profileId))
    .where(
      and(eq(workout.id, workoutId), eq(workout.profileId, profileId), eq(profile.userId, userId)),
    );
  return row ?? null;
}

/** What the start screen offers. Null when the Profile is not this Learner's. */
export async function getTrainerStart(
  env: Env,
  userId: string,
  profileId: string,
): Promise<TrainerStart | null> {
  if (!(await findProfile(env, userId, profileId))) return null;
  const words = await dictionaryWords(drizzle(env.DB), profileId);
  const levels = { recognise: 0, build: 0, write: 0 };
  for (const word of words) levels[word.level]++;
  return { ready: words.length > 0, plans: PLANS, levels };
}

/** A new session, or why there is none. */
export async function startWorkout(
  env: Env,
  userId: string,
  profileId: string,
  minutes: WorkoutMinutes,
): Promise<Workout | "notFound" | "noWords"> {
  if (!(await findProfile(env, userId, profileId))) return "notFound";
  const d = drizzle(env.DB);
  if ((await dictionaryWords(d, profileId)).length === 0) return "noWords";
  const id = crypto.randomUUID();
  await d.insert(workout).values({ id, profileId, minutes });
  return { id, minutes };
}

/** The words for a task of this step. «Собрать фразу» also needs the Russian of their examples. */
async function stepWords(d: DrizzleD1Database, session: Session, step: Step): Promise<Word[]> {
  const words = await queue(d, session);
  if (step !== "buildPhrase") return words;
  const russian = await exampleTranslations(d, session.profileId);
  return words.map((w) => ({
    ...w,
    ...(w.example && { exampleTranslation: russian(w.example) }),
  }));
}

/** An answered word of the session, as the next task needs it. */
interface Answered extends Asked {
  correct: boolean;
}

/**
 * At the end of a session, each word with a mistake comes once more, in the order of the mistakes.
 * Null when no such word is left.
 */
async function repeatTask(
  d: DrizzleD1Database,
  session: Session,
  asked: readonly Answered[],
  last: LastTask | undefined,
): Promise<LastTask | null> {
  const repeated = last?.repeated ?? [];
  const owed = new Set(asked.filter((a) => !a.correct).map((a) => a.wordId));
  for (const wordId of repeated) owed.delete(wordId);
  if (owed.size === 0) return null;
  // «buildPhrase» brings the Russian of the examples, which the other steps do not use.
  const words = await stepWords(d, session, "buildPhrase");
  const word = [...owed].map((id) => words.find((w) => w.id === id)).find(Boolean);
  const built =
    word &&
    buildTask({
      words,
      asked,
      previous: last,
      step: STEP_OF[word.level],
      language: session.language,
      number: session.taskNo + 1,
      only: word.id,
    });
  return built ? { ...built, repeat: true, repeated: [...repeated, word.id] } : null;
}

/**
 * The task the Learner does now: the last one while it has no answer, else a new one of the step of
 * this second. When the time for tasks is over, the words with a mistake come once more; then there
 * is no task. So the Learner always finishes the current task. Null when the session is not this
 * Learner's.
 */
export async function nextTask(
  env: Env,
  userId: string,
  profileId: string,
  workoutId: string,
  activeSeconds: number,
): Promise<NextTask | null> {
  const d = drizzle(env.DB);
  const row = await ownWorkout(d, userId, profileId, workoutId);
  if (!row) return null;
  const seconds = Math.max(row.activeSeconds, activeSeconds);
  const saveTime = () =>
    d.update(workout).set({ activeSeconds: seconds }).where(eq(workout.id, row.id));
  const last = row.task ? storedTask(row.task) : undefined;
  if (last && !last.verdict) {
    await saveTime();
    return { task: last.task };
  }
  const rows = await d
    .select({
      wordId: workoutAnswer.wordId,
      exercise: workoutAnswer.exercise,
      correct: workoutAnswer.correct,
    })
    .from(workoutAnswer)
    .where(eq(workoutAnswer.workoutId, row.id))
    .orderBy(workoutAnswer.taskNo);
  const asked = rows.map((a) => ({
    wordId: a.wordId!,
    exercise: a.exercise as Exercise,
    correct: a.correct,
  }));
  const step = wordStep(row.minutes, seconds);
  const built = step
    ? buildTask({
        words: await stepWords(d, row, step),
        asked,
        previous: last,
        step,
        language: row.language,
        number: row.taskNo + 1,
      })
    : await repeatTask(d, row, asked, last);
  if (!built) {
    await saveTime();
    return {};
  }
  const given = await d
    .update(workout)
    .set({ task: JSON.stringify(built), taskNo: row.taskNo + 1, activeSeconds: seconds })
    .where(and(eq(workout.id, row.id), eq(workout.taskNo, row.taskNo)))
    .returning({ id: workout.id });
  // Another request gave a task first: that one is the current task.
  if (given.length === 0) return nextTask(env, userId, profileId, workoutId, activeSeconds);
  return { task: built.task };
}

/**
 * The hint of the current task. The task keeps that the Learner saw it. "stale" when the session is
 * at another task or the task has its answer.
 */
export async function getHint(
  env: Env,
  userId: string,
  profileId: string,
  workoutId: string,
  number: number,
): Promise<Hint | "notFound" | "stale"> {
  const d = drizzle(env.DB);
  const row = await ownWorkout(d, userId, profileId, workoutId);
  if (!row) return "notFound";
  const last = row.task ? storedTask(row.task) : undefined;
  if (!last || last.task.number !== number || last.verdict) return "stale";
  if (!last.hinted) {
    const marked = await d
      .update(workout)
      .set({ task: JSON.stringify({ ...last, hinted: true }) })
      .where(and(eq(workout.id, row.id), eq(workout.task, row.task!)))
      .returning({ id: workout.id });
    // The task changed meanwhile: read it again.
    if (marked.length === 0) return getHint(env, userId, profileId, workoutId, number);
  }
  return { lines: hint(last, await dictionaryWords(d, profileId), row.language) };
}

/** For each word of the task, whether the answer about it is right. */
function check(
  { task, right, accept = [] }: BuiltTask,
  answer: AnswerRequest,
  language: string,
): boolean[] {
  if (task.kind === "pairs") return right.map((t, i) => answer.pairs?.[i] === t);
  if (task.kind === "choice") return [answer.choice === right[0]];
  if (task.kind === "trueFalse") return [answer.isTrue === (task.translation === right[0])];
  const given = plain((task.kind === "gap" ? answer.choice : answer.text) ?? "", language);
  return [accept.some((text) => plain(text, language) === given)];
}

/**
 * Checks the answer to the current task and saves it. The first answer stays: a request sent again
 * gets the same verdict. "stale" when the session is at another task.
 */
export async function answerTask(
  env: Env,
  userId: string,
  profileId: string,
  workoutId: string,
  answer: AnswerRequest,
): Promise<AnswerVerdict | "notFound" | "stale"> {
  const d = drizzle(env.DB);
  const row = await ownWorkout(d, userId, profileId, workoutId);
  if (!row) return "notFound";
  const last = row.task ? storedTask(row.task) : undefined;
  if (!last || last.task.number !== answer.number) return "stale";
  if (last.verdict) return last.verdict;

  // One transaction: the words and the earlier answers are those of the task before its answer, so a
  // request sent twice does not count a mistake twice.
  const [[current], words, earlier] = await d.batch([
    d.select({ task: workout.task }).from(workout).where(eq(workout.id, row.id)),
    d
      .select({ id: dictionaryWord.id, progress: wordProgress })
      .from(dictionaryWord)
      .leftJoin(wordProgress, eq(wordProgress.wordId, dictionaryWord.id))
      .where(inArray(dictionaryWord.id, last.wordIds)),
    d
      .select({
        wordId: workoutAnswer.wordId,
        correct: workoutAnswer.correct,
        hintUsed: workoutAnswer.hintUsed,
      })
      .from(workoutAnswer)
      .where(and(eq(workoutAnswer.workoutId, row.id), inArray(workoutAnswer.wordId, last.wordIds))),
  ]);
  if (current?.task !== row.task) return answerTask(env, userId, profileId, workoutId, answer);

  const results = answer.showAnswer
    ? last.wordIds.map(() => false)
    : check(last, answer, row.language);
  const hinted = Boolean(last.hinted);
  const today = startOfDay(Date.now());
  // A deleted Material can take a word away while its task is on the screen.
  const kept = new Map(words.map((w) => [w.id, w.progress ?? NEW_WORD]));
  const answers = last.wordIds.flatMap((wordId, i) => {
    const word = kept.get(wordId);
    if (!word) return [];
    const own = earlier.filter((a) => a.wordId === wordId);
    const from = last.levels[i]!;
    const correct = results[i]!;
    const { level, mistakes, intervalStep, dueAt } = afterAnswer(
      word,
      { correct, hinted, from },
      {
        failed: own.some((a) => !a.correct || a.hintUsed),
        right: own.some((a) => a.correct && !a.hintUsed),
      },
      today,
    );
    return [{ wordId, correct, from, progress: { level, mistakes, intervalStep, dueAt } }];
  });
  const correct = results.every(Boolean);
  const days = new Set(answers.map((a) => daysUntil(today, a.progress.dueAt)));
  const verdict: AnswerVerdict = {
    correct,
    rightAnswers: last.shown.map((word, i) => ({ word, translation: last.right[i]! })),
    ...(!correct && {
      explanation: explanation(last, answer, await dictionaryWords(d, profileId), row.language),
      again: !last.repeat,
    }),
    ...(days.size === 1 && { days: [...days][0]! }),
  };
  await d.batch([
    d
      .update(workout)
      .set({
        task: JSON.stringify({ ...last, verdict }),
        activeSeconds: Math.max(row.activeSeconds, answer.activeSeconds),
      })
      .where(eq(workout.id, row.id)),
    ...answers.map((a) =>
      d
        .insert(workoutAnswer)
        .values({
          id: crypto.randomUUID(),
          workoutId: row.id,
          wordId: a.wordId,
          taskNo: answer.number,
          exercise: last.task.kind,
          correct: a.correct,
          hintUsed: hinted,
          reachedWriting: a.correct && !hinted && a.from === "build",
        })
        .onConflictDoNothing(),
    ),
    ...answers.map(({ wordId, progress }) =>
      d
        .insert(wordProgress)
        .values({ wordId, ...progress })
        .onConflictDoUpdate({ target: wordProgress.wordId, set: progress }),
    ),
  ]);
  return verdict;
}

/**
 * What the session gave. A task counts as right at the first try when every word of it got a right
 * answer and had no mistake before. `returns` names each word of the session once.
 */
export async function getWorkoutResult(
  env: Env,
  userId: string,
  profileId: string,
  workoutId: string,
): Promise<WorkoutResult | null> {
  const d = drizzle(env.DB);
  const row = await ownWorkout(d, userId, profileId, workoutId);
  if (!row) return null;
  const answers = await d
    .select()
    .from(workoutAnswer)
    .where(eq(workoutAnswer.workoutId, row.id))
    .orderBy(workoutAnswer.taskNo);
  const tasks = new Map<number, boolean>();
  const failed = new Set<string>();
  for (const a of answers) {
    const first = a.correct && !failed.has(a.wordId!);
    tasks.set(a.taskNo, (tasks.get(a.taskNo) ?? true) && first);
    if (!a.correct) failed.add(a.wordId!);
  }
  const written = new Set(answers.filter((a) => a.reachedWriting).map((a) => a.wordId));
  const words = new Map((await dictionaryWords(d, profileId)).map((w) => [w.id, w]));
  const today = startOfDay(Date.now());
  const returns = [...new Set(answers.map((a) => a.wordId!))].flatMap((wordId) => {
    const w = words.get(wordId);
    return w ? [{ word: w.word, translation: w.translation, days: daysUntil(today, w.dueAt) }] : [];
  });
  // A session that reached the end of its tasks took the chosen time.
  const over = wordStep(row.minutes, row.activeSeconds) === null;
  return {
    minutes: over ? row.minutes : Math.max(1, Math.round(row.activeSeconds / 60)),
    tasks: tasks.size,
    rightFirst: [...tasks.values()].filter(Boolean).length,
    written: written.size,
    returns: returns.sort((a, b) => a.days - b.days),
  };
}
