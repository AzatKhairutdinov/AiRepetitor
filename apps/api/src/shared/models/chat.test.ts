import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type ChatMessage, type ModelConfig, chat } from "./chat.ts";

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
async function run(
  options: Parameters<typeof chat>[2] = { timeoutMs: LIMIT_MS },
  model: ModelConfig = config,
) {
  const outcome = chat(model, messages, options).then(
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
      value: {
        text: "hello",
        inputTokens: 3,
        outputTokens: 5,
        reasoningTokens: 2,
        cachedTokens: 0,
        cacheWriteTokens: 0,
      },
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

describe("a model of OpenAI", () => {
  const openai: ModelConfig = { ...config, openai: true };
  const refusal = (status: number, error: Record<string, string>) => () =>
    Promise.resolve(new Response(JSON.stringify({ error }), { status }));

  it("gets max_completion_tokens, no temperature, the reasoning effort and the cache mode", async () => {
    const sent: Record<string, unknown>[] = [];
    stubFetch((init) => {
      sent.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return Promise.resolve(answer());
    });
    await chat(openai, messages, {
      maxTokens: 100,
      temperature: 0,
      reasoningEffort: "low",
      promptCache: "explicit",
    });
    expect(sent[0]).toEqual({
      model: "m1",
      messages,
      max_completion_tokens: 100,
      reasoning_effort: "low",
      prompt_cache_options: { mode: "explicit" },
    });

    await chat(config, messages, { maxTokens: 100, reasoningEffort: "low" });
    expect(sent[1]).toEqual({ model: "m1", messages, temperature: 0.2, max_tokens: 100 });
  });

  it("caches the prompt for 30 minutes under a key, and only for OpenAI", async () => {
    const sent: Record<string, unknown>[] = [];
    stubFetch((init) => {
      sent.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return Promise.resolve(answer());
    });
    await chat(openai, messages, { promptCache: { key: "material-1" } });
    expect(sent[0]).toEqual({
      model: "m1",
      messages,
      prompt_cache_options: { mode: "implicit", ttl: "30m" },
      prompt_cache_key: "material-1",
    });

    await chat(config, messages, { promptCache: { key: "material-1" } });
    expect(sent[1]).toEqual({ model: "m1", messages, temperature: 0.2 });
  });

  it("is not called without a key", async () => {
    stubFetch(() => Promise.resolve(answer()));
    await expect(chat({ ...openai, apiKey: "" }, messages)).rejects.toMatchObject({
      message: "m1: no OpenAI key",
      refused: true,
    });
    expect(calls).toBe(0);
  });

  it.each<[string, number, Record<string, string>]>([
    ["a refused key", 401, { code: "invalid_api_key" }],
    ["a forbidden request", 403, {}],
    ["an empty balance", 429, { code: "credit_balance_exhausted" }],
    ["a spending limit", 429, { code: "project_spend_limit_exceeded" }],
    ["a used up quota", 429, { type: "insufficient_quota" }],
  ])("is not tried again after %s", async (_what, status, error) => {
    stubFetch(refusal(status, error));
    const outcome = await run({ timeoutMs: LIMIT_MS }, openai);
    expect(calls).toBe(1);
    expect(outcome).toHaveProperty("error");
  });

  it.each<[string, Stub]>([
    ["a rate limit", refusal(429, { code: "rate_limit_exceeded", type: "requests" })],
    ["a 429 with no code", () => Promise.resolve(new Response("oops", { status: 429 }))],
    ["a server error", refusal(500, {})],
    ["a network error", () => Promise.reject(new TypeError("fetch failed"))],
  ])("is tried again 3 times after %s", async (_what, step) => {
    stubFetch(step);
    const outcome = await run({ timeoutMs: LIMIT_MS }, openai);
    expect(calls).toBe(4);
    expect(outcome).toHaveProperty("error");
  });

  it("reports the cached and the written tokens, and a refusal to answer as text", async () => {
    stubFetch(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: null, refusal: "No." } }],
            usage: {
              prompt_tokens: 100,
              completion_tokens: 5,
              prompt_tokens_details: { cached_tokens: 60, cache_write_tokens: 30 },
            },
          }),
        ),
      ),
    );
    await expect(chat(openai, messages)).resolves.toMatchObject({
      text: "No.",
      inputTokens: 100,
      cachedTokens: 60,
      cacheWriteTokens: 30,
    });
    expect(calls).toBe(1);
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

