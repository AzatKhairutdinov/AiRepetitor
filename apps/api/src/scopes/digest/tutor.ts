// The Tutor's steps in Processing. Each returns the event for its machine; a model that does
// not answer after the retries, or keeps answering outside the schema, becomes MODEL_FAILED.
import type { MaterialDigestEvent, ReviewError } from "@airepetitor/flows";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type { Digest, ModelStep } from "../../../../../libs/contract/src/server/api.schemas.ts";
import { material, materialDigest } from "../../db/schema.ts";
import { noteRedoWarning } from "../../shared/redo.ts";
import { flowRunId } from "../../shared/instanceId.ts";
import { loadPlaybook, standardsFor } from "../playbook/index.ts";
import { digestErrorsStatement, markChosenStatement, versionId } from "./versions.ts";
import {
  asksForViews,
  brokenParts,
  digestShape,
  retellingOnly,
  runCodeChecks,
  trimViews,
  violationTexts,
  withFixedParts,
  withSimpleViews,
  withoutViews,
  withoutWrongParts,
} from "./digest.ts";
import type { Env } from "../../shared/env.ts";
import type { ChatMessage } from "../../shared/models/chat.ts";
import type { Structured } from "../../shared/structured.ts";
import { tutorModel } from "../../shared/models/roles.ts";
import {
  type MaterialInput,
  type Payer,
  ask,
  digestRules,
  fill,
  loadInput,
  onlyMaterialRule,
  readSources,
  retellingRule,
  sourceTextsQuery,
  sourcesBlock,
  writtenTexts,
} from "./context.ts";

/**
 * Room for a 1200-word Digest (or a Textbook edit) in JSON plus the model's reasoning. On «Урок 1»
 * a Digest took 10.8k tokens, and revisions of it ran past 12k and came back cut off.
 */
export const TUTOR_MAX_TOKENS = 32_000;

/** Tries after an answer outside the schema, each with what was wrong; then the step fails. */
const SCHEMA_RETRIES = 2;

/**
 * Asks the Tutor for an answer in a contract shape, in strict schema mode. An empty, cut or wrong
 * answer is read as far as it goes; if it still does not fit, the Tutor gets the schema errors and
 * tries again. `what` names the shape for the Tutor, e.g. «Конспекта». `fix` is the message of a fix
 * by Code Checks (`fixMessage`), which follows those of the writing call.
 */
