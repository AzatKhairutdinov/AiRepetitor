// The writing steps of Processing: the lesson model writes «Конспект» and the lesson words (ADR
// 0044). Each step returns the event for its machine; a model that does not answer after the retries,
// or keeps answering outside the schema, becomes MODEL_FAILED. `askStructured` also asks the Tutor.
import type { DigestDraft, MaterialDigestEvent } from "@airepetitor/flows";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type {
  Digest,
  DigestAnswer,
  ModelStep,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import { material, materialDigest } from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import type { ChatMessage, ModelConfig } from "../../shared/models/chat.ts";
import { lessonModel } from "../../shared/models/roles.ts";
import { heardOnly } from "../../shared/heardOnly.ts";
import type { Structured } from "../../shared/structured.ts";
import { loadPlaybook, standardsFor } from "../playbook/index.ts";
import { answerShape, fixShape, wordRules } from "./answer.ts";
import {
  type DigestFix,
  asksForViews,
  fixSection,
  repairDraft,
  retellingOnly,
  trimViews,
  violationTexts,
  withFixedParts,
  withSimpleViews,
  withoutViews,
  withoutWrongParts,
} from "./digest.ts";
import { acceptsNoLanguage, draftViolations } from "./review.ts";
import { withoutMistakes } from "./stored.ts";
import {
  type MaterialInput,
  type Payer,
  ask,
  digestRules,
  fill,
  loadInput,
  onlyMaterialRule,
  retellingRule,
  sourcesBlock,
} from "./context.ts";

/**
 * Room for a 1200-word Digest (or a Textbook edit) in JSON plus the model's reasoning. On «Урок 1»
 * a Digest took 10.8k tokens, and revisions of it ran past 12k and came back cut off.
 */
export const TUTOR_MAX_TOKENS = 32_000;

/** Tries after an answer outside the schema, each with what was wrong; then the step fails. */
const SCHEMA_RETRIES = 2;

/** A follow-up message that the model answers in a shape of its own, not in that of the first call. */
export interface ShapedFollowUp<T> {
  content: string;
  shape: Structured<T>;
}

/**
 * Asks `model` for an answer in a contract shape, in strict schema mode. An empty, cut or wrong
 * answer is read as far as it goes; if it still does not fit, the model gets the schema errors and
 * tries again. `what` names the shape for the model, e.g. «Конспекта». `followUps` are the messages
 * that a later call adds after those of the writing call: more of the input, or a fix by Code Checks
 * (`fixMessage`). A `ShapedFollowUp` changes the shape of the answer from its message on; only the
 * Responses API keeps the cached first messages then (`ModelConfig.responses`).
 *
 * The lesson model, a model of OpenAI, reasons at medium and caches the prompt under the payer, so a
 * later call reads the first messages from the cache. The other models take neither setting.
 */
export async function askStructured<T, F = T>(
  env: Env,
  model: ModelConfig,
  payer: Payer,
  step: ModelStep,
  shape: Structured<T>,
  what: string,
  system: string,
  user: string,
  ...followUps: (string | ShapedFollowUp<F> | undefined)[]
): Promise<T | F> {
  const messages: ChatMessage[] = [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
  let reader: Structured<T | F> = shape;
  for (const followUp of followUps) {
    if (followUp === undefined) continue;
    if (typeof followUp === "string") messages.push({ role: "user", content: followUp });
    else {
      reader = followUp.shape;
      const format = followUp.shape.responseFormat();
      messages.push({ role: "user", content: followUp.content, format });
    }
  }
  for (let attempt = 0; ; attempt++) {
    const answer = await ask(env, model, payer, step, messages, {
      json: shape.responseFormat(),
      maxTokens: TUTOR_MAX_TOKENS,
      reasoningEffort: "medium",
      ...(typeof payer === "string" ? { promptCache: { key: payer } } : {}),
    });
    const read = reader.read(answer);
    if (read.ok) return read.value;
    if (attempt >= SCHEMA_RETRIES)
      throw new Error(`Answer outside the ${what} schema: ${read.errors.join("; ")}`);
    messages.push(
      { role: "assistant", content: answer },
      {
        role: "user",
        content: `Ответ не по схеме ${what}:\n${read.errors.map((e) => `- ${e}`).join("\n")}\n\nПришлите исправленный JSON целиком.`,
      },
    );
  }
}

/**
 * The system message of the writer of «Конспект»: the saved check of the real model reads the same.
 */
export function digestSystemPrompt(
  input: Pick<MaterialInput, "playbook" | "language" | "languageCode" | "forced">,
): string {
  return [
    fill(input.playbook.file("content/tutor/digest.md"), input.language),
    digestRules(input.playbook, input.language, { agent: "tutor", prompt: "digest.md" }),
    wordRules(input.languageCode),
    ...(input.forced ? [onlyMaterialRule(input.language)] : []),
  ].join("\n\n");
}

/** The writer of «Конспект»: the lesson model through the Responses API (ADR 0047). */
const writer = (env: Env): ModelConfig => ({ ...lessonModel(env), responses: true });

/** A whole draft with the small faults that code repairs (`repairDraft`). */
const repaired = <D extends DigestDraft>(input: MaterialInput, draft: D): D =>
  repairDraft(draft, input.playbook.checks, heardOnly(input.languageCode, input.sources));

/**
 * Asks the lesson model for a Digest by `system`, the message of `digestSystemPrompt`. A Digest
 * without main phrases gets an empty list: a missing list marks a Digest written before the marker.
 * A lesson whose instructions ask for no rule views gets none.
 */
async function askDigest(
  env: Env,
  input: MaterialInput,
  step: ModelStep,
  system: string,
  user: string,
): Promise<{ draft: DigestDraft; noLanguage: DigestAnswer["noLanguage"] }> {
  const { lessonWords, noLanguage, ...written } = await askStructured(
    env,
    writer(env),
    input.materialId,
    step,
    answerShape,
    "Конспекта",
    system,
    user,
  );
  const digest = asksForViews(input.playbook.checks) ? trimViews(written) : withoutViews(written);
  return { draft: { ...digest, keyPhrases: digest.keyPhrases ?? [], lessonWords }, noLanguage };
}

/** «Черновик Конспекта»: the whole Material from every Source text that was read. */
export async function writeDraft(env: Env, materialId: string): Promise<MaterialDigestEvent> {
  const input = await loadInput(env, materialId);
  try {
    const { draft, noLanguage } = await askDigest(
      env,
      input,
      "digest",
      digestSystemPrompt(input),
      sourcesBlock(input.sources),
    );
    const sources = input.sources.map((s) => s.text);
    const digest = repaired(input, draft);
    // A wrong flag must not remove a real lesson: code looks for the words of the draft too.
    return {
      type: "DRAFTED",
      digest,
      noLanguage: noLanguage && acceptsNoLanguage(digest, sources),
    };
  } catch (error) {
    console.error("The lesson model could not write the digest", materialId, error);
    return { type: "MODEL_FAILED" };
  }
}

/**
 * «Пересказ материала», after «Всё равно разобрать» when there is nothing to learn: the writer only
 * retells the Source texts. It does not read the first draft.
 */
export async function writeRetelling(env: Env, materialId: string): Promise<MaterialDigestEvent> {
  const input = await loadInput(env, materialId);
  try {
    const { draft } = await askDigest(
      env,
      input,
      "digest",
      [digestSystemPrompt(input), retellingRule(input.playbook, input.language)].join("\n\n"),
      sourcesBlock(input.sources),
    );
    return { type: "DRAFTED", digest: repaired(input, draft) };
  } catch (error) {
    console.error("The lesson model could not retell the material", materialId, error);
    return { type: "MODEL_FAILED" };
  }
}

const numbered = (remarks: readonly string[]) =>
  `Замечания:\n${remarks.map((r, i) => `${i + 1}. ${r}`).join("\n")}`;

/**
 * The message of a fix by Code Checks, which follows the messages of the writing call: the
 * instructions of the fix, the remarks and `broken`, the sections with what is written again.
 */
export function fixMessage(
  input: Pick<MaterialInput, "playbook" | "language">,
  prompt: "digest-fix.md" | "textbook-fix.md",
  remarks: readonly string[],
  broken: readonly string[],
): string {
  return [
    fill(input.playbook.file(`content/tutor/${prompt}`), input.language),
    standardsFor(input.playbook, { agent: "tutor", prompt, learnedLanguage: input.language }),
    numbered(remarks),
    ...broken,
  ]
    .filter(Boolean)
    .join("\n\n");
}

/**
 * A fix by Code Checks: the writer writes only the broken items of the draft, in a shape that holds
 * no other; the rest stays. A draft that code can repair needs no call.
 */
export async function fixDraft(
  env: Env,
  materialId: string,
  written: DigestDraft,
): Promise<MaterialDigestEvent> {
  const input = await loadInput(env, materialId);
  // A draft of a lesson that started before the release is not repaired yet.
  const draft = repaired(input, written);
  // The checks are pure: they find again what the flow sent here, now with the items.
  const violations = draftViolations(input, draft);
  if (!violations.length) return { type: "DRAFTED", digest: draft };
  const content = fixMessage(input, "digest-fix.md", violationTexts(violations), [
    fixSection(draft, violations),
  ]);
  const shape = fixShape(violations);
  try {
    const answer: DigestFix = await askStructured(
      env,
      writer(env),
      materialId,
      "revise",
      answerShape,
      "Конспекта",
      digestSystemPrompt(input),
      sourcesBlock(input.sources),
      shape ? { content, shape } : content,
    );
    const fix = asksForViews(input.playbook.checks) ? trimViews(answer) : withoutViews(answer);
    return { type: "DRAFTED", digest: repaired(input, withFixedParts(draft, fix, violations)) };
  } catch (error) {
    console.error("The lesson model could not fix the digest", materialId, error);
    return { type: "MODEL_FAILED" };
  }
}

/**
 * The draft as it is saved. Code drops what still breaks a Code Check of formulas. In a lesson with
 * rule views, a view that is still wrong becomes a simple table, and there are no main phrases: the
 * marker is in the examples.
 */
async function asSaved(env: Env, edition: string, draft: Digest): Promise<Digest> {
  const { maxCaptionWords } = (await loadPlaybook(env, edition)).checks;
  const sound = withoutWrongParts(draft);
  if (maxCaptionWords === undefined) return sound;
  return { ...withSimpleViews(sound, maxCaptionWords), keyPhrases: [] };
}

/**
 * Stores the draft as the Material's Digest; a new Processing of the Material replaces it. The lesson
 * words are not a part of it: the flow takes them to the word step. A redo keeps the Digest aside,
 * so the old one stays until the whole redo worked. A retelling is saved without what it could teach.
 */
export async function saveDigest(
  env: Env,
  materialId: string,
  { lessonWords: _words, ...draft }: DigestDraft,
  retelling: boolean,
): Promise<MaterialDigestEvent> {
  const d = drizzle(env.DB);
  const [m] = await d
    .select({ edition: material.playbookEdition, redo: material.redoState })
    .from(material)
    .where(eq(material.id, materialId));
  // Every Artifact remembers its Playbook edition (ADR 0005); Processing fixed it at the start.
  if (!m?.edition) throw new Error(`Material ${materialId} has no Playbook edition`);
  // A lesson that started before the release may hold mistakes in its draft.
  const written = withoutMistakes(draft);
  const digest = retelling
    ? retellingOnly(written, asksForViews((await loadPlaybook(env, m.edition)).checks))
    : await asSaved(env, m.edition, written);
  const row = {
    materialId,
    digest: JSON.stringify(digest),
    playbookEdition: m.edition,
    createdAt: new Date(),
  };
  // The Chat hears of a redo once it is in place.
  if (m.redo)
    await d.update(material).set({ redoDigest: row.digest }).where(eq(material.id, materialId));
  else
    await d
      .insert(materialDigest)
      .values(row)
      .onConflictDoUpdate({ target: materialDigest.materialId, set: row });
  return { type: "SAVED" };
}
