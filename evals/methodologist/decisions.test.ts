// Offline check of the two clients and of the review that uses them. A stand-in `fetch` answers with
// recorded answers, which follow the public pages of the two services; the first paid call confirms them.
import { describe, expect, it } from "vitest";
import { type MethodologistCase, loadCases } from "./case.ts";
import { extractClaims } from "./claims.ts";
import {
  type FetchFn,
  type Question,
  type Answers,
  CLEF_MODEL,
  DecisionTimeoutError,
  JEV_MODEL,
  MAX_QUESTIONS,
  askClef,
  askJev,
  groundingReview,
} from "./decisions.ts";

const cases = loadCases();
const named = (id: string) => cases.find((c) => c.id === id)!;

const KEY = "test-key-123";
const CLEF_KEY = { accountId: "acct-456", apiToken: "token-789" };

interface Sent {
  url: string;
  headers: Record<string, string>;
  body: {
    model: string;
    state: string;
    questions: Record<string, { type: string; instructions: string }>;
  };
}

/** A stand-in `fetch`: it records the requests and answers with `answer`, built from the questions. */
function standIn(answer: (sent: Sent) => unknown, wrap: (answers: unknown) => unknown = (a) => a) {
  const sent: Sent[] = [];
  const fetchFn: FetchFn = async (url, init) => {
    const request: Sent = {
      url,
      headers: init.headers as Record<string, string>,
      body: JSON.parse(init.body as string),
    };
    sent.push(request);
    return new Response(JSON.stringify(wrap(answer(request))));
  };
  return { fetchFn, sent };
}

/** A recorded answer of Jev: `noul` for each question, and the usage block. */
const jevAnswer =
  (
    probability: (claim: string) => number,
    usage: object | null = { input_tokens: 428, output_tokens: 0 },
  ) =>
  (sent: Sent) => ({
    model: JEV_MODEL,
    answers: Object.fromEntries(
      Object.entries(sent.body.questions).map(([id, q]) => [
        id,
        { type: "noul", noul: probability(q.instructions) },
      ]),
    ),
    ...(usage ? { usage } : {}),
  });

const asksJev =
  (fetchFn: FetchFn): ((s: string, q: Question[]) => Promise<Answers>) =>
  (s, q) =>
    askJev(s, q, KEY, fetchFn);

describe("a Digest case with a wrong claim", () => {
  const c = named("digest-10-contradiction");
  const wrong = "У глаголов на -er и -ir окончания разные.";

  it("gives one finding of kind «факт» for the claim below the threshold", async () => {
    const { fetchFn, sent } = standIn(jevAnswer((q) => (q.includes(wrong) ? 0.08 : 0.97)));
    const result = await groundingReview(asksJev(fetchFn), 0.5)(c);
    expect(result.findings).toEqual([{ kind: "факт", quote: wrong }]);
    expect(result.caseId).toBe(c.id);
    expect(result.grounding.find((g) => g.text === wrong)).toMatchObject({
      group: "main",
      probability: 0.08,
    });
    expect(result.grounding).toHaveLength(extractClaims(c).length);
    expect(sent).toHaveLength(1);
  });

  it("sends the Sources as the state and the pinned model with the key", async () => {
    const { fetchFn, sent } = standIn(jevAnswer(() => 0.9));
    await groundingReview(asksJev(fetchFn), 0.5)(c);
    const [request] = sent;
    expect(request!.url).toBe("https://api.typesafe.ai/v1/systemone");
    expect(request!.headers.Authorization).toBe(`Bearer ${KEY}`);
    expect(request!.body.model).toBe("jev-1.13.0");
    if (c.type !== "digest") throw new Error("not a Digest");
    expect(request!.body.state).toContain(c.sources[0]!.text);
    const questions = Object.values(request!.body.questions);
    expect(questions.every((q) => q.type === "noul")).toBe(true);
    expect(questions.some((q) => q.instructions.includes(wrong))).toBe(true);
  });

  it("keeps a claim at the threshold: only a probability below it is a finding", async () => {
    const { fetchFn } = standIn(jevAnswer(() => 0.5));
    expect((await groundingReview(asksJev(fetchFn), 0.5)(c)).findings).toEqual([]);
    expect((await groundingReview(asksJev(fetchFn), 0.51)(c)).findings.length).toBeGreaterThan(0);
  });

  it("reports the input tokens of the answer and the time of the call", async () => {
    const { fetchFn } = standIn(jevAnswer(() => 0.9));
    const { calls } = await groundingReview(asksJev(fetchFn), 0.5)(c);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ inputTokens: 428, outputTokens: 0, estimated: false });
    expect(calls[0]!.ms).toBeGreaterThanOrEqual(0);
  });
});

