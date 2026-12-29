// «В словарь»: puts a word that the Learner tapped into «Словарь». The word and its translation come
// from the stored answer (wordTranslate.ts), never from the request. A pair such as «dejar de» is a
// line of its own.
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type {
  AddDictionaryWordRequest,
  AddDictionaryWordResponse,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import { dictionaryWord } from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import { readDigest } from "../digest/index.ts";
import {
  addWordStatements,
  bareWord,
  chosenTopic,
  dictionaryStatements,
  folded,
  listedKeys,
} from "./dictionary.ts";
import { lineOf, storedAnswer, tapSource, tappedWord } from "./wordTranslate.ts";

export async function addDictionaryWord(
  env: Env,
  userId: string,
  profileId: string,
  request: AddDictionaryWordRequest,
): Promise<AddDictionaryWordResponse | "notFound" | "badRequest" | "readOnly"> {
  const tap = tappedWord(request.phrase, request.position);
  if (!tap) return "badRequest";
  const source = await tapSource(env, userId, profileId, request);
  if (typeof source === "string") return source;
  if (source.readOnly) return "readOnly";
  const answer = await storedAnswer(env, profileId, tap);
  if (!answer) return "notFound";
  const d = drizzle(env.DB);
  const [topics, words] = await d.batch(dictionaryStatements(d, profileId));
  const line = lineOf(words, answer);
  if (line) return { wordId: line.id };

  const { base, article, translation, pair, partOfSpeech, topic } = answer;
  const listed = source.lessons.flatMap(({ digest }) =>
    digest ? [...listedKeys(readDigest(digest), source.language)] : [],
  );
  const [first, ...rest] = addWordStatements(
    d,
    // The word has no line yet, and the other lines stay as they are.
    { topics, words: [] },
    [
      {
        word: base,
        translation,
        // A pair has no article, and no form of its own.
        ...(pair ? { partOfSpeech: "phrase" as const, form: "" } : { article, partOfSpeech }),
        topic: chosenTopic(topic),
        materialIds: source.lessons.map((l) => l.id),
      },
    ],
    { profileId, listed: new Set(listed), addedByLearner: true },
  );
  await d.batch([first!, ...rest]);
  const [added] = await d
    .select({ id: dictionaryWord.id })
    .from(dictionaryWord)
    .where(
      and(
        eq(dictionaryWord.profileId, profileId),
        eq(dictionaryWord.wordKey, folded(bareWord(base, article))),
      ),
    );
  return { wordId: added!.id };
}
