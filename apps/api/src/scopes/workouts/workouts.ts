// The sessions of «Тренажёр»: start, the preparation of rule tasks, the next task, the answer and
// the result. Every function reads only a Profile of the signed-in Learner. A session takes its
// words from the Dictionary of that Profile and its rules from the Textbook. The server keeps the
// right answer of a task, so the browser never gets it before. Code checks each answer; a written one
// that it refuses in «Напиши слово» or «Измени предложение» goes to the model (judge.ts). A part of
// the sentence in «Измени предложение» can be right too, and code decides most parts (parts.ts).
// Every third task of the word steps is «Ответьте собеседнику» or «Переведите вслух», in turns: the
// model judges each reply to a question of replies.ts, by its meaning. «Переведите вслух» shows a
// Russian phrase that the Learner says in the learned language; code takes the heard text that is the
// phrase of the lesson (spoken.ts), and the model judges any other one, by its meaning. A reply can be
// written or said; a said one is judged by the heard text. A right reply or translation with a slip
// comes back in its right form (correction.ts). A session gives a limited number of tasks with a
// recording, and goes on in text when it gives no more or the recognition fails twice in a row (ADR
// 0049). «Переведите вслух» changes no level. A
// right answer moves a word one level up: it is recognised, then built from parts, then written. A
// session takes each word once, while it has a word not used yet, and gives «Найди пары» more often
// when it would ask about too few words (tasks.ts). A rule comes a limited number of times, with
// another sentence each time, and a session with words asks about a limited number of rules: 2 in
// 10 minutes and 5 in 30 (ADR 0062). A word or a rule with a mistake comes once more at the end of the
// session, or before it when nothing else is left; after a second mistake it waits for another
// session. progress.ts says when it comes back. A word with no other task gets new sentences from
// sentences.ts. A hint leads by the texts that wordHelp.ts wrote ahead; a task to
// build, to write or to fill a gap with no word with the same root has no hint. A 60-minute session
// takes the words and the rules of the last lesson first (lesson.ts). The app starts no new one since
// «Домашка» (ADR 0061), and an open one goes on. «Выберите картинку» shows the pictures that
// pictures.ts stored.
// A person who left the class gets no task from its closed lessons (ADR 0074), and a session on them
// ends. A wrong answer of a learner of a class is kept for the Tutor (mistakes.ts, ADR 0075).
import { cyrillicToLatin } from "@airepetitor/formats/serbian";
import { and, desc, eq, getTableColumns, inArray, isNull, ne } from "drizzle-orm";
import { type DrizzleD1Database, drizzle } from "drizzle-orm/d1";
import { alias } from "drizzle-orm/sqlite-core";
import type {
  AnswerRequest,
  AnswerVerdict,
  Heard,
  Hint,
  NextTask,
  NextTaskRequest,
  Preparation,
  TrainerStart,
  Workout,
  WorkoutMinutes,
  WorkoutResult,
  WorkoutStep,
  WorkoutTask,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import {
  dictionaryTopic,
  dictionaryWord,
  material,
  profile,
  ruleProgress,
  textbookEntry,
  textbookTopic,
  wordProgress,
  workout,
  workoutAnswer,
} from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import {
  TRAINER_NOT_HEARD,
  TRAINER_NOT_HEARD_AGAIN,
  TRAINER_NO_JUDGEMENT,
  TRAINER_NO_RULE_TASKS,
  TRAINER_VOICE_FAILED,
  TRAINER_VOICE_SPENT,
} from "../../shared/reasons.ts";
import { storageFor } from "../../shared/storage.ts";
import { sessionMoneyLeft, voiceTasksOf } from "../economy/index.ts";
import { currentEdition, loadPlaybook } from "../playbook/index.ts";
import { findProfile } from "../profiles/index.ts";
import {
  type TextbookRule,
  UNSORTED_TOPIC,
  asksClosedLesson,
  closedLessonIds,
  exampleTranslations,
  openWord,
  textbookRules,
} from "../textbook/index.ts";
import { type Said, reviewRight } from "./correction.ts";
import { hearSpeech } from "./hear.ts";
import { explanation, hint, wrongWords } from "./hints.ts";
import { taught } from "./homework.ts";
import {
  type Slip,
  judgeAnswer,
  judgeReply,
  judgeTranslation,
  sessionCanHear,
  sessionCanJudge,
} from "./judge.ts";
import { lastLesson } from "./lesson.ts";
import { mistakeStatements, taskMistakes } from "./mistakes.ts";
import { judgePart, partOf } from "./parts.ts";
import { wordPictures } from "./pictures.ts";
import { NEW_WORD, afterAnswer, daysUntil, startOfDay } from "./progress.ts";
import { replyTask, wordsWithQuestion, writeQuestions } from "./replies.ts";
import { storedRuleTasks, writeRuleTasks } from "./rules.ts";
import { type RuleTask, ruleTaskOf, sentenceKey } from "./ruleTasks.ts";
import { type Lacking, storedSentences, writeSentences } from "./sentences.ts";
import { phraseOf, saysPhrase } from "./spoken.ts";
import { storedHelp } from "./wordHelp.ts";
import {
  type Asked,
  type BuiltTask,
  type Exercise,
  type Level,
  type Step,
  type Word,
  buildTask,
  headword,
  inTurn,
  otherTasks,
  plain,
  shuffled,
  synonyms,
  tokens,
  unusedWords,
  variant,
  withUsed,
} from "./tasks.ts";

const STEPS = [
  "recallWords",
  "buildPhrase",
  "writeFromMemory",
  "practiceRule",
  "showResult",
] as const;

/** One length of a session: the words it aims at, and the rules it asks about at most. */
const plan = (
  minutes: WorkoutMinutes,
  each: number[],
  words: number,
  rules?: { minRules: number; maxRules: number },
) => ({
  minutes,
  steps: STEPS.map((step, i): WorkoutStep => ({ step, minutes: each[i]! })),
  words,
  ...rules,
});

/**
 * The lengths the start screen offers, with the minutes of each step. «Посмотреть итог» is the
 * result screen.
 */
const OFFERED: TrainerStart["plans"] = [
  plan(10, [1, 2, 2, 4, 1], 15, { minRules: 1, maxRules: 2 }),
  plan(30, [4, 6, 7, 11, 2], 45, { minRules: 3, maxRules: 5 }),
];
/** A 60-minute session no longer starts; its plan stays for the open ones and the old results. */
const PLANS: TrainerStart["plans"] = [...OFFERED, plan(60, [5, 12, 16, 22, 5], 90)];

const planOf = (minutes: number) => PLANS.find((p) => p.minutes === minutes)!;

const WORD_STEPS: readonly Step[] = ["recallWords", "buildPhrase", "writeFromMemory"];

/** The step whose exercises fit a level. */
const STEP_OF: Record<Level, Step> = {
  recognise: "recallWords",
  build: "buildPhrase",
  write: "writeFromMemory",
};

/** The minutes of the chosen session that these steps have. */
function minutesOf(minutes: number, names: readonly string[]): number {
  const { steps } = planOf(minutes);
  return steps.filter((s) => names.includes(s.step)).reduce((sum, s) => sum + s.minutes, 0);
}

/** The minutes for tasks: the word steps and «Потренировать правило». */
const taskMinutes = (minutes: number) => minutesOf(minutes, [...WORD_STEPS, "practiceRule"]);

const timeUp = (minutes: number, seconds: number) => seconds >= taskMinutes(minutes) * 60;

/** The seconds a task takes, as the number of words counts it. */
const TASK_SECONDS = 30;

/** The word tasks that the word steps still have time for. */
function tasksAhead(minutes: number, seconds: number, rules: boolean): number {
  const end = rules ? minutesOf(minutes, WORD_STEPS) : taskMinutes(minutes);
  return Math.max(0, Math.ceil((end * 60 - seconds) / TASK_SECONDS));
}

/** How often a session gives one rule at most, with its return: 2, 6 or 12 times. */
const ruleTimes = (minutes: number) => minutes / 5;

/**
 * The step at this second of a session, or null when the time for tasks is over. A step with no
 * material gives its minutes to the others: without words the rules take all the time, and without
 * rules the word steps share the minutes of the rule step in proportion to their own.
 */
function stepAt(
  minutes: number,
  seconds: number,
  has: { words: boolean; rules: boolean },
): Step | "practiceRule" | null {
  if (timeUp(minutes, seconds)) return null;
  if (!has.words) return "practiceRule";
  const own = minutesOf(minutes, WORD_STEPS);
  const all = has.rules ? own : taskMinutes(minutes);
  // Whole numbers: the step ends at its share of the minutes.
  const step = WORD_STEPS.find(
    (_, i) => seconds * own < minutesOf(minutes, WORD_STEPS.slice(0, i + 1)) * all * 60,
  );
  return step ?? "practiceRule";
}

/** The last task given, as `workout.task` keeps it. */
type LastTask = BuiltTask & {
  verdict?: AnswerVerdict;
  /** The Learner saw the hint of this task. */
  hinted?: boolean;
  /** The task gives a word again after a mistake. */
  repeat?: boolean;
  /** The words and the rules the session gave again after a mistake so far. */
  repeated?: string[];
  /** The words of the given word tasks and tasks to talk in, the one used longest ago first. */
  seen?: string[];
  /** The `key` of each rule task the session gave so far. */
  keys?: string[];
  /** The rule tasks the session gave so far, one id for each time. */
  rules?: string[];
  /** The rules of those tasks, each once. */
  ruled?: string[];
  /** The `variant` of each word of the word tasks the session gave so far. */
  had?: string[];
  /**
   * The words the session asked new sentences for, each with the number stored then. It asks again
   * only when more are stored, so it does not pay twice for a call that gave nothing.
   */
  sentencesAsked?: Record<string, number>;
  /** What the app heard in the last recording of this task: a phrase to say or a reply. */
  heard?: string;
  /** How many tasks the session gave with a recording so far. */
  voiced?: number;
  /** How many recognitions failed in a row. Two of them turn voice off. */
  failures?: number;
  /** A recognition of this task failed, or its last recording held nothing: it takes a typed text. */
  unheard?: boolean;
  /** The session pays no other recording of this task. */
  lastRecording?: boolean;
  /** Why voice went off, said with this task. */
  notice?: keyof typeof NOTICES;
};

const NOTICES = { failed: TRAINER_VOICE_FAILED, spent: TRAINER_VOICE_SPENT };

/** Whether the Learner can record this task. */
const offersRecording = (task: WorkoutTask) =>
  (task.kind === "speak" || task.kind === "reply") && !task.noRecording;

function storedTask(json: string): LastTask {
  const last = JSON.parse(json) as LastTask;
  // A task stored before the words had levels: it chooses a translation and names its words itself.
  const { task } = last;
  if (task.kind === "pairs") last.shown ??= task.words;
  else if (task.kind === "choice" || task.kind === "trueFalse") last.shown ??= [task.word];
  last.levels ??= last.wordIds.map(() => "recognise");
  return last;
}

async function dictionaryWords(d: DrizzleD1Database, profileId: string) {
  const rows = await d
    .select({
      entry: dictionaryWord,
      topic: dictionaryTopic.title,
      topicKey: dictionaryTopic.key,
      level: wordProgress.level,
      dueAt: wordProgress.dueAt,
      mistakes: wordProgress.mistakes,
    })
    .from(dictionaryWord)
    .innerJoin(dictionaryTopic, eq(dictionaryTopic.id, dictionaryWord.topicId))
    .leftJoin(wordProgress, eq(wordProgress.wordId, dictionaryWord.id))
    .where(and(eq(dictionaryWord.profileId, profileId), openWord(d)));
  type Stored = Word & { dueAt: Date | null; mistakes: number };
  return rows.map(({ entry, topic, topicKey, level, dueAt, mistakes }): Stored => ({
    id: entry.id,
    word: headword(entry.word, entry.article),
    bare: entry.word,
    translation: entry.translation,
    level: level ?? "recognise",
    // «Разобрать» says nothing about a word, so no hint names it.
    ...(topicKey !== UNSORTED_TOPIC.key && { topic }),
    dueAt,
    mistakes: mistakes ?? 0,
    ...(entry.article && { article: entry.article }),
    ...(entry.preposition && { preposition: entry.preposition }),
    ...(entry.example && { example: entry.example }),
    ...(entry.knownAt && { known: true }),
  }));
}

/** Whether a word is left to ask: one without the mark «Знаю». */
async function hasWordsToAsk(d: DrizzleD1Database, profileId: string): Promise<boolean> {
  return (await dictionaryWords(d, profileId)).some((w) => !w.known);
}

/** Whether the task asks about a word that got the mark «Знаю» after the task was made. */
async function asksKnownWord(d: DrizzleD1Database, profileId: string, { wordIds }: BuiltTask) {
  const words = await dictionaryWords(d, profileId);
  return words.some((w) => w.known && wordIds.includes(w.id));
}

/**
 * Whether «Тренажёр» is off in this notebook: a read-only one, while the own notebook of its
 * language has a lesson.
 */
async function offInReadOnly(d: DrizzleD1Database, profileId: string): Promise<boolean> {
  const own = alias(profile, "own");
  const lessons = await d
    .select({ id: material.id })
    .from(profile)
    .innerJoin(
      own,
      and(
        eq(own.userId, profile.userId),
        eq(own.language, profile.language),
        isNull(own.classroomId),
        eq(own.readOnly, false),
      ),
    )
    .innerJoin(material, eq(material.profileId, own.id))
    .where(and(eq(profile.id, profileId), eq(profile.readOnly, true), taught))
    .limit(1);
  return lessons.length > 0;
}

/** Whether a session has to end: «Тренажёр» is off here, or its task asks about a closed lesson. */
async function ended(
  d: DrizzleD1Database,
  profileId: string,
  last: BuiltTask | undefined,
): Promise<boolean> {
  if (await offInReadOnly(d, profileId)) return true;
  return Boolean(last) && asksClosedLesson(d, profileId, last!.wordIds, last!.rule?.entryId);
}

/** A session as `ownWorkout` reads it. */
type Session = NonNullable<Awaited<ReturnType<typeof ownWorkout>>>;

/** The last lesson for a session that takes it first: only a 60-minute one does. */
const lessonOf = async (d: DrizzleD1Database, { minutes, profileId }: Session) =>
  minutes === 60 ? await lastLesson(d, profileId) : undefined;

/**
 * Words or rules in the order a session takes them: first what the last session did not reach (the
 * ones due at its start and the mistakes it did not give again), then due ones, then new ones. The
 * ones that are not due yet fill the time after them. When some of them are in `lesson`, the last
 * lesson, those come before all others. The hard past ones follow: the first two groups above, and
 * the words with a wrong last answer or a wrong answer in the last session. Each of these three
 * parts keeps the order above. Up to `later.count` words of `later.ids` come after the others of the
 * same part and group.
 */
async function inOrder<T extends { id: string; dueAt: Date | null; mistakes?: number }>(
  d: DrizzleD1Database,
  { id, profileId }: Session,
  items: readonly T[],
  lesson?: ReadonlySet<string>,
  later?: { ids: ReadonlySet<string>; count: number },
): Promise<T[]> {
  const rows = await d
    .selectDistinct({ wordId: workoutAnswer.wordId, entryId: workoutAnswer.entryId })
    .from(workoutAnswer)
    .innerJoin(workout, eq(workout.id, workoutAnswer.workoutId))
    .where(eq(workout.profileId, profileId));
  const answered = new Set(rows.map(subject));
  const [before] = await d
    .select()
    .from(workout)
    .where(and(eq(workout.profileId, profileId), ne(workout.id, id)))
    .orderBy(desc(workout.createdAt))
    .limit(1);
  const its = before
    ? await d
        .select({
          wordId: workoutAnswer.wordId,
          entryId: workoutAnswer.entryId,
          correct: workoutAnswer.correct,
        })
        .from(workoutAnswer)
        .where(eq(workoutAnswer.workoutId, before.id))
    : [];
  const reached = new Set(its.map(subject));
  const repeated = new Set(before?.task ? storedTask(before.task).repeated : []);
  const owed = new Set(its.filter((a) => !a.correct).map(subject));
  const now = Date.now();
  /** The group of a word or a rule, and the date that orders its group. */
  const rank = (item: T): [number, number] => {
    const due = item.dueAt?.getTime() ?? 0;
    const missed = before && !reached.has(item.id) && due <= before.createdAt.getTime();
    if ((owed.has(item.id) && !repeated.has(item.id)) || (missed && answered.has(item.id)))
      return [0, 0];
    // A failed gap of «Домашка» gives a date with no answer in a session.
    if (!answered.has(item.id) && !item.dueAt) return [2, 0];
    return [due <= now ? 1 : 3, due];
  };
  const hasLesson = items.some((item) => lesson?.has(item.id));
  /** The last lesson, the hard past ones or the rest; all one part without a last lesson. */
  const part = (item: T, group: number) => {
    if (!hasLesson) return 0;
    if (lesson!.has(item.id)) return 1;
    // Only words count their mistakes.
    const mistaken = item.mistakes !== undefined && (item.mistakes > 0 || owed.has(item.id));
    return group <= 1 || mistaken ? 2 : 3;
  };
  const kept = new Set<string>();
  const order = (a: T, b: T) => {
    const [aGroup, aDue] = rank(a);
    const [bGroup, bDue] = rank(b);
    return (
      part(a, aGroup) - part(b, bGroup) ||
      aGroup - bGroup ||
      Number(kept.has(a.id)) - Number(kept.has(b.id)) ||
      aDue - bDue
    );
  };
  // The sort is stable: the ones of the same rank stay shuffled.
  const sorted = shuffled(items, Math.random).sort(order);
  if (!later) return sorted;
  const held = sorted.filter((item) => later.ids.has(item.id)).slice(0, later.count);
  for (const item of held) kept.add(item.id);
  return sorted.sort(order);
}

/** What an answer is about: its word or its rule, or nothing for «Переведите вслух». */
const subject = (a: { wordId: string | null; entryId: string | null }) => a.wordId ?? a.entryId;

/** A rule of the Textbook with what «Тренажёр» knows about it. */
type Rule = TextbookRule & { intervalStep: number; dueAt: Date | null };

async function profileRules(d: DrizzleD1Database, profileId: string): Promise<Rule[]> {
  const rules = await textbookRules(d, profileId);
  if (rules.length === 0) return [];
  const rows = await d
    .select({ progress: ruleProgress })
    .from(ruleProgress)
    .innerJoin(textbookEntry, eq(textbookEntry.id, ruleProgress.entryId))
    .innerJoin(textbookTopic, eq(textbookTopic.id, textbookEntry.topicId))
    .where(eq(textbookTopic.profileId, profileId));
  const progress = new Map(rows.map((r) => [r.progress.entryId, r.progress]));
  return rules.map((r) => ({
    ...r,
    intervalStep: progress.get(r.id)?.intervalStep ?? 0,
    dueAt: progress.get(r.id)?.dueAt ?? null,
  }));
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
  const d = drizzle(env.DB);
  const words = await dictionaryWords(d, profileId);
  const toAsk = words.filter((w) => !w.known);
  const levels = { recognise: 0, build: 0, write: 0 };
  for (const word of toAsk) levels[word.level]++;
  const off = await offInReadOnly(d, profileId);
  const ready = !off && (toAsk.length > 0 || (await textbookRules(d, profileId)).length > 0);
  const closed = off || (!ready && (await closedLessonIds(d, profileId)).size > 0);
  const allKnown = !closed && words.length > 0 && toAsk.length === 0;
  return {
    ready,
    plans: OFFERED,
    levels,
    ...(allKnown && { allKnown }),
    ...(closed && { closed }),
  };
}

/** A new session, or why there is none. */
export async function startWorkout(
  env: Env,
  userId: string,
  profileId: string,
  minutes: WorkoutMinutes,
): Promise<Workout | "notFound" | "empty" | "closed" | "readOnly" | "lessonsClosed"> {
  if (!(await findProfile(env, userId, profileId))) return "notFound";
  // A screen that was open before «Домашка» can still ask for 60 minutes.
  if (!OFFERED.some((p) => p.minutes === minutes)) return "closed";
  const d = drizzle(env.DB);
  if (await offInReadOnly(d, profileId)) return "readOnly";
  if (!(await hasWordsToAsk(d, profileId)) && (await textbookRules(d, profileId)).length === 0)
    return (await closedLessonIds(d, profileId)).size > 0 ? "lessonsClosed" : "empty";
  const id = crypto.randomUUID();
  await d.insert(workout).values({ id, profileId, minutes });
  return { id, minutes };
}

/** A stored task serves a rule while it has this many; with fewer, the model writes more. */
const ENOUGH_TASKS = 2;
/** The rules one request to the model is about: at least and at most. */
const RULES_PER_SESSION = { min: 2, max: 5 };
/** Minutes of rule tasks that one rule fills. */
const MINUTES_PER_RULE = 3;
/** The stored tasks that fill one minute of rule time. */
const TASKS_PER_RULE_MINUTE = 3;
/** The most tasks the Tutor writes about one rule (content/tutor/exercises.md). */
const TASKS_WRITTEN_PER_RULE = 3;
/** The most words one session gets questions of «Ответьте собеседнику» for, one a word. */
const QUESTIONS_PER_SESSION = 8;

/**
 * The rules that bring the stored tasks up to the rule time, beside the ones already `taken`: those
 * with the fewest stored tasks first, while one request has room for them.
 */
function moreRules(
  rules: readonly Rule[],
  taken: readonly Rule[],
  tasksOf: (rule: Rule) => number,
  minutes: number,
): Rule[] {
  const stored = rules.reduce((sum, r) => sum + tasksOf(r), 0);
  const short = minutes * TASKS_PER_RULE_MINUTE - stored - taken.length * TASKS_WRITTEN_PER_RULE;
  const room = RULES_PER_SESSION.max - taken.length;
  const count = Math.max(0, Math.min(room, Math.ceil(short / TASKS_WRITTEN_PER_RULE)));
  // The sort is stable: rules with as many tasks stay in the order of the session.
  return rules
    .filter((r) => !taken.includes(r))
    .sort((a, b) => tasksOf(a) - tasksOf(b))
    .slice(0, count);
}

/**
 * Writes the rule tasks the session still lacks, with one request: for its first rules that have too
 * few stored ones. A Learner with words also gets tasks for more rules, or new ones for the same
 * rules, while all stored tasks are short for the rule time.
 */
async function writeLackingRuleTasks(
  env: Env,
  d: DrizzleD1Database,
  row: Session,
  rules: readonly Rule[],
  hasWords: boolean,
): Promise<void> {
  const minutes = hasWords ? minutesOf(row.minutes, ["practiceRule"]) : taskMinutes(row.minutes);
  const count = Math.min(
    RULES_PER_SESSION.max,
    Math.max(RULES_PER_SESSION.min, Math.ceil(minutes / MINUTES_PER_RULE)),
  );
  // With words, the session asks about a few rules only, so no more get tasks.
  const asked = rules.slice(0, hasWords ? planOf(row.minutes).maxRules : undefined);
  const stored = await storedRuleTasks(env, d, row.profileId, asked, row.language);
  const tasksOf = (rule: Rule) => stored.get(rule.id)?.length ?? 0;
  const lacking = asked.slice(0, count).filter((r) => tasksOf(r) < ENOUGH_TASKS);
  if (hasWords) lacking.push(...moreRules(asked, lacking, tasksOf, minutes));
  if (lacking.length === 0) return;
  try {
    await writeRuleTasks(env, row.id, row.language, lacking);
  } catch (error) {
    console.error("No rule tasks for the session", row.id, error);
  }
}

/**
 * Writes the questions of «Ответьте собеседнику» that the first words of the session still lack. As
 * many words as the word steps have minutes, up to the most. A failure leaves the session with its
 * word tasks.
 */
async function writeLackingQuestions(
  env: Env,
  d: DrizzleD1Database,
  row: Session,
  words: Awaited<ReturnType<typeof dictionaryWords>>,
  rules: readonly Rule[],
  lesson?: ReadonlySet<string>,
): Promise<void> {
  const minutes = rules.length > 0 ? minutesOf(row.minutes, WORD_STEPS) : taskMinutes(row.minutes);
  const first = (await inOrder(d, row, words, lesson)).slice(
    0,
    Math.min(QUESTIONS_PER_SESSION, minutes),
  );
  try {
    await writeQuestions(
      env,
      row.id,
      row.profileId,
      row.language,
      first,
      rules.slice(0, RULES_PER_SESSION.max),
    );
  } catch (error) {
    console.error("No questions for the session", row.id, error);
  }
}

/**
 * Writes what the session still lacks: rule tasks, then questions of «Ответьте собеседнику» about
 * its words. The session asks for this once, as it starts, and word tasks go on meanwhile. A failure
 * leaves the session with the tasks it has; a reason comes back only when it has no task at all. Null
 * when the session is not this Learner's.
 */
export async function prepareRules(
  env: Env,
  userId: string,
  profileId: string,
  workoutId: string,
): Promise<Preparation | null> {
  const d = drizzle(env.DB);
  const row = await ownWorkout(d, userId, profileId, workoutId);
  if (!row) return null;
  if (await offInReadOnly(d, row.profileId)) return {};
  const lesson = await lessonOf(d, row);
  const rules = await inOrder(d, row, await profileRules(d, row.profileId), lesson?.rules);
  const words = (await dictionaryWords(d, row.profileId)).filter((w) => !w.known);
  const hasWords = words.length > 0;
  // One after the other, so their calls do not take the money of each other.
  if (rules.length > 0) await writeLackingRuleTasks(env, d, row, rules, hasWords);
  if (hasWords) await writeLackingQuestions(env, d, row, words, rules, lesson?.words);
  if (hasWords || rules.length === 0) return {};
  const ready = await storedRuleTasks(env, d, row.profileId, rules, row.language);
  return ready.size > 0 ? {} : { reason: TRAINER_NO_RULE_TASKS };
}

/** The words with the Russian of their examples, where the Textbook or a lesson has it. */
async function withRussian(
  d: DrizzleD1Database,
  profileId: string,
  words: readonly Word[],
): Promise<Word[]> {
  const russian = await exampleTranslations(d, profileId);
  return words.map((w) => ({
    ...w,
    ...(w.example && { exampleTranslation: russian(w.example) }),
  }));
}

/** The words with the pictures of their meanings, for «Выберите картинку». */
async function withPictures(
  d: DrizzleD1Database,
  profileId: string,
  words: readonly Word[],
): Promise<Word[]> {
  const pictures = await wordPictures(d, profileId);
  return words.map((w) => ({ ...w, pictures: pictures.get(w.id) ?? [] }));
}

/**
 * The words with a stored question that the session has not used, as many as it has reply turns
 * ahead: the other tasks take them after the words like them.
 */
async function keptForReplies({ env, d, session, seen, ahead }: Turn, words: readonly Word[]) {
  const used = new Set(seen);
  const left = words.filter((w) => !w.known && !used.has(w.id));
  const ids = await wordsWithQuestion(env, d, session.profileId, left, session.language);
  // Every other turn to talk in is a reply.
  return { ids, count: Math.ceil(ahead / (2 * TALK_EVERY)) };
}

/** The words for a task of this step. «Собрать фразу» also needs the Russian of their examples. */
async function stepWords(turn: Turn, step: Step, lesson?: ReadonlySet<string>): Promise<Word[]> {
  const { d, session } = turn;
  const all = await dictionaryWords(d, session.profileId);
  const words = await inOrder(d, session, all, lesson, await keptForReplies(turn, all));
  return step === "buildPhrase" ? withRussian(d, session.profileId, words) : words;
}

/** The words of the Dictionary with all that each exercise needs, to see what a word has left. */
async function allWords({ d, session, skipPictures }: Turn): Promise<Word[]> {
  const words = await withRussian(
    d,
    session.profileId,
    await dictionaryWords(d, session.profileId),
  );
  return skipPictures ? words : withPictures(d, session.profileId, words);
}

/** An answer of the session, as the next task needs it. */
interface Answered {
  wordId: string | null;
  entryId: string | null;
  exercise: Exercise;
  correct: boolean;
}

/** The answers about words. */
const wordsAsked = (asked: readonly Answered[]): Asked[] =>
  asked.flatMap(({ wordId, exercise }) => (wordId ? [{ wordId, exercise }] : []));

/** The words with an answer in an earlier session of the Profile. */
async function learnedWords(d: DrizzleD1Database, { id, profileId }: Session) {
  const rows = await d
    .selectDistinct({ wordId: workoutAnswer.wordId })
    .from(workoutAnswer)
    .innerJoin(workout, eq(workout.id, workoutAnswer.workoutId))
    .where(and(eq(workout.profileId, profileId), ne(workout.id, id)));
  return new Set(rows.flatMap((r) => r.wordId ?? []));
}

/** The word or the rule of each wrong answer, in the order of the answers. */
const wrongOnes = (asked: readonly Answered[]) =>
  asked.flatMap((a) => (a.correct ? [] : (subject(a) ?? [])));

/** The words and the rules with two mistakes in the session: it gives them no more. */
function spentOnes(asked: readonly Answered[]): Set<string> {
  const wrong = wrongOnes(asked);
  return new Set(wrong.filter((id, i) => wrong.indexOf(id) !== i));
}

/**
 * The words and the rules that still come once more: with one mistake and not given again, in the
 * order of the mistakes.
 */
function owedBack(asked: readonly Answered[], repeated: readonly string[] = []): string[] {
  const spent = spentOnes(asked);
  return wrongOnes(asked).filter((id) => !spent.has(id) && !repeated.includes(id));
}

/** What the next task is made from. */
interface Turn {
  env: Env;
  d: DrizzleD1Database;
  session: Session;
  asked: readonly Answered[];
  last: LastTask | undefined;
  rules: readonly Rule[];
  /** The session has a word to ask. */
  hasWords: boolean;
  /** See `LastTask.seen`. */
  seen: readonly string[];
  /** The words with an answer in an earlier session. */
  learned: ReadonlySet<string>;
  /** See `spentOnes`. */
  spent: ReadonlySet<string>;
  /** See `tasksAhead`. */
  ahead: number;
  /** A picture did not load in this session, so it gets no more «Выберите картинку». */
  skipPictures: boolean;
  /** A task would have had voice, and the session gives no more. */
  voiceEnded?: boolean;
}

const variantsOf = (task: BuiltTask) => task.wordIds.map((id) => variant(task, id));

/** The tasks about a word that the session has not given, and the stored sentences of the word. */
async function unused(
  { env, d, session }: Turn,
  words: readonly Word[],
  word: Word,
  step: Step,
  had: ReadonlySet<string>,
) {
  const sentences = await storedSentences(env, d, word, session.language);
  const tasks = otherTasks({
    words,
    wordId: word.id,
    sentences,
    had,
    step,
    language: session.language,
    number: session.taskNo + 1,
  });
  return { sentences, tasks };
}

/**
 * A task the session has not given, about one of the words of `built`: of another exercise than the
 * word had the last time, when there is one. Null when the stored data has none.
 */
async function otherTask(turn: Turn, step: Step, built: BuiltTask): Promise<BuiltTask | null> {
  const had = new Set(turn.last?.had);
  const words = await allWords(turn);
  for (const word of words.filter((w) => built.wordIds.includes(w.id))) {
    const before = turn.asked.findLast((a) => a.wordId === word.id)?.exercise;
    const { tasks } = await unused(turn, words, word, step, had);
    const other = tasks.find((t) => t.task.kind !== before) ?? tasks[0];
    if (other) return other;
  }
  return null;
}

/**
 * A task of a word step, about one word only when `only` names it. A task the session gave before
 * makes way for another one from stored data, when there is one.
 */
async function wordTask(turn: Turn, step: Step, only?: string): Promise<BuiltTask | null> {
  const { d, session, asked, last, skipPictures, seen, learned, spent, ahead } = turn;
  const lesson = (await lessonOf(d, session))?.words;
  const words = await stepWords(turn, step, lesson);
  // A «Словарь» with fewer words than the time asks for has only those to reach.
  const toReach = Math.min(planOf(session.minutes).words, words.filter((w) => !w.known).length);
  const built = buildTask({
    words: skipPictures ? words : await withPictures(d, session.profileId, words),
    asked: wordsAsked(asked),
    previous: last,
    step,
    language: session.language,
    number: session.taskNo + 1,
    seen,
    learned,
    spent,
    // The tasks left, one word each, do not reach the number of words.
    pairs: seen.length + Math.max(1, ahead) < toReach,
    ...(only && { only }),
    ...(lesson && { lesson }),
  });
  const had = new Set(last?.had);
  if (!built || !variantsOf(built).every((v) => had.has(v))) return built;
  return (await otherTask(turn, step, built)) ?? built;
}

/** Every third task of the word steps is one to talk in. */
const TALK_EVERY = 3;

/**
 * Whether the session still gives a task with a recording: at most `voiceTasksOf` its length, and
 * each only when the limit pays for the recording and its check.
 */
const hasVoiceFor = async ({ env, session, last }: Turn, step: "judgeReply" | "judgeTranslation") =>
  (last?.voiced ?? 0) < voiceTasksOf(session.minutes) &&
  (await sessionCanHear(env, session.id, session.language, step));

/**
 * «Ответьте собеседнику» about a word that has a question and no reply in this session: one not used
 * yet, while there is such a word, else the one used longest ago. A word marked «Знаю» gets none,
 * also when its question is stored. Without voice the reply is for typing only. Null when no word
 * has one, or when the session cannot pay for the check of a reply.
 */
async function replyStepTask(turn: Turn): Promise<BuiltTask | null> {
  const { env, d, session, asked, seen, learned, spent } = turn;
  const replied = new Set(asked.filter((a) => a.exercise === "reply").map((a) => a.wordId));
  const lesson = (await lessonOf(d, session))?.words;
  const all = (await dictionaryWords(d, session.profileId)).filter((w) => !w.known);
  const ordered = await inOrder(d, session, all, lesson);
  const mix = { learned, spent, ...(lesson && { lesson }) };
  const fresh = unusedWords(ordered, seen, mix);
  // With two mistakes in each word, the session goes on with them.
  const onlySpent = ordered.every((w) => spent.has(w.id));
  const words = (fresh.length > 0 ? fresh : inTurn(ordered, seen, mix)).filter(
    (w) => !replied.has(w.id) && (onlySpent || !spent.has(w.id)),
  );
  const task = await replyTask(
    env,
    d,
    session.profileId,
    words,
    session.language,
    session.taskNo + 1,
  );
  if (!task) return null;
  if (!session.voiceOff) {
    if (await hasVoiceFor(turn, "judgeReply")) return task;
    turn.voiceEnded = true;
  }
  if (!(await sessionCanJudge(env, session.id, session.language, "judgeReply"))) return null;
  return { ...task, task: { ...task.task, noRecording: true } as WorkoutTask };
}

/**
 * «Переведите вслух» about a word of «Словарь»: the first one not used yet, else the one used longest
 * ago, one with two mistakes only when each word has them. A word marked «Знаю» gets none. Null when
 * voice is off, no word is left or the session gives no more voice.
 */
async function speakStepTask(turn: Turn): Promise<BuiltTask | null> {
  const { d, session, seen, learned, spent } = turn;
  if (session.voiceOff) return null;
  const lesson = (await lessonOf(d, session))?.words;
  // A word marked «Знаю» gets no task, but it still says the same as another word.
  const all = await dictionaryWords(d, session.profileId);
  const words = all.filter((w) => !w.known);
  const ordered = await inOrder(d, session, words, lesson, await keptForReplies(turn, words));
  const mix = { learned, spent, ...(lesson && { lesson }) };
  const [word] = inTurn(ordered, seen, mix);
  if (!word) return null;
  if (!(await hasVoiceFor(turn, "judgeTranslation"))) {
    turn.voiceEnded = true;
    return null;
  }
  const [asked] = await withRussian(d, session.profileId, [word]);
  const { phrase, russian, ofWord } = phraseOf(asked!);
  return {
    task: { kind: "speak", number: session.taskNo + 1, text: russian },
    wordIds: [word.id],
    right: [russian],
    shown: [phrase],
    // A word asked by its translation: another word with that translation says it too.
    ...(ofWord && { accept: synonyms(word, all) }),
    levels: [word.level],
  };
}

/** The rules in the order of the session. */
const rulesInOrder = async ({ d, session, rules }: Turn) =>
  inOrder(d, session, rules, (await lessonOf(d, session))?.rules);

/**
 * A task of a word step: every third one is «Ответьте собеседнику» or «Переведите вслух», in turns,
 * when one can be given. When each word left has two mistakes, a rule comes instead, if one can.
 */
async function wordStepTask(turn: Turn, step: Step): Promise<BuiltTask | null> {
  const number = turn.session.taskNo + 1;
  const talk =
    number % TALK_EVERY === 0
      ? (number / TALK_EVERY) % 2 === 1
        ? replyStepTask
        : speakStepTask
      : undefined;
  const built = (await talk?.(turn)) ?? (await wordTask(turn, step));
  if (!built?.wordIds.every((id) => turn.spent.has(id))) return built;
  return (await ruleTask(turn, await rulesInOrder(turn))) ?? built;
}

/** Less money than this does not pay for new sentences and their review, in millionths of a dollar. */
const SENTENCES_MICRO_USD = 6_000;

/**
 * The words of a task that have no other task after it, so the model writes new sentences for them.
 * None while the session lacks the money: rule tasks that are still being written hold it.
 */
async function lackingWords(
  turn: Turn,
  built: BuiltTask,
  had: ReadonlySet<string>,
): Promise<Lacking[]> {
  const words = await allWords(turn);
  const out: Lacking[] = [];
  for (const word of words.filter((w) => built.wordIds.includes(w.id))) {
    const { sentences, tasks } = await unused(turn, words, word, STEP_OF[word.level], had);
    const before = turn.last?.sentencesAsked?.[word.id] ?? -1;
    if (tasks.length === 0 && sentences.length > before) out.push({ word, known: sentences });
  }
  if (out.length === 0) return out;
  const left = await sessionMoneyLeft(turn.env, turn.session.id, "writeSentences");
  return left < SENTENCES_MICRO_USD ? [] : out;
}

/** How often each of these was given. */
function tally(ids: readonly (string | null)[]): (id: string) => number {
  const counts = new Map<string | null, number>();
  for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1);
  return (id) => counts.get(id) ?? 0;
}

