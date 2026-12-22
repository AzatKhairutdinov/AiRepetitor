// Offline check of the Methodologist of the eval: it builds the messages of the real Methodologist
// and reads the answer with its reader. A stand-in answers for the model, so no key and no call. The
// rules are the Edition built into this code, as a test fixture: the eval itself reads them from D1.
import { describe, expect, it } from "vitest";
import {
  DIGEST_KINDS,
  METHODOLOGIST_MAX_TOKENS,
  digestReviewMessages,
  digestText,
} from "../../apps/api/src/scopes/digest/index.ts";
import { embeddedPlaybook } from "../../apps/api/src/scopes/playbook/index.ts";
import { checkEdit } from "../../apps/api/src/scopes/textbook/index.ts";
import { type MethodologistCase, loadCases } from "./case.ts";
import { isMatch } from "./metrics.ts";
import {
  caseMessages,
  caseModel,
  codeRepeats,
  proofSubject,
  reviewCase,
  textbookView,
} from "./methodologist.ts";

const cases = loadCases();
const first = <T extends MethodologistCase["type"]>(type: T) =>
  cases.find((c) => c.type === type) as Extract<MethodologistCase, { type: T }>;
const digestCase = first("digest");
const playbook = embeddedPlaybook();

describe("the code check of an edit", () => {
  const repeats = (c: Extract<MethodologistCase, { type: "textbookEdit" }>) =>
    checkEdit(textbookView(c.textbook), c.edit, playbook.checks, c.materialId, c.digest).filter(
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
    expect(codeRepeats(byId("edit-07-duplicate-entry"), playbook)).toEqual([
      { kind: "дубль", quote: "Глаголы на -ar в pretérito indefinido" },
    ]);
    expect(codeRepeats(byId("edit-08-duplicate-topic"), playbook)).toEqual([
      { kind: "дубль", quote: "Прошедшее время" },
    ]);
  });

  it("matches the expected error of each duplicate case", () => {
    for (const id of ["edit-07-duplicate-entry", "edit-08-duplicate-topic"]) {
      const c = byId(id);
      expect(
        c.expected.every((e) => codeRepeats(c, playbook).some((f) => isMatch(f, e))),
        id,
      ).toBe(true);
    }
  });

  it("finds nothing in a clean edit, an edit with another error, or a Digest", () => {
    for (const c of cases.filter((c) => !c.expected.some((e) => e.kind === "дубль")))
      expect(codeRepeats(c, playbook), c.id).toEqual([]);
  });
});

