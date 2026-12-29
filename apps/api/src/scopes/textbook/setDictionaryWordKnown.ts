// The mark «Знаю»: the Learner knows the word, so «Тренажёр» does not ask it. It stays in «Словарь»,
// and a lesson that brings it again keeps the mark (`addWordStatements` does not write it).
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type {
  SetDictionaryWordKnownRequest,
  SetDictionaryWordKnownResponse,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import { dictionaryWord, profile } from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";

/**
 * Puts the mark «Знаю» on a word of the Learner's Dictionary, or removes it. The level of the word is
 * kept apart, so it does not change. `notFound` when the word or the Profile is not this Learner's;
 * `readOnly` in a read-only notebook.
 */
export async function setDictionaryWordKnown(
  env: Env,
  userId: string,
  profileId: string,
  wordId: string,
  { known }: SetDictionaryWordKnownRequest,
): Promise<SetDictionaryWordKnownResponse | "notFound" | "readOnly"> {
  const d = drizzle(env.DB);
  const [word] = await d
    .select({ knownAt: dictionaryWord.knownAt, readOnly: profile.readOnly })
    .from(dictionaryWord)
    .innerJoin(profile, eq(profile.id, dictionaryWord.profileId))
    .where(
      and(eq(dictionaryWord.id, wordId), eq(profile.id, profileId), eq(profile.userId, userId)),
    );
  if (!word) return "notFound";
  if (word.readOnly) return "readOnly";
  await d
    .update(dictionaryWord)
    // A repeated mark keeps its first time.
    .set({ knownAt: known ? (word.knownAt ?? new Date()) : null })
    .where(eq(dictionaryWord.id, wordId));
  return { known };
}