/**
 * «Измени предложение» has many right wordings, so code alone cannot check it fairly: a session
 * gives it only while it can pay the model.
 */
async function checkable(env: Env, { id, language }: Session, tasks: readonly RuleTask[]) {
  const judges =
    tasks.some((t) => t.body.kind === "change") && (await sessionCanJudge(env, id, language));
  return tasks.filter((t) => judges || t.body.kind !== "change");
}

/**
 * A stored task for one of these rules, the first rule first. A session with words that asked about
 * its number of rules takes only those. It takes another rule than the last
 * task had, then the rule asked about the fewest times, then the task given the fewest times. While
 * the session has words, no sentence comes twice and a rule comes at most `ruleTimes` times; a rule
 * with a mistake keeps one of them, and a sentence, for its return at the end, unless this is the
 * return. A rule with two mistakes does not come, unless the session has nothing else. The last task
 * itself does not come again, unless `again` allows it.
 */
async function ruleTask(
  turn: Turn,
  rules: readonly Rule[],
  { again = false, returning = false } = {},
): Promise<BuiltTask | null> {
  const { env, d, session, asked, last, hasWords, spent } = turn;
  const { maxRules } = planOf(session.minutes);
  const ruled = last?.ruled ?? [];
  const full = hasWords && maxRules !== undefined && ruled.length >= maxRules;
  const open = full ? rules.filter((r) => ruled.includes(r.id)) : rules;
  const stored = await storedRuleTasks(env, d, session.profileId, open, session.language);
  const all = await checkable(
    env,
    session,
    open.flatMap((r) => stored.get(r.id) ?? []),
  );
  const times = tally(asked.map((a) => a.entryId));
  const given = tally(last?.rules ?? []);
  const rank = ({ entryId, id }: RuleTask) =>
    [Number(entryId === last?.rule?.entryId), times(entryId), given(id)] as const;
  const used = new Set(last?.keys);
  const keyOf = ({ body }: RuleTask) => sentenceKey(body, session.language);
  const owed = new Set(returning ? [] : owedBack(asked, last?.repeated));
  /** The rule has a place and a sentence left, beside those of its return. */
  const room = (task: RuleTask) => {
    const held = Number(owed.has(task.entryId));
    const sentences = new Set(
      all.filter((t) => t.entryId === task.entryId && !used.has(keyOf(t))).map(keyOf),
    );
    return (
      times(task.entryId) + held < ruleTimes(session.minutes) &&
      !used.has(keyOf(task)) &&
      sentences.size > held
    );
  };
  const left = all.filter((t) => !spent.has(t.entryId));
  // A session with no words has nothing else to give.
  const usable = hasWords ? left.filter(room) : left.length > 0 ? left : all;
  // The sort is stable: tasks of the same rank keep the order of their rules.
  const tasks = usable.sort((a, b) => {
    const [aLast, aTimes, aGiven] = rank(a);
    const [bLast, bTimes, bGiven] = rank(b);
    return aLast - bLast || aTimes - bTimes || aGiven - bGiven;
  });
  const task = tasks.find((t) => t.id !== last?.rule?.taskId) ?? (again ? tasks[0] : undefined);
  if (!task) return null;
  const { topicId } = rules.find((r) => r.id === task.entryId)!;
  return ruleTaskOf(task, topicId, session.taskNo + 1, session.language);
}

