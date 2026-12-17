// Checks of the Tutor's work: Code Checks first, then the Methodologist. Every check stores a
// Check Report; the Learner never sees them.
import type { MaterialDigestEvent, ReviewError } from "@airepetitor/flows";
import { drizzle } from "drizzle-orm/d1";
import type { Digest } from "../../../../../libs/contract/src/server/api.schemas.ts";
import { checkReport } from "../../db/schema.ts";
import { digestText, runCodeChecks } from "./digest.ts";
import type { Env } from "../../shared/env.ts";
import { parseJson } from "../../shared/models/chat.ts";
import { methodologistModel } from "../../shared/models/roles.ts";
import type { ChatMessage } from "../../shared/models/chat.ts";
import type { Playbook } from "../playbook/index.ts";
import {
  type SourceInput,
  ask,
  digestRules,
  fill,
  loadInput,
  sourcesBlock,
} from "./context.ts";

/**
 * Room for Qwen's reasoning and answer. On «Урок 1» it reasoned 7.5k tokens over a Digest and ran
 * past 8k over a Textbook edit, which left the answer empty.
 */
export const METHODOLOGIST_MAX_TOKENS = 32_000;

/** Finding kinds of the Digest review (content/methodologist/digest.md). */
export const DIGEST_KINDS: ReadonlySet<ReviewError["kind"]> = new Set([
  "факт",
  "пропуск",
  "шаблон",
  "простой русский",
]);

/** The Methodologist's answer; findings of another kind than `kinds` are dropped. */
export function readReview(
  answer: unknown,
  kinds: ReadonlySet<ReviewError["kind"]>,
): { passed: boolean; errors: ReviewError[] } {
  const a = answer as { passed?: unknown; errors?: unknown };
  if (typeof a?.passed !== "boolean") throw new Error("passed is not a boolean");
  const errors = (Array.isArray(a.errors) ? a.errors : [])
    .filter((e) => kinds.has(e?.kind))
    .map((e) => ({ kind: e.kind, quote: String(e.quote ?? ""), fix: String(e.fix ?? "") }));
  // Findings decide: «passed: false» without a usable finding gives the Tutor nothing to fix.
  return { passed: errors.length === 0, errors };
}

export async function saveReport(
  env: Env,
  report: { materialId: string; kind: string; round: number; passed: boolean; findings: unknown },
) {
  await drizzle(env.DB)
    .insert(checkReport)
    .values({ id: crypto.randomUUID(), ...report, findings: JSON.stringify(report.findings) });
}

/** Code Checks of the current draft. */
export async function checkDraft(
  env: Env,
  materialId: string,
  draft: Digest,
  round: number,
): Promise<MaterialDigestEvent> {
  const input = await loadInput(env, materialId);
  const violations = runCodeChecks(draft, input.playbook.checks);
  await saveReport(env, {
    materialId,
    kind: "codeChecks",
    round,
    passed: violations.length === 0,
    findings: violations,
  });
  return { type: "CHECKED", violations };
}

/** What the Digest review reads: the real Methodologist and the measurements get the same messages. */
export interface DigestReviewInput {
  playbook: Playbook;
  /** The Profile's language, as the Playbook files name it. */
  language: string;
  draft: Digest;
  /** The Code Check violations that are still there. */
  violations: readonly string[];
  sources: readonly SourceInput[];
}

/** The messages of the Digest review. */
export function digestReviewMessages(input: DigestReviewInput): ChatMessage[] {
  return [
    {
      role: "system",
      content: `${fill(input.playbook.file("content/methodologist/digest.md"), input.language)}\n\n${digestRules(input.playbook)}`,
    },
    {
      role: "user",
      content: [
        input.violations.length
          ? `Нарушения Проверок кодом, которые остались:\n${input.violations.join("\n")}`
          : "",
        `Конспект:\n\n${digestText(input.draft)}`,
        sourcesBlock([...input.sources]),
      ]
        .filter(Boolean)
        .join("\n\n"),
    },
  ];
}

/** The Methodologist checks the draft, as plain text, against the Source texts of this Material. */
export async function reviewDigest(
  env: Env,
  materialId: string,
  draft: Digest,
  round: number,
  violations: string[],
): Promise<MaterialDigestEvent> {
  const input = await loadInput(env, materialId);
  try {
    const answer = await ask(
      env,
      methodologistModel(env),
      materialId,
      "reviewDigest",
      digestReviewMessages({
        playbook: input.playbook,
        language: input.language,
        draft,
        violations,
        sources: input.sources,
      }),
      { json: true, maxTokens: METHODOLOGIST_MAX_TOKENS },
    );
    const review = readReview(parseJson(answer), DIGEST_KINDS);
    await saveReport(env, {
      materialId,
      kind: "methodologist",
      round,
      passed: review.passed,
      findings: { errors: review.errors, codeViolations: violations },
    });
    return { type: "REVIEWED", ...review };
  } catch (error) {
    console.error("Methodologist could not review the digest", materialId, error);
    return { type: "MODEL_FAILED" };
  }
}
