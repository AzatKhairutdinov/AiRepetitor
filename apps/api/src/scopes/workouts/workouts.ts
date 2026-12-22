// The sessions of «Тренажёр»: start, the next task, the answer and the result. Every function reads
// only a Profile of the signed-in Learner. A session takes its words from the Dictionary of that
// Profile. The server keeps the right answer of a task, so the browser never gets it before. A right
// answer moves the word one level up: it is recognised, then built from parts, then written.
import { and, eq, getTableColumns, inArray, sql } from "drizzle-orm";
import { type DrizzleD1Database, drizzle } from "drizzle-orm/d1";
import type {
  AnswerRequest,
  AnswerVerdict,
  NextTask,
  TrainerStart,
  Workout,
  WorkoutMinutes,
  WorkoutResult,
  WorkoutStep,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import { dictionaryWord, profile, wordProgress, workout, workoutAnswer } from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import { findProfile } from "../profiles/index.ts";
import { exampleTranslations } from "../textbook/index.ts";
import {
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

const NEXT_LEVEL: Record<Level, Level> = { recognise: "build", build: "write", write: "write" };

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
type LastTask = BuiltTask & { verdict?: AnswerVerdict };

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

async function dictionaryWords(d: DrizzleD1Database, profileId: string): Promise<Word[]> {
  const rows = await d
    .select({ entry: dictionaryWord, level: wordProgress.level })
    .from(dictionaryWord)
    .leftJoin(wordProgress, eq(wordProgress.wordId, dictionaryWord.id))
    .where(eq(dictionaryWord.profileId, profileId));
  return rows.map(({ entry, level }) => ({
    id: entry.id,
    word: headword(entry.word, entry.article),
    bare: entry.word,
    translation: entry.translation,
    level: level ?? "recognise",
    ...(entry.example && { example: entry.example }),
  }));
}

/**
 * The words in the order a new session takes them: first the words with no answer yet, then the
 * words answered longest ago. So a session starts with what the last one did not reach.
 */
async function queue(d: DrizzleD1Database, profileId: string): Promise<Word[]> {
  const words = await dictionaryWords(d, profileId);
  const answered = await d
    .select({ wordId: workoutAnswer.wordId, at: sql<number>`max(${workoutAnswer.createdAt})` })
    .from(workoutAnswer)
    .innerJoin(workout, eq(workout.id, workoutAnswer.workoutId))
    .where(eq(workout.profileId, profileId))
    .groupBy(workoutAnswer.wordId);
  const last = new Map(answered.map((a) => [a.wordId, a.at]));
  return shuffled(words, Math.random).sort((a, b) => (last.get(a.id) ?? 0) - (last.get(b.id) ?? 0));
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
async function stepWords(d: DrizzleD1Database, profileId: string, step: Step): Promise<Word[]> {
  const words = await queue(d, profileId);
  if (step !== "buildPhrase") return words;
  const russian = await exampleTranslations(d, profileId);
  return words.map((w) => ({
    ...w,
    ...(w.example && { exampleTranslation: russian(w.example) }),
  }));
}

/**
 * The task the Learner does now: the last one while it has no answer, else a new one of the step of
 * this second. No task when the time for tasks is over. So the Learner always finishes the current
 * task. Null when the session is not this Learner's.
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
  const asked = await d
    .select({ wordId: workoutAnswer.wordId, exercise: workoutAnswer.exercise })
    .from(workoutAnswer)
    .where(eq(workoutAnswer.workoutId, row.id))
    .orderBy(workoutAnswer.taskNo);
  const step = wordStep(row.minutes, seconds);
  const built = step
    ? buildTask({
        words: await stepWords(d, profileId, step),
        asked: asked.map((a) => ({ wordId: a.wordId!, exercise: a.exercise as Exercise })),
        previous: last,
        step,
        language: row.language,
        number: row.taskNo + 1,
      })
    : null;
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

/** Moves a word from the level of its task to the next one, once. */
const levelUp = (d: DrizzleD1Database, wordId: string, from: Level) =>
  d
    .insert(wordProgress)
    .values({ wordId, level: NEXT_LEVEL[from] })
    .onConflictDoUpdate({
      target: wordProgress.wordId,
      set: { level: NEXT_LEVEL[from] },
      setWhere: eq(wordProgress.level, from),
    });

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

  const results = check(last, answer, row.language);
  const verdict = {
    correct: results.every(Boolean),
    rightAnswers: last.shown.map((word, i) => ({ word, translation: last.right[i]! })),
  };
  // A deleted Material can take a word away while its task is on the screen.
  const known = await d
    .select({ id: dictionaryWord.id })
    .from(dictionaryWord)
    .where(inArray(dictionaryWord.id, last.wordIds));
  const kept = new Set(known.map((w) => w.id));
  const answers = last.wordIds.flatMap((wordId, i) =>
    kept.has(wordId)
      ? [
          {
            id: crypto.randomUUID(),
            workoutId: row.id,
            wordId,
            taskNo: answer.number,
            exercise: last.task.kind,
            correct: results[i]!,
            reachedWriting: results[i]! && last.levels[i] === "build",
          },
        ]
      : [],
  );
  await d.batch([
    d
      .update(workout)
      .set({
        task: JSON.stringify({ ...last, verdict }),
        activeSeconds: Math.max(row.activeSeconds, answer.activeSeconds),
      })
      .where(eq(workout.id, row.id)),
    ...answers.map((a) => d.insert(workoutAnswer).values(a).onConflictDoNothing()),
    ...last.wordIds.flatMap((wordId, i) =>
      results[i] && kept.has(wordId) ? [levelUp(d, wordId, last.levels[i]!)] : [],
    ),
  ]);
  return verdict;
}

/** What the session gave. A task counts as right when every word of it got a right answer. */
export async function getWorkoutResult(
  env: Env,
  userId: string,
  profileId: string,
  workoutId: string,
): Promise<WorkoutResult | null> {
  const d = drizzle(env.DB);
  const row = await ownWorkout(d, userId, profileId, workoutId);
  if (!row) return null;
  const tasks = await d
    .select({ right: sql<number>`min(${workoutAnswer.correct})` })
    .from(workoutAnswer)
    .where(eq(workoutAnswer.workoutId, row.id))
    .groupBy(workoutAnswer.taskNo);
  const written = await d
    .selectDistinct({ wordId: workoutAnswer.wordId })
    .from(workoutAnswer)
    .where(and(eq(workoutAnswer.workoutId, row.id), eq(workoutAnswer.reachedWriting, true)));
  // A session that reached the end of its tasks took the chosen time.
  const over = wordStep(row.minutes, row.activeSeconds) === null;
  return {
    minutes: over ? row.minutes : Math.max(1, Math.round(row.activeSeconds / 60)),
    tasks: tasks.length,
    rightFirst: tasks.filter((t) => t.right).length,
    written: written.length,
  };
}