export async function askStructured<T>(
  env: Env,
  payer: Payer,
  step: ModelStep,
  shape: Structured<T>,
  what: string,
  system: string,
  user: string,
  fix?: string,
): Promise<T> {
  const messages: ChatMessage[] = [
    { role: "system", content: system },
    { role: "user", content: user },
    ...(fix ? [{ role: "user" as const, content: fix }] : []),
  ];
  for (let attempt = 0; ; attempt++) {
    const answer = await ask(env, tutorModel(env), payer, step, messages, {
      json: shape.responseFormat(),
      maxTokens: TUTOR_MAX_TOKENS,
    });
    const read = shape.read(answer);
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
 * The system message of the Tutor for a Digest, by one of its instructions (a file of
 * content/tutor): the saved check of the real model reads the same.
 */
export function digestSystemPrompt(
  input: Pick<MaterialInput, "playbook" | "language" | "forced">,
  instruction: "digest.md" | "revise.md",
): string {
  return [
    fill(input.playbook.file(`content/tutor/${instruction}`), input.language),
    digestRules(input.playbook, input.language, { agent: "tutor", prompt: instruction }),
    ...(input.forced ? [onlyMaterialRule(input.language)] : []),
  ].join("\n\n");
}

/**
 * Asks the Tutor for a Digest by `system`, the message of `digestSystemPrompt`. A Digest without
 * main phrases gets an empty list: a missing list marks a Digest written before the marker. A
 * lesson whose instructions ask for no rule views gets none.
 */
async function askDigest(
  env: Env,
  input: MaterialInput,
  step: ModelStep,
  system: string,
  user: string,
  fix?: string,
): Promise<Digest> {
  const { materialId } = input;
  const answer = await askStructured(
    env,
    materialId,
    step,
    digestShape,
    "Конспекта",
    system,
    user,
    fix,
  );
  const digest = asksForViews(input.playbook.checks) ? trimViews(answer) : withoutViews(answer);
  return { ...digest, keyPhrases: digest.keyPhrases ?? [] };
}

/** «Черновик Конспекта»: the whole Material from every Source text that was read. */
export async function writeDraft(env: Env, materialId: string): Promise<MaterialDigestEvent> {
  const input = await loadInput(env, materialId);
  try {
    const digest = await askDigest(
      env,
      input,
      "digest",
      digestSystemPrompt(input, "digest.md"),
      sourcesBlock(input.sources),
    );
    return { type: "DRAFTED", digest };
  } catch (error) {
    console.error("Tutor could not write the digest", materialId, error);
    return { type: "MODEL_FAILED" };
  }
}

/**
 * «Пересказ материала», after «Всё равно разобрать» when there is nothing to learn: the Tutor only
 * retells the Source texts. It does not read the draft that was reviewed.
 */
export async function writeRetelling(env: Env, materialId: string): Promise<MaterialDigestEvent> {
  const input = await loadInput(env, materialId);
  try {
    const digest = await askDigest(
      env,
      input,
      "digest",
      [digestSystemPrompt(input, "digest.md"), retellingRule(input.playbook, input.language)].join(
        "\n\n",
      ),
      sourcesBlock(input.sources),
    );
    return { type: "DRAFTED", digest };
  } catch (error) {
    console.error("Tutor could not retell the material", materialId, error);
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

/** A fix by Code Checks: the Tutor writes only the broken parts of the draft, the others stay. */
export async function fixDraft(
  env: Env,
  materialId: string,
  draft: Digest,
): Promise<MaterialDigestEvent> {
  const input = await loadInput(env, materialId);
  // The checks are pure: they find again what the flow sent here, now with the parts.
  const violations = runCodeChecks(draft, input.playbook.checks, writtenTexts(input.sources));
  try {
    const fix = await askDigest(
      env,
      input,
      "revise",
      digestSystemPrompt(input, "digest.md"),
      sourcesBlock(input.sources),
      fixMessage(input, "digest-fix.md", violationTexts(violations), [
        `Части Конспекта с ошибками:\n\n${JSON.stringify(brokenParts(draft, violations), null, 2)}`,
      ]),
    );
    return { type: "DRAFTED", digest: withFixedParts(draft, fix, violations) };
  } catch (error) {
    console.error("Tutor could not fix the digest", materialId, error);
    return { type: "MODEL_FAILED" };
  }
}

/** A revision of the draft by the Methodologist's report: the Tutor writes it whole again. */
export async function reviseDraft(
  env: Env,
  materialId: string,
  draft: Digest,
  remarks: string[],
): Promise<MaterialDigestEvent> {
  const input = await loadInput(env, materialId);
  try {
    const digest = await askDigest(
      env,
      input,
      "revise",
      digestSystemPrompt(input, "revise.md"),
      [
        numbered(remarks),
        `Конспект:\n\n${JSON.stringify(draft, null, 2)}`,
        sourcesBlock(input.sources),
      ].join("\n\n"),
    );
    return { type: "DRAFTED", digest };
  } catch (error) {
    console.error("Tutor could not revise the digest", materialId, error);
    return { type: "MODEL_FAILED" };
  }
}

export const remarksFromReport = (errors: ReviewError[]) =>
  errors.map(
    (e) =>
      `[${e.kind}] «${e.quote}»${e.sourceQuote ? ` (исходник: «${e.sourceQuote}»)` : ""} — ${e.fix}`,
  );

/**
 * The reviewed version as it is saved. Code drops what still breaks a Code Check of pairs and
 * formulas; `written` holds the texts of the written files. In a lesson with rule views, a view
 * that is still wrong becomes a simple table, and there are no main phrases: the marker is in the
 * examples.
 */
async function asSaved(
  env: Env,
  edition: string,
  errors: ReviewError[],
  draft: Digest,
  written: readonly string[],
): Promise<Digest> {
  const { maxCaptionWords } = (await loadPlaybook(env, edition)).checks;
  const sound = withoutWrongParts(draft, written);
  if (maxCaptionWords === undefined) return sound;
  return { ...withSimpleViews(sound, maxCaptionWords, errors), keyPhrases: [] };
}

/**
 * Stores the best version as the Material's Digest; a new Processing of the Material replaces it.
 * A redo keeps it aside instead, so the old Digest stays until the whole redo worked.
 * The event says which round the saved version is from and which round was the last. The version
 * is marked as chosen in the same batch. A retelling is saved without what it could teach, and no
 * version is marked: the Methodologist reviewed none of it.
 */
export async function saveDigest(
  env: Env,
  materialId: string,
  best: { round: number; draft: Digest },
  lastRound: number,
  retelling: boolean,
  flowKey: string,
): Promise<MaterialDigestEvent> {
  const d = drizzle(env.DB);
  const [[m], reviewed, texts] = await d.batch([
    d
      .select({
        edition: material.playbookEdition,
        runId: material.processingRunId,
        redo: material.redoState,
      })
      .from(material)
      .where(eq(material.id, materialId)),
    digestErrorsStatement(d, materialId, best.round),
    sourceTextsQuery(d, materialId),
  ]);
  // Every Artifact remembers its Playbook edition (ADR 0005); Processing fixed it at the start.
  if (!m?.edition) throw new Error(`Material ${materialId} has no Playbook edition`);
  const version = versionId(flowRunId(materialId, m.runId, flowKey), "digest", best.round);
  // A version that was not reviewed has no findings.
  const found = reviewed.find((v) => v.id === version);
  const errors = JSON.parse(found?.errors ?? "[]") as ReviewError[];
  const digest = retelling
    ? retellingOnly(best.draft, asksForViews((await loadPlaybook(env, m.edition)).checks))
    : await asSaved(
        env,
        m.edition,
        errors,
        best.draft,
        writtenTexts(await readSources(env, texts)),
      );
  const row = {
    materialId,
    digest: JSON.stringify(digest),
    playbookEdition: m.edition,
    createdAt: new Date(),
  };
  const insert = m.redo
    ? d.update(material).set({ redoDigest: row.digest }).where(eq(material.id, materialId))
    : d
        .insert(materialDigest)
        .values(row)
        .onConflictDoUpdate({ target: materialDigest.materialId, set: row });
  // The Chat hears of it once the redo is in place.
  if (m.redo)
    await noteRedoWarning(d, materialId, {
      lesserVersion: !retelling && best.round !== lastRound,
    });
  if (retelling) await insert;
  else await d.batch([insert, markChosenStatement(d, version)]);
  return { type: "SAVED", pickedRound: best.round, lastRound };
}