describe("caseMessages", () => {
  it("gives a Digest case the messages of the real Digest review", () => {
    expect(caseMessages(digestCase, playbook)).toEqual(
      digestReviewMessages({
        playbook,
        language: digestCase.language,
        draft: digestCase.digest,
        violations: digestCase.violations,
        sources: digestCase.sources,
      }),
    );
  });

  it("builds messages for every case, with the Methodologist's rules and the work", () => {
    for (const c of cases) {
      const [system, user, ...rest] = caseMessages(c, playbook);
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
      const user = caseMessages(c, playbook)[1]!.content;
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
      expect(model.model).toBe("Qwen/Qwen3.6-27B");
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
  const review = (errors: unknown[]) => JSON.stringify({ passed: errors.length === 0, errors });
  const editCase = first("textbookEdit");

  it("calls the model with the real messages and options, and returns findings, tokens, time and price", async () => {
    let seen: unknown[] = [];
    const result = await reviewCase(digestCase, "key-1", playbook, async (...args) => {
      seen = args;
      return answer(
        '```json\n{"passed": false, "errors": [{"kind": "шаблон", "quote": "Ayer comí paella.", "fix": "убрать"}, {"kind": "не тот вид", "quote": "x", "fix": "y"}]}\n```',
      )();
    });
    expect(seen).toEqual([
      {
        baseUrl: "https://api.deepinfra.com/v1/openai",
        model: "Qwen/Qwen3.6-27B",
        apiKey: "key-1",
      },
      caseMessages(digestCase, playbook),
      { json: true, maxTokens: METHODOLOGIST_MAX_TOKENS },
    ]);
    expect(result.caseId).toBe(digestCase.id);
    // `readReview` drops a kind that the prompt does not name, and the fix is not a metric.
    expect(DIGEST_KINDS.has("не тот вид" as never)).toBe(false);
    expect(result.findings).toEqual([{ kind: "шаблон", quote: "Ayer comí paella." }]);
    expect(result.dropped).toEqual([]);
    expect(result.calls).toHaveLength(1);
    expect(result.calls[0]).toMatchObject({
      inputTokens: 4000,
      outputTokens: 1500,
      costMicroUsd: 6080,
    });
    expect(result.calls[0]!.ms).toBeGreaterThanOrEqual(0);
  });

  it("returns no finding for a clean answer", async () => {
    const result = await reviewCase(digestCase, "k", playbook, answer(review([])));
    expect(result.findings).toEqual([]);
    expect(result.dropped).toEqual([]);
  });

  it("fails, as the real Methodologist does, on an answer it cannot read", async () => {
    await expect(reviewCase(digestCase, "k", playbook, answer("not json"))).rejects.toThrow();
    await expect(reviewCase(digestCase, "k", playbook, answer('{"errors": []}'))).rejects.toThrow(
      "passed is not a boolean",
    );
  });

  it("drops a finding whose quote is not in the Digest, and lists it with its reason", async () => {
    const result = await reviewCase(
      digestCase,
      "k",
      playbook,
      answer(
        review([
          { kind: "шаблон", quote: "Ayer comí paella.", fix: "a" },
          { kind: "шаблон", quote: "Mañana viajamos a Perú con amigos", fix: "b" },
          { kind: "факт", quote: "Ayer comí paella.", fix: "c" },
          {
            kind: "факт",
            quote: "Ayer comí paella.",
            sourceQuote: "Ayer cenamos pizza en Roma con todos",
            fix: "d",
          },
        ]),
      ),
    );
    expect(result.findings).toEqual([{ kind: "шаблон", quote: "Ayer comí paella." }]);
    // The text of the Methodologist that the rules count is the fix of each kept finding.
    expect(result.fixes).toEqual(["a"]);
    expect(result.dropped).toEqual([
      {
        kind: "шаблон",
        quote: "Mañana viajamos a Perú con amigos",
        reason: "text quote not found",
      },
      { kind: "факт", quote: "Ayer comí paella.", reason: "no quote given" },
      {
        kind: "факт",
        quote: "Ayer comí paella.",
        sourceQuote: "Ayer cenamos pizza en Roma con todos",
        reason: "source quote not found",
      },
    ]);
  });

  it("counts a «пропуск» by its source quote, which the reference cases place in the Source texts", async () => {
    const sourceQuote = "Ударение в формах yo и él/ella падает на последний слог";
    const result = await reviewCase(
      digestCase,
      "k",
      playbook,
      answer(
        review([
          {
            kind: "пропуск",
            quote: "Эта форма называет законченное действие в прошлом.",
            sourceQuote,
            fix: "добавить",
          },
        ]),
      ),
    );
    expect(result.findings).toEqual([{ kind: "пропуск", quote: sourceQuote }]);
    expect(result.dropped).toEqual([]);
  });

  it("checks the quotes of an edit case in the edit text", async () => {
    const title = editCase.edit.createEntries[0]!.title;
    const result = await reviewCase(
      editCase,
      "k",
      playbook,
      answer(
        review([
          // «простой русский» is a kind of the edit review and needs no Source quote.
          { kind: "простой русский", quote: title, fix: "a" },
          { kind: "простой русский", quote: "Mañana viajamos a Perú con amigos", fix: "b" },
        ]),
      ),
    );
    expect(result.findings).toEqual([{ kind: "простой русский", quote: title }]);
    expect(result.dropped?.map((d) => d.reason)).toEqual(["text quote not found"]);
  });
});

describe("proofSubject", () => {
  it("holds the Digest and each Source text of a Digest case", () => {
    const subject = proofSubject(digestCase, playbook);
    expect(subject.text).toBe(digestText(digestCase.digest));
    expect(subject.sources).toEqual(digestCase.sources.map((s) => s.text));
  });

  it("holds the edit text and the Digest of an edit case, and the earlier Digest when there is one", () => {
    const edits = cases.filter((c) => c.type === "textbookEdit");
    expect(edits.some((c) => c.previousDigest)).toBe(true);
    for (const c of edits) {
      const subject = proofSubject(c, playbook);
      for (const e of c.edit.createEntries) expect(subject.text, c.id).toContain(e.title);
      expect(subject.sources, c.id).toEqual(
        [c.digest, ...(c.previousDigest ? [c.previousDigest] : [])].map(digestText),
      );
    }
  });
});
