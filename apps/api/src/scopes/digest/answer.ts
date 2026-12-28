// The answer of the writer of «Конспект»: the Digest, the words of the lesson for «Словарь» and the
// language flag, in one answer of the lesson model (ADR 0044). «Слова» is built from the lesson words
// (ADR 0059). The shape comes from the TypeSpec model `DigestAnswer`; nothing here restates it. The
// word step asks for the fields of the words of «Слова» when the answer of the writer is gone. A fix
// by Code Checks has a narrow shape of its own (ADR 0048).
import { z } from "zod";
import type {
  DigestAnswer,
  LanguageCode,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import { DigestAnswer as AnswerSchema } from "../../../../../libs/contract/src/models/models.zod.ts";
import { BASIC_VERBS } from "../../shared/basicVerbs.ts";
import { type Structured, structured } from "../../shared/structured.ts";
import { FIXED_TOPICS } from "../../shared/topics.ts";
import { embeddedPlaybook } from "../playbook/index.ts";
import { languageName } from "../profiles/index.ts";
import { fill } from "./context.ts";
import { type DigestFix, type DigestViolation, faultedItems } from "./digest.ts";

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
 * The shape of a fix of the named items: a key for each kind with a broken item only, and an enum of
 * the broken items wherever an answer names one, so no other item fits. A fixed word does not say its
 * group. None when a violation has no one item: that fix answers the whole draft.
 */
export function fixShape(
  violations: readonly DigestViolation[],
): Structured<DigestFix> | undefined {
  const broken = faultedItems(violations);
  if (broken.whole) return undefined;
  const { about, map, blocks } = AnswerSchema.shape;
  const shape = z.strictObject({
    ...(broken.about && { about }),
    ...(broken.map.length > 0 && {
      map: z.array(map.element.extend({ blockId: z.enum(broken.map) })),
    }),
    ...(broken.blocks.length > 0 && {
      blocks: z.array(blocks.element.extend({ id: z.enum(broken.blocks) })),
    }),
    ...(broken.words.length > 0 && {
      words: z.array(
        word
          .pick({ word: true, translation: true, note: true })
          .extend({ word: z.enum(broken.words) }),
      ),
    }),
    ...(broken.topics.length > 0 && {
      topics: z.array(z.object({ topic: z.enum(broken.topics), name: z.string() })),
    }),
    ...(broken.lessonWords.length > 0 && {
      lessonWords: z.array(lessonWordSchema.extend({ word: z.enum(broken.lessonWords) })),
    }),
  });
  return structured("digest_fix", shape as z.ZodType<DigestFix>);
}

/**
 * The rules of the lesson words, for the writer and for the word step. They are from the current
 * Playbook: the Editions of old Materials have no such file. The word step gives `instruction` with
 * the protocol of local variants; the writer has the protocol after its own instruction.
 */
export const wordRules = (
  language: LanguageCode,
  instruction = embeddedPlaybook().file("content/tutor/words.md"),
) =>
  fill(instruction, languageName(language)).replace(
    "{{basicVerbs}}",
    BASIC_VERBS[language].join(", "),
  );
