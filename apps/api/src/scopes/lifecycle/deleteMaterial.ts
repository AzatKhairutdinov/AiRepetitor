// A Learner deletes a whole Material: its rows in D1 first, then its files in file storage.
import { and, eq, inArray, or, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type { MaterialStatus } from "../../../../../libs/contract/src/server/api.schemas.ts";
import { material, profile, source, sourceText, uploadPurge } from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import { instanceId } from "../../shared/instanceId.ts";
import { UPLOAD_INTERRUPTED } from "../../shared/reasons.ts";
import { objectStoreFor } from "../../shared/storage.ts";
import { originalsPrefix, ownedMaterial } from "../intake/index.ts";
import { takeTextbookTurn } from "../orchestration/index.ts";
import { forgetMaterialStatements } from "../textbook/index.ts";

/**
 * A Material can be deleted while it is uploading and once Processing ended, not from the confirmed
 * upload until then.
 */
const DELETABLE = new Set<MaterialStatus>(["uploading", "digestReady", "failed"]);

export type DeleteResult = "ok" | "notFound" | "busy";

/**
 * Deletes a Material: D1 rows go first (Sources, Source texts, jobs, its Digest, Chat, Check
 * Reports, flow records and its part of the Textbook), then its files. An upload that was never
 * confirmed may still send files; `purgeDeletedUploads` deletes those later.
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
  const deletable = and(eq(material.id, materialId), inArray(material.status, [...DELETABLE]));
  // The upload was never confirmed: it is still on, or it ran out of time.
  const unconfirmed = or(
    eq(material.status, "uploading"),
    and(eq(material.status, "failed"), eq(material.errorReason, UPLOAD_INTERRUPTED)),
  );
  const [noted, deleted] = await d.batch([
    // Before the delete, while the row still says whether its upload was confirmed.
    d
      .insert(uploadPurge)
      .select(
        d
          .select({
            materialId: material.id,
            createdAt: sql<Date>`${Date.now()}`.as("created_at"),
          })
          .from(material)
          .where(and(deletable, unconfirmed)),
      )
      .returning({ materialId: uploadPurge.materialId }),
    d.delete(material).where(deletable).returning({ id: material.id }),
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
      // The row is gone, so the run id comes from the row read before.
      await (await env.PROCESSING.get(row.processingRunId ?? instanceId(materialId))).terminate();
    } catch (error) {
      console.warn("Could not stop the Workflow of a deleted Material", materialId, error);
    }
  }
  try {
    const store = objectStoreFor(env);
    // The prefix also holds what no row names: the parts of unfinished uploads.
    await (noted.length > 0 ? store.deletePrefix(originalsPrefix(materialId)) : store.delete(keys));
  } catch (error) {
    console.error("Could not delete the files of a deleted Material", materialId, error);
  }
  return "ok";
}
