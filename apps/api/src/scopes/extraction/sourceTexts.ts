import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type { SourceText } from "../../../../../libs/contract/src/server/api.schemas.ts";
import { material, profile, source, sourceText } from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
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
