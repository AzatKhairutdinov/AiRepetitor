// A file may still arrive after the delete of a Material that was not ready: a part or a link signed
// before the delete, or what a read still running writes. Later looks delete what arrived.
import { eq, isNull } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { material, uploadPurge } from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import { type ObjectStore, objectStoreFor } from "../../shared/storage.ts";
import { readPrefixes } from "../extraction/index.ts";
import { originalsPrefix } from "../intake/index.ts";
import { throttledLook } from "../orchestration/index.ts";

/** A write link lives 6 hours, so a day after the delete nothing more can arrive. */
const PURGE_FOR_MS = 24 * 60 * 60 * 1000;

/** Deletes all a Material keeps in file storage, also what no row names. */
export async function deleteMaterialFolders(store: ObjectStore, materialId: string): Promise<void> {
  for (const prefix of [originalsPrefix(materialId), ...readPrefixes(materialId)]) {
    await store.deletePrefix(prefix);
  }
}

/** Deletes the late files of deleted uploads. A removal older than a day is then forgotten. */
export async function purgeDeletedUploads(env: Env, now = new Date()): Promise<void> {
  const d = drizzle(env.DB);
  // The files of a Material that exists are not late files: they stay.
  const removals = await d
    .select({ materialId: uploadPurge.materialId, deletedAt: uploadPurge.createdAt })
    .from(uploadPurge)
    .leftJoin(material, eq(material.id, uploadPurge.materialId))
    .where(isNull(material.id));
  const store = objectStoreFor(env);
  for (const { materialId, deletedAt } of removals) {
    try {
      await deleteMaterialFolders(store, materialId);
    } catch (error) {
      console.error("Could not delete the late files of a deleted Material", materialId, error);
      continue;
    }
    if (now.getTime() - deletedAt.getTime() > PURGE_FOR_MS) {
      await d.delete(uploadPurge).where(eq(uploadPurge.materialId, materialId));
    }
  }
}

export const lookForUploadsToPurge = throttledLook(
  purgeDeletedUploads,
  "Could not delete the late files of deleted uploads",
);
