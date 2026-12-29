// «Здесь ошибка»: the Learner asks to check one rule. One call of the lesson model reads the rule
// and the rules of the same lessons in the other place (content/tutor/rule-check.md). A fix is
// written into «Учебник» and «Конспект» in one batch, or not at all, and «Вернуть, как было» takes
// it back while the rules still hold it.
import { and, asc, eq, exists, inArray, isNull, sql } from "drizzle-orm";
import { type DrizzleD1Database, drizzle } from "drizzle-orm/d1";
import { RuleCheckAnswer as AnswerSchema } from "../../../../../libs/contract/src/models/models.zod.ts";
import type {
  CheckedRule,
  LanguageCode,
  RuleChange,
  RuleCheckAnswer,
  RuleCheckRequest,
  RuleCheckResult,
  RuleTakeBack,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import {
  material,
  materialDigest,
  profile,
  ruleCheck,
  textbookAngle,
  textbookEntry,
} from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import { ModelUnavailable, chat } from "../../shared/models/chat.ts";
import { lessonModel } from "../../shared/models/roles.ts";
import {
  RULE_CHANGED_SINCE,
  RULE_CHECK_FAILED,
  RULE_CHECK_LIMIT,
  RULE_CHECK_RUNNING,
  RULE_TAKE_BACK_FAILED,
} from "../../shared/reasons.ts";
import { sentences, structured } from "../../shared/structured.ts";
import { waitsForTextbook } from "../../shared/textbookTurn.ts";
import {
  MAX_WHY_SENTENCES,
  type StoredDigest,
  exceptionLines,
  fill,
  readDigest,
  sheetLines,
  viewFaults,
} from "../digest/index.ts";
import { costMicroUsd, recordCall, tokensWithin } from "../economy/index.ts";
import { type Playbook, currentEdition, loadPlaybook, withVariants } from "../playbook/index.ts";
import { languageName } from "../profiles/index.ts";
import { classLessonsClosed } from "./closedLessons.ts";
import {
  type AngleText,
  type EntryText,
  type FixTexts,
  entryText,
  openBlockFixes,
  textbookHolds,
} from "./ruleFix.ts";
import { listed } from "./readyTables.ts";
import { buildView, viewStatements } from "./textbook.ts";

/** Checks that a Learner may start between two midnights UTC, over all Profiles. */
const DAY_LIMIT = 20;
/** A check that still runs after this never ended, so it stops blocking its rule. */
const RUNNING_MS = 5 * 60 * 1000;
/** The call ends before the check stops blocking. */
const CALL_TIMEOUT_MS = 150 * 1000;
/** The most one check costs. */
const CHECK_LIMIT_MICRO_USD = 100_000;
/** Room for the answer, the reasoning of the model included. */
const MAX_TOKENS = 8_000;
/** Fewer tokens than this hold no answer, so the model is not called. */
const MIN_ANSWER_TOKENS = 1_000;
/** How much of the other place the request holds, so that its cost has a limit. */
const OTHER_CHARACTERS = 30_000;

const shape = structured<RuleCheckAnswer>("RuleCheck", AnswerSchema);

type Block = StoredDigest["blocks"][number];

/** A rule as it is stored: of «Учебник», or of «Конспект». */
type Stored = { title: string } & (
  | { entry: EntryText; angles: AngleText[] }
  | { materialId: string; block: Block }
);

/** A rule of the request, under its number as the model reads it. */
type Rule = Stored & { sent: CheckedRule };

/** A rule with what the model reads of it, not numbered yet. */
type Found = Stored & { content: Omit<CheckedRule, "id"> };

const placeOf = (rule: Rule) => ("entry" in rule ? "«Учебник»" : "«Конспект»");

/** The pressed rule first, then those of the same lessons in the other place. */
interface Rules {
  /** The lesson the cost counts on. */
  materialId: string;
  /** The lessons of the pressed rule. */
  lessons: string[];
  ref: string;
  rules: Rule[];
}

/** JSON with its keys in order and no empty list, to compare two values. */
const stable = (value: unknown) =>
  JSON.stringify(value, (_, v: unknown) => {
    if (Array.isArray(v)) return v.length ? (v as unknown[]) : undefined;
    return v && typeof v === "object" ? Object.fromEntries(Object.entries(v).sort()) : v;
  });

const differs = (a: unknown, b: unknown) => stable(a) !== stable(b);

/** The rules that the request names, or nothing when the Profile has no such rule. */
async function readRules(
  d: DrizzleD1Database,
  profileId: string,
  request: RuleCheckRequest,
): Promise<Rules | undefined> {
  const [topics, entries, angles, links, sources, lessons] = await d.batch(
    viewStatements(d, [profileId]),
  );
  const view = buildView({ topics, entries, angles, links, sources, lessons });
  const all = view.topics.flatMap((t) => t.entries);
  const materialsOf = (e: (typeof all)[number]) => [
    ...e.sources,
    ...e.angles.map((a) => a.materialId),
  ];
  const pressed = request.entryId ? view.entryById.get(request.entryId) : undefined;
  if (request.entryId && !pressed) return undefined;
  const ids = pressed ? [...new Set(materialsOf(pressed))] : [request.materialId!];
  if (!ids.length) return undefined;
  const lessonRows = await d
    .select({ id: material.id, digest: materialDigest.digest })
    .from(material)
    .leftJoin(materialDigest, eq(materialDigest.materialId, material.id))
    .where(and(eq(material.profileId, profileId), inArray(material.id, ids)))
    .orderBy(asc(material.createdAt));

  const entryRule = (e: (typeof all)[number]): Found => {
    const row = entries.find((r) => r.id === e.id)!;
    return {
      title: e.title,
      entry: entryText(row),
      // In the order of the view, which leaves out a note with no text.
      angles: e.angles.map((a) =>
        angles.find((r) => r.entryId === e.id && r.materialId === a.materialId)!,
      ),
      content: {
        rules: e.rule,
        ...(e.view && { view: e.view }),
        ...(e.table && { table: e.table }),
        examples: e.examples,
        ...(e.exceptions && { exceptions: e.exceptions }),
        ...(e.angles.length > 0 && {
          angles: e.angles.map(({ heading, text }) => ({ heading, text })),
        }),
      },
    };
  };
  const blockRules = lessonRows.flatMap(({ id, digest }): Found[] => {
    if (!digest) return [];
    const stored = (JSON.parse(digest) as StoredDigest).blocks;
    return readDigest(digest).blocks.map((read) => {
      const { title, rules, view, table, examples } = read;
      return {
        title,
        materialId: id,
        block: stored.find((b) => b.id === read.id)!,
        content: { rules, ...(view && { view }), ...(table && { table }), examples },
      };
    });
  });

  const first = pressed
    ? entryRule(pressed)
    : blockRules.find((r) => "block" in r && r.block.id === request.blockId);
  const lesson = lessonRows[0]?.id;
  if (!first || !lesson) return undefined;
  const others = pressed
    ? blockRules
    : all.filter((e) => materialsOf(e).includes(lesson)).map(entryRule);

  const rules: Rule[] = [];
  let room = OTHER_CHARACTERS;
  for (const [i, { content, ...rule }] of [first, ...others].entries()) {
    const sent = { id: String(i + 1), ...content };
    if (i > 0) room -= JSON.stringify(sent).length;
    if (room < 0) break;
    rules.push({ ...rule, sent });
  }
  return {
    materialId: lesson,
    lessons: ids,
    ref: pressed ? pressed.id : `${lesson}/${request.blockId}`,
    rules,
  };
}

const ruleText = (rule: Rule) =>
  `${placeOf(rule)}, правило «${rule.title}»\n${JSON.stringify(rule.sent)}`;

function userMessage([pressed, ...others]: Rule[], note?: string): string {
  const other = "entry" in pressed! ? "«Конспекта»" : "«Учебника»";
  return [
    `## Правило, у которого Ученик нажал кнопку\n\n${ruleText(pressed!)}`,
    `## Правила тех же уроков из ${other}\n\n${others.map(ruleText).join("\n\n") || "Нет."}`,
    ...(note?.trim() ? [`## Заметка Ученика\n\n${note.trim()}`] : []),
  ].join("\n\n");
}

/** One call of the lesson model; nothing when it gives no answer that can be read. */
async function ask(
  env: Env,
  playbook: Playbook,
  materialId: string,
  language: string,
  user: string,
): Promise<RuleCheckAnswer | undefined> {
  const system = fill(withVariants(playbook, "content/tutor/rule-check.md"), language);
  const model = lessonModel(env);
  const format = shape.responseFormat();
  // More tokens than a request of these characters takes, in Russian too.
  const inputTokens = Math.ceil((system + user + JSON.stringify(format.schema)).length / 2);
  const maxTokens = tokensWithin(model.model, inputTokens, CHECK_LIMIT_MICRO_USD, MAX_TOKENS);
  if (maxTokens < MIN_ANSWER_TOKENS) return undefined;
  const record = { step: "checkRule" as const, model: model.model };
  try {
    const answer = await chat(
      model,
      [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      {
        json: format,
        maxTokens,
        reasoningEffort: "low",
        // Nothing is read from the cache later, so nothing is written to it.
        promptCache: "explicit",
        retryRefusalsOnly: true,
        timeoutMs: CALL_TIMEOUT_MS,
      },
    );
    await recordCall(env, materialId, {
      ...record,
      inputTokens: answer.inputTokens,
      outputTokens: answer.outputTokens,
      reasoningTokens: answer.reasoningTokens,
      costMicroUsd: costMicroUsd(model.model, answer.inputTokens, answer.outputTokens, answer),
    });
    const read = shape.read(answer.text);
    if (read.ok) return read.value;
    console.warn("A rule check that cannot be read", materialId, read.errors);
  } catch (error) {
    if (!(error instanceof ModelUnavailable)) throw error;
    console.warn("No rule check from the model", materialId, error.message);
    // The provider may bill a call that gave nothing: it is written at the most it can cost.
    if (!error.refused)
      await recordCall(env, materialId, {
        ...record,
        costMicroUsd: costMicroUsd(model.model, inputTokens, maxTokens),
      });
  }
  return undefined;
}

/**
 * The rule as the answer leaves it: a part that the answer leaves out stays. Nothing when the
 * answer changes the kind of the view or the number of the notes.
 */
function fixedRule(sent: CheckedRule, got: CheckedRule): CheckedRule | undefined {
  if (sent.view && got.view && got.view.kind !== sent.view.kind) return undefined;
  if (got.angles && got.angles.length !== (sent.angles?.length ?? 0)) return undefined;
  return {
    ...sent,
    rules: got.rules,
    examples: got.examples,
    ...(sent.view && got.view && { view: got.view }),
    ...(sent.table && got.table && { table: got.table }),
    ...(got.exceptions && { exceptions: got.exceptions }),
    ...(got.angles && { angles: got.angles }),
  };
}

/** What the code checks of a lesson and of a sheet say about a rule. */
function faults(title: string, rule: CheckedRule, maxCaptionWords: number | undefined): string[] {
  const long = (texts: string[]) => texts.flatMap(sentences).length > MAX_WHY_SENTENCES;
  const { view, table, examples, rules, angles = [] } = rule;
  return [
    ...(view && long(rules) ? ["long rule"] : []),
    ...angles.flatMap((a, i) => (long([a.text]) ? [`long note ${i}`] : [])),
    // Code builds a `simple` table itself, so it needs no check.
    ...(view && view.kind !== "simple" && maxCaptionWords !== undefined
      ? viewFaults({ id: "", title, rules, view, table, examples }, maxCaptionWords)
      : []),
  ];
}

/** A rule as the lines that the Learner compares. */
const lines = ({ rules, view, table, exceptions, examples, angles = [] }: CheckedRule) => [
  ...rules,
  // The lines of a table mark the changing part with asterisks, which the page does not show.
  ...sheetLines({ view, table }).map((line) => line.replaceAll("*", "")),
  ...exceptionLines(exceptions).slice(1),
  ...examples.map((e) => `${e.target} — ${e.translation}`),
  ...angles.map((a) => `${a.heading}: ${a.text}`),
];

/** The lines that a fix took out and put in, paired in their order. */
function changesOf(before: CheckedRule, after: CheckedRule): RuleChange[] {
  const [old, now] = [lines(before), lines(after)];
  const removed = old.filter((line) => !now.includes(line));
  const added = now.filter((line) => !old.includes(line));
  return Array.from({ length: Math.max(removed.length, added.length) }, (_, i) => ({
    ...(removed[i] !== undefined && { before: removed[i] }),
    ...(added[i] !== undefined && { after: added[i] }),
  }));
}

/** The stored texts that a fix of these rules changes, as they are and as they become. */
function writesOf(fixes: { rule: Rule; next: CheckedRule }[]) {
  const before: FixTexts = { entries: [], angles: [], blocks: [] };
  const after: FixTexts = { entries: [], angles: [], blocks: [] };
  for (const { rule, next } of fixes) {
    const { sent } = rule;
    if ("entry" in rule) {
      const { entry } = rule;
      const fixed: EntryText = {
        ...entry,
        ...(differs(sent.rules, next.rules) && { rule: JSON.stringify(next.rules) }),
        ...(differs(sent.view, next.view) && { viewJson: JSON.stringify(next.view) }),
        ...(differs(sent.table, next.table) && { tableJson: JSON.stringify(next.table) }),
        ...(differs(sent.examples, next.examples) && { examples: JSON.stringify(next.examples) }),
        ...(differs(sent.exceptions, next.exceptions) && {
          exceptions: next.exceptions?.length ? JSON.stringify(next.exceptions) : null,
        }),
      };
      if (differs(entry, fixed)) {
        before.entries.push(entry);
        after.entries.push(fixed);
      }
      for (const [i, angle] of rule.angles.entries()) {
        const now = next.angles![i]!;
        if (!differs(sent.angles![i], now)) continue;
        const { entryId, materialId, heading, text } = angle;
        before.angles.push({ entryId, materialId, heading, text });
        after.angles.push({ entryId, materialId, ...now });
      }
    } else {
      const { materialId, block } = rule;
      const fixed: Block = {
        ...block,
        ...(differs(sent.rules, next.rules) && { rules: next.rules }),
        ...(differs(sent.view, next.view) && { view: next.view }),
        ...(differs(sent.table, next.table) && { table: next.table }),
        ...(differs(sent.examples, next.examples) && { examples: next.examples }),
      };
      if (differs(block, fixed)) {
        before.blocks.push({ materialId, block });
        after.blocks.push({ materialId, block: fixed });
      }
    }
  }
  return { before, after };
}

/** A lesson edit of the Profile runs: its Material holds the Profile and still waits. */
const lessonEditRuns = (d: DrizzleD1Database, profileId: string) =>
  exists(
    d
      .select({ id: material.id })
      .from(profile)
      .innerJoin(material, eq(material.id, profile.activeMaterialId))
      .where(and(eq(profile.id, profileId), waitsForTextbook())),
  );

/**
 * Writes `to` in place of `from`, in «Учебник» and «Конспект», and marks the check, all in one
 * batch or nothing. `held`: a lesson edit of the Profile runs. `changed`: the rules are no longer
 * `from`.
 */
async function swap(
  env: Env,
  profileId: string,
  from: FixTexts,
  to: FixTexts,
  /** The row of the check before the mark, the mark, and the row after it. */
  check: {
    open: ReturnType<typeof and>;
    mark: Partial<typeof ruleCheck.$inferInsert>;
    marked: ReturnType<typeof and>;
  },
): Promise<"done" | "held" | "changed"> {
  const d = drizzle(env.DB);
  const entryIds = from.entries.map((e) => e.id);
  const angleIds = from.angles.map((a) => a.entryId);
  const lessonIds = [...new Set(from.blocks.map((b) => b.materialId))];
  const [held, entries, angles, digests] = await d.batch([
    d
      .select({ id: profile.id })
      .from(profile)
      .where(and(eq(profile.id, profileId), lessonEditRuns(d, profileId))),
    d.select().from(textbookEntry).where(inArray(textbookEntry.id, entryIds)),
    d.select().from(textbookAngle).where(inArray(textbookAngle.entryId, angleIds)),
    d.select().from(materialDigest).where(inArray(materialDigest.materialId, lessonIds)),
  ]);
  if (held.length) return "held";

  /** Each lesson as it is, and with the blocks of `to`. */
  const lessons = [];
  for (const materialId of lessonIds) {
    const stored = digests.find((r) => r.materialId === materialId)?.digest;
    if (!stored) return "changed";
    const digest = JSON.parse(stored) as StoredDigest;
    for (const { block } of from.blocks.filter((b) => b.materialId === materialId)) {
      const i = digest.blocks.findIndex((b) => b.id === block.id);
      if (JSON.stringify(digest.blocks[i]) !== JSON.stringify(block)) return "changed";
      digest.blocks[i] = to.blocks.find(
        (b) => b.materialId === materialId && b.block.id === block.id,
      )!.block;
    }
    lessons.push({ materialId, stored, next: JSON.stringify(digest) });
  }
  if (!textbookHolds({ entries, angles }, from)) return "changed";

  // The same conditions inside the write, against a change since the read. Each list is one
  // parameter, since a D1 statement takes at most 100.
  const same = (rows: unknown[], query: ReturnType<typeof sql>) =>
    sql`(select count(*) from json_each(${JSON.stringify(rows)}) j join ${query}) = ${rows.length}`;
  const field = (name: string) => sql.raw(`json_extract(j.value, '$.${name}')`);
  const unchanged = and(
    sql`not ${lessonEditRuns(d, profileId)}`,
    same(
      from.entries,
      sql`${textbookEntry} on ${textbookEntry.id} = ${field("id")} and ${textbookEntry.rule} = ${field("rule")} and ${textbookEntry.viewJson} is ${field("viewJson")} and ${textbookEntry.tableJson} is ${field("tableJson")} and ${textbookEntry.examples} = ${field("examples")} and ${textbookEntry.exceptions} is ${field("exceptions")}`,
    ),
    same(
      from.angles,
      sql`${textbookAngle} on ${textbookAngle.entryId} = ${field("entryId")} and ${textbookAngle.materialId} = ${field("materialId")} and ${textbookAngle.heading} = ${field("heading")} and ${textbookAngle.text} = ${field("text")}`,
    ),
    same(
      lessons.map(({ materialId, stored }) => ({ materialId, stored })),
      sql`${materialDigest} on ${materialDigest.materialId} = ${field("materialId")} and ${materialDigest.digest} = ${field("stored")}`,
    ),
  );
  const marked = exists(d.select({ id: ruleCheck.id }).from(ruleCheck).where(check.marked));
  const [done] = await d.batch([
    d
      .update(ruleCheck)
      .set(check.mark)
      .where(and(check.open, unchanged))
      .returning({ id: ruleCheck.id }),
    ...to.entries.map(({ id, ...text }, i) => {
      const old = from.entries[i]!;
      // The tenses that the rule teaches are read from it again.
      const reread = (["rule", "viewJson", "tableJson", "exceptions"] as const).some(
        (key) => text[key] !== old[key],
      );
      return d
        .update(textbookEntry)
        .set({ ...text, ...(reread && { tenses: null }) })
        .where(and(eq(textbookEntry.id, id), marked));
    }),
    ...to.angles.map(({ entryId, materialId, heading, text }) =>
      d
        .update(textbookAngle)
        .set({ heading, text })
        .where(
          and(eq(textbookAngle.entryId, entryId), eq(textbookAngle.materialId, materialId), marked),
        ),
    ),
    ...lessons.map(({ materialId, next }) =>
      d
        .update(materialDigest)
        .set({ digest: next })
        .where(and(eq(materialDigest.materialId, materialId), marked)),
    ),
  ]);
  // A change between the read and the write: the check of the next try reads the new texts.
  return done.length ? "done" : "changed";
}

/**
 * Takes a place among the checks of the day and marks the rule as being checked, in one statement.
 * Nothing when the Learner has no check left or the rule is being checked.
 */
async function start(
  env: Env,
  userId: string,
  profileId: string,
  { materialId, ref }: Rules,
): Promise<{ id: string } | RuleCheckResult> {
  const d = drizzle(env.DB);
  const id = crypto.randomUUID();
  const now = Date.now();
  const midnight = now - (now % 86_400_000);
  const today = sql`(select count(*) from ${ruleCheck} join ${profile} on ${profile.id} = ${ruleCheck.profileId} where ${profile.userId} = ${userId} and ${ruleCheck.createdAt} >= ${midnight})`;
  const taken = await d.run(
    sql`insert into ${ruleCheck} (id, profile_id, material_id, rule_ref, status, created_at) select ${id}, ${profileId}, ${materialId}, ${ref}, 'running', ${now} where ${today} < ${DAY_LIMIT} and not exists (select 1 from ${ruleCheck} where ${ruleCheck.profileId} = ${profileId} and ${ruleCheck.ruleRef} = ${ref} and ${ruleCheck.status} = 'running' and ${ruleCheck.createdAt} > ${now - RUNNING_MS})`,
  );
  if (taken.meta.changes) return { id };
  const [row] = await d.all<{ count: number }>(sql`select ${today} as count`);
  return row!.count < DAY_LIMIT
    ? { status: "failed", text: RULE_CHECK_RUNNING, changes: [] }
    : { status: "limit", text: RULE_CHECK_LIMIT, changes: [] };
}

/** Checks one rule of the Profile and fixes it, and those that say the same, when it is wrong. */
export async function checkRule(
  env: Env,
  userId: string,
  profileId: string,
  request: RuleCheckRequest,
): Promise<RuleCheckResult | "notFound" | "badRequest" | "readOnly" | "closed"> {
  const { entryId, materialId, blockId, note } = request;
  if (entryId ? materialId || blockId : !(materialId && blockId)) return "badRequest";
  const d = drizzle(env.DB);
  const [owned] = await d
    .select({ language: profile.language, readOnly: profile.readOnly })
    .from(profile)
    .where(and(eq(profile.id, profileId), eq(profile.userId, userId)));
  if (!owned) return "notFound";
  if (owned.readOnly) return "readOnly";
  const found = await readRules(d, profileId, request);
  if (!found) return "notFound";
  if ((await classLessonsClosed(env, profileId))(found.lessons)) return "closed";
  const started = await start(env, userId, profileId, found);
  if (!("id" in started)) return started;

  const { id } = started;
  const running = and(eq(ruleCheck.id, id), eq(ruleCheck.status, "running"));
  const end = (status: "right" | "failed", answer?: string) =>
    d.update(ruleCheck).set({ status, answer }).where(running);
  const failed = async (): Promise<RuleCheckResult> => {
    await end("failed");
    return { status: "failed", text: RULE_CHECK_FAILED, changes: [] };
  };
  try {
    const playbook = await loadPlaybook(env, await currentEdition(env));
    const answer = await ask(
      env,
      playbook,
      found.materialId,
      languageName(owned.language as LanguageCode),
      userMessage(found.rules, note),
    );
    if (!answer) return await failed();

    const { maxCaptionWords } = playbook.checks;
    const fixes: { rule: Rule; next: CheckedRule }[] = [];
    for (const got of answer.rules) {
      const rule = found.rules.find((r) => r.sent.id === got.id);
      const next = rule && fixedRule(rule.sent, got);
      if (!next) return await failed();
      const old = faults(rule.title, rule.sent, maxCaptionWords);
      const fresh = faults(rule.title, next, maxCaptionWords).filter((f) => !old.includes(f));
      if (fresh.length) {
        console.warn("A rule fix fails the checks", id, fresh);
        return await failed();
      }
      if (differs(rule.sent, next)) fixes.push({ rule, next });
    }
    const { before, after } = writesOf(fixes);
    if (!before.entries.length && !before.angles.length && !before.blocks.length) {
      // A mistake with no fix leaves the wrong rule, so the check failed.
      if (answer.mistake) return await failed();
      await end("right", answer.reply);
      return { status: "right", text: answer.reply, changes: [] };
    }
    const written = await swap(env, profileId, before, after, {
      open: running,
      mark: {
        status: "fixed",
        answer: answer.reply,
        beforeJson: JSON.stringify(before),
        afterJson: JSON.stringify(after),
      },
      marked: and(eq(ruleCheck.id, id), eq(ruleCheck.status, "fixed")),
    });
    if (written !== "done") return await failed();
    const changes = fixes.flatMap(({ rule, next }) => changesOf(rule.sent, next));
    return {
      status: "fixed",
      text: answer.reply,
      // A rule of both places changes the same lines twice.
      changes: [...new Map(changes.map((c) => [JSON.stringify(c), c])).values()],
      checkId: id,
    };
  } catch (error) {
    console.error("A rule check broke", id, error);
    return await failed();
  }
}

/** «Вернуть, как было»: the texts of before the fix, while the rules still hold it. */
export async function takeBackRuleFix(
  env: Env,
  userId: string,
  profileId: string,
  checkId: string,
): Promise<RuleTakeBack | "notFound" | "readOnly"> {
  const d = drizzle(env.DB);
  const [row] = await d
    .select({ check: ruleCheck, readOnly: profile.readOnly })
    .from(ruleCheck)
    .innerJoin(profile, eq(profile.id, ruleCheck.profileId))
    .where(
      and(
        eq(ruleCheck.id, checkId),
        eq(ruleCheck.profileId, profileId),
        eq(profile.userId, userId),
        eq(ruleCheck.status, "fixed"),
      ),
    );
  if (!row) return "notFound";
  if (row.readOnly) return "readOnly";
  // Pressed again after it worked.
  if (row.check.undoneAt) return { status: "restored" };
  const undoneAt = new Date();
  const written = await swap(
    env,
    profileId,
    JSON.parse(row.check.afterJson!) as FixTexts,
    JSON.parse(row.check.beforeJson!) as FixTexts,
    {
      open: and(eq(ruleCheck.id, checkId), isNull(ruleCheck.undoneAt)),
      mark: { undoneAt },
      marked: and(eq(ruleCheck.id, checkId), eq(ruleCheck.undoneAt, undoneAt)),
    },
  );
  if (written === "done") return { status: "restored" };
  return written === "held"
    ? { status: "failed", text: RULE_TAKE_BACK_FAILED }
    : { status: "changed", text: RULE_CHANGED_SINCE };
}

/**
 * Block id → the check whose fix of this rule of «Конспект» «Вернуть, как было» can still take back.
 * The caller has checked that the Material is the Learner's.
 */
export async function openDigestFixes(
  env: Env,
  materialId: string,
): Promise<Record<string, string>> {
  const d = drizzle(env.DB);
  const fixes = await d
    .select({
      id: ruleCheck.id,
      ruleRef: ruleCheck.ruleRef,
      afterJson: ruleCheck.afterJson,
      createdAt: ruleCheck.createdAt,
    })
    .from(ruleCheck)
    .innerJoin(material, eq(material.profileId, ruleCheck.profileId))
    .where(
      and(eq(material.id, materialId), eq(ruleCheck.status, "fixed"), isNull(ruleCheck.undoneAt)),
    )
    .orderBy(asc(ruleCheck.createdAt));
  if (!fixes.length) return {};
  const texts = fixes.map((fix) => JSON.parse(fix.afterJson!) as FixTexts);
  const entryIds = texts.flatMap((t) => t.entries.map((e) => e.id));
  const angleIds = texts.flatMap((t) => t.angles.map((a) => a.entryId));
  const [digests, entries, angles] = await d.batch([
    d.select().from(materialDigest).where(eq(materialDigest.materialId, materialId)),
    d
      .select()
      .from(textbookEntry)
      .where(inArray(textbookEntry.id, listed(entryIds))),
    d
      .select()
      .from(textbookAngle)
      .where(inArray(textbookAngle.entryId, listed(angleIds))),
  ]);
  const lesson = digests[0];
  if (!lesson) return {};
  const { blocks } = JSON.parse(lesson.digest) as StoredDigest;
  return openBlockFixes(fixes, materialId, blocks, lesson.createdAt, { entries, angles });
}
