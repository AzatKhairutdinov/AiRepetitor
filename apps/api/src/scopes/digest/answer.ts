// The answer of the writer of «Конспект»: the Digest, the words of the lesson for «Словарь» and the
// language flag, in one answer of the lesson model (ADR 0044). «Слова» is built from the lesson words
// (ADR 0048). The shape comes from the TypeSpec model `DigestAnswer`; nothing here restates it. The
// word step asks for the fields of the words of «Слова» when the answer of the writer is gone.
import { z } from "zod";
import type {
  DigestAnswer,
  LanguageCode,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import { DigestAnswer as AnswerSchema } from "../../../../../libs/contract/src/models/models.zod.ts";
import { BASIC_VERBS } from "../../shared/basicVerbs.ts";
import { structured } from "../../shared/structured.ts";
import { FIXED_TOPICS } from "../../shared/topics.ts";
import { embeddedPlaybook } from "../playbook/index.ts";
import { languageName } from "../profiles/index.ts";
import { fill } from "./context.ts";

const word = AnswerSchema.shape.lessonWords.element;

/** A word of a lesson. A Topic or a part of speech outside the list must not fail the answer. */
export const lessonWordSchema = word.extend({
  topic: z
    .enum(FIXED_TOPICS.map((t) => t.title))
    .optional()
    .catch(undefined),
  partOfSpeech: word.shape.partOfSpeech.catch(undefined),
});

/** The writer's answer: its strict schema and the reading of it. */
export const answerShape = structured<DigestAnswer>(
  "digest_answer",
  AnswerSchema.extend({ lessonWords: z.array(lessonWordSchema) }),
);

/**
 * The rules of the lesson words, for the writer and for the word step. They are from the current
 * Playbook: the Editions of old Materials have no such file.
 */
export const wordRules = (language: LanguageCode) =>
  fill(embeddedPlaybook().file("content/tutor/words.md"), languageName(language)).replace(
    "{{basicVerbs}}",
    BASIC_VERBS[language].join(", "),
  );
