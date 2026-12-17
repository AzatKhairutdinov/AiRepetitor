// The «decision models» of the eval: TypeSafe Jev and Cloudflare Clef 2. They take a text (the state)
// and typed questions, and answer each question with a probability. Here each claim of a case is one
// «noul» question: is the claim confirmed by the text? Each client is a thin HTTP call with `fetch` as
// a parameter, so a test runs it on recorded answers. Every call has a time limit: a hung call must not
// stop a paid run. Nothing here puts a key, a token or an account id in an error.
import type { MethodologistCase } from "./case.ts";
import { type Claim, type ClaimGroup, extractClaims, referenceText } from "./claims.ts";
import type { Call, CaseResult } from "./metrics.ts";
import { priceMicroUsd } from "./prices.ts";

/** The pinned Jev: a moving alias changes the numbers with no change of config. */
export const JEV_MODEL = "jev-1.13.0";
/** The id of Clef 2 on Workers AI, also the key of its price. */
export const CLEF_MODEL = "@cf/cloudflare/clef-2";
/** Questions in one call, at most. */
export const MAX_QUESTIONS = 32;
/** The time of one call, at most, in milliseconds. */
const CALL_TIMEOUT_MS = 60_000;

const JEV_URL = "https://api.typesafe.ai/v1/systemone";
const clefUrl = (accountId: string) =>
  `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${CLEF_MODEL}`;

/** One question: «is the claim confirmed by the text?». */
export interface Question {
  id: string;
  text: string;
}

/** A model call, as `Call` of the metrics holds it, and whether its input tokens are an estimate. */
interface DecisionCall extends Call {
  estimated: boolean;
}

/** The probability of each question, and the calls that gave them. */
export interface Answers {
  probabilities: Map<string, number>;
  calls: DecisionCall[];
}

/** The part of `fetch` the clients use. A test gives a stand-in. */
export type FetchFn = (url: string, init: RequestInit) => Promise<Response>;

/** What `groundingReview` asks: the text and the questions of one case. */
type Ask = (state: string, questions: Question[]) => Promise<Answers>;

/** The call took longer than its time limit and was aborted. */
export class DecisionTimeoutError extends Error {
  constructor(service: string, timeoutMs: number) {
    super(`${service}: timeout, no answer in ${timeoutMs} ms and the call was aborted`);
    this.name = "DecisionTimeoutError";
  }
}

