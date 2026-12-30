// A Learner deletes a whole Material: its rows in D1 first, then its files in file storage.
import { and, eq, inArray, isNotNull, ne, or, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type { MaterialStatus } from "../../../../../libs/contract/src/server/api.schemas.ts";
import { material, profile, source, sourceText, uploadPurge } from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import { runInstance } from "../../shared/instanceId.ts";
import { objectStoreFor } from "../../shared/storage.ts";
import { isReadOnly, ownedMaterial } from "../intake/index.ts";
import { takeTextbookTurn } from "../orchestration/index.ts";
import { forgetMaterialStatements } from "../textbook/index.ts";
import { deleteMaterialFolders } from "./uploadPurge.ts";

/**
 * Without `stopProcessing`, a Material can be deleted while it is uploading and once Processing ended,
 * not from the confirmed upload until then.
 */
const DELETABLE = new Set<MaterialStatus>(["uploading", "digestReady", "failed", "noLanguage"]);
/**
 * The statuses whose Processing run has not ended: it works, or waits for «Повторить» or «Всё равно
 * разобрать».
 */
const HAS_RUN = new Set<MaterialStatus>([
  "uploaded",
  "queued",
  "processing",
  "failed",
  "noLanguage",
]);

export type DeleteResult = "ok" | "notFound" | "busy" | "readOnly";

/**
 * Deletes a Material: D1 rows go first (Sources, Source texts, jobs, its Digest, Chat, Check
 * Reports, flow records and its part of the Textbook), then its files. Before the Material is ready,
 * an upload or a read still running may send files; `purgeDeletedUploads` deletes those later.
 * `stopProcessing` deletes it in any status and ends its Processing run.
 */
export async function deleteMaterial(
  env: Env,
  userId: string,
  materialId: string,
  stopProcessing = false,
): Promise<DeleteResult> {
  const d = drizzle(env.DB);
  const row = await ownedMaterial(d, userId, materialId);
  if (!row) return "notFound";
  if (await isReadOnly(d, row.profileId)) return "readOnly";
  if (!stopProcessing && !DELETABLE.has(row.status as MaterialStatus)) return "busy";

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
  // Without `stopProcessing`, only a delete that still sees a deletable status goes through.
  // RETURNING, not meta.changes: D1 counts the cascaded rows as changes too.
  const deletable = and(
    eq(material.id, materialId),
    stopProcessing ? undefined : inArray(material.status, [...DELETABLE]),
  );
  // Files may still arrive: from an upload, or from a read that runs on, also after a failure or
  // in a redo.
  const notReady = or(ne(material.status, "digestReady"), isNotNull(material.redoState));
  const [noted, deleted] = await d.batch([
    // Before the delete, while the row still says whether the Material is ready.
    d
      .insert(uploadPurge)
      .select(
        d
          .select({
            materialId: material.id,
            createdAt: sql<Date>`${Date.now()}`.as("created_at"),
          })
          .from(material)
          .where(and(deletable, notReady)),
      )
      .returning({ materialId: uploadPurge.materialId }),
    d.delete(material).where(deletable).returning({
      status: material.status,
      textbookStatus: material.textbookStatus,
      wordsError: material.wordsError,
      redoState: material.redoState,
      runId: material.processingRunId,
    }),
    ...forgetMaterialStatements(d, row.profileId),
  ]);
  const [gone] = deleted;
  // No row: with `stopProcessing` another delete was first, without it Processing started again.
  if (!gone) return stopProcessing ? "notFound" : "busy";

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
    HAS_RUN.has(gone.status as MaterialStatus) ||
    gone.textbookStatus === "pending" ||
    gone.textbookStatus === "failed" ||
    gone.wordsError ||
    gone.redoState
  ) {
    // Its Workflow runs, or waits for the Learner or for its Textbook turn, which can no longer come.
    try {
      await (await runInstance(env, materialId, gone.runId)).terminate();
    } catch (error) {
      console.warn("Could not stop the Workflow of a deleted Material", materialId, error);
    }
  }
  try {
    const store = objectStoreFor(env);
    // The folders also hold what no row names: parts of unfinished uploads, a text just written.
    await (noted.length > 0 ? deleteMaterialFolders(store, materialId) : store.delete(keys));
  } catch (error) {
    console.error("Could not delete the files of a deleted Material", materialId, error);
  }
  return "ok";
}
