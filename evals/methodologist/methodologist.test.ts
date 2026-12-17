// Offline check of the Methodologist of the eval: it builds the messages of the real Methodologist
// and reads the answer with its reader. A stand-in answers for the model, so no key and no call.
import { describe, expect, it } from "vitest";
import {
  DIGEST_KINDS,
  METHODOLOGIST_MAX_TOKENS,
  digestReviewMessages,
} from "../../apps/api/src/scopes/digest/index.ts";
import { embeddedPlaybook } from "../../apps/api/src/scopes/playbook/index.ts";
import { checkEdit } from "../../apps/api/src/scopes/textbook/index.ts";
import { type MethodologistCase, loadCases } from "./case.ts";
import { isMatch } from "./metrics.ts";
import { caseMessages, caseModel, codeRepeats, reviewCase, textbookView } from "./methodologist.ts";

const cases = loadCases();
const first = <T extends MethodologistCase["type"]>(type: T) =>
  cases.find((c) => c.type === type) as Extract<MethodologistCase, { type: T }>;
const digestCase = first("digest");

describe("the code check of an edit", () => {
  const repeats = (c: Extract<MethodologistCase, { type: "textbookEdit" }>) =>
    checkEdit(textbookView(c.textbook), c.edit, embeddedPlaybook().checks, c.materialId).filter(
      (v) => /уже есть|повторяет/.test(v),
    );

  it("stops the duplicate cases, so that the Methodologist need not find them", () => {
    const duplicates = cases.filter(
      (c) => c.type === "textbookEdit" && c.expected.some((e) => e.injection === "duplicate"),
    );
    expect(duplicates.map((c) => c.id)).toEqual([
      "edit-07-duplicate-entry",
      "edit-08-duplicate-topic",
    ]);
    for (const c of duplicates) {
      if (c.type !== "textbookEdit") continue;
      expect(repeats(c), c.id).toHaveLength(1);
    }
  });

  it("lets every other edit case pass, the clean ones with similar titles too", () => {
    const others = cases.filter(
      (c) => c.type === "textbookEdit" && !c.expected.some((e) => e.injection === "duplicate"),
    );
    expect(others.map((c) => c.id)).toContain("edit-13-clean-similar-titles");
    for (const c of others) {
      if (c.type !== "textbookEdit") continue;
      expect(repeats(c), c.id).toEqual([]);
    }
  });
});

describe("codeRepeats", () => {
  const byId = (id: string) => cases.find((c) => c.id === id)!;

  it("gives the repeat of each duplicate case as a «дубль» with the new title as the quote", () => {
    expect(codeRepeats(byId("edit-07-duplicate-entry"))).toEqual([
      { kind: "дубль", quote: "Глаголы на -ar в pretérito indefinido" },
    ]);
    expect(codeRepeats(byId("edit-08-duplicate-topic"))).toEqual([
      { kind: "дубль", quote: "Прошедшее время" },
    ]);
  });

  it("matches the expected error of each duplicate case", () => {
    for (const id of ["edit-07-duplicate-entry", "edit-08-duplicate-topic"]) {
      const c = byId(id);
      expect(
        c.expected.every((e) => codeRepeats(c).some((f) => isMatch(f, e))),
        id,
      ).toBe(true);
    }
  });

  it("finds nothing in a clean edit, an edit with another error, or a Digest", () => {
    for (const c of cases.filter((c) => !c.expected.some((e) => e.kind === "дубль")))
      expect(codeRepeats(c), c.id).toEqual([]);
  });
});

describe("caseMessages", () => {
  it("gives a Digest case the messages of the real Digest review", () => {
    expect(caseMessages(digestCase)).toEqual(
      digestReviewMessages({
        playbook: embeddedPlaybook(),
        language: digestCase.language,
        draft: digestCase.digest,
        violations: digestCase.violations,
        sources: digestCase.sources,
      }),
    );
  });

  it("builds messages for every case, with the Methodologist's rules and the work", () => {
    for (const c of cases) {
      const [system, user, ...rest] = caseMessages(c);
      expect(rest, c.id).toEqual([]);
      expect(system?.role, c.id).toBe("system");
      expect(system?.content, c.id).not.toContain("{{language}}");
      expect(user?.role, c.id).toBe("user");
      expect(user?.content, c.id).toContain(c.type === "digest" ? "Конспект:" : "# Правка");
    }
  });

  it("shows an edit the Entries it changes, under the short ids of the case", () => {
    const edits = cases.filter((c) => c.type === "textbookEdit");
    expect(edits.length).toBeGreaterThan(0);
    for (const c of edits) {
      const user = caseMessages(c)[1]!.content;
      // The title of an Entry that the edit updates is in «Пункты до правки», not only in the edit.
      const before = user.slice(user.indexOf("# Пункты до правки"), user.indexOf("# Правка"));
      const titles = c.textbook.flatMap((t) => t.entries.map((e) => e.title));
      const touched =
        c.edit.updateEntries.length + c.edit.upsertAngles.length + c.edit.removeAngles.length;
      if (touched > 0)
        expect(
          titles.some((t) => before.includes(t)),
          c.id,
        ).toBe(true);
      else expect(before, c.id).toContain("Нет.");
    }
  });
});

describe("caseModel", () => {
  it("is the model of the real Methodologist, with the key", () => {
    for (const c of cases) {
      const model = caseModel(c, "key-1");
      expect(model.model).toBe("Qwen/Qwen3.5-397B-A17B");
      expect(model.apiKey).toBe("key-1");
    }
  });
});

describe("reviewCase", () => {
  const answer = (text: string) => async () => ({
    text,
    inputTokens: 4000,
    outputTokens: 1500,
    reasoningTokens: 0,
  });

  it("calls the model with the real messages and options, and returns findings, tokens, time and price", async () => {
    let seen: unknown[] = [];
    const result = await reviewCase(digestCase, "key-1", async (...args) => {
      seen = args;
      return answer(
        '```json\n{"passed": false, "errors": [{"kind": "факт", "quote": "viajamos a Perú", "fix": "убрать"}, {"kind": "не тот вид", "quote": "x", "fix": "y"}]}\n```',
      )();
    });
    expect(seen).toEqual([
      {
        baseUrl: "https://api.deepinfra.com/v1/openai",
        model: "Qwen/Qwen3.5-397B-A17B",
        apiKey: "key-1",
      },
      caseMessages(digestCase),
      { json: true, maxTokens: METHODOLOGIST_MAX_TOKENS },
    ]);
    expect(result.caseId).toBe(digestCase.id);
    // `readReview` drops a kind that the prompt does not name, and the fix is not a metric.
    expect(DIGEST_KINDS.has("не тот вид" as never)).toBe(false);
    expect(result.findings).toEqual([{ kind: "факт", quote: "viajamos a Perú" }]);
    expect(result.calls).toHaveLength(1);
    expect(result.calls[0]).toMatchObject({
      inputTokens: 4000,
      outputTokens: 1500,
      costMicroUsd: 6300,
    });
    expect(result.calls[0]!.ms).toBeGreaterThanOrEqual(0);
  });

  it("returns no finding for a clean answer", async () => {
    const result = await reviewCase(digestCase, "k", answer('{"passed": true, "errors": []}'));
    expect(result.findings).toEqual([]);
  });

  it("fails, as the real Methodologist does, on an answer it cannot read", async () => {
    await expect(reviewCase(digestCase, "k", answer("not json"))).rejects.toThrow();
    await expect(reviewCase(digestCase, "k", answer('{"errors": []}'))).rejects.toThrow(
      "passed is not a boolean",
    );
  });
});
