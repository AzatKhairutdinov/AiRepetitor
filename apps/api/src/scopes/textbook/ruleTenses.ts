// The tenses that each rule of «Учебник» teaches, for the switch of the window «Спряжение» (ADR
// 0053). A job asks the Tutor about the rules with no tenses recorded, the saved ones and the new
// ones (orchestration/workflow.ts). The Tutor reads no example of a rule: a tense that only an example
// shows does not count. The job writes no text of «Учебник». One batch of rules of one Profile is one
// question to the Tutor; a Material of the first rule pays for it.
import type { WorkflowStep } from "cloudflare:workers";
import { and, asc, eq, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { z } from "zod";
import type { DigestTable, RuleView } from "../../../../../libs/contract/src/server/api.schemas.ts";
import {
  profile,
  textbookAngle,
  textbookEntry,
  textbookEntrySource,
  textbookTopic,
} from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import { tutorModel } from "../../shared/models/roles.ts";
import { structured } from "../../shared/structured.ts";
import { askStructured, exceptionLines, fill, sheetLines, viewForms } from "../digest/index.ts";
import { embeddedPlaybook } from "../playbook/index.ts";
import { languageName } from "../profiles/index.ts";
import { openLessonIds } from "./closedLessons.ts";
import { batchesByProfile } from "./dictionary.ts";
import { VERB_LANGUAGES, VERB_LANGUAGE_CODES, type VerbLanguageCode } from "./verbLanguages.ts";

/** Rules of one Profile that one durable step asks about. */
const BATCH = 20;
/** Failed tries of one rule after each start of the app: every try can cost money. */
const TRIES = 3;
const tries = new Map<string, number>();

/** The Tutor's answer: the tenses that the rule of each number teaches. */
const answerOf = (names: string[]) =>
  structured(
    "RuleTenses",
    z.object({
      rules: z.array(z.object({ number: z.number().int(), tenses: z.array(z.enum(names)) })),
    }),
  );

/** For each language with the window, its tenses by their names and the answer with these names. */
const TENSES = Object.fromEntries(
  VERB_LANGUAGE_CODES.map((language) => {
    const rows = new Map(
      Object.entries(VERB_LANGUAGES[language].cards).map(([row, name]) => [name, row]),
    );
    return [language, { rows, answered: answerOf([...rows.keys()]) }];
  }),
) as Record<VerbLanguageCode, { rows: Map<string, string>; answered: ReturnType<typeof answerOf> }>;

/** The rules with no tenses recorded, of all Profiles of these languages or of `ids`. */
const unreadRules = (env: Env, ids?: readonly string[]) => {
  const d = drizzle(env.DB);
  const open = openLessonIds(d);
  return d
    .select({
      id: textbookEntry.id,
      profileId: textbookTopic.profileId,
      language: profile.language,
      title: textbookEntry.title,
      rule: textbookEntry.rule,
      viewJson: textbookEntry.viewJson,
      tableJson: textbookEntry.tableJson,
      exceptions: textbookEntry.exceptions,
      // One of the Materials that gave the rule or an Angle of it.
      materialId: sql<string>`coalesce(min(${textbookEntrySource.materialId}), min(${textbookAngle.materialId}))`,
    })
    .from(textbookEntry)
    .innerJoin(textbookTopic, eq(textbookTopic.id, textbookEntry.topicId))
    .innerJoin(profile, eq(profile.id, textbookTopic.profileId))
    .leftJoin(
      textbookEntrySource,
      and(
        eq(textbookEntrySource.entryId, textbookEntry.id),
        inArray(textbookEntrySource.materialId, open),
      ),
    )
    .leftJoin(
      textbookAngle,
      and(eq(textbookAngle.entryId, textbookEntry.id), inArray(textbookAngle.materialId, open)),
    )
    .where(
      and(
        isNull(textbookEntry.tenses),
        inArray(profile.language, VERB_LANGUAGE_CODES),
        // A rule of closed lessons only asks no model.
        or(isNotNull(textbookEntrySource.materialId), isNotNull(textbookAngle.materialId)),
        ids && inArray(textbookEntry.id, [...ids]),
      ),
    )
    .groupBy(textbookEntry.id)
    .orderBy(asc(textbookTopic.profileId), asc(textbookEntry.id));
};

type UnreadRule = Awaited<ReturnType<typeof unreadRules>>[number];

/** The rules still to try. */
const rulesToTry = async (env: Env) =>
  (await unreadRules(env)).filter((r) => (tries.get(r.id) ?? 0) < TRIES);

export const hasRulesWithoutTenses = async (env: Env) => (await rulesToTry(env)).length > 0;

/** A rule as the Tutor reads it, with no example. */
function ruleText(r: UnreadRule, number: number): string {
  const view = r.viewJson ? (JSON.parse(r.viewJson) as RuleView) : undefined;
  return [
    `## Правило ${number}. ${r.title}`,
    ...(JSON.parse(r.rule) as string[]),
    // A `simple` table repeats the examples.
    ...(view?.table && view.kind !== "simple" ? sheetLines({ table: view.table }) : []),
    ...(r.tableJson ? sheetLines({ table: JSON.parse(r.tableJson) as DigestTable }) : []),
    ...(view?.fork ? [view.fork.question] : []),
    ...viewForms(view ?? {}).map(({ form, caption }) => (caption ? `${caption}: ${form}` : form)),
    ...(view?.lines ?? []),
    ...exceptionLines(r.exceptions ? (JSON.parse(r.exceptions) as string[]) : []),
  ].join("\n");
}

/**
 * Asks the Tutor about these rules of one Profile and saves the answers in one D1 batch. A rule with
 * no answer, or changed in the meantime, stays with none. Throws when the Tutor gives no answer.
 */
async function writeBatch(env: Env, ids: readonly string[]): Promise<void> {
  const rules = await unreadRules(env, ids);
  if (rules.length === 0) return;
  // The embedded Playbook: the Editions of old Materials have no such instruction.
  const instruction = embeddedPlaybook().file("content/tutor/rule-tenses.md");
  // A batch holds the rules of one Profile, which has one language.
  const language = rules[0]!.language as VerbLanguageCode;
  const { rows: tenses, answered } = TENSES[language];
  const answer = await askStructured(
    env,
    tutorModel(env),
    rules[0]!.materialId,
    "ruleTenses",
    answered,
    "времён правил",
    fill(instruction, languageName(language)),
    [`Времена: ${[...tenses.keys()].join(", ")}.`, ...rules.map((r, i) => ruleText(r, i + 1))].join(
      "\n\n",
    ),
  );
  const d = drizzle(env.DB);
  const [first, ...rest] = rules.flatMap((r, i) => {
    const found = answer.rules.find((a) => a.number === i + 1);
    if (!found) return [];
    // A later change of the rule is counted afresh.
    tries.delete(r.id);
    const rows = [...new Set(found.tenses.map((name) => tenses.get(name)!))];
    return [
      d
        .update(textbookEntry)
        .set({ tenses: JSON.stringify(rows) })
        // A lesson may have changed the rule while the Tutor read it.
        .where(
          and(
            eq(textbookEntry.id, r.id),
            eq(textbookEntry.rule, r.rule),
            sql`${textbookEntry.viewJson} is ${r.viewJson}`,
            sql`${textbookEntry.tableJson} is ${r.tableJson}`,
            sql`${textbookEntry.exceptions} is ${r.exceptions}`,
          ),
        ),
    ];
  });
  if (first) await d.batch([first, ...rest]);
}

/**
 * Records the tenses of every rule with none, one durable step for each batch. A step is never
 * retried: a later run takes a failed rule again, a few times after each start of the app. It does
 * not throw on a failure, so one batch does not stop the others.
 */
export async function writeRuleTenses(env: Env, step: Pick<WorkflowStep, "do">): Promise<void> {
  const batches = await step.do("rules with no tenses", async () =>
    batchesByProfile(await rulesToTry(env), BATCH),
  );
  for (const ids of batches)
    await step.do(
      `tenses of the rules ${ids[0]}`,
      { retries: { limit: 0, delay: 0 } },
      async () => {
        for (const id of ids) tries.set(id, (tries.get(id) ?? 0) + 1);
        try {
          await writeBatch(env, ids);
        } catch (error) {
          console.error("Could not record the tenses of rules", ids, error);
        }
      },
    );
}

/** The tenses that the rules of each «Учебник» teach, by Profile: of all Profiles or of one. */
export async function passedTensesByProfile(env: Env, profileId?: string) {
  const rows = await drizzle(env.DB)
    .select({ profileId: textbookTopic.profileId, tenses: textbookEntry.tenses })
    .from(textbookEntry)
    .innerJoin(textbookTopic, eq(textbookTopic.id, textbookEntry.topicId))
    .where(
      and(
        profileId ? eq(textbookTopic.profileId, profileId) : undefined,
        isNotNull(textbookEntry.tenses),
      ),
    );
  const passed = new Map<string, Set<string>>();
  for (const r of rows) {
    const tenses = JSON.parse(r.tenses!) as string[];
    passed.set(r.profileId, new Set([...(passed.get(r.profileId) ?? []), ...tenses]));
  }
  return passed;
}

/** The tenses that the rules of the Profile's «Учебник» teach. */
export const passedTenses = async (env: Env, profileId: string) =>
  (await passedTensesByProfile(env, profileId)).get(profileId) ?? new Set<string>();
