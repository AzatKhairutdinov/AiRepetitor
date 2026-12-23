// The last lesson of a Profile, which a 60-minute session takes first: of the Materials with words
// in the Dictionary, the one uploaded last.
import { desc, eq, inArray } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import { dictionaryWordSource, material, textbookEntrySource } from "../../db/schema.ts";

/** The ids of the words and of the rules of the last lesson; none when no lesson has words. */
export async function lastLesson(d: DrizzleD1Database, profileId: string) {
  const last = d
    .select({ id: material.id })
    .from(material)
    .innerJoin(dictionaryWordSource, eq(dictionaryWordSource.materialId, material.id))
    .where(eq(material.profileId, profileId))
    .orderBy(desc(material.createdAt))
    .limit(1);
  const [words, rules] = await d.batch([
    d
      .select({ id: dictionaryWordSource.wordId })
      .from(dictionaryWordSource)
      .where(inArray(dictionaryWordSource.materialId, last)),
    d
      .select({ id: textbookEntrySource.entryId })
      .from(textbookEntrySource)
      .where(inArray(textbookEntrySource.materialId, last)),
  ]);
  return { words: new Set(words.map((w) => w.id)), rules: new Set(rules.map((r) => r.id)) };
}