describe("a clean Digest case", () => {
  it("gives no finding when the text confirms every claim, and keeps the examples apart", async () => {
    const c = named("digest-01-clean-indefinido");
    const { fetchFn } = standIn(jevAnswer(() => 0.97));
    const result = await groundingReview(asksJev(fetchFn), 0.5)(c);
    expect(result.findings).toEqual([]);
    expect(result.grounding.some((g) => g.group === "example")).toBe(true);
    expect(result.grounding.some((g) => g.group === "main")).toBe(true);
  });
});

describe("an edit case", () => {
  it("gives a finding of kind «добавлено» for a main claim below the threshold", async () => {
    const c = named("edit-05-invented-rule");
    const invented = "Неправильные глаголы tener и poder меняют основу: tuve, pude.";
    const { fetchFn, sent } = standIn(jevAnswer((q) => (q.includes(invented) ? 0.1 : 0.9)));
    const result = await groundingReview(asksJev(fetchFn), 0.5)(c);
    expect(result.findings).toEqual([{ kind: "добавлено", quote: invented }]);
    // The reference text is the Digest, the Textbook before the edit, and no Source file.
    expect(sent[0]!.body.state).toContain("=== Digest ===");
    expect(sent[0]!.body.state).toContain("=== Textbook ===");
  });

  it("asks a made-up example, and keeps it out of the findings", async () => {
    const c = named("edit-04-invented-example");
    const { fetchFn } = standIn(
      jevAnswer((q) => (q.includes("Anoche cenamos pizza.") ? 0.05 : 0.9)),
    );
    const result = await groundingReview(asksJev(fetchFn), 0.5)(c);
    expect(result.findings).toEqual([]);
    expect(result.grounding).toContainEqual(
      expect.objectContaining({
        group: "example",
        quote: "Anoche cenamos pizza.",
        probability: 0.05,
      }),
    );
  });

  it("makes no call when the edit holds no claim", async () => {
    const c = named("edit-03-clean-material-processed-again");
    const { fetchFn, sent } = standIn(jevAnswer(() => 0.9));
    const result = await groundingReview(asksJev(fetchFn), 0.5)(c);
    expect(sent).toEqual([]);
    expect(result).toMatchObject({ findings: [], calls: [], grounding: [] });
  });
});

describe("Clef 2", () => {
  it("reads the answer inside `result` and estimates the tokens when the answer has none", async () => {
    const c = named("edit-05-invented-rule");
    const invented = "Неправильные глаголы tener и poder меняют основу: tuve, pude.";
    const { fetchFn, sent } = standIn(
      jevAnswer((q) => (q.includes(invented) ? 0.2 : 0.9), null),
      (result) => ({ result, success: true, errors: [], messages: [] }),
    );
    const review = groundingReview((s, q) => askClef(s, q, CLEF_KEY, fetchFn), 0.5);
    const result = await review(c);
    expect(result.findings).toEqual([{ kind: "добавлено", quote: invented }]);
    expect(sent[0]!.url).toBe(
      `https://api.cloudflare.com/client/v4/accounts/acct-456/ai/run/${CLEF_MODEL}`,
    );
    expect(sent[0]!.headers.Authorization).toBe("Bearer token-789");
    expect(sent[0]!.body.model).toBe("clef-2");
    const sentText =
      sent[0]!.body.state.length +
      Object.values(sent[0]!.body.questions).reduce((n, q) => n + q.instructions.length, 0);
    expect(result.calls[0]).toMatchObject({
      inputTokens: Math.ceil(sentText / 3),
      outputTokens: 0,
      estimated: true,
    });
  });

  it("reads the tokens of the answer when it has them", async () => {
    const { fetchFn } = standIn(
      jevAnswer(() => 0.9, { input_tokens: 1234 }),
      (result) => ({ result, success: true }),
    );
    const { calls } = await askClef("text", [{ id: "c1", text: "A." }], CLEF_KEY, fetchFn);
    expect(calls).toMatchObject([{ inputTokens: 1234, estimated: false }]);
  });
});

