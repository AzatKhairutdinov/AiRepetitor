import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type ModelConfig, chat } from "./chat.ts";

const config: ModelConfig = { baseUrl: "https://model.test/v1/", model: "m1", apiKey: "k" };
const messages = [{ role: "user" as const, content: "hi" }];
const LIMIT_MS = 30;

const realSetTimeout = globalThis.setTimeout;
const realWait = (ms: number) => new Promise((resolve) => realSetTimeout(resolve, ms));

const answer = (content: string | null = "hello") =>
  new Response(
    JSON.stringify({
      choices: [{ message: { content } }],
      usage: {
        prompt_tokens: 3,
        completion_tokens: 5,
        completion_tokens_details: { reasoning_tokens: 2 },
      },
    }),
    { status: 200 },
  );

/** A reply that never comes; it ends only when the caller's signal aborts. */
const silent = (init?: RequestInit) =>
  new Promise<Response>((_resolve, reject) => {
    const signal = init?.signal;
    if (signal?.aborted) reject(signal.reason);
    signal?.addEventListener("abort", () => reject(signal.reason));
  });

/** Headers arrive at once, then the body stalls until the caller's signal aborts. */
const stallingBody = (init?: RequestInit) => {
  const signal = init?.signal;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      signal?.addEventListener("abort", () => controller.error(signal.reason));
    },
  });
  return Promise.resolve(new Response(body, { status: 200 }));
};

type Stub = (init?: RequestInit) => Promise<Response>;
let calls: number;
const stubFetch = (...steps: Stub[]) => {
  calls = 0;
  vi.stubGlobal("fetch", (_url: string, init?: RequestInit) => {
    const step = steps[Math.min(calls, steps.length - 1)]!;
    calls++;
    return step(init);
  });
};

/** Runs `chat` with the retry pauses skipped by fake timers; the abort timer stays real. */
async function run(options: Parameters<typeof chat>[2] = { timeoutMs: LIMIT_MS }) {
  const outcome = chat(config, messages, options).then(
    (value) => ({ value }) as const,
    (error: unknown) => ({ error }) as const,
  );
  let settled = false;
  void outcome.then(() => (settled = true));
  while (!settled) {
    await vi.advanceTimersByTimeAsync(20_000);
    await realWait(5);
  }
  return outcome;
}

beforeEach(() => vi.useFakeTimers({ toFake: ["setTimeout"] }));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("chat time limit", () => {
  it("retries a silent model and then reports that it gave no answer within the limit", async () => {
    stubFetch(silent);
    const outcome = await run();
    expect(calls).toBe(4);
    expect(outcome).toMatchObject({ error: expect.objectContaining({ name: "Error" }) });
    expect(String((outcome as { error: unknown }).error)).toContain(
      "m1: the model gave no answer within 1 s",
    );
  });

  it("answers when the model stalls once and then replies", async () => {
    stubFetch(silent, () => Promise.resolve(answer()));
    const outcome = await run();
    expect(calls).toBe(2);
    expect(outcome).toEqual({
      value: { text: "hello", inputTokens: 3, outputTokens: 5, reasoningTokens: 2 },
    });
  });

  it("retries a stall while the answer is read", async () => {
    stubFetch(stallingBody, () => Promise.resolve(answer()));
    const outcome = await run();
    expect(calls).toBe(2);
    expect(outcome).toMatchObject({ value: { text: "hello" } });
  });

  it("retries an unreadable answer", async () => {
    stubFetch(
      () => Promise.resolve(new Response("<html>not json</html>", { status: 200 })),
      () => Promise.resolve(answer()),
    );
    const outcome = await run();
    expect(calls).toBe(2);
    expect(outcome).toMatchObject({ value: { text: "hello" } });
  });

  it("keeps an answer that is slow but inside the limit", async () => {
    stubFetch(async () => {
      await realWait(LIMIT_MS / 3);
      return answer();
    });
    const outcome = await run({ timeoutMs: LIMIT_MS * 10 });
    expect(calls).toBe(1);
    expect(outcome).toMatchObject({ value: { text: "hello" } });
  });

  it("gives every attempt its own limit", async () => {
    const signals: AbortSignal[] = [];
    stubFetch((init) => {
      signals.push(init!.signal!);
      return silent(init);
    });
    await run();
    expect(new Set(signals).size).toBe(4);
  });

  it("sets the 5-minute limit when the caller sets none", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    stubFetch(() => Promise.resolve(answer()));
    await run({});
    expect(timeout).toHaveBeenCalledWith(5 * 60 * 1000);
    timeout.mockRestore();
  });
});

describe("chat retry rules", () => {
  const status = (code: number) => () => Promise.resolve(new Response("oops", { status: code }));

  it("retries 429 and 5xx", async () => {
    stubFetch(status(429), status(503), () => Promise.resolve(answer()));
    const outcome = await run();
    expect(calls).toBe(3);
    expect(outcome).toMatchObject({ value: { text: "hello" } });
  });

  it("does not retry another HTTP error", async () => {
    stubFetch(status(400));
    const outcome = await run();
    expect(calls).toBe(1);
    expect(String((outcome as { error: unknown }).error)).toContain("m1: HTTP 400: oops");
  });

  it("retries an empty answer and gives up after four attempts", async () => {
    stubFetch(() => Promise.resolve(answer("  ")));
    const outcome = await run();
    expect(calls).toBe(4);
    expect(String((outcome as { error: unknown }).error)).toContain("m1: empty answer");
  });

  it("for a call paid once, retries refusals only and says that the last try was refused", async () => {
    stubFetch(status(429), status(503));
    const outcome = await run({ retryRefusalsOnly: true });
    expect(calls).toBe(4);
    expect(outcome).toMatchObject({ error: { refused: true } });
  });

  it.each<[string, Stub]>([
    ["a silent model", silent],
    ["an empty answer", () => Promise.resolve(answer("  "))],
    ["a network error", () => Promise.reject(new TypeError("fetch failed"))],
    ["another HTTP error", status(400)],
  ])("for a call paid once, does not try again after %s", async (_what, step) => {
    stubFetch(status(429), step, () => Promise.resolve(answer()));
    const outcome = await run({ retryRefusalsOnly: true, timeoutMs: LIMIT_MS });
    expect(calls).toBe(2);
    expect(outcome).toMatchObject({ error: { refused: false } });
  });

  it("retries a network error", async () => {
    stubFetch(
      () => Promise.reject(new TypeError("fetch failed")),
      () => Promise.resolve(answer()),
    );
    const outcome = await run();
    expect(calls).toBe(2);
    expect(outcome).toMatchObject({ value: { text: "hello" } });
  });
});

describe("a message with a picture", () => {
  it("sends the text and the picture as parts of its content", async () => {
    let sent: unknown;
    stubFetch((init) => {
      sent = JSON.parse(String(init?.body));
      return Promise.resolve(answer());
    });
    const image = "data:image/jpeg;base64,/9j/";
    await chat(config, [...messages, { role: "user", content: "What is it?", image }]);
    expect(sent).toMatchObject({
      messages: [
        { role: "user", content: "hi" },
        {
          role: "user",
          content: [
            { type: "text", text: "What is it?" },
            { type: "image_url", image_url: { url: image } },
          ],
        },
      ],
    });
  });
});
