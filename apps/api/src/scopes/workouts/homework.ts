// «Домашка» of one lesson (ADR 0061). The app makes it when the Learner opens it for the first time,
// and keeps it with its answers on one row. The screen gets no right answer before the check of its
// part. A failed gap brings its word or rule back in «Тренажёр», as a wrong answer in a session does.
import { and, desc, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import { type DrizzleD1Database, drizzle } from "drizzle-orm/d1";
import type {
  Homework,
  HomeworkAnswers,
  HomeworkList,
  HomeworkPartName,
  LanguageCode,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import {
  dictionaryWord,
  dictionaryWordSource,
  homework,
  material,
  ruleProgress,
  textbookEntrySource,
  wordProgress,
} from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import { HOMEWORK_NO_MORE_TRIES, HOMEWORK_STALLED } from "../../shared/reasons.ts";
import { homeworkCheckMoneyLeft } from "../economy/index.ts";
import { findProfile } from "../profiles/index.ts";
import { textbookRules } from "../textbook/index.ts";
import {
  type GapResult,
  type QuestionResult,
  type TextResult,
  checkGaps,
  checkQuestions,
  checkText,
} from "./homeworkCheck.ts";
import {
  EARLIER_WORDS,
  type Gap,
  type HomeworkContent,
  LESSON_WORDS,
  type LessonInput,
  writeHomework,
} from "./homeworkWrite.ts";
import { NEW_WORD, afterAnswer, startOfDay } from "./progress.ts";
import { headword } from "./tasks.ts";
import { TRAINER_LANGUAGES } from "./wordHelp.ts";

/** The tries to make one homework that the app pays for. */
const MAX_TRIES = 3;
/** A claim older than this is a try that failed: the request that took it runs no longer. */
const CLAIM_MS = 3 * 60 * 1000;
/** With less money than this, «Изменить текст» has no check left. */
const CHECK_ROOM_MICRO_USD = 1_000;

/** `homework.answers`: what the Learner has written and no check has taken yet. */
interface Answers {
  read?: { choices: number[]; questions: string[] };
  gaps?: string[];
  write?: string;
}

/** `homework.results`: the checked parts. */
interface Results {
  read?: QuestionResult[];
  gaps?: { gaps: GapResult[]; returns: string[] };
  write?: TextResult;
}

interface Lesson {
  materialId: string;
  profileId: string;
  language: LanguageCode;
  title: string | null;
  createdAt: Date;
}

type Row = typeof homework.$inferSelect;

/** A lesson with words or rules, or with a homework that was made from them before. */
const taught = sql`(exists (select 1 from ${dictionaryWordSource}
    where ${dictionaryWordSource.materialId} = ${material.id})
  or exists (select 1 from ${textbookEntrySource}
    where ${textbookEntrySource.materialId} = ${material.id})
  or exists (select 1 from ${homework}
    where ${homework.materialId} = ${material.id} and ${homework.content} is not null))`;

/** A lesson of this Profile of this Learner that can have a homework, or null. */
async function ownLesson(
  env: Env,
  userId: string,
  profileId: string,
  materialId: string,
): Promise<Lesson | null> {
  const profile = await findProfile(env, userId, profileId);
  // «Домашка» is where the sessions are.
  if (!profile || !TRAINER_LANGUAGES.includes(profile.language)) return null;
  const [row] = await drizzle(env.DB)
    .select({ title: material.title, createdAt: material.createdAt })
    .from(material)
    .where(and(eq(material.id, materialId), eq(material.profileId, profileId), taught));
  return row ? { materialId, profileId, language: profile.language, ...row } : null;
}

const readRow = async (d: DrizzleD1Database, materialId: string): Promise<Row | undefined> =>
  (await d.select().from(homework).where(eq(homework.materialId, materialId)))[0];

/** The homework of a lesson that was made, with the parsed columns. */
async function madeHomework(
  env: Env,
  userId: string,
  profileId: string,
  materialId: string,
) {
  const lesson = await ownLesson(env, userId, profileId, materialId);
  if (!lesson) return null;
  const d = drizzle(env.DB);
  const row = await readRow(d, materialId);
  if (!row?.content) return null;
  return {
    d,
    lesson,
    content: JSON.parse(row.content) as HomeworkContent,
    answers: JSON.parse(row.answers) as Answers,
    results: JSON.parse(row.results) as Results,
  };
}

/** The homework as the screen shows it: a right answer only with the result of its part. */
async function view(env: Env, lesson: Lesson, row: Row | undefined): Promise<Homework> {
  const base = {
    materialId: lesson.materialId,
    ...(lesson.title && { title: lesson.title }),
    createdAt: lesson.createdAt.toISOString(),
    done: Boolean(row?.doneAt),
  };
  if (!row?.content) {
    const claimed = row?.makingSince?.getTime();
    if (claimed && Date.now() - claimed < CLAIM_MS) return { ...base, status: "making" };
    // A claim that stayed is a try that did not end.
    const why = (!claimed && row?.makeError) || HOMEWORK_STALLED;
    const retry = (row?.makeTries ?? 0) < MAX_TRIES;
    const reason = retry ? why : `${why} ${HOMEWORK_NO_MORE_TRIES}`;
    return { ...base, status: "failed", reason, retry };
  }
  const { read, gaps, write } = JSON.parse(row.content) as HomeworkContent;
  const answers = JSON.parse(row.answers) as Answers;
  const results = JSON.parse(row.results) as Results;
  const checked = results.write;
  const editable =
    checked && (await homeworkCheckMoneyLeft(env, lesson.materialId)) >= CHECK_ROOM_MICRO_USD;
  return {
    ...base,
    status: "ready",
    read: {
      title: read.title,
      text: read.text,
      choices: read.choices.map(({ question, options, answer }, i) => {
        const chosen = answers.read?.choices[i] ?? -1;
        return {
          question,
          options,
          ...(chosen >= 0 && { chosen }),
          ...(results.read && { answer }),
        };
      }),
      questions: read.questions.map(({ question }, i) => {
        const own = answers.read?.questions[i];
        return { question, ...(results.read ? results.read[i] : own ? { text: own } : {}) };
      }),
      checked: Boolean(results.read),
    },
    gaps: {
      title: gaps.title,
      pieces: gaps.pieces,
      gaps: gaps.gaps.map(({ hint, reason }, i) => {
        const result = results.gaps?.gaps[i];
        const own = answers.gaps?.[i];
        if (!result) return { hint, ...(own && { text: own }) };
        const { right, form } = result;
        return { hint, text: form, right, ...(!right && { reason }) };
      }),
      checked: Boolean(results.gaps),
    },
    write: {
      topic: write.topic,
      points: write.points,
      ...(answers.write !== undefined && { text: answers.write }),
      ...(checked && {
        result: checked.parts,
        ...(checked.tips.length > 0 && { tips: checked.tips }),
        ...(checked.reason && { reason: checked.reason }),
        editable,
      }),
      checked: Boolean(checked),
    },
    ...(results.gaps && { returns: results.gaps.returns }),
  };
}

/** The lessons of the «Домашка» card, the newest first. Null when the Profile is not found. */
export async function listHomework(
  env: Env,
  userId: string,
  profileId: string,
): Promise<HomeworkList | null> {
  const profile = await findProfile(env, userId, profileId);
  if (!profile) return null;
  if (!TRAINER_LANGUAGES.includes(profile.language)) return { items: [] };
  const rows = await drizzle(env.DB)
    .select({
      materialId: material.id,
      title: material.title,
      createdAt: material.createdAt,
      made: sql<number>`${homework.content} is not null`,
      doneAt: homework.doneAt,
    })
    .from(material)
    .leftJoin(homework, eq(homework.materialId, material.id))
    .where(and(eq(material.profileId, profileId), taught))
    .orderBy(desc(material.createdAt));
  return {
    items: rows.map(({ materialId, title, createdAt, made, doneAt }) => ({
      materialId,
      ...(title && { title }),
      createdAt: createdAt.toISOString(),
      state: doneAt ? "done" : made ? "started" : "new",
      ...(doneAt && { doneAt: doneAt.toISOString() }),
    })),
  };
}

/** What the homework of a lesson is made from: its rules, its words and the words before it. */
async function lessonInput(d: DrizzleD1Database, lesson: Lesson): Promise<LessonInput> {
  const [words, sources, before] = await d.batch([
    d
      .select({
        id: dictionaryWord.id,
        word: dictionaryWord.word,
        article: dictionaryWord.article,
        translation: dictionaryWord.translation,
        knownAt: dictionaryWord.knownAt,
      })
      .from(dictionaryWordSource)
      .innerJoin(dictionaryWord, eq(dictionaryWord.id, dictionaryWordSource.wordId))
      .where(eq(dictionaryWordSource.materialId, lesson.materialId)),
    d
      .select({ id: textbookEntrySource.entryId })
      .from(textbookEntrySource)
      .where(eq(textbookEntrySource.materialId, lesson.materialId)),
    d
      .select({ id: dictionaryWord.id, word: dictionaryWord.word, article: dictionaryWord.article })
      .from(dictionaryWord)
      .innerJoin(dictionaryWordSource, eq(dictionaryWordSource.wordId, dictionaryWord.id))
      .innerJoin(material, eq(material.id, dictionaryWordSource.materialId))
      .where(
        and(eq(material.profileId, lesson.profileId), lt(material.createdAt, lesson.createdAt)),
      )
      .groupBy(dictionaryWord.id)
      .orderBy(desc(sql`max(${material.createdAt})`))
      .limit(EARLIER_WORDS + LESSON_WORDS),
  ]);
  // A gap on a word marked «Знаю» would bring nothing back.
  const unknown = words.filter((w) => !w.knownAt);
  const targets = (unknown.length > 0 ? unknown : words).slice(0, LESSON_WORDS);
  const taken = new Set(targets.map((w) => w.id));
  const ids = new Set(sources.map((s) => s.id));
  return {
    language: lesson.language,
    rules: (await textbookRules(d, lesson.profileId)).filter((r) => ids.has(r.id)),
    words: targets.map(({ id, word, article, translation }) => ({
      id,
      text: headword(word, article),
      translation,
    })),
    earlier: before.filter((w) => !taken.has(w.id)).map((w) => headword(w.word, w.article)),
  };
}

/**
 * One try to make the homework, when it has no content, a try left and no other request makes it
 * now. A try that the provider did not bill does not count.
 */
async function make(env: Env, d: DrizzleD1Database, lesson: Lesson) {
  const claim = Date.now();
  // One statement checks and claims, so two requests cannot make the same homework.
  const taken = await d.run(sql`
    insert into ${homework} (material_id, make_tries, making_since)
    values (${lesson.materialId}, 1, ${claim})
    on conflict (material_id) do update
    set make_tries = make_tries + 1, making_since = ${claim}, make_error = null
    where content is null and make_tries < ${MAX_TRIES}
      and (making_since is null or making_since < ${claim - CLAIM_MS})`);
  if (!taken.meta.changes) return;
  const written = await writeHomework(env, lesson.materialId, await lessonInput(d, lesson));
  await d
    .update(homework)
    .set({
      makingSince: null,
      ...("content" in written
        ? { content: JSON.stringify(written.content) }
        : {
            makeError: written.reason,
            ...(!written.paid && { makeTries: sql`${homework.makeTries} - 1` }),
          }),
    })
    .where(
      and(eq(homework.materialId, lesson.materialId), eq(homework.makingSince, new Date(claim))),
    );
}

/**
 * The homework of a lesson; the first opening makes it, and after a failed try only «Повторить»
 * does. Null when the lesson is not found.
 */
export async function openHomework(
  env: Env,
  userId: string,
  profileId: string,
  materialId: string,
  retry: boolean,
): Promise<Homework | null> {
  const lesson = await ownLesson(env, userId, profileId, materialId);
  if (!lesson) return null;
  const d = drizzle(env.DB);
  let row = await readRow(d, materialId);
  if (!row || (retry && !row.content)) {
    await make(env, d, lesson);
    row = await readRow(d, materialId);
  }
  return view(env, lesson, row);
}

/** `column` with the JSON of `value` at `path`. */
const withJson = (column: unknown, path: string, value: unknown) =>
  sql`json_set(${column}, ${path}, json(${JSON.stringify(value)}))`;

/** The part has no result yet. */
const unchecked = (part: HomeworkPartName) =>
  sql`json_extract(${homework.results}, ${`$.${part}`}) is null`;

/** Saves what the Learner has written. A checked choice or gap takes nothing more. */
export async function saveHomeworkAnswers(
  env: Env,
  userId: string,
  profileId: string,
  materialId: string,
  { choices, questions, gaps, text }: HomeworkAnswers,
): Promise<Homework | "notFound" | "checked"> {
  const made = await madeHomework(env, userId, profileId, materialId);
  if (!made) return "notFound";
  const { d, lesson, content, answers, results } = made;
  const reads = choices !== undefined || questions !== undefined;
  if ((reads && results.read) || (gaps && results.gaps)) return "checked";
  let next = sql`${homework.answers}`;
  if (reads)
    next = withJson(next, "$.read", {
      choices: content.read.choices.map(
        (_, i) => choices?.[i] ?? answers.read?.choices[i] ?? -1,
      ),
      questions: content.read.questions.map(
        (_, i) => questions?.[i] ?? answers.read?.questions[i] ?? "",
      ),
    });
  if (gaps)
    next = withJson(
      next,
      "$.gaps",
      content.gaps.gaps.map((_, i) => gaps[i] ?? answers.gaps?.[i] ?? ""),
    );
  // A new draft after the check of the own text is what «Изменить текст» checks again.
  if (text !== undefined) next = withJson(next, "$.write", text);
  await d
    .update(homework)
    .set({ answers: next })
    // A check that ran meanwhile keeps no wording of the Learner, so none comes back.
    .where(
      and(
        eq(homework.materialId, materialId),
        reads ? unchecked("read") : undefined,
        gaps ? unchecked("gaps") : undefined,
      ),
    );
  return view(env, lesson, await readRow(d, materialId));
}

/** What the failed gaps bring back: their words and rules, as after a wrong answer of a session. */
async function comingBack(d: DrizzleD1Database, profileId: string, gaps: readonly Gap[]) {
  const wordIds = [...new Set(gaps.flatMap((g) => g.wordId ?? []))];
  const ruleIds = [...new Set(gaps.flatMap((g) => g.ruleId ?? []))];
  const today = startOfDay(Date.now());
  const wrong = (progress: typeof NEW_WORD, from: typeof NEW_WORD.level) =>
    afterAnswer(
      progress,
      { correct: false, hinted: false, from },
      { failed: false, right: false },
      today,
    );
  const words = await d
    .select({
      id: dictionaryWord.id,
      word: dictionaryWord.word,
      article: dictionaryWord.article,
      progress: wordProgress,
    })
    .from(dictionaryWord)
    .leftJoin(wordProgress, eq(wordProgress.wordId, dictionaryWord.id))
    .where(
      and(
        eq(dictionaryWord.profileId, profileId),
        inArray(dictionaryWord.id, wordIds),
        isNull(dictionaryWord.knownAt),
      ),
    );
  const rules = (await textbookRules(d, profileId)).filter((r) => ruleIds.includes(r.id));
  const tomorrow = wrong(NEW_WORD, "write").dueAt;
  return {
    labels: [...words.map((w) => headword(w.word, w.article)), ...rules.map((r) => r.title)],
    statements: [
      ...words.map(({ id, progress }) => {
        const word = progress ?? NEW_WORD;
        const { level, mistakes, intervalStep, dueAt } = wrong(word, word.level);
        const next = { level, mistakes, intervalStep, dueAt };
        return d
          .insert(wordProgress)
          .values({ wordId: id, ...next })
          .onConflictDoUpdate({ target: wordProgress.wordId, set: next });
      }),
      ...rules.map(({ id }) => {
        const next = { intervalStep: 0, dueAt: tomorrow };
        return d
          .insert(ruleProgress)
          .values({ entryId: id, ...next })
          .onConflictDoUpdate({ target: ruleProgress.entryId, set: next });
      }),
    ],
  };
}

/**
 * Checks one part. "failed" when the model gave no check: the answers stay. The own text can be
 * checked again after «Изменить текст»; the other parts are checked once.
 */
export async function checkHomeworkPart(
  env: Env,
  userId: string,
  profileId: string,
  materialId: string,
  part: HomeworkPartName,
): Promise<Homework | "notFound" | "checked" | "failed"> {
  const made = await madeHomework(env, userId, profileId, materialId);
  if (!made) return "notFound";
  const { d, lesson, content, answers, results } = made;
  if (results[part] && (part !== "write" || answers.write === undefined)) return "checked";
  const path = `$.${part}`;
  const own = eq(homework.materialId, materialId);
  if (part === "read") {
    const written = answers.read?.questions ?? [];
    const questions = await checkQuestions(
      env,
      materialId,
      lesson.language,
      content.read,
      written,
    );
    if (questions === "failed") return "failed";
    const chosen = { choices: answers.read?.choices ?? [], questions: [] };
    await d
      .update(homework)
      .set({
        results: withJson(homework.results, path, questions),
        answers: withJson(homework.answers, path, chosen),
      })
      .where(and(own, unchecked(part)));
  } else if (part === "gaps") {
    const gaps = await checkGaps(
      env,
      materialId,
      lesson.language,
      content.gaps,
      answers.gaps ?? [],
    );
    if (gaps === "failed") return "failed";
    const failed = content.gaps.gaps.filter((_, i) => !gaps[i]!.right);
    const back = await comingBack(d, lesson.profileId, failed);
    const taken = await d
      .update(homework)
      .set({
        results: withJson(homework.results, path, { gaps, returns: back.labels }),
        answers: sql`json_remove(${homework.answers}, ${path})`,
      })
      .where(and(own, unchecked(part)))
      .run();
    // Two requests at once must not count the same mistake twice.
    const [first, ...rest] = back.statements;
    if (taken.meta.changes && first) await d.batch([first, ...rest]);
  } else {
    const text = await checkText(
      env,
      materialId,
      lesson.language,
      content.write,
      answers.write ?? "",
    );
    if (text === "failed") return "failed";
    await d
      .update(homework)
      .set({
        results: withJson(homework.results, path, text),
        answers: sql`json_remove(${homework.answers}, ${path})`,
      })
      .where(own);
  }
  await d
    .update(homework)
    .set({ doneAt: new Date() })
    .where(
      and(
        own,
        isNull(homework.doneAt),
        sql`not (${unchecked("read")}) and not (${unchecked("gaps")}) and not (${unchecked("write")})`,
      ),
    );
  return view(env, lesson, await readRow(d, materialId));
}