/**
 * A task of «Потренировать правило». While there is no rule task to give, a word task fills the
 * time; a session with no words gives the same rule task again rather than none.
 */
async function ruleStepTask(turn: Turn): Promise<BuiltTask | null> {
  const task = await ruleTask(turn, await rulesInOrder(turn), { again: !turn.hasWords });
  return task ?? wordTask(turn, "writeFromMemory");
}

/**
 * At the end of a session, each word and each rule with one mistake that did not come again comes
 * once more, in the order of the mistakes, so the last mistake is the last task. A rule comes with
 * another of its tasks. Null when nothing is left.
 */
async function repeatTask(turn: Turn): Promise<LastTask | null> {
  const { d, session, asked, last, rules } = turn;
  const repeated = last?.repeated ?? [];
  const owed = owedBack(asked, repeated);
  if (owed.length === 0) return null;
  const words = await dictionaryWords(d, session.profileId);
  for (const id of owed) {
    const rule = rules.find((r) => r.id === id);
    const word = words.find((w) => w.id === id);
    const built = rule
      ? await ruleTask(turn, [rule], { again: true, returning: true })
      : // The step of the word's level; «buildPhrase» brings the Russian of the examples.
        word && (await wordTask(turn, STEP_OF[word.level], word.id));
    if (built) return { ...built, repeat: true, repeated: [...repeated, id] };
  }
  return null;
}

