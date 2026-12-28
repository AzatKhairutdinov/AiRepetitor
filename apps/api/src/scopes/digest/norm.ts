// The check of a new «Конспект» and its words against the language norm, before the Ученик sees them
// (ADR 0064, content/tutor/norm-check.md). One call of a model returns only the changed parts, and
// code takes each part that passes the Code Checks. A check that fails leaves the lesson as written.
// `mise run eval:norm-price` sends the same request.
import type { DigestDraft, MaterialDigestEvent } from "@airepetitor/flows";
import { z } from "zod";
import { NormCheckAnswer as AnswerSchema } from "../../../../../libs/contract/src/models/models.zod.ts";
import type {
  CodeChecks,
  NormCheckAnswer,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import type { Env } from "../../shared/env.ts";
import { heardOnly } from "../../shared/heardOnly.ts";
import type { ChatMessage, ChatOptions, ModelConfig } from "../../shared/models/chat.ts";
import { lessonModel, tutorModel } from "../../shared/models/roles.ts";
import { structured } from "../../shared/structured.ts";
import { type Playbook, embeddedPlaybook, withVariants } from "../playbook/index.ts";
import { lessonWordSchema } from "./answer.ts";
import { ask, fill, loadInput } from "./context.ts";
import {
  asksForViews,
  heardOnlyExamples,
  ruleTable,
  runCodeChecks,
  trimViews,
  violationTexts,
  withoutViews,
  wordList,
} from "./digest.ts";
import { TUTOR_MAX_TOKENS } from "./tutor.ts";

/** The models that `NORM_CHECK` picks from. */
export const NORM_CHECK_MODELS = { tutor: tutorModel, lesson: lessonModel };

/** The model that checks a new lesson; none while the check is off. */
export function normCheckModel(env: Env): ModelConfig | undefined {
  const name = env.NORM_CHECK;
  return name === "tutor" || name === "lesson" ? NORM_CHECK_MODELS[name](env) : undefined;
}

const shape = structured<NormCheckAnswer>(
  "norm_check",
  AnswerSchema.extend({
    words: z.array(lessonWordSchema.extend({ was: AnswerSchema.shape.words.element.shape.was })),
  }),
);

/**
 * The request of the check. The instruction is from the edition of the lesson; from the current
 * Playbook when that edition has no such file.
 */
export function normRequest(
  playbook: Playbook,
  language: string,
  { map, blocks, lessonWords }: DigestDraft,
): { messages: ChatMessage[]; options: ChatOptions } {
  const path = "content/tutor/norm-check.md";
  const rules = playbook.has(path) ? playbook : embeddedPlaybook();
  return {
    messages: [
      { role: "system", content: fill(withVariants(rules, path), language) },
      { role: "user", content: JSON.stringify({ map, blocks, words: lessonWords }) },
    ],
    options: {
      json: shape.responseFormat(),
      maxTokens: TUTOR_MAX_TOKENS,
      reasoningEffort: "low",
      // Nothing is read from the cache later, so nothing is written to it.
      promptCache: "explicit",
      retryRefusalsOnly: true,
    },
  };
}

/** The changed parts that the model answered; nothing for an answer that cannot be read. */
export function readNormAnswer(text: string): NormCheckAnswer | undefined {
  const read = shape.read(text);
  if (read.ok) return read.value;
  console.warn("A norm check that cannot be read", read.errors);
  return undefined;
}

/**
 * The draft with each changed part of the answer that passes the Code Checks: it adds no violation
 * to the draft with the parts before it. A part that fails stays as written. The length limit of a
 * lesson does not count, so an added person or place label is not lost for it.
 */
export function withNormFixes(
  draft: DigestDraft,
  answer: NormCheckAnswer,
  checks: CodeChecks,
  isHeardOnly: (phrase: string) => boolean,
): DigestDraft {
  const violations = (d: DigestDraft) =>
    violationTexts([
      ...runCodeChecks(d, { ...checks, maxWords: Infinity }),
      ...heardOnlyExamples(d.lessonWords, isHeardOnly),
    ]);
  let next = draft;
  const take = (changed: DigestDraft) => {
    const before = violations(next);
    if (violations(changed).every((message) => before.includes(message))) next = changed;
  };

  const { blocks } = asksForViews(checks) ? trimViews(answer) : withoutViews(answer);
  for (const block of blocks) {
    const at = next.blocks.findIndex((b) => b.id === block.id);
    const old = next.blocks[at];
    // A change keeps the kind of the view and loses no table.
    if (!old || old.view?.kind !== block.view?.kind || (ruleTable(old) && !ruleTable(block)))
      continue;
    take({ ...next, blocks: next.blocks.with(at, block) });
  }
  for (const branch of answer.map) {
    const at = next.map.findIndex((m) => m.blockId === branch.blockId);
    if (at >= 0) take({ ...next, map: next.map.with(at, branch) });
  }
  for (const { was, ...word } of answer.words) {
    const at = next.lessonWords.findIndex((w) => w.word === (was ?? word.word));
    const old = next.lessonWords[at];
    // With no `was`, a word that the lesson has not is new: the common one beside a local one.
    if (!old && was) continue;
    const changed = {
      ...old,
      ...word,
      // The Topic and the heading of a word stay those of the writer.
      ...(old?.topic && { topic: old.topic }),
      ...(old?.group && { group: old.group }),
    };
    const lessonWords = old ? next.lessonWords.with(at, changed) : [...next.lessonWords, changed];
    take({ ...next, lessonWords, words: wordList(lessonWords) });
  }
  return next;
}

/** «Проверка по норме языка»: the draft with what the model changed, when the check is on. */
export async function checkNorm(
  env: Env,
  materialId: string,
  draft: DigestDraft,
): Promise<MaterialDigestEvent> {
  try {
    const model = normCheckModel(env);
    // Switched off since this Material started.
    if (!model) return { type: "MODEL_FAILED" };
    const input = await loadInput(env, materialId);
    const { messages, options } = normRequest(input.playbook, input.language, draft);
    const answer = readNormAnswer(
      await ask(env, model, materialId, "checkNorm", messages, options),
    );
    if (!answer) return { type: "MODEL_FAILED" };
    const isHeardOnly = heardOnly(input.languageCode, input.sources);
    const digest = withNormFixes(draft, answer, input.playbook.checks, isHeardOnly);
    return { type: "DRAFTED", digest };
  } catch (error) {
    // Any failure saves the lesson as written: the check must not stop it.
    console.warn("The norm check failed", materialId, error);
    return { type: "MODEL_FAILED" };
  }
}
