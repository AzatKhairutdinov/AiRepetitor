// «Сделать заново»: what a redo keeps on its Material until the new content is in place.
import { and, eq, isNotNull, sql } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import { material } from "../db/schema.ts";

export interface RedoFacts {
  /** The id of this redo, which its last Chat Messages have in theirs. */
  id: string;
  /** Sources whose text was read before the redo. */
  readBefore: string[];
  /** The old «Конспект» is a full one: neither «Нет конспекта» nor «Только пересказ». */
  fullBefore: boolean;
  /** Warnings of the new result, said in the Chat once it is in place. */
  speechFallback?: boolean;
  lesserVersion?: boolean;
  /** The rules and words of which a trim of the Textbook edit let nothing in. */
  leftOut?: string[];
  /** The new Digest only retells the files, and took the old one's place with no Textbook edit. */
  retelling?: boolean;
}

export const redoFactsOf = (row: { redoFacts: string | null }): RedoFacts | null =>
  row.redoFacts ? (JSON.parse(row.redoFacts) as RedoFacts) : null;

/** Keeps a warning of a running redo; changes nothing when none runs. */
export const noteRedoWarning = (
  d: DrizzleD1Database,
  materialId: string,
  warning: Partial<Pick<RedoFacts, "speechFallback" | "lesserVersion" | "leftOut" | "retelling">>,
) =>
  d
    .update(material)
    .set({ redoFacts: sql`json_patch(${material.redoFacts}, ${JSON.stringify(warning)})` })
    .where(and(eq(material.id, materialId), isNotNull(material.redoState)));
