// The rule tasks a Profile has. The Tutor writes them from the rules of «Учебник», code checks
// them and the Methodologist reviews them; a doubtful one is dropped. A good one is stored and used
// again while the rule and the instructions stay the same. The calls are paid for by the session
// that asks, within its cost limit.
import { eq } from "drizzle-orm";
import { type DrizzleD1Database, drizzle } from "drizzle-orm/d1";
import { z } from "zod";
import type {
  LanguageCode,
  ModelStep,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import { ruleTask, textbookEntry, textbookTopic } from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import { methodologistModel, tutorModel } from "../../shared/models/roles.ts";
import { sessionRoomBeforeReview } from "../economy/index.ts";
import { structured } from "../../shared/structured.ts";
import {
  METHODOLOGIST_MAX_TOKENS,
  type Payer,
  ask,
  askStructured,
  exceptionLines,
  fill,
  sheetLines,
} from "../digest/index.ts";
import {
  type Playbook,
  currentEdition,
  loadPlaybook,
  standardsFor,
  withVariants,
} from "../playbook/index.ts";
import { languageName } from "../profiles/index.ts";
import type { TextbookRule } from "../textbook/index.ts";
import {
  type RuleTask,
  type RuleTaskBody,
  passesCodeChecks,
  rightPhrases,
  shownCue,
} from "./ruleTasks.ts";

/**
 * The most tokens one answer of each call gets; the limit of the session can give it fewer. The
 * Methodologist's model costs five times more for a token, so it gets the rest of the money.
 */
const WRITER_MAX_TOKENS = 8_000;
const CHECKER_MAX_TOKENS = 16_000;

/** Characters of a request beside its texts: the shape of the answer and the escapes of JSON. */
const REQUEST_ROOM = 2_000;

/** What one item of a writing takes: a rule, the question of a word or the sentences of a word. */
interface Item {
  /** Tokens of the writer's answer. */
  written: number;
  /** Characters of what was written, as the reviewer gets it. */
  candidate: number;
  /** Tokens of the reviewer's answer. */
  checked: number;
}

/** A rule gets up to 3 tasks, each with its hint and explanation. */
const RULE: Item = { written: 1_000, candidate: 1_500, checked: 300 };

/** A rule of one task and what the Learner reads about an answer. */
const about = { rule: z.number().int(), hint: z.string(), explanation: z.string() };

/** The Tutor's answer. `rule` is the number of a rule in the request. */
const written = structured(
  "RuleTasks",
  z.object({
    form: z.array(
      z.object({
        ...about,
        cue: z.string(),
        // Most cues need no tense: a task without one is still a task.
        tense: z.string().catch(""),
        answers: z.array(z.string()),
        // A list that comes wrong is left out: it never takes the tasks of the answer with it.
        phrases: z.array(z.string()).catch([]),
        translation: z.string(),
      }),
    ),
    sort: z.array(
      z.object({
        ...about,
        groups: z.array(z.object({ name: z.string(), words: z.array(z.string()) })),
      }),
    ),
    error: z.array(
      z.object({ ...about, right: z.string(), wrong: z.string(), translation: z.string() }),
    ),
    change: z.array(
      z.object({
        ...about,
        sentence: z.string(),
        change: z.string(),
        answers: z.array(z.string()),
        translation: z.string(),
      }),
    ),
  }),
);

const reviewed = structured(
  "TaskChecks",
  z.object({
    checks: z.array(
      z.object({ number: z.number().int(), ok: z.boolean(), problem: z.string().optional() }),
    ),
  }),
);

export async function sha256Hex(value: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * What a task is written from. A rule that changes gets new tasks. A sheet with no view keeps the
 * hash it had before the views, so its saved tasks stay.
 */
export const sourceHash = (
  { title, rule, view, table, examples, exceptions }: TextbookRule,
  language: string,
) =>
  sha256Hex([
    language,
    title,
    rule,
    table ?? null,
    examples,
    ...(view ? [view, exceptions ?? null] : []),
  ]);

/** The stored tasks of these rules that fit what each rule says now and the current instructions. */
export async function storedRuleTasks(
  env: Env,
  d: DrizzleD1Database,
  profileId: string,
  rules: readonly TextbookRule[],
  language: string,
): Promise<Map<string, RuleTask[]>> {
  const out = new Map<string, RuleTask[]>();
  if (rules.length === 0) return out;
  const edition = await currentEdition(env);
  const rows = await d
    .select({ task: ruleTask })
    .from(ruleTask)
    .innerJoin(textbookEntry, eq(textbookEntry.id, ruleTask.entryId))
    .innerJoin(textbookTopic, eq(textbookTopic.id, textbookEntry.topicId))
    .where(eq(textbookTopic.profileId, profileId))
    .orderBy(ruleTask.id);
  const hashes = new Map(
    await Promise.all(rules.map(async (r) => [r.id, await sourceHash(r, language)] as const)),
  );
  for (const { task } of rows) {
    if (task.playbookEdition !== edition || task.sourceHash !== hashes.get(task.entryId)) continue;
    const list = out.get(task.entryId) ?? [];
    list.push({
      id: task.id,
      entryId: task.entryId,
      body: JSON.parse(task.body) as RuleTaskBody,
    });
    out.set(task.entryId, list);
  }
  return out;
}

const ruleText = (r: TextbookRule, number: number) =>
  [
    `## Пункт ${number}. ${r.title} (тема «${r.topic}»)`,
    ...r.rule.map((line) => `- ${line}`),
    ...sheetLines(r),
    ...(r.examples.length > 0 ? ["Примеры:"] : []),
    ...r.examples.map((e) => `- ${e.target} — ${e.translation}`),
    ...exceptionLines(r.exceptions),
  ].join("\n");

export const rulesBlock = (rules: readonly TextbookRule[]) =>
  `Пункты Учебника:\n\n${rules.map((r, i) => ruleText(r, i + 1)).join("\n\n")}`;

/** A written task with the number of its rule in the request. */
interface Candidate {
  rule: number;
  body: RuleTaskBody;
}

const candidateText = ({ rule, body }: Candidate, number: number) => {
  const lines =
    body.kind === "form"
      ? [
          `Впиши форму: ${shownCue(body)}`,
          `Верные ответы: ${body.answers.join(", ")}`,
          `Фразы с ответом: ${body.phrases.join(" / ") || "нет"}`,
          `Перевод: ${body.translation}`,
        ]
      : body.kind === "sort"
        ? [
            "Разложи по группам.",
            ...body.groups.map((g) => `Группа «${g.name}»: ${g.words.join(", ")}`),
          ]
        : body.kind === "change"
          ? [
              `Измени предложение: ${body.sentence}`,
              `Что изменить: ${body.change}`,
              `Верные ответы: ${body.answers.join(" / ")}`,
              `Перевод: ${body.translation}`,
            ]
          : [
              `Найди ошибку: ${body.wrong}`,
              `Верное предложение: ${body.right}`,
              `Перевод: ${body.translation}`,
            ];
  return [
    `## Задание ${number} (Пункт ${rule})`,
    ...lines,
    `Подсказка: ${body.hint}`,
    `Объяснение: ${body.explanation}`,
  ].join("\n");
};

export const instructions = (p: Playbook, agent: "tutor" | "methodologist", language: string) =>
  [
    fill(withVariants(p, `content/${agent}/exercises.md`), language),
    standardsFor(p, { agent, prompt: "exercises.md", learnedLanguage: language }),
    `# Запретные слова\n\n${p.checks.forbiddenWords.join(", ")}`,
  ].join("\n\n");

/**
 * Asks the Methodologist about the numbered tasks of `request`. Returns the numbers of the ones that
 * passed: each has a check that is fine and none that is not.
 */
export async function review(
  env: Env,
  payer: Payer,
  step: ModelStep,
  p: Playbook,
  language: string,
  request: string,
): Promise<Set<number>> {
  const answer = await ask(
    env,
    methodologistModel(env),
    payer,
    step,
    [
      { role: "system", content: instructions(p, "methodologist", language) },
      { role: "user", content: request },
    ],
    // A session gives its own number of tokens in place of this one.
    { json: true, maxTokens: METHODOLOGIST_MAX_TOKENS },
  );
  const read = reviewed.read(answer);
  if (!read.ok) throw new Error(`Answer outside the review schema: ${read.errors.join("; ")}`);
  const passed = new Set(read.value.checks.filter((c) => c.ok).map((c) => c.number));
  for (const check of read.value.checks) if (!check.ok) passed.delete(check.number);
  return passed;
}

/** The calls of one writing and its review, and what they are about. */
export interface Writing {
  writer: ModelStep;
  reviewer: ModelStep;
  /** The most tokens one answer of the writer gets. */
  maxTokens: number;
  item: Item;
  /** The request for the first `count` items. */
  request: (count: number) => string;
}

/**
 * How many items, up to `most`, the session pays to write and to review, and the most tokens the
 * answer of the writer gets so that the review keeps its money. Nothing when it pays for none.
 */
export async function sizeWriting(
  env: Env,
  workoutId: string,
  p: Playbook,
  language: string,
  { writer, reviewer, maxTokens, item, request }: Writing,
  most: number,
): Promise<{ count: number; maxTokens: number } | null> {
  const system = instructions(p, "tutor", language).length;
  const checker = instructions(p, "methodologist", language).length;
  for (let count = most; count > 0; count--) {
    const input = request(count).length + REQUEST_ROOM;
    const room = await sessionRoomBeforeReview(
      env,
      workoutId,
      { step: writer, model: tutorModel(env).model, inputTokens: system + input, maxTokens },
      count * item.written,
      {
        step: reviewer,
        model: methodologistModel(env).model,
        inputTokens: checker + input + count * item.candidate,
        maxTokens: count * item.checked,
      },
    );
    if (room !== null) return { count, maxTokens: room };
  }
  return null;
}

/**
 * Writes tasks for these rules with one call of the Tutor and one of the Methodologist, and stores
 * the good ones: for the first of the rules only, or none, when the session cannot pay for all.
 * Throws when a model gives no answer.
 */
export async function writeRuleTasks(
  env: Env,
  workoutId: string,
  language: string,
  asked: readonly TextbookRule[],
): Promise<void> {
  const edition = await currentEdition(env);
  const p = await loadPlaybook(env, edition);
  const name = languageName(language as LanguageCode);
  const work: Writing = {
    writer: "writeRuleTasks",
    reviewer: "reviewRuleTasks",
    maxTokens: WRITER_MAX_TOKENS,
    item: RULE,
    request: (count) => rulesBlock(asked.slice(0, count)),
  };
  const sized = await sizeWriting(env, workoutId, p, name, work, asked.length);
  if (!sized) return;
  const rules = asked.slice(0, sized.count);
  const answer = await askStructured(
    env,
    tutorModel(env),
    { workoutId, maxTokens: sized.maxTokens },
    "writeRuleTasks",
    written,
    "заданий",
    instructions(p, "tutor", name),
    rulesBlock(rules),
  );
  const candidates: Candidate[] = [
    ...answer.form.map(({ rule, ...body }) => ({
      rule,
      body: { kind: "form" as const, ...body, phrases: rightPhrases(body, language) },
    })),
    ...answer.sort.map(({ rule, ...body }) => ({
      rule,
      body: { kind: "sort" as const, ...body },
    })),
    ...answer.error.map(({ rule, ...body }) => ({
      rule,
      body: { kind: "error" as const, ...body },
    })),
    ...answer.change.map(({ rule, ...body }) => ({
      rule,
      body: { kind: "change" as const, ...body },
    })),
  ].filter((c) => {
    const rule = rules[c.rule - 1];
    return rule && passesCodeChecks(c.body, language, p.checks, rule);
  });
  if (candidates.length === 0) return;
  const passed = await review(
    env,
    { workoutId, maxTokens: CHECKER_MAX_TOKENS },
    "reviewRuleTasks",
    p,
    name,
    `${rulesBlock(rules)}\n\nЗадания:\n\n${candidates.map((c, i) => candidateText(c, i + 1)).join("\n\n")}`,
  );
  const good = candidates.filter((_, i) => passed.has(i + 1));
  const rows = await Promise.all(
    good.map(async ({ rule, body }) => {
      const entry = rules[rule - 1]!;
      const hash = await sourceHash(entry, language);
      return {
        id: await sha256Hex([entry.id, hash, edition, body]),
        entryId: entry.id,
        kind: body.kind,
        body: JSON.stringify(body),
        sourceHash: hash,
        playbookEdition: edition,
      };
    }),
  );
  const d = drizzle(env.DB);
  const [first, ...rest] = rows.map((row) => d.insert(ruleTask).values(row).onConflictDoNothing());
  if (first) await d.batch([first, ...rest]);
}
