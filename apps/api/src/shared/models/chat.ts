// One client for every model: OpenAI-compatible Chat Completions, with only the common minimum of
// messages (with a picture, for a model that reads one), temperature, max_tokens, response_format
// json_object or a strict json_schema. OpenAI's own API differs in a few fields: see
// `ModelConfig.openai`. The lesson model is called through the Responses API instead: see
// `ModelConfig.responses`.

export interface ModelConfig {
  baseUrl: string;
  model: string;
  apiKey: string | undefined;
  /**
   * A model of OpenAI's own API. It takes `max_completion_tokens` and no `temperature`, and it says
   * when an account has no money left. Nothing is sent to it without a key.
   */
  openai?: boolean;
  /**
   * Call the model through the Responses API. That API can change the shape of the answer from one
   * message on and keep the cached prompt before it (ADR 0048). Only for a model with `openai`.
   */
  responses?: boolean;
}

/** A JSON schema that an answer follows, by its name. */
interface AnswerFormat {
  name: string;
  strict: boolean;
  schema: unknown;
}

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
  /** A picture sent beside the text, as a data URL. */
  image?: string;
  /** The shape of the answer from this message on, in place of `ChatOptions.json`. */
  format?: AnswerFormat;
}

/** The message as the Chat Completions API takes it: with a picture, its content is in parts. */
const wireMessage = ({ role, content, image }: ChatMessage) => ({
  role,
  content: image
    ? [
        { type: "text", text: content },
        { type: "image_url", image_url: { url: image } },
      ]
    : content,
});

/** The message as the Responses API takes it. */
const inputItem = ({ role, content, image }: ChatMessage) => ({
  role,
  content: image
    ? [
        { type: "input_text", text: content },
        { type: "input_image", image_url: image },
      ]
    : content,
});

export interface ChatResult {
  text: string;
  inputTokens: number;
  outputTokens: number;
  /** Part of outputTokens spent reasoning, when the provider reports it. */
  reasoningTokens: number;
  /** Parts of inputTokens read from and written to the prompt cache, when the provider reports it. */
  cachedTokens?: number;
  cacheWriteTokens?: number;
}

/** The provider did not answer: after all retries, or with an error that no retry changes. */
export class ModelUnavailable extends Error {
  /** The last answer was a refusal (429 or 5xx): the provider did no work and asks no money. */
  readonly refused: boolean;

  constructor(message: string, refused: boolean) {
    super(message);
    this.refused = refused;
  }
}

/** The limit of one attempt, for every role: the wait for the answer and the reading of it. */
const MODEL_CALL_TIMEOUT_MS = 5 * 60 * 1000;

/** Pauses before the 1st, 2nd and 3rd retry. */
const RETRY_PAUSES_MS = [1000, 4000, 16000];

const retryable = (status: number) => status === 429 || status >= 500;

/** OpenAI's 429 for an empty balance or a spending limit: another try gets the same answer. */
function outOfMoney(body: string): boolean {
  let error: { code?: unknown; type?: unknown } | undefined;
  try {
    error = (JSON.parse(body) as { error?: typeof error }).error;
  } catch {
    return false;
  }
  const code = String(error?.code ?? "");
  // `rate_limit_exceeded` is the ordinary limit of requests in a minute, which passes.
  return (
    code === "credit_balance_exhausted" ||
    (code.endsWith("_limit_exceeded") && code !== "rate_limit_exceeded") ||
    error?.type === "insufficient_quota"
  );
}
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export interface ChatOptions {
  /** `true`: any JSON object; a `json_schema` value: an answer in exactly that schema. */
  json?: boolean | AnswerFormat;
  temperature?: number;
  /** Room for the answer, reasoning included. */
  maxTokens?: number;
  /** OpenAI only: how much the model reasons. */
  reasoningEffort?: "low" | "medium" | "high";
  /**
   * OpenAI only. `explicit`: cache the prompt just up to the marks that the request puts in it; a
   * request puts none, so nothing is written to the cache. `key`: cache the prompt for 30 minutes,
   * so a later call of the same key reads its first messages from the cache.
   */
  promptCache?: "explicit" | { key: string };
  /** Limit of one attempt; tests set a short one. Default: `MODEL_CALL_TIMEOUT_MS`. */
  timeoutMs?: number;
  /**
   * For a call that may be paid once only: try again after a refusal, but not after a timeout or
   * an empty or unreadable answer, which the provider may have billed.
   */
  retryRefusalsOnly?: boolean;
  /** The most tries after the first one, for a call that someone waits for. */
  retries?: number;
}

