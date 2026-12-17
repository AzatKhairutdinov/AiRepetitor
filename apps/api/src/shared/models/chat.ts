// One OpenAI-compatible Chat Completions client for every model. Only the common minimum:
// messages, temperature, max_tokens, response_format json_object or a strict json_schema.

export interface ModelConfig {
  baseUrl: string;
  model: string;
  apiKey: string | undefined;
}

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface ChatResult {
  text: string;
  inputTokens: number;
  outputTokens: number;
  /** Part of outputTokens spent reasoning, when the provider reports it. */
  reasoningTokens: number;
}

/** The provider did not answer after all retries. */
class ModelUnavailable extends Error {}

/** The limit of one attempt, for every role: the wait for the answer and the reading of it. */
export const MODEL_CALL_TIMEOUT_MS = 5 * 60 * 1000;

/** Pauses before the 1st, 2nd and 3rd retry. */
const RETRY_PAUSES_MS = [1000, 4000, 16000];

const retryable = (status: number) => status === 429 || status >= 500;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export interface ChatOptions {
  /** `true`: any JSON object; a `json_schema` value: an answer in exactly that schema. */
  json?: boolean | { name: string; strict: boolean; schema: unknown };
  temperature?: number;
  /** Room for the answer, reasoning included. */
  maxTokens?: number;
  /** Limit of one attempt; tests set a short one. Default: `MODEL_CALL_TIMEOUT_MS`. */
  timeoutMs?: number;
}

const responseFormat = (json: ChatOptions["json"]) =>
  !json
    ? {}
    : json === true
      ? { response_format: { type: "json_object" } }
      : { response_format: { type: "json_schema", json_schema: json } };

type Attempt = { result: ChatResult } | { error: string; retry: boolean };

/** One call of the provider. The limit covers the wait for the answer and the reading of it. */
async function attemptOnce(
  config: ModelConfig,
  messages: ChatMessage[],
  options: ChatOptions,
): Promise<Attempt> {
  const timeoutMs = options.timeoutMs ?? MODEL_CALL_TIMEOUT_MS;
  try {
    const res = await fetch(`${config.baseUrl.replace(/\/$/, "")}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(config.apiKey ? { authorization: `Bearer ${config.apiKey}` } : {}),
      },
      body: JSON.stringify({
        model: config.model,
        messages,
        temperature: options.temperature ?? 0.2,
        ...(options.maxTokens ? { max_tokens: options.maxTokens } : {}),
        ...responseFormat(options.json),
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      return {
        error: `HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`,
        retry: retryable(res.status),
      };
    }
    const body = (await res.json()) as {
      choices?: { message?: { content?: string | null } }[];
      usage?: {
        prompt_tokens?: number;
        completion_tokens?: number;
        completion_tokens_details?: { reasoning_tokens?: number | null } | null;
      };
    };
    const text = body.choices?.[0]?.message?.content ?? "";
    if (!text.trim()) return { error: "empty answer", retry: true };
    return {
      result: {
        text,
        inputTokens: body.usage?.prompt_tokens ?? 0,
        outputTokens: body.usage?.completion_tokens ?? 0,
        reasoningTokens: body.usage?.completion_tokens_details?.reasoning_tokens ?? 0,
      },
    };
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
  let lastError = "";
  for (let attempt = 0; attempt <= RETRY_PAUSES_MS.length; attempt++) {
    if (attempt > 0) await sleep(RETRY_PAUSES_MS[attempt - 1]!);
    const outcome = await attemptOnce(config, messages, options);
    if ("result" in outcome) return outcome.result;
    lastError = outcome.error;
    if (!outcome.retry) break;
  }
  throw new ModelUnavailable(`${config.model}: ${lastError}`);
}

/** Parses a JSON answer, tolerating a ```json fence around it. */
export function parseJson(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text);
  return JSON.parse((fenced ? fenced[1]! : text).trim());
}
