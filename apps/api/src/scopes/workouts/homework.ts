// «Домашка» of one lesson (ADR 0061). The app makes it when the Learner opens it for the first time,
// and keeps it with its answers on one row. The screen gets no right answer before the check of its
// part. A failed gap brings its word or rule back in «Тренажёр», as a wrong answer in a session does.
// A class lesson has one homework for the class (ADR 0075): the notebook of the Tutor makes it, and
// each learner gets a copy with separate answers. A closed lesson has none (ADR 0074).
import { and, desc, eq, inArray, isNotNull, isNull, lt, sql } from "drizzle-orm";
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
  profile,
  ruleProgress,
  textbookEntry,
  textbookEntrySource,
  textbookTopic,
  wordProgress,
} from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import { HOMEWORK_NO_MORE_TRIES, HOMEWORK_STALLED } from "../../shared/reasons.ts";
import { homeworkCheckMoneyLeft } from "../economy/index.ts";
import { findProfile } from "../profiles/index.ts";
import {
  type TextbookRule,
  classLessonsClosed,
  openLessonIds,
  textbookRules,
} from "../textbook/index.ts";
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
import { memberOf, mistakeStatements, writtenMistakes } from "./mistakes.ts";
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

/** `homework.results`: the checked parts and the times of the checks. */
export interface Results {
  read?: QuestionResult[];
  /** `at`: when the part was checked, so that its wrong forms go after 60 days. */
  gaps?: { gaps: GapResult[]; returns: string[]; at?: number };
  write?: TextResult & { at?: number };
  /** The journal of the class counts these days. */
  days?: number[];
}

interface Lesson {
  materialId: string;
  profileId: string;
  language: LanguageCode;
  title: string | null;
  createdAt: Date;
  /** The class lesson that this one is a copy of. */
  originId: string | null;
  /** The lesson of the class itself: its homework is for the whole class. */
  shared: boolean;
}

type Row = typeof homework.$inferSelect;

/** A lesson with words or rules, or with a homework that was made from them before. */
export const taught = sql`(exists (select 1 from ${dictionaryWordSource}
    where ${dictionaryWordSource.materialId} = ${material.id})
  or exists (select 1 from ${textbookEntrySource}
    where ${textbookEntrySource.materialId} = ${material.id})
  or exists (select 1 from ${homework}
    where ${homework.materialId} = ${material.id} and ${homework.content} is not null))`;

/**
 * A lesson of this Profile of this Learner that can have a homework, or null. "closed" for a class
 * lesson of a person who is no longer in the class.
 */
async function ownLesson(
  env: Env,
  userId: string,
  profileId: string,
  materialId: string,
): Promise<Lesson | "closed" | null> {
  const profile = await findProfile(env, userId, profileId);
  // «Домашка» is where the sessions are.
  if (!profile || !TRAINER_LANGUAGES.includes(profile.language)) return null;
  const [row] = await drizzle(env.DB)
    .select({ title: material.title, createdAt: material.createdAt, originId: material.originId })
    .from(material)
    .where(and(eq(material.id, materialId), eq(material.profileId, profileId), taught));
  if (!row) return null;
  if ((await classLessonsClosed(env, profileId))([materialId])) return "closed";
  const shared = Boolean(profile.classroomId) && !row.originId;
  return { materialId, profileId, language: profile.language, shared, ...row };
}

/** A lesson as the homework of the class is made from it, whoever its notebook belongs to. */
async function classLesson(d: DrizzleD1Database, materialId: string): Promise<Lesson | undefined> {
  const [row] = await d
    .select({
      profileId: material.profileId,
      language: profile.language,
      title: material.title,
      createdAt: material.createdAt,
    })
    .from(material)
    .innerJoin(profile, eq(profile.id, material.profileId))
    .where(eq(material.id, materialId));
  return (
    row && {
      ...row,
      materialId,
      language: row.language as LanguageCode,
      originId: null,
      shared: true,
    }
  );
}

const readRow = async (d: DrizzleD1Database, materialId: string): Promise<Row | undefined> =>
  (await d.select().from(homework).where(eq(homework.materialId, materialId)))[0];