/** A link of a picture works this long: a task can wait on the screen. */
const PICTURE_LINK_SECONDS = 60 * 60;

/** «Собери предложение» has no hint; the other tasks to build, write or say have one with a link. */
async function lacksHint(env: Env, kind: WorkoutTask["kind"], wordId: string): Promise<boolean> {
  if (kind === "sentence") return true;
  if (kind !== "letters" && kind !== "write" && kind !== "gap" && kind !== "speak") return false;
  return !(await storedHelp(drizzle(env.DB), [wordId])).get(wordId)?.link;
}

/**
 * The task as the browser gets it: a task about one word names it, for «Уже знаю», and says when it
 * has no hint; «Выберите картинку» has a signed read link for each picture.
 */
async function asGiven(env: Env, built: BuiltTask): Promise<WorkoutTask> {
  const { task, pictures, wordIds, rule } = built;
  if (rule || task.kind === "pairs") return task;
  const wordId = wordIds[0]!;
  if (task.kind !== "picture") {
    const noHint = await lacksHint(env, task.kind, wordId);
    return { ...task, wordId, ...(noHint && { noHint }) } as WorkoutTask;
  }
  // The address the Learner uses: behind a proxy, the request has another one.
  const storage = storageFor(env, new URL(env.BETTER_AUTH_URL).origin);
  return {
    ...task,
    wordId,
    pictures: await Promise.all(
      pictures!.map(async ({ id, fileKey }) => ({
        id,
        url: await storage.readLink(fileKey, PICTURE_LINK_SECONDS),
      })),
    ),
  };
}

