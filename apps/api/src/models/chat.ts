// One OpenAI-compatible Chat Completions client for every model. Only the common minimum:
// messages, temperature, max_tokens, response_format json_object or a strict json_schema.
import { costMicroUsd } from "../scopes/economy/index.ts";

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
  /** Cost of this call in millionths of a dollar. */
  costMicroUsd: number;
}

/** The provider did not answer after all retries. */
class ModelUnavailable extends Error {}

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
}

const responseFormat = (json: ChatOptions["json"]) =>
  !json
    ? {}
    : json === true
      ? { response_format: { type: "json_object" } }
      : { response_format: { type: "json_schema", json_schema: json } };

export async function chat(
  config: ModelConfig,
  messages: ChatMessage[],
  options: ChatOptions = {},
): Promise<ChatResult> {
  let lastError = "";
  for (let attempt = 0; attempt <= RETRY_PAUSES_MS.length; attempt++) {
    if (attempt > 0) await sleep(RETRY_PAUSES_MS[attempt - 1]!);
    let res: Response;
    try {
      res = await fetch(`${config.baseUrl.replace(/\/$/, "")}/chat/completions`, {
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
      });
    } catch (error) {
      lastError = String(error);
      continue;
    }
    if (!res.ok) {
      lastError = `HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`;
      if (retryable(res.status)) continue;
      break;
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
    if (!text.trim()) {
      lastError = "empty answer";
      continue;
    }
    const inputTokens = body.usage?.prompt_tokens ?? 0;
    const outputTokens = body.usage?.completion_tokens ?? 0;
    return {
      text,
      inputTokens,
      outputTokens,
      reasoningTokens: body.usage?.completion_tokens_details?.reasoning_tokens ?? 0,
      costMicroUsd: costMicroUsd(config.model, inputTokens, outputTokens),
    };
  }
  throw new ModelUnavailable(`${config.model}: ${lastError}`);
}

/** Parses a JSON answer, tolerating a ```json fence around it. */
export function parseJson(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text);
  return JSON.parse((fenced ? fenced[1]! : text).trim());
}