describe("a model called through the Responses API", () => {
  const lesson: ModelConfig = { ...config, openai: true, responses: true };
  const format = (name: string) => ({ name, strict: true, schema: { type: "object" } });
  const textOf = (name: string) => ({ format: { type: "json_schema", ...format(name) } });
  const first: ChatMessage[] = [
    { role: "system", content: "rules" },
    { role: "user", content: "text" },
  ];
  const fix: ChatMessage[] = [...first, { role: "user", content: "fix", format: format("narrow") }];
  const options = {
    json: format("whole"),
    maxTokens: 100,
    reasoningEffort: "medium" as const,
    promptCache: { key: "material-1" },
  };
  const request = (input: unknown[], name: string) => ({
    model: "m1",
    input,
    text: textOf(name),
    max_output_tokens: 100,
    reasoning: { effort: "medium" },
    prompt_cache_options: { mode: "implicit", ttl: "30m" },
    prompt_cache_key: "material-1",
    store: false,
  });
  const message = (...content: Record<string, string>[]) => ({ type: "message", content });
  const response = (output: unknown[], more: Record<string, unknown> = {}) =>
    new Response(JSON.stringify({ status: "completed", output, ...more }));
  const said = () => Promise.resolve(response([message({ type: "output_text", text: "hello" })]));

  /** Every request sent, with its URL; the answers are `steps`, the last one for the rest. */
  const stubRequests = (...steps: (() => Promise<Response>)[]) => {
    const sent: { url: string; body: unknown }[] = [];
    vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
      sent.push({ url, body: JSON.parse(String(init.body)) });
      return steps[Math.min(sent.length, steps.length) - 1]!();
    });
    return sent;
  };

  it("sends the messages as input and the shape as the format of the text", async () => {
    const sent = stubRequests(said);
    await chat(lesson, first, options);
    expect(sent).toEqual([
      { url: "https://model.test/v1/responses", body: request(first, "whole") },
    ]);
  });

  it("changes the shape for a follow-up with an item before it, and keeps the format", async () => {
    const sent = stubRequests(said);
    await chat(lesson, fix, options);
    expect(sent[0]!.body).toEqual(
      request(
        [
          ...first,
          { type: "configuration_update", text: textOf("narrow") },
          { role: "user", content: "fix" },
        ],
        "whole",
      ),
    );
  });

  it("after a refused change, sends once more with the new shape as the format", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const sent = stubRequests(
      () => Promise.resolve(new Response("unknown item", { status: 400 })),
      said,
    );
    await expect(chat(lesson, fix, options)).resolves.toMatchObject({ text: "hello" });
    expect(sent).toHaveLength(2);
    expect(sent[1]!.body).toEqual(request([...first, { role: "user", content: "fix" }], "narrow"));
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining("refused a change of the answer shape"),
      "m1",
      "unknown item",
    );
    warn.mockRestore();
  });

  it("sends a refused request with no change once, as before", async () => {
    const sent = stubRequests(() => Promise.resolve(new Response("bad", { status: 400 })));
    await expect(chat(lesson, first, options)).rejects.toMatchObject({
      message: "m1: HTTP 400: bad",
      refused: false,
    });
    expect(sent).toHaveLength(1);
  });

  it("reads the answer after the reasoning, with every kind of tokens", async () => {
    stubRequests(() =>
      Promise.resolve(
        response([{ type: "reasoning" }, message({ type: "output_text", text: "hello" })], {
          usage: {
            input_tokens: 100,
            input_tokens_details: { cached_tokens: 60, cache_write_tokens: 30 },
            output_tokens: 9,
            output_tokens_details: { reasoning_tokens: 4 },
          },
        }),
      ),
    );
    await expect(chat(lesson, first)).resolves.toEqual({
      text: "hello",
      inputTokens: 100,
      outputTokens: 9,
      reasoningTokens: 4,
      cachedTokens: 60,
      cacheWriteTokens: 30,
    });
  });

  it("takes a refusal to answer as text", async () => {
    const sent = stubRequests(() =>
      Promise.resolve(response([message({ type: "refusal", refusal: "No." })])),
    );
    await expect(chat(lesson, first)).resolves.toMatchObject({ text: "No." });
    expect(sent).toHaveLength(1);
  });

  it.each<[string, () => Response]>([
    ["a failed response", () => new Response(JSON.stringify({ status: "failed", output: [] }))],
    ["an answer of reasoning only", () => response([{ type: "reasoning" }])],
  ])("tries again after %s", async (_what, step) => {
    stubFetch(() => Promise.resolve(step()));
    const outcome = await run({}, lesson);
    expect(calls).toBe(4);
    expect(outcome).toMatchObject({ error: { refused: false } });
  });

  it("sends a picture as a part of the content", async () => {
    const sent = stubRequests(said);
    const image = "data:image/jpeg;base64,/9j/";
    await chat(lesson, [{ role: "user", content: "What is it?", image }]);
    expect(sent[0]!.body).toMatchObject({
      input: [
        {
          role: "user",
          content: [
            { type: "input_text", text: "What is it?" },
            { type: "input_image", image_url: image },
          ],
        },
      ],
    });
  });

  it("is not the way to a model without it, which takes the new shape as its format", async () => {
    const sent = stubRequests(() => Promise.resolve(answer()));
    await chat(config, fix, { json: format("whole") });
    expect(sent[0]).toMatchObject({
      url: "https://model.test/v1/chat/completions",
      body: {
        messages: [...first, { role: "user", content: "fix" }],
        response_format: { type: "json_schema", json_schema: format("narrow") },
      },
    });
  });
});
