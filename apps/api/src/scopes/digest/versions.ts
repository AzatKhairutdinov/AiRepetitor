// The versions of one Processing: every draft the Methodologist reviewed, kept for the Team page
// «Цена обработки». Rows are written in the batches of the steps that exist, so no D1 call is added.
import type { ReviewError } from "@airepetitor/flows";
import { and, eq } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import type { ProcessingFlow } from "../../../../../libs/contract/src/server/api.schemas.ts";
import { processingVersion } from "../../db/schema.ts";

/** The row id: the same run, flow and round give the same id, so a repeated step writes one row. */
export const versionId = (run: string, flow: ProcessingFlow, round: number) =>
  `${run}:${flow}:${round}`;

export interface VersionRecord {
  materialId: string;
  run: string;
  flow: ProcessingFlow;
  round: number;
  /** The Digest or the Textbook edit as it was reviewed. */
  content: unknown;
  errors: readonly ReviewError[];
  violations: readonly string[];
  score: number;
  accepted: boolean;
}

/** Stores a reviewed version; a repeated step replaces the row with its own result. */
export function saveVersionStatement(d: DrizzleD1Database, v: VersionRecord) {
  const row = {
    materialId: v.materialId,
    run: v.run,
    flow: v.flow,
    round: v.round,
    content: JSON.stringify(v.content),
    errors: JSON.stringify(v.errors),
    violations: JSON.stringify(v.violations),
    score: v.score,
    accepted: v.accepted,
  };
  return d
    .insert(processingVersion)
    .values({ id: versionId(v.run, v.flow, v.round), ...row })
    .onConflictDoUpdate({ target: processingVersion.id, set: row });
}

/**
 * The findings of the Methodologist about the Digests that were reviewed in one round, of every
 * run: the caller picks its own by `versionId`. Run it in the batch of a read that exists.
 */
export const digestErrorsStatement = (d: DrizzleD1Database, materialId: string, round: number) =>
  d
    .select({ id: processingVersion.id, errors: processingVersion.errors })
    .from(processingVersion)
    .where(
      and(
        eq(processingVersion.materialId, materialId),
        eq(processingVersion.flow, "digest"),
        eq(processingVersion.round, round),
      ),
    );

/** Marks the version that was saved or applied; run it in the batch of that write. */
export const markChosenStatement = (d: DrizzleD1Database, id: string) =>
  d.update(processingVersion).set({ chosen: true }).where(eq(processingVersion.id, id));