/**
 * The answer of `nextTask` with this task, and why voice went off when the task says it. While voice
 * is off, a task to talk in offers no recording.
 */
const nextOf = async (env: Env, last: LastTask, voiceOff: boolean): Promise<NextTask> => {
  const task = await asGiven(env, last);
  const talk = task.kind === "speak" || task.kind === "reply";
  return {
    task: voiceOff && talk ? { ...task, noRecording: true } : task,
    ...(last.notice && { voiceOff: NOTICES[last.notice] }),
  };
};

/** A task of «Повторите вслух», stored before «Переведите вслух»: it has no Russian to show. */
const outdated = ({ task }: LastTask) => task.kind === "speak" && !task.text;

/** The last task without the repeat it was, so that its word or rule is still to come once more. */
const notRepeated = (last: LastTask): LastTask =>
  last.repeat
    ? { ...last, repeated: last.repeated!.filter((id) => !last.wordIds.includes(id)) }
    : last;

/**
 * The task the Learner does now: the last one while it has no answer, else a new one of the step of
 * this second. When the time for tasks is over, the words and rules with a mistake come once more;
 * then there is no task. So the Learner always finishes the current task. But a picture task whose
 * picture did not load, which `skipPictures` says, or a task about a word now marked «Знаю» makes
 * way for another one and counts for nothing. `noVoice` turns voice off for the rest of the session:
 * a «Переведите вслух» task on the screen makes way for a usual word task, unless its recognition
 * failed and it takes a typed text, and a reply stays, to be written. The session also turns voice
 * off when it gives no more, and the task given then says why. A stored task of «Повторите вслух»,
 * the exercise before «Переведите вслух», makes way for a new task too. Null when the session is not
 * this Learner's. When a word of the new task has no other one, `later` gets the writing of new
 * sentences, so the Learner does not wait for it.
 */
