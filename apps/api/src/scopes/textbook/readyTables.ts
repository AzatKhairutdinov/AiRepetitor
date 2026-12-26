// The ready tables of verbs, as the job saved them (verbTables.ts, ADR 0047). «Словарь» and the window
// «Спряжение» only read them.
import type { SourceEntry } from "@airepetitor/formats/verbs";
import { and, eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { verbForm } from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import type { VerbTable } from "./spanishTable.ts";

/** A list of values as one parameter: D1 allows about a hundred in a query. */
export const listed = (values: readonly string[]) =>
  sql`(select value from json_each(${JSON.stringify(values)}))`;

interface ReadyTable {
  table: VerbTable;
  /** Where the forms come from. */
  source: SourceEntry["source"];
}

/**
 * Reads the ready tables of `verbs`. The function it gives back takes a verb and a meaning, the
 * translation as «Словарь» compares it: the record of the meaning, else the record for all meanings.
 */
export async function readyTables(env: Env, language: string, verbs: readonly string[]) {
  const records = verbs.length
    ? await drizzle(env.DB)
        .select({
          verb: verbForm.verb,
          meaning: verbForm.meaning,
          forms: verbForm.forms,
          source: verbForm.source,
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
      { table: r.forms as VerbTable, source: r.source as ReadyTable["source"] },
    ]),
  );
  return (verb: string, meaning: string) =>
    tables.get(JSON.stringify([verb, meaning])) ?? tables.get(JSON.stringify([verb, ""]));
}
