// Wrappers around the base call of the Methodologist: voting over several runs, a check of each
// finding, and the comparison of two versions of a Digest. Each wrapper takes the base review and
// answers with the same kind of result, and its `calls` hold every call it made, so that price,
// time and tokens count all of them. Nothing here changes the pipeline: the wrappers call the model
// only through `timedCall`.
import type { Playbook } from "../../apps/api/src/scopes/playbook/index.ts";
import { digestText } from "../../apps/api/src/scopes/digest/index.ts";
import { type ChatMessage, parseJson } from "../../apps/api/src/shared/models/chat.ts";
import {
  type CallModel,
  caseMessages,
  reviewOptions,
  timedCall,
  variantModel,
} from "./methodologist.ts";
import { type ChainCase, type MethodologistCase, chainVersionCase } from "./case.ts";
import { type Call, type CaseResult, type Finding, isMatch } from "./metrics.ts";
import type { PairwiseResult, Verdict } from "./scoring.ts";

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
      variantModel(c, apiKey, model),
      messages,
      reviewOptions(),
      callModel,
    );
    const answer = parseJson(text) as { confirmed?: unknown } | null;
    if (typeof answer?.confirmed !== "boolean") throw new Error("confirmed is not a boolean");
    return { confirmed: answer.confirmed, call };
  };
}

const PAIRWISE_SYSTEM = [
  "Вы — Методист. Вам дают две версии одного Конспекта и тексты материала. Решите, какая версия лучше.",
  "Лучше та версия, в которой меньше ошибок: неверных правил и примеров, пропущенных правил, нарушений Шаблона и Простого русского. Стиль не считайте.",
  'Ответьте только JSON такого вида: { "better": "first" }. `better` — `first`, `second` или `same`, если версии равны.',
].join("\n");

const WINNERS = new Set(["first", "second", "same"]);

/**
 * Pairwise comparison of two versions of a Digest, the one before a revision and the one after. The model
 * reads the pair in both orders, so its liking for the first place cancels out: when the two answers
 * disagree, the pair is «same».
 */
export async function comparePair(
  chain: ChainCase,
  from: number,
  to: number,
  apiKey: string,
  model: string | undefined,
  callModel?: CallModel,
): Promise<{ verdict: Verdict; calls: Call[] }> {
  const sources = chain.sources.map((s) => `${s.fileName}:\n${s.text}`).join("\n\n");
  const ask = async (first: number, second: number) => {
    const messages: ChatMessage[] = [
      { role: "system", content: PAIRWISE_SYSTEM },
      {
        role: "user",
        content: [
          `Версия 1:\n\n${digestText(chain.versions[first]!.digest)}`,
          `Версия 2:\n\n${digestText(chain.versions[second]!.digest)}`,
          `Тексты материала:\n\n${sources}`,
        ].join("\n\n"),
      },
    ];
    const { text, call } = await timedCall(
      variantModel(chainVersionCase(chain, from), apiKey, model),
      messages,
      reviewOptions(),
      callModel,
    );
    const answer = parseJson(text) as { better?: unknown } | null;
    if (typeof answer?.better !== "string" || !WINNERS.has(answer.better))
      throw new Error("better is not first, second or same");
    return { better: answer.better, call };
  };
  const [forward, backward] = await Promise.all([ask(from, to), ask(to, from)]);
  const calls = [forward.call, backward.call];
  // `forward` reads (before, after) and `backward` reads (after, before).
  if (forward.better === "same" && backward.better === "same") return { verdict: "same", calls };
  if (forward.better === "second" && backward.better === "first")
    return { verdict: "after", calls };
  if (forward.better === "first" && backward.better === "second")
    return { verdict: "before", calls };
  return { verdict: "same", calls };
}

/** Pairwise variant: every pair of neighbouring versions of a chain, the one before against the one after. */
export async function comparePairs(
  chain: ChainCase,
  apiKey: string,
  model: string | undefined,
  callModel?: CallModel,
): Promise<PairwiseResult> {
  const pairs: PairwiseResult["pairs"] = [];
  const calls: Call[] = [];
  for (let from = 0; from + 1 < chain.versions.length; from++) {
    const { verdict, calls: pairCalls } = await comparePair(
      chain,
      from,
      from + 1,
      apiKey,
      model,
      callModel,
    );
    pairs.push({ from, to: from + 1, verdict });
    calls.push(...pairCalls);
  }
  return { caseId: chain.id, pairs, calls };
}