const newestFormat = (messages: ChatMessage[]) => messages.findLast((m) => m.format)?.format;

const responseFormat = (json: ChatOptions["json"]) =>
  !json
    ? {}
    : json === true
      ? { response_format: { type: "json_object" } }
      : { response_format: { type: "json_schema", json_schema: json } };

/** The same as `responseFormat`, as the Responses API takes it. */
const textFormat = (json: ChatOptions["json"]) =>
  !json
    ? {}
    : {
        text: {
          format: json === true ? { type: "json_object" } : { type: "json_schema", ...json },
        },
      };

const cacheFields = (cache: NonNullable<ChatOptions["promptCache"]>) =>
  cache === "explicit"
    ? { prompt_cache_options: { mode: cache } }
    : { prompt_cache_options: { mode: "implicit", ttl: "30m" }, prompt_cache_key: cache.key };

/** The settings of the answer, by the names that the provider takes. */
const answerFields = (config: ModelConfig, options: ChatOptions) =>
  config.openai
    ? {
        ...(options.maxTokens ? { max_completion_tokens: options.maxTokens } : {}),
        ...(options.reasoningEffort ? { reasoning_effort: options.reasoningEffort } : {}),
        ...(options.promptCache ? cacheFields(options.promptCache) : {}),
      }
    : {
        temperature: options.temperature ?? 0.2,
        ...(options.maxTokens ? { max_tokens: options.maxTokens } : {}),
      };

const completionsBody = (config: ModelConfig, messages: ChatMessage[], options: ChatOptions) => ({
  model: config.model,
  messages: messages.map(wireMessage),
  ...answerFields(config, options),
  ...responseFormat(newestFormat(messages) ?? options.json),
});

/**
 * The request of the Responses API. With `updates`, the shape of a message is a
 * `configuration_update` item before it, so the request keeps its first format and the cached
 * prompt. Without, the newest shape is the format of the whole request.
 */
const responsesBody = (
  config: ModelConfig,
  messages: ChatMessage[],
  options: ChatOptions,
  updates: boolean,
) => ({
  model: config.model,
  input: messages.flatMap((m) => [
    ...(updates && m.format ? [{ type: "configuration_update", ...textFormat(m.format) }] : []),
    inputItem(m),
  ]),
  ...textFormat(updates ? options.json : (newestFormat(messages) ?? options.json)),
  ...(options.maxTokens ? { max_output_tokens: options.maxTokens } : {}),
  ...(options.reasoningEffort ? { reasoning: { effort: options.reasoningEffort } } : {}),
  ...(options.promptCache ? cacheFields(options.promptCache) : {}),
  // The provider keeps no copy of the lesson.
  store: false,
});

type Attempt = { result: ChatResult } | { error: string; retry: boolean; refused?: boolean };

/** An answer of the provider; an empty one is tried again. */
const answered = (result: ChatResult): Attempt =>
  result.text.trim() ? { result } : { error: "empty answer", retry: true };

interface Completion {
  choices?: { message?: { content?: string | null; refusal?: string | null } }[];
  usage?: {
    prompt_tokens?: number;
    prompt_tokens_details?: {
      cached_tokens?: number | null;
      cache_write_tokens?: number | null;
    } | null;
    completion_tokens?: number;
    completion_tokens_details?: { reasoning_tokens?: number | null } | null;
  };
}

function readCompletion(body: Completion): Attempt {
  const message = body.choices?.[0]?.message;
  return answered({
    // OpenAI puts a refusal to answer in its own field. It is an answer, so it is not tried again.
    text: message?.content || message?.refusal || "",
    inputTokens: body.usage?.prompt_tokens ?? 0,
    outputTokens: body.usage?.completion_tokens ?? 0,
    reasoningTokens: body.usage?.completion_tokens_details?.reasoning_tokens ?? 0,
    cachedTokens: body.usage?.prompt_tokens_details?.cached_tokens ?? 0,
    cacheWriteTokens: body.usage?.prompt_tokens_details?.cache_write_tokens ?? 0,
  });
}

