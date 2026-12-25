// Wrappers around the base call of the Methodologist: voting over several runs and a check of each
// finding. Each wrapper takes the base review and answers with the same kind of result, and its `calls` hold every call it made, so that price,
// time and tokens count all of them. Nothing here changes the pipeline: the wrappers call the model
// only through `timedCall`.
import type { Playbook } from "../../apps/api/src/scopes/playbook/index.ts";
import { type ChatMessage, parseJson } from "../../apps/api/src/shared/models/chat.ts";
import {
  type CallModel,
  caseMessages,
  reviewOptions,
  timedCall,
  variantModel,
} from "./methodologist.ts";
import type { MethodologistCase } from "./case.ts";
import { type Call, type CaseResult, type Finding, isMatch } from "./metrics.ts";

/** One review of one case. The base call and every wrapper over it have this shape. */
export type Review = (c: MethodologistCase) => Promise<CaseResult>;

/** The findings that more than half of the runs report; a finding is the same in two runs when it has the kind and an overlapping quote. */
export function voteFindings(runs: Finding[][]): Finding[] {
  const needed = Math.floor(runs.length / 2) + 1;
  const kept: Finding[] = [];
  for (const [i, run] of runs.entries())
    for (const finding of run) {
      if (kept.some((k) => isMatch(finding, k))) continue;
      const support = runs.filter(
        (other, j) => j === i || other.some((f) => isMatch(finding, f)),
      ).length;
      if (support >= needed) kept.push(finding);
    }
  return kept;
}

/** Voting: 2 or 3 runs of the base review, and the findings that most of them agree on. */
export function voting(review: Review, runs: 2 | 3): Review {
  return async (c) => {
    const results = await Promise.all(Array.from({ length: runs }, () => review(c)));
    return {
      caseId: c.id,
      findings: voteFindings(results.map((r) => r.findings)),
      dropped: results.flatMap((r) => r.dropped ?? []),
      calls: results.flatMap((r) => r.calls),
    };
  };
}

/** The check of one claim: is the finding right, and what the check cost. */
export type Verify = (
  c: MethodologistCase,
  finding: Finding,
) => Promise<{ confirmed: boolean; call: Call }>;

/** Chain-of-verification: each finding of the base review is checked alone, and a finding that fails its check is dropped. */
export function verification(review: Review, verify: Verify): Review {
  return async (c) => {
    const first = await review(c);
    const checks = await Promise.all(first.findings.map((f) => verify(c, f)));
    return {
      caseId: c.id,
      findings: first.findings.filter((_, i) => checks[i]!.confirmed),
      dropped: first.dropped ?? [],
      calls: [...first.calls, ...checks.map((check) => check.call)],
    };
  };
}

const VERIFY_SYSTEM = [
  "Вы — Методист. Коллега нашёл в работе одну ошибку. Проверьте только её.",
  "Найдите цитату в работе, сверьте её с текстами материала и решите, есть ли такая ошибка. Других ошибок не ищите.",
  'Ответьте только JSON такого вида: { "confirmed": true, "reason": "…" }. `confirmed` — `true`, если ошибка есть, и `false`, если замечание неверно.',
].join("\n");

/** The check of one finding by the model, with the inputs of the real review and the claim after them. */
export function verifyClaim(
  apiKey: string,
  playbook: Playbook,
  model: string | undefined,
  callModel?: CallModel,
): Verify {
  return async (c, finding) => {
    const [, user] = caseMessages(c, playbook);
    const messages: ChatMessage[] = [
      { role: "system", content: VERIFY_SYSTEM },
      {
        role: "user",
        content: `${user!.content}\n\n# Замечание для проверки\n\nВид: ${finding.kind}\nЦитата: ${finding.quote}`,
      },
    ];
    const { text, call } = await timedCall(
      variantModel(apiKey, model),
      messages,
      reviewOptions(),
      callModel,
    );
    const answer = parseJson(text) as { confirmed?: unknown } | null;
    if (typeof answer?.confirmed !== "boolean") throw new Error("confirmed is not a boolean");
    return { confirmed: answer.confirmed, call };
  };
}