interface Service {
  /** The name in an error. */
  name: string;
  /** The model id for the price. */
  priced: string;
  url: string;
  /** Text that must not appear in an error: the key and the account id. */
  secrets: string[];
  headers: Record<string, string>;
  /** The JSON body for the questions of one call. */
  body: (state: string, questions: Record<string, unknown>) => unknown;
  /** The JSON answer of the service, without the envelope it may add. */
  unwrap: (json: unknown) => unknown;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function noulQuestion(q: Question) {
  return {
    type: "noul",
    instructions: `The text confirms this claim: «${q.text}»`,
    criteria: {
      true: "The text says the same, or it follows from the text.",
      false: "The text says something else, or does not mention it.",
    },
  };
}

/** A call that did not finish in time is aborted, and the caller gets a timeout error. */
async function withTimeout<T>(
  service: string,
  timeoutMs: number,
  work: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new DecisionTimeoutError(service, timeoutMs));
    }, timeoutMs);
  });
  try {
    return await Promise.race([work(controller.signal), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

const redact = (text: string, secrets: string[]) =>
  secrets.reduce((t, s) => (s ? t.replaceAll(s, "***") : t), text);

/** One call of the service for at most `MAX_QUESTIONS` questions. */
async function callService(
  service: Service,
  state: string,
  questions: Question[],
  fetchFn: FetchFn,
  timeoutMs: number,
): Promise<{ probabilities: Map<string, number>; call: DecisionCall }> {
  const body = JSON.stringify(
    service.body(state, Object.fromEntries(questions.map((q) => [q.id, noulQuestion(q)]))),
  );
  const started = performance.now();
  let json: unknown;
  try {
    json = await withTimeout(service.name, timeoutMs, async (signal) => {
      const response = await fetchFn(service.url, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...service.headers },
        body,
        signal,
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.json();
    });
  } catch (error) {
    if (error instanceof DecisionTimeoutError) throw error;
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`${service.name}: the call failed: ${redact(message, service.secrets)}`);
  }
  const ms = performance.now() - started;

  const payload = service.unwrap(json);
  if (!isObject(payload) || !isObject(payload.answers))
    throw new Error(`${service.name}: the answer has no field "answers"`);
  const answers = payload.answers;
  const probabilities = new Map<string, number>();
  for (const q of questions) {
    const answer = answers[q.id];
    const probability = isObject(answer) ? answer.noul : undefined;
    if (typeof probability !== "number" || !Number.isFinite(probability))
      throw new Error(`${service.name}: the answer has no number in "answers.${q.id}.noul"`);
    probabilities.set(q.id, probability);
  }

  const usage = isObject(payload.usage) ? payload.usage : {};
  const reported = usage.input_tokens ?? usage.prompt_tokens;
  const reportedOutput = usage.output_tokens ?? usage.completion_tokens;
  // No count in the answer: the length of the text that went in, divided by 3.
  const inputTokens =
    typeof reported === "number"
      ? reported
      : Math.ceil(
          (state.length + questions.reduce((n, q) => n + noulQuestion(q).instructions.length, 0)) /
            3,
        );
  const output = typeof reportedOutput === "number" ? reportedOutput : 0;
  return {
    probabilities,
    call: {
      inputTokens,
      outputTokens: output,
      ms,
      costMicroUsd: priceMicroUsd(service.priced, inputTokens, output),
      estimated: typeof reported !== "number",
    },
  };
}

/** The questions in chunks of at most `MAX_QUESTIONS`, one call for each chunk. */
async function askInChunks(
  service: Service,
  state: string,
  questions: Question[],
  fetchFn: FetchFn,
  timeoutMs: number,
): Promise<Answers> {
  const answers: Answers = { probabilities: new Map(), calls: [] };
  for (let i = 0; i < questions.length; i += MAX_QUESTIONS) {
    const chunk = await callService(
      service,
      state,
      questions.slice(i, i + MAX_QUESTIONS),
      fetchFn,
      timeoutMs,
    );
    for (const [id, probability] of chunk.probabilities) answers.probabilities.set(id, probability);
    answers.calls.push(chunk.call);
  }
  return answers;
}

/** TypeSafe Jev, pinned to `JEV_MODEL`. */
export function askJev(
  state: string,
  questions: Question[],
  apiKey: string,
  fetchFn: FetchFn = fetch,
  timeoutMs: number = CALL_TIMEOUT_MS,
): Promise<Answers> {
  const service: Service = {
    name: "Jev",
    priced: JEV_MODEL,
    url: JEV_URL,
    secrets: [apiKey],
    headers: { Authorization: `Bearer ${apiKey}` },
    body: (s, qs) => ({ model: JEV_MODEL, state: s, questions: qs }),
    unwrap: (json) => json,
  };
  return askInChunks(service, state, questions, fetchFn, timeoutMs);
}

/** What Clef 2 needs: the account of Workers AI and a token for it. */
interface ClefKey {
  accountId: string;
  apiToken: string;
}

/** Cloudflare Clef 2 on Workers AI. The REST API wraps the answer in `result`. */
export function askClef(
  state: string,
  questions: Question[],
  key: ClefKey,
  fetchFn: FetchFn = fetch,
  timeoutMs: number = CALL_TIMEOUT_MS,
): Promise<Answers> {
  const service: Service = {
    name: "Clef 2",
    priced: CLEF_MODEL,
    url: clefUrl(key.accountId),
    secrets: [key.apiToken, key.accountId],
    headers: { Authorization: `Bearer ${key.apiToken}` },
    body: (s, qs) => ({ model: "clef-2", state: s, questions: qs }),
    unwrap: (json) => (isObject(json) && isObject(json.result) ? json.result : json),
  };
  return askInChunks(service, state, questions, fetchFn, timeoutMs);
}

/** A claim that was asked, with the probability that the text confirms it. */
interface CheckedClaim {
  id: string;
  kind: Claim["kind"];
  group: ClaimGroup;
  quote: string;
  text: string;
  probability: number;
}

/** The result of a review of a decision model: the usual one, and every claim it checked. */
type GroundedResult = CaseResult & { grounding: CheckedClaim[] };

/**
 * A review that asks, for each claim of the case, if the reference text confirms it. A claim of the
 * main group below `threshold` becomes one finding: «факт» for a Digest, «добавлено» for an edit. A
 * claim of the group `example` is asked too, but gives no finding: its probability goes to `grounding`
 * with the others, so that a later step can count it apart from the main group.
 */
export function groundingReview(ask: Ask, threshold: number) {
  return async (c: MethodologistCase): Promise<GroundedResult> => {
    const claims = extractClaims(c);
    const { probabilities, calls } =
      claims.length === 0
        ? ({ probabilities: new Map(), calls: [] } satisfies Answers)
        : await ask(
            referenceText(c),
            claims.map((claim) => ({ id: claim.id, text: claim.text })),
          );
    const kind = c.type === "digest" ? "факт" : "добавлено";
    const grounding = claims.map((claim): CheckedClaim => {
      const probability = probabilities.get(claim.id);
      if (probability === undefined) throw new Error(`${c.id}: no answer for claim ${claim.id}`);
      return {
        id: claim.id,
        kind: claim.kind,
        group: claim.group,
        quote: claim.quote,
        text: claim.text,
        probability,
      };
    });
    return {
      caseId: c.id,
      findings: grounding
        .filter((g) => g.group === "main" && g.probability < threshold)
        .map((g) => ({ kind, quote: g.quote })),
      calls,
      grounding,
    };
  };
}