export async function nextTask(
  env: Env,
  userId: string,
  profileId: string,
  workoutId: string,
  request: NextTaskRequest,
  later: (work: Promise<void>) => void,
): Promise<NextTask | null> {
  const { activeSeconds, skipPictures = false, noVoice = false } = request;
  const d = drizzle(env.DB);
  const found = await ownWorkout(d, userId, profileId, workoutId);
  if (!found) return null;
  const row = { ...found, voiceOff: found.voiceOff || noVoice };
  const seconds = Math.max(row.activeSeconds, activeSeconds);
  // Voice that is off stays off: a request never turns it on again.
  const saved = { activeSeconds: seconds, ...(noVoice && { voiceOff: true }) };
  const saveTime = () => d.update(workout).set(saved).where(eq(workout.id, row.id));
  let last = row.task ? storedTask(row.task) : undefined;
  if (await ended(d, row.profileId, last)) {
    await saveTime();
    return {};
  }
  let unsaid = false;
  if (last && !last.verdict) {
    const broken = skipPictures && last.task.kind === "picture";
    unsaid = row.voiceOff && last.task.kind === "speak" && !last.unheard;
    if (!broken && !unsaid && !outdated(last) && !(await asksKnownWord(d, row.profileId, last))) {
      await saveTime();
      return nextOf(env, last, row.voiceOff);
    }
    last = notRepeated(last);
  }
  const rows = await d
    .select({
      wordId: workoutAnswer.wordId,
      entryId: workoutAnswer.entryId,
      exercise: workoutAnswer.exercise,
      correct: workoutAnswer.correct,
    })
    .from(workoutAnswer)
    .where(eq(workoutAnswer.workoutId, row.id))
    .orderBy(workoutAnswer.taskNo);
  const asked = rows.map((a) => ({ ...a, exercise: a.exercise as Exercise }));
  const rules = await profileRules(d, row.profileId);
  const hasWords = await hasWordsToAsk(d, row.profileId);
  const turn: Turn = {
    env,
    d,
    session: row,
    asked,
    last,
    rules,
    hasWords,
    seen: last?.seen ?? [],
    learned: await learnedWords(d, row),
    spent: spentOnes(asked),
    ahead: tasksAhead(row.minutes, seconds, rules.length > 0),
    skipPictures,
  };
  const step = stepAt(row.minutes, seconds, { words: hasWords, rules: rules.length > 0 });
  // A task that could not be said makes way for a word task, whatever the time says now.
  const instead = unsaid
    ? await wordTask(turn, step && step !== "practiceRule" ? step : "writeFromMemory")
    : null;
  const built: LastTask | null =
    instead ??
    (step === null
      ? await repeatTask(turn)
      : step === "practiceRule"
        ? await ruleStepTask(turn)
        : await wordStepTask(turn, step));
  if (!built) {
    await saveTime();
    return {};
  }
  const given = [...(last?.rules ?? []), ...(built.rule ? [built.rule.taskId] : [])];
  const ruled = [...new Set([...(last?.ruled ?? []), ...(built.rule ? [built.rule.entryId] : [])])];
  const had = new Set([...(last?.had ?? []), ...(built.rule ? [] : variantsOf(built))]);
  const voiced = (last?.voiced ?? 0) + (offersRecording(built.task) ? 1 : 0);
  // The task after the second failure in a row says why voice is off, and the count starts again. A
  // task replaced before its answer gives its message to the new one.
  const failed = (last?.failures ?? 0) >= 2;
  const notice = turn.voiceEnded
    ? "spent"
    : failed
      ? "failed"
      : last && !last.verdict
        ? last.notice
        : undefined;
  // A reply and a translation to say need no new sentence of their word.
  const talk = built.task.kind === "reply" || built.task.kind === "speak";
  const lacking = built.rule || talk ? [] : await lackingWords(turn, built, had);
  const seen = withUsed(turn.seen, built.wordIds);
  const keys = [...(last?.keys ?? []), ...(built.rule ? [built.rule.key] : [])];
  // A word with a mistake that comes before the end has its return with this task.
  const early = built.repeat
    ? []
    : owedBack(asked, last?.repeated).filter((id) => built.wordIds.includes(id));
  const repeated = built.repeated ?? [...(last?.repeated ?? []), ...early];
  const sentencesAsked = {
    ...last?.sentencesAsked,
    ...Object.fromEntries(lacking.map((l) => [l.word.id, l.known.length])),
  };
  const task: LastTask = {
    ...built,
    ...(early.length > 0 && { repeat: true }),
    ...(repeated.length > 0 && { repeated }),
    ...(given.length > 0 && { rules: given }),
    ...(ruled.length > 0 && { ruled }),
    ...(had.size > 0 && { had: [...had] }),
    ...(seen.length > 0 && { seen }),
    ...(keys.length > 0 && { keys }),
    ...(Object.keys(sentencesAsked).length > 0 && { sentencesAsked }),
    ...(voiced > 0 && { voiced }),
    ...(!failed && last?.failures && { failures: last.failures }),
    ...(notice && { notice }),
  };
  const taken = await d
    .update(workout)
    .set({
      ...saved,
      // The message of the voice limit comes once: voice is off from now on.
      ...(turn.voiceEnded && { voiceOff: true }),
      task: JSON.stringify(task),
      taskNo: row.taskNo + 1,
    })
    .where(and(eq(workout.id, row.id), eq(workout.taskNo, row.taskNo)))
    .returning({ id: workout.id });
  // Another request gave a task first: that one is the current task.
  if (taken.length === 0) return nextTask(env, userId, profileId, workoutId, request, later);
  if (lacking.length > 0) later(writeSentences(env, row.id, row.language, lacking));
  return nextOf(env, task, row.voiceOff || Boolean(turn.voiceEnded));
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
  if (await ended(d, row.profileId, last)) return "stale";
  if (!last.hinted) {
    const marked = await d
      .update(workout)
      .set({ task: JSON.stringify({ ...last, hinted: true }) })
      .where(and(eq(workout.id, row.id), eq(workout.task, row.task!)))
      .returning({ id: workout.id });
    // The task changed meanwhile: read it again.
    if (marked.length === 0) return getHint(env, userId, profileId, workoutId, number);
  }
  const words = await dictionaryWords(d, profileId);
  const word = words.find((w) => w.id === last.wordIds[0]);
  const sentences = word ? await storedSentences(env, d, word, row.language) : [];
  const help = await storedHelp(d, last.wordIds);
  return { lines: hint(last, words, row.language, sentences, help) };
}

/** A recording of 30 seconds, as the browser makes it, is much smaller than this. */
const MOST_AUDIO_BYTES = 1_000_000;

/**
 * Hears one recording of «Переведите вслух» or of a reply and keeps the text for the check: a new
 * recording takes the place of the one before and counts no mistake. The task offered the recording,
 * so it is not refused for money. After one failed recognition the Learner can send it again or type;
 * after two in a row voice goes off. "stale" when the session is at another task, the task offers no
 * recording or voice is off.
 */
