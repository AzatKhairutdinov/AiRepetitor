// The tables of the Spanish verbs of «Словарь» (ADR 0046, 0047). A job (orchestration/workflow.ts)
// builds them from the stored forms of the sources, one record for a verb and a meaning, shared by
// all Learners. It asks the Tutor only to pick one of two sets of forms by the meaning. A table is
// ready only when each form that exists is there; else the Team sees the verb, and the job tries it
// again after each start of the app and once a day.
import { type VerbGroup, verbBuiltKey, verbGroup, verbGroupKey } from "@airepetitor/formats/verbs";
import type { WorkflowStep } from "cloudflare:workers";
import { and, asc, eq, exists, lt, or, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { z } from "zod";
import type { TeamVerb } from "../../../../../libs/contract/src/server/api.schemas.ts";
import { dictionaryWord, dictionaryWordSource, profile, verbForm } from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import {
  VERB_NOT_IN_SOURCES,
  VERB_SET_NOT_PICKED,
  VERB_SOURCES_NOT_LOADED,
  verbFormsMissing,
} from "../../shared/reasons.ts";
import { objectStoreFor } from "../../shared/storage.ts";
import { structured } from "../../shared/structured.ts";
import { askStructured, fill } from "../digest/index.ts";
import { tutorModel } from "../../shared/models/roles.ts";
import { embeddedPlaybook } from "../playbook/index.ts";
import { languageName } from "../profiles/index.ts";
import { titleKey } from "./dictionary.ts";
import { listed } from "./readyTables.ts";
import { type VerbSet, spanishSets } from "./spanishTable.ts";

/** The one language with prepared sources. A language with none gets no table. */
const LANGUAGE = "es";
const DAY_MS = 24 * 60 * 60 * 1000;

/** A Spanish verb of a «Словарь», with the meaning it has there. */
interface Use {
  verb: string;
  word: string;
  translation: string;
  example: string | null;
  profileId: string;
  /** One of the Materials that gave the word; it pays for a question to the Tutor. */
  materialId: string;
}

/** What one run found for a verb and a meaning; the meaning is empty for a verb with one table. */
interface Found {
  meaning: string;
  set?: VerbSet;
  /** Why the table is not ready; none for a ready one. */
  missing?: string;
}

/** The Spanish verbs of all «Словарь», or those of `verbs`. */
export const verbUses = (env: Env, verbs?: readonly string[]): Promise<Use[]> =>
  drizzle(env.DB)
    .select({
      verb: dictionaryWord.wordKey,
      word: dictionaryWord.word,
      translation: dictionaryWord.translation,
      example: dictionaryWord.example,
      profileId: dictionaryWord.profileId,
      materialId: sql<string>`min(${dictionaryWordSource.materialId})`,
    })
    .from(dictionaryWord)
    .innerJoin(profile, eq(profile.id, dictionaryWord.profileId))
    .innerJoin(dictionaryWordSource, eq(dictionaryWordSource.wordId, dictionaryWord.id))
    .where(
      and(
        eq(profile.language, LANGUAGE),
        eq(dictionaryWord.partOfSpeech, "verb"),
        verbs && sql`${dictionaryWord.wordKey} in ${listed(verbs)}`,
      ),
    )
    .groupBy(dictionaryWord.id)
    .orderBy(asc(dictionaryWord.wordKey));

/** When the files of the forms were written; 0 when there are none. */
const filesBuiltAt = async (env: Env) =>
  Number((await objectStoreFor(env).readText(verbBuiltKey(LANGUAGE))) ?? 0);

/**
 * The verbs to build now, each with its uses that have no ready table of the current files. A verb
 * is due when one of them has no record, has a ready table of older files, or was last tried before
 * the last start of the app or a day ago.
 */
async function dueVerbs(env: Env, verbs?: readonly string[]): Promise<Map<string, Use[]>> {
  const uses = await verbUses(env, verbs);
  if (uses.length === 0) return new Map();
  const records = await drizzle(env.DB)
    .select({
      verb: verbForm.verb,
      meaning: verbForm.meaning,
      state: verbForm.state,
      triedAt: verbForm.triedAt,
    })
    .from(verbForm)
    .where(
      and(eq(verbForm.language, LANGUAGE), verbs && sql`${verbForm.verb} in ${listed(verbs)}`),
    );
  const known = new Map(records.map((r) => [JSON.stringify([r.verb, r.meaning]), r]));
  const builtAt = await filesBuiltAt(env);
  // APP_STARTED_AT is in seconds.
  const retryBefore = Math.max(Date.now() - DAY_MS, Number(env.APP_STARTED_AT ?? 0) * 1000);
  const open = new Map<string, Use[]>();
  const due = new Set<string>();
  for (const use of uses) {
    const record =
      known.get(JSON.stringify([use.verb, titleKey(use.translation)])) ??
      known.get(JSON.stringify([use.verb, ""]));
    if (record?.state === "ready" && record.triedAt.getTime() >= builtAt) continue;
    open.set(use.verb, [...(open.get(use.verb) ?? []), use]);
    if (!record || record.state === "ready" || record.triedAt.getTime() < retryBefore)
      due.add(use.verb);
  }
  return new Map([...open].filter(([verb]) => due.has(verb)));
}

export const hasVerbsWithoutTable = async (env: Env) => (await dueVerbs(env)).size > 0;

/** The Tutor's answer: the number of the set that fits the meaning, none when it cannot pick. */
const picked = structured("VerbMeaning", z.object({ entry: z.number().int().optional() }));

/** The set of forms that fits the meaning of the word. The Tutor only picks: it writes no form. */
async function pickSet(env: Env, use: Use, sets: VerbSet[]): Promise<VerbSet | undefined> {
  // The embedded Playbook: the Editions of old Materials have no such instruction.
  const instruction = embeddedPlaybook().file("content/tutor/verb-meaning.md");
  const word = [
    `Глагол: ${use.word} — ${use.translation}`,
    ...(use.example ? [`Пример: ${use.example}`] : []),
  ].join("\n");
  const choices = sets.map(
    (set, i) => `Набор ${i + 1}: ${set.meanings.join("; ") || "значения не названы"}`,
  );
  try {
    const answer = await askStructured(
      env,
      tutorModel(env),
      use.materialId,
      "verbMeaning",
      picked,
      "набора форм",
      fill(instruction, languageName(LANGUAGE)),
      [word, ...choices].join("\n\n"),
    );
    return answer.entry === undefined ? undefined : sets[answer.entry - 1];
  } catch (error) {
    console.error("Could not pick the forms of a verb", use.verb, error);
    return undefined;
  }
}

/** The record of a set of forms: ready only with each form. */
const foundSet = (meaning: string, set: VerbSet): Found => ({
  meaning,
  set,
  ...(set.missing ? { missing: verbFormsMissing(set.missing) } : {}),
});

/** One record for a verb with one set of forms, one for each meaning for a verb with more. */
async function findTables(env: Env, uses: readonly Use[], sets: VerbSet[]): Promise<Found[]> {
  if (sets.length === 0) return [{ meaning: "", missing: VERB_NOT_IN_SOURCES }];
  if (sets.length === 1) return [foundSet("", sets[0]!)];
  const meanings = new Map(uses.map((use) => [titleKey(use.translation), use]));
  const found: Found[] = [];
  for (const [meaning, use] of meanings) {
    const set = await pickSet(env, use, sets);
    found.push(set ? foundSet(meaning, set) : { meaning, missing: VERB_SET_NOT_PICKED });
  }
  return found;
}

/** The stored forms of a group of verbs; null when their file is not there or cannot be read. */
async function readGroup(env: Env, group: number): Promise<VerbGroup | null> {
  try {
    const text = await objectStoreFor(env).readText(verbGroupKey(LANGUAGE, group));
    return text === null ? null : (JSON.parse(text) as VerbGroup);
  } catch (error) {
    console.error("Could not read the forms of verbs", group, error);
    return null;
  }
}

/** Builds and saves the tables of the verbs of one group file. */
async function writeGroup(env: Env, group: number, verbs: readonly string[]): Promise<void> {
  const forms = await readGroup(env, group);
  const builtAt = new Date(await filesBuiltAt(env));
  const d = drizzle(env.DB);
  for (const [verb, uses] of await dueVerbs(env, verbs)) {
    const found = forms
      ? await findTables(env, uses, spanishSets(verb, forms))
      : [{ meaning: "", missing: VERB_SOURCES_NOT_LOADED }];
    const ofVerb = and(eq(verbForm.language, LANGUAGE), eq(verbForm.verb, verb));
    // The records that are not ready go, and with new files so do the old ready ones. A record that
    // is written again stays, with its examples. A file that cannot be read takes no ready table
    // away.
    const stale = forms
      ? and(
          or(eq(verbForm.state, "missing"), lt(verbForm.triedAt, builtAt)),
          sql`${verbForm.meaning} not in ${listed(found.map((f) => f.meaning))}`,
        )
      : eq(verbForm.state, "missing");
    const triedAt = new Date();
    await d.batch([
      d.delete(verbForm).where(and(ofVerb, stale)),
      ...found.map(({ meaning, set, missing }) => {
        const values = {
          forms: missing ? null : (set!.table as Record<string, string[]>),
          source: set?.source ?? null,
          state: missing ? ("missing" as const) : ("ready" as const),
          missing: missing ?? null,
          triedAt,
        };
        const insert = d
          .insert(verbForm)
          .values({ id: crypto.randomUUID(), language: LANGUAGE, verb, meaning, ...values });
        return forms
          ? insert.onConflictDoUpdate({
              target: [verbForm.language, verbForm.verb, verbForm.meaning],
              set: values,
            })
          : insert.onConflictDoNothing();
      }),
    ]);
  }
}

/**
 * Builds the tables of every verb that is due, one durable step for each group file, so a step reads
 * one small file. A step is never retried and does not throw: a later run takes its verbs again.
 */
export async function writeVerbTables(env: Env, step: Pick<WorkflowStep, "do">): Promise<void> {
  const groups = await step.do("verbs with no table", async () => {
    const byGroup = new Map<number, string[]>();
    for (const verb of (await dueVerbs(env)).keys()) {
      const group = verbGroup(verb);
      byGroup.set(group, [...(byGroup.get(group) ?? []), verb]);
    }
    return [...byGroup];
  });
  for (const [group, verbs] of groups)
    await step.do(`verb tables ${group}`, { retries: { limit: 0, delay: 0 } }, async () => {
      try {
        await writeGroup(env, group, verbs);
      } catch (error) {
        console.error("Could not build the tables of verbs", verbs, error);
      }
    });
}

/** The verbs of «Словарь» with no full table, for the Team. */
export async function listVerbsWithoutTable(env: Env): Promise<TeamVerb[]> {
  const d = drizzle(env.DB);
  const inADictionary = d
    .select({ x: dictionaryWord.id })
    .from(dictionaryWord)
    .innerJoin(profile, eq(profile.id, dictionaryWord.profileId))
    .where(
      and(
        eq(dictionaryWord.wordKey, verbForm.verb),
        eq(dictionaryWord.partOfSpeech, "verb"),
        eq(profile.language, verbForm.language),
      ),
    );
  const rows = await d
    .select({
      language: verbForm.language,
      verb: verbForm.verb,
      missing: verbForm.missing,
      triedAt: verbForm.triedAt,
    })
    .from(verbForm)
    .where(and(eq(verbForm.state, "missing"), exists(inADictionary)))
    .orderBy(asc(verbForm.language), asc(verbForm.verb), asc(verbForm.triedAt));
  // Two meanings of a verb that lack the same are one line, with the last try.
  const lines = new Map(
    rows.map((row) => [
      JSON.stringify([row.language, row.verb, row.missing]),
      {
        language: row.language as TeamVerb["language"],
        verb: row.verb,
        missing: row.missing ?? "",
        triedAt: row.triedAt.toISOString(),
      },
    ]),
  );
  return [...lines.values()];
}
