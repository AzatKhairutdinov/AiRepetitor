// Offline check of the wrappers: voting and the check of each finding. A stand-in answers for the
// model, so no key and no call.
import { describe, expect, it } from "vitest";
import { embeddedPlaybook } from "../../apps/api/src/scopes/playbook/index.ts";
import type { ChatMessage } from "../../apps/api/src/shared/models/chat.ts";
import { loadCases } from "./case.ts";
import type { Call, CaseResult, Finding } from "./metrics.ts";
import { type Review, verification, verifyClaim, voteFindings, voting } from "./wrappers.ts";

// The Edition built into this code stands for the rules the eval reads from D1.
const playbook = embeddedPlaybook();
const editCase = loadCases()[0]!;
const call = (costMicroUsd: number | null = 1000): Call => ({
  inputTokens: 100,
  outputTokens: 50,
  ms: 10,
  costMicroUsd,
});
const finding = (kind: string, quote: string): Finding => ({ kind, quote });
const perú = finding("факт", "El año pasado viajamos a Perú.");
const form = finding("факт", "получается hablí");

/** A model that answers the texts in turn, again from the first, and keeps what it was asked. */
function standIn(...texts: string[]) {
  const asked: { messages: ChatMessage[]; options: unknown }[] = [];
  const callModel = async (_model: unknown, messages: ChatMessage[], options: unknown) => {
    asked.push({ messages, options });
    return {
      text: texts[(asked.length - 1) % texts.length]!,
      inputTokens: 300,
      outputTokens: 40,
      reasoningTokens: 0,
    };
  };
  return { callModel, asked };
}

describe("voteFindings", () => {
  it("keeps a finding that both of two runs report, and drops one that only one reports", () => {
    expect(voteFindings([[perú, form], [perú]])).toEqual([perú]);
  });

  it("keeps a finding that two of three runs report", () => {
    expect(voteFindings([[form], [perú, form], [perú]])).toEqual([form, perú]);
  });

  it("counts a quote cut short as the same finding, and keeps it once", () => {
    const cut = finding("факт", "viajamos a Perú");
    expect(voteFindings([[perú], [cut], [perú, cut]])).toEqual([perú]);
  });

  it("does not match a finding of another kind", () => {
    expect(voteFindings([[perú], [finding("шаблон", perú.quote)]])).toEqual([]);
  });

  it("keeps nothing of runs that report nothing", () => {
    expect(voteFindings([[], []])).toEqual([]);
  });
});

describe("voting", () => {
  it("runs the review again and again, votes, and counts every call", async () => {
    const answers = [[perú, form], [perú], [form]];
    let n = 0;
    const review: Review = async (c): Promise<CaseResult> => ({
      caseId: c.id,
      findings: answers[n++]!,
      calls: [call(), call()],
    });
    const result = await voting(review, 3)(editCase);
    expect(result.caseId).toBe(editCase.id);
    expect(result.findings).toEqual([perú, form]);
    expect(result.calls).toHaveLength(6);
  });

  it("lists the findings that the quote check dropped in every run", async () => {
    const dropped = { kind: "шаблон", quote: "x", reason: "text quote not found" };
    const review: Review = async (c) => ({
      caseId: c.id,
      findings: [],
      dropped: [dropped],
      calls: [call()],
    });
    expect((await voting(review, 2)(editCase)).dropped).toEqual([dropped, dropped]);
  });

  it("keeps a call without a price as it is", async () => {
    const review: Review = async (c) => ({ caseId: c.id, findings: [], calls: [call(null)] });
    expect((await voting(review, 2)(editCase)).calls.map((x) => x.costMicroUsd)).toEqual([
      null,
      null,
    ]);
  });
});

describe("verification", () => {
  const base: Review = async (c) => ({ caseId: c.id, findings: [perú, form], calls: [call(500)] });

  it("drops a finding that fails its check, and counts the base call and every check", async () => {
    const checked: Finding[] = [];
    const result = await verification(base, async (_c, f) => {
      checked.push(f);
      return { confirmed: f === form, call: call(100) };
    })(editCase);
    expect(checked).toEqual([perú, form]);
    expect(result.findings).toEqual([form]);
    expect(result.calls.map((x) => x.costMicroUsd)).toEqual([500, 100, 100]);
  });

  it("keeps the findings that the quote check dropped", async () => {
    const dropped = { kind: "факт", quote: "x", reason: "no quote given" };
    const withDropped: Review = async (c) => ({ ...(await base(c)), dropped: [dropped] });
    const result = await verification(withDropped, async () => ({
      confirmed: true,
      call: call(100),
    }))(editCase);
    expect(result.dropped).toEqual([dropped]);
  });

  it("makes no check for a review with no finding", async () => {
    const clean: Review = async (c) => ({ caseId: c.id, findings: [], calls: [call()] });
    const result = await verification(clean, async () => {
      throw new Error("no check expected");
    })(editCase);
    expect(result).toMatchObject({ findings: [], calls: [expect.anything()] });
  });
});

describe("verifyClaim", () => {
  it("asks about one claim, with the inputs of the real review, and reads the answer", async () => {
    const { callModel, asked } = standIn(
      '```json\n{"confirmed": true, "reason": "нет в тексте"}\n```',
    );
    const result = await verifyClaim("key-1", playbook, "vendor/model", callModel)(editCase, perú);
    expect(result.confirmed).toBe(true);
    expect(result.call).toMatchObject({ inputTokens: 300, outputTokens: 40 });
    const messages = asked[0]!.messages;
    expect(messages.map((m) => m.role)).toEqual(["system", "user"]);
    expect(messages[1]!.content).toContain("# Правка");
    expect(messages[1]!.content).toContain(`Вид: факт\nЦитата: ${perú.quote}`);
  });

  it("reads «false» as a claim that is wrong", async () => {
    const { callModel } = standIn('{"confirmed": false}');
    expect((await verifyClaim("k", playbook, undefined, callModel)(editCase, perú)).confirmed).toBe(
      false,
    );
  });

  it("fails on an answer that does not say yes or no", async () => {
    const { callModel } = standIn('{"confirmed": "yes"}');
    await expect(verifyClaim("k", playbook, undefined, callModel)(editCase, perú)).rejects.toThrow(
      "confirmed is not a boolean",
    );
  });
});
