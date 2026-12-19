import { SOURCE_EXTRACTION_VERSION } from "@airepetitor/flows";
import { and, asc, eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type { SourceText } from "../../../../../libs/contract/src/server/api.schemas.ts";
import { job, material, profile, source, sourceText } from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import { SOURCE_NOT_PROCESSED } from "../../shared/reasons.ts";
import { objectStoreFor } from "../../shared/storage.ts";

const db = (env: Env) => drizzle(env.DB);

/** The text extracted from a Source of this Learner. */
export async function getSourceText(
  env: Env,
  userId: string,
  sourceId: string,
): Promise<SourceText | null> {
  const [row] = await db(env)
    .select({
      sourceId: source.id,
      fileName: source.fileName,
      materialId: source.materialId,
      profileId: material.profileId,
      textKey: sourceText.textKey,
    })
    .from(sourceText)
    .innerJoin(source, eq(source.id, sourceText.sourceId))
    .innerJoin(material, eq(material.id, source.materialId))
    .innerJoin(profile, eq(profile.id, material.profileId))
    .where(and(eq(source.id, sourceId), eq(profile.userId, userId)));
  if (!row) return null;
  const markdown = await objectStoreFor(env).readText(row.textKey);
  if (markdown === null) return null;
  const { textKey: _key, ...rest } = row;
  return { ...rest, markdown };
}

/** What D1 and storage say of the Sources of a Material; see `reconcileSources`. */
export interface SourceFacts {
  sourceIds: string[];
  read: string[];
  failed: string[];
}

/**
 * The facts about the Sources of the Material, for a flow that is built anew. A Source is read
 * when its text row is there and its text is stored. A Source with a row but no stored text, or
 * that was said to be read with no row, is not read: it is marked failed (and its text row is
 * dropped), so «Повторить» reads it again from the original file. A Source that still waits for
 * the worker is in neither list.
 */
export async function reconcileSources(env: Env, materialId: string): Promise<SourceFacts> {
  const d = db(env);
  const rows = await d
    .select({
      id: source.id,
      status: source.status,
      textKey: sourceText.textKey,
      jobState: job.state,
    })
    .from(source)
    .leftJoin(sourceText, eq(sourceText.sourceId, source.id))
    .leftJoin(job, eq(job.id, source.id))
    .where(eq(source.materialId, materialId))
    .orderBy(asc(source.position));
  const store = objectStoreFor(env);
  const facts: SourceFacts = { sourceIds: [], read: [], failed: [] };
  const lost: string[] = [];
  for (const row of rows) {
    facts.sourceIds.push(row.id);
    if (row.textKey !== null && (await store.head(row.textKey))) {
      facts.read.push(row.id);
    } else if (row.textKey !== null || row.jobState === "extracted" || row.status === "extracted") {
      lost.push(row.id);
      facts.failed.push(row.id);
    } else if (row.status === "failed" || row.jobState === "failed") {
      facts.failed.push(row.id);
    }
  }
  if (lost.length > 0) {
    await d.batch([
      d.delete(sourceText).where(inArray(sourceText.sourceId, lost)),
      d
        .update(source)
        .set({ status: "failed", errorReason: SOURCE_NOT_PROCESSED })
        .where(inArray(source.id, lost)),
      ...lost.map((id) =>
        d
          .insert(job)
          .values({ id, materialId, state: "failed", machineVersion: SOURCE_EXTRACTION_VERSION })
          .onConflictDoUpdate({ target: job.id, set: { state: "failed", leaseExpiresAt: null } }),
      ),
    ]);
  }
  return facts;
}