describe("chunks", () => {
  const questions = (n: number): Question[] =>
    Array.from({ length: n }, (_, i) => ({ id: `c${i + 1}`, text: `Claim ${i + 1}.` }));

  it("sends at most 32 questions in a call, in order, one call for each chunk", async () => {
    const { fetchFn, sent } = standIn(jevAnswer(() => 0.7));
    const answers = await askJev("text", questions(70), KEY, fetchFn);
    expect(sent.map((s) => Object.keys(s.body.questions).length)).toEqual([32, 32, 6]);
    expect(answers.calls).toHaveLength(3);
    expect(answers.probabilities.size).toBe(70);
    expect(Object.keys(sent[1]!.body.questions)[0]).toBe("c33");
    expect(sent.every((s) => s.body.state === "text")).toBe(true);
  });

  it("asks nothing for no question", async () => {
    const { fetchFn, sent } = standIn(jevAnswer(() => 0.7));
    const answers = await askClef("text", [], CLEF_KEY, fetchFn);
    expect(sent).toEqual([]);
    expect(answers.calls).toEqual([]);
  });

  it("splits the claims of a case with more than 32 claims", async () => {
    // The reference set may hold no case that large, so the test makes one: the biggest Digest case
    // with its blocks written twice, each copy with its own words.
    const base = cases
      .filter((c) => c.type === "digest")
      .reduce((a, b) => (extractClaims(b).length > extractClaims(a).length ? b : a));
    if (base.type !== "digest") throw new Error("the reference set has no Digest case");
    const copy = (block: (typeof base.digest.blocks)[number], n: number) => ({
      ...block,
      rules: block.rules.map((r) => `${r} (${n})`),
      examples: block.examples.map((e) => ({ ...e, target: `${e.target} (${n})` })),
    });
    const biggest = {
      ...base,
      digest: {
        ...base.digest,
        blocks: [
          ...base.digest.blocks.map((b) => copy(b, 1)),
          ...base.digest.blocks.map((b) => copy(b, 2)),
        ],
      },
    };
    const n = extractClaims(biggest).length;
    expect(n).toBeGreaterThan(MAX_QUESTIONS);
    const { fetchFn, sent } = standIn(jevAnswer(() => 0.9));
    const result = await groundingReview(asksJev(fetchFn), 0.5)(biggest);
    expect(result.calls).toHaveLength(Math.ceil(n / MAX_QUESTIONS));
    expect(sent.every((s) => Object.keys(s.body.questions).length <= MAX_QUESTIONS)).toBe(true);
    expect(result.grounding).toHaveLength(n);
  });
});

describe("a failing call", () => {
  const one: Question[] = [
    { id: "c1", text: "A." },
    { id: "c2", text: "B." },
  ];
  const fixed = (body: unknown) => async () => new Response(JSON.stringify(body));

  it("names the service and the field when a question has no answer", async () => {
    const fetchFn = fixed({ answers: { c1: { type: "noul", noul: 0.9 } } });
    await expect(askJev("text", one, KEY, fetchFn)).rejects.toThrow(/Jev.*answers\.c2\.noul/);
  });

  it("names the service and the field when the answer is no number", async () => {
    const fetchFn = fixed({ answers: { c1: { noul: 0.9 }, c2: { noul: "0.9" } } });
    await expect(askJev("text", one, KEY, fetchFn)).rejects.toThrow(/Jev.*answers\.c2\.noul/);
  });

  it("names Clef 2 and the field when the answer has no `answers`", async () => {
    const fetchFn = fixed({ result: { model: "clef-2" }, success: true });
    await expect(askClef("text", one, CLEF_KEY, fetchFn)).rejects.toThrow(/Clef 2.*"answers"/);
  });

  it("aborts a call that exceeds its time limit and reports a timeout", async () => {
    let aborted = false;
    const hung: FetchFn = (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => {
          aborted = true;
          reject(new Error("aborted"));
        });
      });
    const call = askJev("text", one, KEY, hung, 20);
    await expect(call).rejects.toBeInstanceOf(DecisionTimeoutError);
    await expect(call).rejects.toThrow(/Jev: timeout/);
    expect(aborted).toBe(true);
  });

  it("reports a timeout also when the fetch ignores the abort signal", async () => {
    const stuck: FetchFn = () => new Promise(() => {});
    await expect(askClef("text", one, CLEF_KEY, stuck, 20)).rejects.toThrow(/Clef 2: timeout/);
  });

  it("names the service on an HTTP error, with no key in the message", async () => {
    const denied: FetchFn = async () => new Response("denied", { status: 401 });
    const error = await askJev("text", one, KEY, denied).catch((e: Error) => e);
    expect((error as Error).message).toMatch(/Jev.*401/);
  });

  it("keeps the key, the token and the account id out of an error", async () => {
    const broken: FetchFn = async (url, init) => {
      throw new Error(
        `fetch failed: ${url} ${(init.headers as Record<string, string>).Authorization}`,
      );
    };
    const error = (await askClef("text", one, CLEF_KEY, broken).catch((e: Error) => e)) as Error;
    expect(error.message).toMatch(/Clef 2/);
    for (const secret of [CLEF_KEY.accountId, CLEF_KEY.apiToken])
      expect(error.message).not.toContain(secret);
    const jev = (await askJev("text", one, KEY, broken).catch((e: Error) => e)) as Error;
    expect(jev.message).not.toContain(KEY);
  });

  it("fails the review when the service fails", async () => {
    const c: MethodologistCase = named("digest-10-contradiction");
    const fetchFn = fixed({ answers: {} });
    await expect(groundingReview(asksJev(fetchFn), 0.5)(c)).rejects.toThrow(/Jev/);
  });
});
