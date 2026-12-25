// «Сделать заново»: the new Digest is kept aside, then replaces the old one.
import { eq } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import { material, materialDigest } from "../../db/schema.ts";

/**
 * The statements that put the new Digest of a redo in the place of the old one. The other changes
 * of the redo go in the same batch, so the lesson never shows a part of them.
 */
export const swapDigestStatements = (
  d: DrizzleD1Database,
  materialId: string,
  digest: string,
  playbookEdition: string,
) =>
  [
    d
      .update(materialDigest)
      .set({ digest, playbookEdition, createdAt: new Date() })
      .where(eq(materialDigest.materialId, materialId)),
    d
      .update(material)
      .set({ redoState: "swapped", redoDigest: null, wordsError: null })
      .where(eq(material.id, materialId)),
  ] as const;