interface ModelResponse {
  status?: string;
  error?: { message?: string } | null;
  /** The message of the answer, after the items of the reasoning. */
  output?: { type: string; content?: { text?: string; refusal?: string }[] }[];
  usage?: {
    input_tokens?: number;
    input_tokens_details?: {
      cached_tokens?: number | null;
      cache_write_tokens?: number | null;
    } | null;
    output_tokens?: number;
    output_tokens_details?: { reasoning_tokens?: number | null } | null;
  } | null;
}

function readResponse(body: ModelResponse): Attempt {
  if (body.status === "failed")
    return { error: `the response failed: ${body.error?.message ?? ""}`, retry: true };
  const parts = (body.output ?? []).flatMap((o) => (o.type === "message" ? (o.content ?? []) : []));
  return answered({
    // A refusal to answer is a part of its own. It is an answer too.
    text: parts.map((p) => p.text ?? "").join("") || parts.map((p) => p.refusal ?? "").join(""),
    inputTokens: body.usage?.input_tokens ?? 0,
    outputTokens: body.usage?.output_tokens ?? 0,
    reasoningTokens: body.usage?.output_tokens_details?.reasoning_tokens ?? 0,
    cachedTokens: body.usage?.input_tokens_details?.cached_tokens ?? 0,
    cacheWriteTokens: body.usage?.input_tokens_details?.cache_write_tokens ?? 0,
  });
}

/** One call of the provider. The limit covers the wait for the answer and the reading of it. */
async function attemptOnce(
  config: ModelConfig,
  messages: ChatMessage[],
  options: ChatOptions,
): Promise<Attempt> {
  const timeoutMs = options.timeoutMs ?? MODEL_CALL_TIMEOUT_MS;
  const post = (path: string, body: unknown) =>
    fetch(`${config.baseUrl.replace(/\/$/, "")}/${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(config.apiKey ? { authorization: `Bearer ${config.apiKey}` } : {}),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  try {
    let res = config.responses
      ? await post("responses", responsesBody(config, messages, options, true))
      : await post("chat/completions", completionsBody(config, messages, options));
    // A provider may refuse the change of the shape. The call must not fail for that (ADR 0048).
    if (res.status === 400 && config.responses && newestFormat(messages)) {
      const detail = await res.text().catch(() => "");
      console.warn(
        "The model refused a change of the answer shape; the call goes once more without it",
        config.model,
        detail.slice(0, 300),
      );
      res = await post("responses", responsesBody(config, messages, options, false));
    }
    if (!res.ok) {
      // An error body that cannot be read does not change what the status says.
      const detail = await res.text().catch(() => "");
      return {
        error: `HTTP ${res.status}: ${detail.slice(0, 300)}`,
        retry:
          retryable(res.status) && !(config.openai && res.status === 429 && outOfMoney(detail)),
        refused: retryable(res.status),
      };
    }
    return config.responses
      ? readResponse((await res.json()) as ModelResponse)
      : readCompletion((await res.json()) as Completion);
  } catch (error) {
    // A silent model, a stall while the answer is read and an unreadable answer are temporary.
    const timedOut = error instanceof Error && error.name === "TimeoutError";
    return {
      error: timedOut
        ? `the model gave no answer within ${Math.ceil(timeoutMs / 1000)} s`
        : String(error),
      retry: true,
    };
  }
}

export async function chat(
  config: ModelConfig,
  messages: ChatMessage[],
  options: ChatOptions = {},
): Promise<ChatResult> {
  // Without a key the call fails for sure, so nothing of the Learner leaves the app.
  if (config.openai && !config.apiKey)
    throw new ModelUnavailable(`${config.model}: no OpenAI key`, true);
  let lastError = "";
  let refused = false;
  const retries = Math.min(options.retries ?? Infinity, RETRY_PAUSES_MS.length);
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt > 0) await sleep(RETRY_PAUSES_MS[attempt - 1]!);
    const outcome = await attemptOnce(config, messages, options);
    if ("result" in outcome) return outcome.result;
    lastError = outcome.error;
    refused = outcome.refused ?? false;
    if (!outcome.retry || (options.retryRefusalsOnly && !refused)) break;
  }
  throw new ModelUnavailable(`${config.model}: ${lastError}`, refused);
}
