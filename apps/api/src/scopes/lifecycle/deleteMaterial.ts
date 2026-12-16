// A Learner deletes a whole Material: its rows in D1 first, then its files in R2.
import { and, eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type { MaterialStatus } from "../../../../../libs/contract/src/server/api.schemas.ts";
import { material, profile, source, sourceText } from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import { instanceId } from "../../shared/instanceId.ts";
import { ownedMaterial } from "../intake/index.ts";
import { takeTextbookTurn } from "../orchestration/index.ts";
import { forgetMaterialStatements } from "../textbook/index.ts";

/** R2 deletes at most this many keys per call. */
const R2_DELETE_BATCH = 1000;

/**
 * A Material can be deleted once Processing ended. Not while uploading either: the browser may
 * still PUT files the delete could no longer find.
 */
const DELETABLE = new Set<MaterialStatus>(["digestReady", "failed"]);

export type DeleteResult = "ok" | "notFound" | "busy";

/**
 * Deletes a Material: D1 rows go first (Sources, Source texts, jobs, its Digest, Chat, Check
 * Reports, flow records and its part of the Textbook), then its files.
 */
export async function deleteMaterial(
  env: Env,
  userId: string,
  materialId: string,
): Promise<DeleteResult> {
  const d = drizzle(env.DB);
  const row = await ownedMaterial(d, userId, materialId);
  if (!row) return "notFound";
  if (!DELETABLE.has(row.status as MaterialStatus)) return "busy";

  const files = await d
    .select({
      original: source.originalKey,
      originalDeletedAt: source.originalDeletedAt,
      text: sourceText.textKey,
      audio: sourceText.audioKey,
    })
    .from(source)
    .leftJoin(sourceText, eq(sourceText.sourceId, source.id))
    .where(eq(source.materialId, materialId));
  const keys = files.flatMap((f) => [
    ...(f.originalDeletedAt ? [] : [f.original]),
    ...(f.text ? [f.text] : []),
    ...(f.audio ? [f.audio] : []),
  ]);

  // The Material leaves the Textbook in the same transaction: its Angles and source marks go by
  // cascade, then Entries and Topics nothing else holds. No model is called. A Textbook edit of
  // this Material still queued or running applies nothing after this: its rows would point at the
  // deleted Material, so D1 refuses its whole batch.
  // Only a delete that still sees a deletable status goes through. RETURNING, not meta.changes:
  // D1 counts the cascaded rows as changes too.
  const [deleted] = await d.batch([
    d
      .delete(material)
      .where(and(eq(material.id, materialId), inArray(material.status, [...DELETABLE])))
      .returning({ id: material.id }),
    ...forgetMaterialStatements(d, row.profileId),
  ]);
  if (deleted.length !== 1) return "busy";

  // A Material deleted during its Textbook edit would leave the Profile held by a Material that
  // no longer exists, so free it here; the next Material in the Textbook queue goes on.
  await d
    .update(profile)
    .set({ activeMaterialId: null })
    .where(and(eq(profile.id, row.profileId), eq(profile.activeMaterialId, materialId)));
  try {
    await takeTextbookTurn(env, row.profileId);
  } catch (error) {
    console.error("Could not start the next Textbook edit after a delete", row.profileId, error);
  }

  if (
    row.status === "failed" ||
    row.textbookStatus === "pending" ||
    row.textbookStatus === "failed"
  ) {
    // Its Workflow waits for «Повторить» or for its Textbook turn, which can no longer come.
    try {
      await (await env.PROCESSING.get(instanceId(materialId))).terminate();
    } catch (error) {
      console.warn("Could not stop the Workflow of a deleted Material", materialId, error);
    }
  }
  try {
    for (let i = 0; i < keys.length; i += R2_DELETE_BATCH)
      await env.FILES.delete(keys.slice(i, i + R2_DELETE_BATCH));
  } catch (error) {
    console.error("Could not delete the files of a deleted Material", materialId, error);
  }
  return "ok";
}
