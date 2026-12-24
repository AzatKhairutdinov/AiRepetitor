import { bareWord, chosenTopic } from "../../apps/api/src/scopes/textbook/index.ts";
import type { TextbookDictionaryWord } from "../../libs/contract/src/server/api.schemas.ts";
import type { Lesson } from "./words.ts";

const quoted = (titles: readonly string[]) => titles.map((t) => `«${t}»`).join(" или ");

/** Each word of the lesson whose Topic in the Tutor's answer is not accepted, or that it lacks. */
export function mismatches(lesson: Lesson, answered: readonly TextbookDictionaryWord[]): string[] {
  const topics = new Map(
    answered.map((w) => [
      bareWord(w.word, w.article).toLowerCase(),
      // As the app reads it: with no Topic, the word goes into «Разобрать».
      chosenTopic(w.topic).title,
    ]),
  );
  return lesson.words.flatMap(([word, , ...accepted]) => {
    const got = topics.get(word.toLowerCase());
    if (got && accepted.includes(got)) return [];
    return `${word}: ${got ? `«${got}»` : "нет в ответе"}, ждали ${quoted(accepted)}`;
  });
}