export async function hearTask(
  env: Env,
  userId: string,
  profileId: string,
  workoutId: string,
  number: number,
  audio: Blob,
): Promise<Heard | "notFound" | "stale" | "tooLong"> {
  const d = drizzle(env.DB);
  const row = await ownWorkout(d, userId, profileId, workoutId);
  if (!row) return "notFound";
  if (audio.size > MOST_AUDIO_BYTES) return "tooLong";
  const waiting = (task: string | null) => {
    const last = task ? storedTask(task) : undefined;
    if (last?.task.number !== number || last.verdict) return undefined;
    return offersRecording(last.task) ? last : undefined;
  };
  const offered = row.voiceOff ? undefined : waiting(row.task);
  if (!offered || (await ended(d, row.profileId, offered))) return "stale";
  // The answer to the last recording can be lost on its way: sent again, it is not heard again.
  if (offered.lastRecording) return { text: offered.heard ?? "", again: false };
  const heard = await hearSpeech(env, row.id, audio, row.language);
  // Serbian speech comes out in either script; the screen shows Latin.
  const written = row.language === "sr" ? cyrillicToLatin(heard ?? "") : (heard ?? "");
  const text = tokens(written).length > 0 ? written.trim() : "";
  const step = offered.task.kind === "speak" ? "judgeTranslation" : "judgeReply";
  const again = heard !== undefined && (await sessionCanHear(env, row.id, row.language, step));
  // The hint can change the task while the model hears, so the text is added to the task as it is.
  for (let current: string | null = row.task; ;) {
    const last = waiting(current);
    if (!last) return "stale";
    const failures = heard === undefined ? (last.failures ?? 0) + 1 : undefined;
    const task: LastTask = {
      ...last,
      heard: text || undefined,
      failures,
      // Nothing was heard, and no recording is left: the Learner types.
      unheard: last.unheard || Boolean(failures) || (!text && !again) || undefined,
      lastRecording: heard !== undefined && !again ? true : undefined,
    };
    const off = (failures ?? 0) >= 2;
    const kept = await d
      .update(workout)
      .set({ task: JSON.stringify(task), ...(off && { voiceOff: true }) })
      .where(and(eq(workout.id, row.id), eq(workout.task, current!)))
      .returning({ id: workout.id });
    if (kept.length > 0) {
      if (off) return { text, voiceOff: TRAINER_NOT_HEARD_AGAIN };
      return failures ? { text, retry: TRAINER_NOT_HEARD } : { text, again };
    }
    const [now] = await d
      .select({ task: workout.task })
      .from(workout)
      .where(eq(workout.id, row.id));
    current = now?.task ?? null;
  }
}

/** «Выберите картинку»: the id of the picture of the word the task asks about. */
const rightPicture = ({ pictures, wordIds }: BuiltTask) =>
  pictures!.find((p) => p.wordId === wordIds[0])!.id;

/** For each word of the task, or for its rule, whether the answer is right. */
function check(built: BuiltTask, answer: AnswerRequest, language: string): boolean[] {
  const { task, right, accept = [], rule } = built;
  if (task.kind === "sort") return [right.every((group, i) => answer.groups?.[i] === group)];
  if (task.kind === "error") {
    const { wrongWord } = answer;
    return [wrongWord !== undefined && [rule!.wrong, rule!.wrongToo].includes(wrongWord)];
  }
  if (task.kind === "pairs") return right.map((t, i) => answer.pairs?.[i] === t);
  if (task.kind === "choice") return [answer.choice === right[0]];
  if (task.kind === "picture") return [answer.choice === rightPicture(built)];
  if (task.kind === "trueFalse") return [answer.isTrue === (task.translation === right[0])];
  const given = plain((task.kind === "gap" ? answer.choice : answer.text) ?? "", language);
  return [accept.some((text) => plain(text, language) === given)];
}

/**
 * Closes a task that nothing could check: the Learner reads why and goes on. No mistake is counted,
 * and no level or date changes. Null when the task changed meanwhile.
 */
async function leaveUnjudged(
  d: DrizzleD1Database,
  row: Session,
  last: LastTask,
  { activeSeconds }: AnswerRequest,
): Promise<AnswerVerdict | null> {
  const verdict: AnswerVerdict = {
    correct: false,
    rightAnswers: [],
    reason: TRAINER_NO_JUDGEMENT,
  };
  const saved = await d
    .update(workout)
    .set({
      task: JSON.stringify({ ...last, verdict }),
      activeSeconds: Math.max(row.activeSeconds, activeSeconds),
    })
    .where(and(eq(workout.id, row.id), eq(workout.task, row.task!)))
    .returning({ id: workout.id });
  return saved.length > 0 ? verdict : null;
}

/** What the verdict of a right reply or translation adds: see `reviewRight`. */
async function review(
  env: Env,
  said: Said,
  model: string,
  language: string,
  { corrected, reason }: Slip,
) {
  // The plain-Russian checks of the Edition are read only for a reason that the model gave.
  const checks = reason ? (await loadPlaybook(env, await currentEdition(env))).checks : undefined;
  return reviewRight(said, model, language, { corrected, reason, checks });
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
  if (await ended(d, row.profileId, last)) return "stale";
  if (last.task.kind === "speak")
    return (
      (await answerSpoken(env, d, row, last, answer)) ??
      answerTask(env, userId, profileId, workoutId, answer)
    );

  const results = answer.showAnswer
    ? last.wordIds.map(() => false)
    : check(last, answer, row.language);
  // A written answer of these two exercises can be right in other words than the stored ones.
  const written = last.task.kind === "write" || last.task.kind === "change";
  if (written && !answer.showAnswer && !results[0] && answer.text?.trim()) {
    // Code takes or refuses most parts of a sentence itself, so they cost the session nothing.
    const part =
      last.task.kind === "change"
        ? judgePart(last.task.sentence, last.accept!, answer.text, row.language)
        : undefined;
    if (part !== undefined) results[0] = part;
    else {
      const judgement = await judgeAnswer(env, row.id, row.language, last, answer.text);
      if (judgement === "noReply")
        return (
          (await leaveUnjudged(d, row, last, answer)) ??
          answerTask(env, userId, profileId, workoutId, answer)
        );
      results[0] = judgement === "right";
    }
  }
  // A said reply is judged as a written one, by the text the app showed, never by one of the browser.
  const reply = answer.checkHeard ? last.reply && last.heard : answer.text;
  if (answer.checkHeard && !reply) return "stale";
  let reviewed: Awaited<ReturnType<typeof review>> | undefined;
  // A reply has no right wording, so code cannot check it: only the model can.
  if (last.reply && !answer.showAnswer && reply?.trim()) {
    const said = { text: reply, spoken: Boolean(answer.checkHeard) };
    const judgement = await judgeReply(env, row.id, row.language, last, said);
    if (judgement === "noReply" || judgement === "atLimit")
      return (
        (await leaveUnjudged(d, row, last, answer)) ??
        answerTask(env, userId, profileId, workoutId, answer)
      );
    results[0] = judgement.right;
    if (judgement.right)
      reviewed = await review(env, said, last.reply.sample, row.language, judgement);
  }
  if (last.rule) return answerRule(env, d, row, last, answer, last.rule, Boolean(results[0]));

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
  // A reply has no one right answer to explain: the sample shows one.
  const dictionary = correct || last.reply ? undefined : await dictionaryWords(d, profileId);
  const wrong = dictionary && wrongWords(last, answer, dictionary, row.language);
  const verdict: AnswerVerdict = {
    correct,
    rightAnswers: last.shown.map((word, i) => ({
      word,
      translation: last.right[i]!,
      ...(last.task.kind === "picture" && { picture: rightPicture(last) }),
    })),
    ...(last.reply && { sample: last.reply.sample }),
    ...reviewed,
    ...(!correct && {
      ...(dictionary && { explanation: explanation(last, answer, dictionary, row.language) }),
      ...(wrong && { wrongWords: wrong }),
      // The end of the session gives a word once more after its first mistake only.
      again: last.wordIds.some(
        (id, i) => !results[i] && !earlier.some((a) => a.wordId === id && !a.correct),
      ),
    }),
    ...(days.size === 1 && { days: [...days][0]! }),
  };
  const mistakes = await mistakeStatements(
    d,
    row.profileId,
    taskMistakes(
      last,
      { ...answer, ...(reply && { text: reply }) },
      results,
      dictionary ?? [],
      `${row.id}:${answer.number}`,
    ),
  );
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
          // A reply does not show that the Learner writes the word: it need not use it.
          reachedWriting: !last.reply && a.correct && !hinted && a.from === "build",
        })
        .onConflictDoNothing(),
    ),
    ...answers.map(({ wordId, progress }) =>
      d
        .insert(wordProgress)
        .values({ wordId, ...progress })
        .onConflictDoUpdate({ target: wordProgress.wordId, set: progress }),
    ),
    ...mistakes,
  ]);
  return verdict;
}

/**
 * The same for «Переведите вслух»: the check of the text the app heard or, after a failed
 * recognition, of the typed one, or «Показать ответ». The task counts in the result of the session,
 * but no word changes its level or its date. Null when the task changed while the model judged.
 */
