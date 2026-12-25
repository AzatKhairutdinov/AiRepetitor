// The client of the speech recognition: an OpenAI-compatible `POST <baseUrl>/audio/transcriptions`
// that hears one short recording.
import { type ModelConfig, ModelUnavailable } from "./chat.ts";

/** The limit of one attempt: the Learner waits at the screen. */
const TIMEOUT_MS = 20 * 1000;

/** Pauses before the 1st and 2nd retry. */
const RETRY_PAUSES_MS = [500, 2000];

export interface Transcript {
  text: string;
  /** The length of the sound; absent when the service does not say it. */
  seconds: number | undefined;
}

/**
 * What the model hears in `audio`, in `language`. Only a refusal (429 or 5xx) is tried again: any
 * other call may be paid already. Throws `ModelUnavailable`; `refused` says that the service
 * answered with an HTTP error, so it did no work and asks no money.
 */
export async function transcribe(
  config: ModelConfig,
  audio: Blob,
  language: string,
  { pauses = RETRY_PAUSES_MS, timeoutMs = TIMEOUT_MS } = {},
): Promise<Transcript> {
  for (let attempt = 0; ; attempt++) {
    let refused = false;
    try {
      const form = new FormData();
      // The service tells the format of the sound from the name of the file.
      form.set("file", audio, audio.type.includes("mp4") ? "speech.m4a" : "speech.webm");
      form.set("model", config.model);
      form.set("language", language);
      // This format says how long the sound is.
      form.set("response_format", "verbose_json");
      form.set("temperature", "0");
      const res = await fetch(`${config.baseUrl.replace(/\/$/, "")}/audio/transcriptions`, {
        method: "POST",
        headers: config.apiKey ? { authorization: `Bearer ${config.apiKey}` } : {},
        body: form,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) {
        refused = true;
        const detail = await res.text().catch(() => "");
        const again = res.status === 429 || res.status >= 500;
        if (again && attempt < pauses.length) {
          await new Promise((resolve) => setTimeout(resolve, pauses[attempt]));
          continue;
        }
        throw new Error(`HTTP ${res.status}: ${detail.slice(0, 300)}`);
      }
      const { text, duration } = (await res.json()) as { text?: unknown; duration?: unknown };
      if (typeof text !== "string") throw new Error("an answer with no text");
      return { text, seconds: typeof duration === "number" ? duration : undefined };
    } catch (error) {
      throw new ModelUnavailable(`${config.model}: ${String(error)}`, refused);
    }
  }
}
