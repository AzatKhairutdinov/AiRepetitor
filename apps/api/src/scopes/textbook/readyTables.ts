// The ready tables of verbs, as the job saved them (verbTables.ts, ADR 0047). «Словарь» and the window
// «Спряжение» only read them.
import { and, eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { verbForm } from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import type { TableRow } from "./spanishTable.ts";
import type { AnyVerbTable } from "./verbLanguages.ts";

/** A list of values as one parameter: D1 allows about a hundred in a query. */
export const listed = (values: readonly string[]) =>
  sql`(select value from json_each(${JSON.stringify(values)}))`;

/** A sentence with a form of a tense, and its Russian. */
export interface Example {
  sentence: string;
  translation: string;
}

/** The examples of one table by tense. */
export type Examples = Partial<Record<TableRow, Example>>;

interface ReadyTable {
  /** The record of the table. */
  id: string;
  table: AnyVerbTable;
  /** Where the forms come from, such as «wiktionary+freeling». */
  source: string;
  /** The verb of the other aspect; none when the sources name none. */
  pair: string | null;
  /** The checked sentences of the record; one may not fit the forms of a table built again. */
  examples: Examples;
}

/**
 * Reads the ready tables of `verbs`. The function it gives back takes a verb and a meaning, the
 * translation as «Словарь» compares it: the record of the meaning, else the record for all meanings.
 */
export async function readyTables(env: Env, language: string, verbs: readonly string[]) {
  const records = verbs.length
    ? await drizzle(env.DB)
        .select({
          id: verbForm.id,
          verb: verbForm.verb,
          meaning: verbForm.meaning,
          forms: verbForm.forms,
          source: verbForm.source,
          pair: verbForm.pair,
          examples: verbForm.examples,
        })
        .from(verbForm)
        .where(
          and(
            eq(verbForm.language, language),
            eq(verbForm.state, "ready"),
            sql`${verbForm.verb} in ${listed(verbs)}`,
          ),
        )
    : [];
  const tables = new Map(
    records.map((r): [string, ReadyTable] => [
      JSON.stringify([r.verb, r.meaning]),
      {
        id: r.id,
        table: r.forms as AnyVerbTable,
        source: r.source!,
        pair: r.pair,
        examples: (r.examples ?? {}) as Examples,
      },
    ]),
  );
  return (verb: string, meaning: string) =>
    tables.get(JSON.stringify([verb, meaning])) ?? tables.get(JSON.stringify([verb, ""]));
}