async function answerSpoken(
  env: Env,
  d: DrizzleD1Database,
  row: Session,
  last: LastTask,
  answer: AnswerRequest,
): Promise<AnswerVerdict | "stale" | null> {
  if (last.task.kind !== "speak" || outdated(last)) return "stale";
  const [phrase, russian] = [last.shown[0]!, last.task.text];
  let correct = false;
  let mistake: string | undefined;
  /** What the Learner said or typed. */
  let answered: string | undefined;
  let reviewed: Awaited<ReturnType<typeof review>> | undefined;
  if (!answer.showAnswer) {
    // `checkHeard` asks about the text the app showed, never about one that the browser sends. After
    // a failed recognition the Learner types, and the text is checked as a heard one.
    const typed = !answer.checkHeard && last.unheard ? answer.text?.trim() : undefined;
    const heard = answer.checkHeard ? last.heard : typed;
    if (!heard) return "stale";
    answered = heard;
    correct = [phrase, ...(last.accept ?? [])].some((text) =>
      saysPhrase(text, heard, row.language),
    );
    // The phrase of the lesson that code takes has no slip.
    let slip: Slip = {};
    if (!correct) {
      const asked = { russian, phrase };
      const judgement = await judgeTranslation(env, row.id, row.language, asked, heard);
      if (!judgement) return leaveUnjudged(d, row, last, answer);
      ({ right: correct, mistake } = judgement);
      slip = judgement;
      // The model took its time: a hint or a new recording can have changed the task.
      const [current] = await d
        .select({ task: workout.task })
        .from(workout)
        .where(eq(workout.id, row.id));
      if (current?.task !== row.task) return null;
    }
    const said = { text: heard, spoken: !typed };
    if (correct) reviewed = await review(env, said, phrase, row.language, slip);
  }
  const verdict: AnswerVerdict = {
    correct,
    rightAnswers: [{ word: phrase, translation: russian }],
    ...reviewed,
    ...(mistake && { explanation: [{ text: mistake }] }),
  };
  const mistakes = await mistakeStatements(
    d,
    row.profileId,
    answered && !correct
      ? [
          {
            id: `${row.id}:${answer.number}:0`,
            wordId: last.wordIds[0],
            wrong: answered,
            right: phrase,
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
    // It names no word and no rule, so nothing brings it back or counts it against one.
    d
      .insert(workoutAnswer)
      .values({
        id: `${row.id}:${answer.number}`,
        workoutId: row.id,
        taskNo: answer.number,
        exercise: last.task.kind,
        correct,
        hintUsed: Boolean(last.hinted),
      })
      .onConflictDoNothing(),
    ...mistakes,
  ]);
  return verdict;
}

/**
 * Whether the end of the session can give the rule of the task once more after its mistake: always
 * with no words, else while the rule has a place and a sentence left. `times` counts this task too.
 */
async function ruleReturns(
  env: Env,
  d: DrizzleD1Database,
  session: Session,
  last: LastTask,
  entryId: string,
  times: number,
): Promise<boolean> {
  if (!(await hasWordsToAsk(d, session.profileId))) return true;
  if (times >= ruleTimes(session.minutes)) return false;
  const rules = (await profileRules(d, session.profileId)).filter((r) => r.id === entryId);
  const stored = await storedRuleTasks(env, d, session.profileId, rules, session.language);
  const used = new Set(last.keys);
  const tasks = await checkable(env, session, stored.get(entryId) ?? []);
  return tasks.some((t) => !used.has(sentenceKey(t.body, session.language)));
}

/**
 * The same for a task about a rule: it has one answer, and the rule gets its return date as a word
 * does.
 */
async function answerRule(
  env: Env,
  d: DrizzleD1Database,
  row: Session,
  last: LastTask,
  answer: AnswerRequest,
  { entryId, topicId }: NonNullable<BuiltTask["rule"]>,
  correct: boolean,
): Promise<AnswerVerdict | "stale"> {
  const [[current], [entry], earlier] = await d.batch([
    d.select({ task: workout.task }).from(workout).where(eq(workout.id, row.id)),
    d
      .select({ progress: ruleProgress })
      .from(textbookEntry)
      .leftJoin(ruleProgress, eq(ruleProgress.entryId, textbookEntry.id))
      .where(eq(textbookEntry.id, entryId)),
    d
      .select({ correct: workoutAnswer.correct, hintUsed: workoutAnswer.hintUsed })
      .from(workoutAnswer)
      .where(and(eq(workoutAnswer.workoutId, row.id), eq(workoutAnswer.entryId, entryId))),
  ]);
  // The answer to this task was saved meanwhile, or another task came.
  if (current?.task !== row.task) {
    const now = current?.task ? storedTask(current.task) : undefined;
    return now?.task.number === answer.number && now.verdict ? now.verdict : "stale";
  }

  const hinted = Boolean(last.hinted);
  const today = startOfDay(Date.now());
  // A deleted Material can take the rule away while its task is on the screen.
  const next =
    entry &&
    afterAnswer(
      {
        ...NEW_WORD,
        intervalStep: entry.progress?.intervalStep ?? 0,
        dueAt: entry.progress?.dueAt ?? null,
      },
      { correct, hinted, from: "write" },
      {
        failed: earlier.some((a) => !a.correct || a.hintUsed),
        right: earlier.some((a) => a.correct && !a.hintUsed),
      },
      today,
    );
  // A right answer that was only a part: the Learner then reads the whole sentence.
  const part =
    correct && last.task.kind === "change" && !check(last, answer, row.language)[0]
      ? partOf(last.task.sentence, last.accept!, answer.text ?? "", row.language)
      : undefined;
  // A wrong answer with more words than the form is corrected with the words of the cue.
  const longer =
    !correct &&
    !answer.showAnswer &&
    tokens(answer.text ?? "").length > tokens(last.shown[0]!).length;
  const full = part?.full ?? (longer ? last.withWords : undefined);
  const shown = full ? [full] : last.shown;
  const verdict: AnswerVerdict = {
    correct,
    rightAnswers: shown.map((word, i) => ({ word, translation: last.right[i]! })),
    ...(part && { part: true }),
    rule: { entryId, topicId },
    ...(!correct && {
      explanation: explanation(last, answer, [], row.language),
      again:
        !earlier.some((a) => !a.correct) &&
        (await ruleReturns(env, d, row, last, entryId, earlier.length + 1)),
    }),
    ...(next && { days: daysUntil(today, next.dueAt) }),
  };
  const save = d
    .update(workout)
    .set({
      task: JSON.stringify({ ...last, verdict }),
      activeSeconds: Math.max(row.activeSeconds, answer.activeSeconds),
    })
    .where(eq(workout.id, row.id));
  if (!next) await save;
  else {
    const progress = { intervalStep: next.intervalStep, dueAt: next.dueAt };
    const mistakes = await mistakeStatements(
      d,
      row.profileId,
      taskMistakes(last, answer, [correct], [], `${row.id}:${answer.number}`),
    );
    await d.batch([
      save,
      d
        .insert(workoutAnswer)
        .values({
          // One row for one task: an answer sent twice adds nothing.
          id: `${row.id}:${answer.number}`,
          workoutId: row.id,
          entryId,
          taskNo: answer.number,
          exercise: last.task.kind,
          correct,
          hintUsed: hinted,
        })
        .onConflictDoNothing(),
      d
        .insert(ruleProgress)
        .values({ entryId, ...progress })
        .onConflictDoUpdate({ target: ruleProgress.entryId, set: progress }),
      ...mistakes,
    ]);
  }
  return verdict;
}

/** The topics with this many mistakes in the session are worth reading again. */
const MISTAKES_TO_REREAD = 2;

/**
 * What the session gave. A task counts as right at the first try when everything it asked about got
 * a right answer and had no mistake before. `returns` names each word and rule of the session once.
 * `reread` names the topics of «Учебник» with two mistakes or more.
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
    // A «Переведите вслух» task counts by itself: it is about no word and no rule.
    const about = subject(a) ?? a.id;
    const first = a.correct && !failed.has(about);
    tasks.set(a.taskNo, (tasks.get(a.taskNo) ?? true) && first);
    if (!a.correct) failed.add(about);
  }
  const written = new Set(answers.filter((a) => a.reachedWriting).map((a) => a.wordId));
  const words = new Map((await dictionaryWords(d, profileId)).map((w) => [w.id, w]));
  const today = startOfDay(Date.now());
  const rules = new Map((await profileRules(d, profileId)).map((r) => [r.id, r]));
  const returns = [...new Set(answers.flatMap((a) => subject(a) ?? []))].flatMap((id) => {
    const word = words.get(id);
    if (word) {
      // «Тренажёр» does not bring a known word back.
      if (word.known) return [];
      const { word: text, translation, dueAt } = word;
      return [{ word: text, translation, days: daysUntil(today, dueAt) }];
    }
    const rule = rules.get(id);
    return rule
      ? [
          {
            word: rule.title,
            translation: rule.topic,
            days: daysUntil(today, rule.dueAt),
            rule: true,
          },
        ]
      : [];
  });
  const mistakes = new Map<string, number>();
  for (const a of answers) {
    const rule = a.correct ? undefined : rules.get(a.entryId ?? "");
    if (rule) mistakes.set(rule.topic, (mistakes.get(rule.topic) ?? 0) + 1);
  }
  // A session that reached the end of its tasks took the chosen time.
  const over = timeUp(row.minutes, row.activeSeconds);
  return {
    minutes: over ? row.minutes : Math.max(1, Math.round(row.activeSeconds / 60)),
    tasks: tasks.size,
    rightFirst: [...tasks.values()].filter(Boolean).length,
    written: written.size,
    returns: returns.sort((a, b) => a.days - b.days),
    reread: [...mistakes].flatMap(([topic, n]) => (n >= MISTAKES_TO_REREAD ? [topic] : [])),
  };
}
