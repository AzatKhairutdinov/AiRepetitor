// Checks of a writer's work. A draft of «Конспект» gets the Code Checks only (ADR 0044); the
// Methodologist reads a Textbook edit. Every check stores a Check Report; the Learner never sees
// them.
import type { DigestDraft, MaterialDigestEvent, ReviewError } from "@airepetitor/flows";
import { drizzle } from "drizzle-orm/d1";
import type { Digest } from "../../../../../libs/contract/src/server/api.schemas.ts";
import { checkReport } from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import { heardOnly } from "../../shared/heardOnly.ts";
import { type MaterialInput, loadInput, writtenTexts } from "./context.ts";
import { heardOnlyExamples, runCodeChecks, violationTexts } from "./digest.ts";
import { type DroppedError, type ProofSubject, anyPhraseFound, proveFindings } from "./proof.ts";
import { type VersionRecord, saveVersionStatement } from "./versions.ts";

/**
 * Room for Qwen's reasoning and answer. On «Урок 1» it reasoned 7.5k tokens over a Digest and ran
 * past 8k over a Textbook edit, which left the answer empty. The limit stays for Qwen3.6-27B: its mean
 * answer takes 54 seconds (docs/methodologist-eval.md), about a fifth of the 5 minute limit of one call
 * (`chat.ts`).
 */
export const METHODOLOGIST_MAX_TOKENS = 32_000;

/** The Methodologist's answer; findings of another kind than `kinds` are dropped. */
export function readReview(
  answer: unknown,
  kinds: ReadonlySet<ReviewError["kind"]>,
): { passed: boolean; errors: ReviewError[] } {
  const a = answer as { passed?: unknown; errors?: unknown };
  if (typeof a?.passed !== "boolean") throw new Error("passed is not a boolean");
  const errors = (Array.isArray(a.errors) ? a.errors : [])
    .filter((e) => kinds.has(e?.kind))
    .map((e): ReviewError => {
      const error: ReviewError = {
        kind: e.kind,
        quote: String(e.quote ?? ""),
        fix: String(e.fix ?? ""),
      };
      if (typeof e.sourceQuote === "string") error.sourceQuote = e.sourceQuote;
      if (e.absent === true) error.absent = true;
      return error;
    });
  // Findings decide: «passed: false» without a usable finding gives the Tutor nothing to fix.
  return { passed: errors.length === 0, errors };
}

/**
 * Whether the mark `noLanguage` stands for this draft. A wrong mark must not remove a real lesson,
 * so it stands only when no word and no example sentence of the Digest is in a Source text: then
 * the Tutor made them up.
 */
export function acceptsNoLanguage(draft: Digest, sources: readonly string[]): boolean {
  return !anyPhraseFound(sources, [
    ...draft.words.map((w) => w.word),
    ...draft.blocks.flatMap((b) => b.examples.map((e) => e.target)),
  ]);
}

/**
 * The review without the findings whose quotes are not found (proof.ts). The review passes when no
 * finding is left; the dropped ones go to the Check Report, not to the version.
 */
export function proveReview(
  review: { errors: ReviewError[] },
  subject: ProofSubject,
): { passed: boolean; errors: ReviewError[]; dropped: DroppedError[] } {
  const { kept, dropped } = proveFindings(review.errors, subject);
  return { passed: kept.length === 0, errors: kept, dropped };
}

/** Stores a Check Report; with a reviewed version, the version goes in the same D1 batch. */
export async function saveReport(
  env: Env,
  report: { materialId: string; kind: string; round: number; passed: boolean; findings: unknown },
  version?: VersionRecord,
) {
  const d = drizzle(env.DB);
  const insert = d
    .insert(checkReport)
    .values({ id: crypto.randomUUID(), ...report, findings: JSON.stringify(report.findings) });
  if (version) await d.batch([insert, saveVersionStatement(d, version)]);
  else await insert;
}

/**
 * Every Code Check violation of a draft of the writer: of its Digest and of its lesson words. A fix
 * finds the same ones again, each with its part.
 */
export const draftViolations = (input: MaterialInput, draft: DigestDraft) => [
  ...runCodeChecks(draft, input.playbook.checks, writtenTexts(input.sources)),
  ...heardOnlyExamples(draft.lessonWords, heardOnly(input.languageCode, input.sources)),
];

/** Code Checks of the current draft. */
export async function checkDraft(
  env: Env,
  materialId: string,
  draft: DigestDraft,
): Promise<MaterialDigestEvent> {
  const input = await loadInput(env, materialId);
  const violations = violationTexts(draftViolations(input, draft));
  await saveReport(env, {
    materialId,
    kind: "codeChecks",
    round: 0,
    passed: violations.length === 0,
    findings: violations,
  });
  return { type: "CHECKED", violations };
}