/** The homework of a lesson that was made, with the parsed columns. */
async function madeHomework(env: Env, userId: string, profileId: string, materialId: string) {
  const lesson = await ownLesson(env, userId, profileId, materialId);
  if (lesson === "closed") return "closed";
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
        const { right, form, wrong } = result;
        return { hint, text: form, right, ...(wrong && { wrong }), ...(!right && { reason }) };
      }),
      checked: Boolean(results.gaps),
    },
    write: {
      topic: write.topic,
      points: write.points,
      ...(answers.write !== undefined && { text: answers.write }),
      ...(checked && {
        result: checked.parts,
        ...(checked.tips?.length && { tips: checked.tips }),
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
  const closed = await classLessonsClosed(env, profileId);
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
    items: rows
      .filter(({ materialId }) => !closed([materialId]))
      .map(({ materialId, title, createdAt, made, doneAt }) => ({
        materialId,
        ...(title && { title }),
        createdAt: createdAt.toISOString(),
        state: doneAt ? "done" : made ? "started" : "new",
        ...(doneAt && { doneAt: doneAt.toISOString() }),
      })),
  };
}

/** The rules that a lesson teaches. */
async function lessonRules(d: DrizzleD1Database, lesson: Lesson): Promise<TextbookRule[]> {
  const sources = await d
    .select({ id: textbookEntrySource.entryId })
    .from(textbookEntrySource)
    .where(eq(textbookEntrySource.materialId, lesson.materialId));
  const ids = new Set(sources.map((s) => s.id));
  return (await textbookRules(d, lesson.profileId)).filter((r) => ids.has(r.id));
}

/** What the homework of a lesson is made from: its rules, its words and the words before it. */
async function lessonInput(d: DrizzleD1Database, lesson: Lesson): Promise<LessonInput> {
  const [words, before] = await d.batch([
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
      .select({ id: dictionaryWord.id, word: dictionaryWord.word, article: dictionaryWord.article })
      .from(dictionaryWord)
      .innerJoin(dictionaryWordSource, eq(dictionaryWordSource.wordId, dictionaryWord.id))
      .innerJoin(material, eq(material.id, dictionaryWordSource.materialId))
      .where(
        and(
          eq(material.profileId, lesson.profileId),
          lt(material.createdAt, lesson.createdAt),
          // No word that only a closed lesson gives.
          inArray(material.id, openLessonIds(d)),
        ),
      )
      .groupBy(dictionaryWord.id)
      .orderBy(desc(sql`max(${material.createdAt})`))
      .limit(EARLIER_WORDS + LESSON_WORDS),
  ]);
  // A gap on a word marked «Знаю» would bring nothing back. The homework of a class asks all words,
  // whatever one person knows.
  const unknown = lesson.shared ? words : words.filter((w) => !w.knownAt);
  const targets = (unknown.length > 0 ? unknown : words).slice(0, LESSON_WORDS);
  const taken = new Set(targets.map((w) => w.id));
  return {
    language: lesson.language,
    rules: await lessonRules(d, lesson),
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
 * Gives a copy of a class lesson the homework of that lesson, with the words and rules of its own
 * notebook. A gap whose word or rule the notebook has not names none.
 */
async function copyHomework(d: DrizzleD1Database, lesson: Lesson, content: HomeworkContent) {
  const { gaps } = content.gaps;
  const [words, rules] = await d.batch([
    d
      .select({ id: dictionaryWord.id, originId: dictionaryWord.originId })
      .from(dictionaryWord)
      .where(
        and(
          eq(dictionaryWord.profileId, lesson.profileId),
          inArray(
            dictionaryWord.originId,
            gaps.flatMap((g) => g.wordId ?? []),
          ),
        ),
      ),
    d
      .select({ id: textbookEntry.id, originId: textbookEntry.originId })
      .from(textbookEntry)
      .innerJoin(textbookTopic, eq(textbookTopic.id, textbookEntry.topicId))
      .where(
        and(
          eq(textbookTopic.profileId, lesson.profileId),
          inArray(
            textbookEntry.originId,
            gaps.flatMap((g) => g.ruleId ?? []),
          ),
        ),
      ),
  ]);
  const own = new Map([...words, ...rules].map((r) => [r.originId, r.id]));
  const copy: HomeworkContent = {
    ...content,
    gaps: {
      ...content.gaps,
      gaps: gaps.map(({ wordId, ruleId, ...gap }) => ({
        ...gap,
        ...(own.has(wordId!) && { wordId: own.get(wordId!)! }),
        ...(own.has(ruleId!) && { ruleId: own.get(ruleId!)! }),
      })),
    },
  };
  const set = { content: JSON.stringify(copy), makingSince: null, makeError: null };
  await d
    .insert(homework)
    .values({ materialId: lesson.materialId, ...set })
    .onConflictDoUpdate({ target: homework.materialId, set, setWhere: isNull(homework.content) });
}

/**
 * Makes the homework of a class lesson again after a correction of it, one time for the class: the
 * copies that no person has started take the new one when they are opened. Gives the reason when the
 * model wrote none, and the old one then stays. The copies of the lesson are corrected before.
 */
export async function remakeClassHomework(
  env: Env,
  originId: string,
): Promise<{ reason: string } | undefined> {
  const d = drizzle(env.DB);
  const lesson = await classLesson(d, originId);
  if (!lesson) return;
  const row = await readRow(d, originId);
  const own = eq(homework.materialId, originId);
  if (row?.content) {
    const written = await writeHomework(env, originId, await lessonInput(d, lesson));
    if (!("content" in written)) return { reason: written.reason };
    await d
      .update(homework)
      .set({ content: JSON.stringify(written.content), answers: "{}", results: "{}", doneAt: null })
      .where(own);
  } else if (row) {
    // The corrected lesson gets new tries.
    await d.update(homework).set({ makeTries: 0 }).where(own);
  }
  const copies = d
    .select({ id: material.id })
    .from(material)
    .innerJoin(profile, eq(profile.id, material.profileId))
    .where(and(eq(material.originId, originId), isNotNull(profile.classroomId)));
  await d
    .delete(homework)
    .where(
      and(
        inArray(homework.materialId, copies),
        eq(homework.answers, "{}"),
        eq(homework.results, "{}"),
      ),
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
): Promise<Homework | "closed" | null> {
  const lesson = await ownLesson(env, userId, profileId, materialId);
  if (lesson === "closed") return "closed";
  if (!lesson) return null;
  const d = drizzle(env.DB);
  let row = await readRow(d, materialId);
  if (!row?.content) {
    // A copy takes the homework of its class lesson. Until that one is made, its state shows.
    const source = (lesson.originId && (await classLesson(d, lesson.originId))) || lesson;
    row = await readRow(d, source.materialId);
    if (!row || (retry && !row.content)) {
      await make(env, d, source);
      row = await readRow(d, source.materialId);
    }
    if (source !== lesson && row?.content) {
      await copyHomework(d, lesson, JSON.parse(row.content) as HomeworkContent);
      row = await readRow(d, materialId);
    }
  }
  return view(env, lesson, row);
}

/** `column` with the JSON of `value` at `path`. */
const withJson = (column: unknown, path: string, value: unknown) =>
  sql`json_set(${column}, ${path}, json(${JSON.stringify(value)}))`;

/** The results with the checked part and the time of its check. */
const withResult = (part: HomeworkPartName, value: unknown, at: number) =>
  sql`json_insert(${withJson(homework.results, `$.${part}`, value)}, '$.days[#]', ${at})`;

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
): Promise<Homework | "notFound" | "checked" | "closed"> {
  const made = await madeHomework(env, userId, profileId, materialId);
  if (made === "closed") return "closed";
  if (!made) return "notFound";
  const { d, lesson, content, answers, results } = made;
  const reads = choices !== undefined || questions !== undefined;
  if ((reads && results.read) || (gaps && results.gaps)) return "checked";
  let next = sql`${homework.answers}`;
  if (reads)
    next = withJson(next, "$.read", {
      choices: content.read.choices.map((_, i) => choices?.[i] ?? answers.read?.choices[i] ?? -1),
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
    // A check that ran meanwhile has taken the answers, so none comes back.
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
): Promise<Homework | "notFound" | "checked" | "failed" | "closed"> {
  const made = await madeHomework(env, userId, profileId, materialId);
  if (made === "closed") return "closed";
  if (!made) return "notFound";
  const { d, lesson, content, answers, results } = made;
  if (results[part] && (part !== "write" || answers.write === undefined)) return "checked";
  const path = `$.${part}`;
  const own = eq(homework.materialId, materialId);
  const at = Date.now();
  if (part === "read") {
    const written = answers.read?.questions ?? [];
    const questions = await checkQuestions(env, materialId, lesson.language, content.read, written);
    if (questions === "failed") return "failed";
    const chosen = { choices: answers.read?.choices ?? [], questions: [] };
    await d
      .update(homework)
      .set({
        results: withResult(part, questions, at),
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
    const mistakes = await mistakeStatements(
      d,
      lesson.profileId,
      content.gaps.gaps.flatMap(({ wordId, ruleId }, i) => {
        const { wrong, form } = gaps[i]!;
        return wrong ? [{ wordId, ruleId, wrong, right: form }] : [];
      }),
    );
    const taken = await d
      .update(homework)
      .set({
        results: withResult(part, { gaps, returns: back.labels, at }, at),
        answers: sql`json_remove(${homework.answers}, ${path})`,
      })
      .where(and(own, unchecked(part)))
      .run();
    // Two requests at once must not count the same mistake twice.
    const [first, ...rest] = [...back.statements, ...mistakes];
    if (taken.meta.changes && first) await d.batch([first, ...rest]);
  } else {
    const letter = answers.write ?? "";
    const rules = (await memberOf(d, lesson.profileId)) ? await lessonRules(d, lesson) : [];
    const check = await checkText(env, materialId, lesson.language, content.write, letter, rules);
    if (check === "failed") return "failed";
    // One batch, so that of two requests at once only the first one finds no check before it.
    const [[before]] = await d.batch([
      d.select({ results: homework.results }).from(homework).where(own),
      d
        .update(homework)
        .set({
          results: withResult(part, { ...check.result, at }, at),
          answers: sql`json_remove(${homework.answers}, ${path})`,
        })
        .where(own),
    ]);
    const kept = (JSON.parse(before!.results) as Results).write?.parts;
    const [first, ...rest] = await mistakeStatements(
      d,
      lesson.profileId,
      writtenMistakes(letter, check.fixes, rules, kept),
    );
    if (first) await d.batch([first, ...rest]);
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
