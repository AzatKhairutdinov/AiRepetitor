// Checks of the Tutor's work: Code Checks first, then the Methodologist. Every check stores a
// Check Report; the Learner never sees them.
import {
  DIGEST_KINDS as DIGEST_KIND_LIST,
  type MaterialDigestEvent,
  type ReviewError,
  errorScore,
} from "@airepetitor/flows";
import { drizzle } from "drizzle-orm/d1";
import type { Digest } from "../../../../../libs/contract/src/server/api.schemas.ts";
import { checkReport } from "../../db/schema.ts";
import { flowRunId } from "../../shared/instanceId.ts";
import { type VersionRecord, saveVersionStatement } from "./versions.ts";
import { digestText, runCodeChecks, violationTexts } from "./digest.ts";
import type { Env } from "../../shared/env.ts";
import { parseJson } from "../../shared/models/chat.ts";
import { methodologistModel } from "../../shared/models/roles.ts";
import type { ChatMessage } from "../../shared/models/chat.ts";
import type { Playbook } from "../playbook/index.ts";
import { type DroppedError, type ProofSubject, anyPhraseFound, proveFindings } from "./proof.ts";
import {
  type SourceInput,
  ask,
  digestRules,
  fill,
  loadInput,
  onlyMaterialRule,
  sourcesBlock,
  writtenTexts,
} from "./context.ts";

/**
 * Room for Qwen's reasoning and answer. On «Урок 1» it reasoned 7.5k tokens over a Digest and ran
 * past 8k over a Textbook edit, which left the answer empty. The limit stays for Qwen3.6-27B: its mean
 * answer takes 54 seconds (docs/methodologist-eval.md), about a fifth of the 5 minute limit of one call
 * (`chat.ts`).
 */
export const METHODOLOGIST_MAX_TOKENS = 32_000;

/** Finding kinds of the Digest review, as the review and the measurements read them. */
export const DIGEST_KINDS: ReadonlySet<ReviewError["kind"]> = new Set(DIGEST_KIND_LIST);

/**
 * The Methodologist's answer; findings of another kind than `kinds` are dropped. `noLanguage` is
 * the mark of a Digest review that the Source texts hold nothing about the language.
 */
export function readReview(
  answer: unknown,
  kinds: ReadonlySet<ReviewError["kind"]>,
): { passed: boolean; errors: ReviewError[]; noLanguage?: true } {
  const a = answer as { passed?: unknown; errors?: unknown; noLanguage?: unknown };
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
  return {
    passed: errors.length === 0,
    errors,
    ...(a.noLanguage === true ? { noLanguage: true as const } : {}),
  };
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

/** Code Checks of the current draft. */
export async function checkDraft(
  env: Env,
  materialId: string,
  draft: Digest,
  round: number,
): Promise<MaterialDigestEvent> {
  const input = await loadInput(env, materialId);
  const violations = violationTexts(
    runCodeChecks(draft, input.playbook.checks, writtenTexts(input.sources)),
  );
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
  /** The Learner pressed «Всё равно разобрать»: nothing that the Source texts do not hold. */
  forced?: boolean;
}

/** The messages of the Digest review. */
export function digestReviewMessages(input: DigestReviewInput): ChatMessage[] {
  return [
    {
      role: "system",
      content: [
        fill(input.playbook.file("content/methodologist/digest.md"), input.language),
        digestRules(input.playbook, input.language, {
          agent: "methodologist",
          prompt: "digest.md",
        }),
        ...(input.forced ? [onlyMaterialRule(input.language)] : []),
      ].join("\n\n"),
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

/**
 * The Methodologist checks the draft, as plain text, against the Source texts of this Material.
 * `flowKey` names this run of the Digest flow; the reviewed draft is stored as a version of it.
 */
export async function reviewDigest(
  env: Env,
  materialId: string,
  draft: Digest,
  round: number,
  violations: string[],
  flowKey: string,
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
        forced: input.forced,
      }),
      { json: true, maxTokens: METHODOLOGIST_MAX_TOKENS },
    );
    const read = readReview(parseJson(answer), DIGEST_KINDS);
    const sources = input.sources.map((s) => s.text);
    const review = proveReview(read, { text: digestText(draft), sources });
    const noLanguage = read.noLanguage === true && acceptsNoLanguage(draft, sources);
    // A Digest of made-up words is not accepted, though it may have no finding.
    const accepted = review.passed && !noLanguage;
    const score = errorScore(review.errors, violations.length, input.playbook.weights.digest);
    await saveReport(
      env,
      {
        materialId,
        kind: "methodologist",
        round,
        passed: accepted,
        findings: {
          errors: review.errors,
          dropped: review.dropped,
          codeViolations: violations,
          // Also a mark that the code did not let stand, for the Team.
          ...(read.noLanguage ? { noLanguage: { accepted: noLanguage } } : {}),
        },
      },
      {
        materialId,
        run: flowRunId(materialId, input.runId, flowKey),
        flow: "digest",
        round,
        content: draft,
        errors: review.errors,
        violations,
        score,
        accepted,
      },
    );
    return { type: "REVIEWED", passed: review.passed, errors: review.errors, score, noLanguage };
  } catch (error) {
    console.error("Methodologist could not review the digest", materialId, error);
    return { type: "MODEL_FAILED" };
  }
}
