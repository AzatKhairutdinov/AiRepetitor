// The client of the picture service: DeepInfra's own API of one image model
// (`POST <baseUrl>/<model>`), which takes the size and the mode of the picture and answers with
// base64 data URLs.
import { type ModelConfig, ModelUnavailable } from "./chat.ts";

const TIMEOUT_MS = 2 * 60 * 1000;

/**
 * One JPEG for `prompt`. It is tried once: a picture is paid for, so the caller decides when to try
 * again. Throws `ModelUnavailable`; `refused` says that the service answered with an HTTP error, so
 * it did no work and asks no money. A call with no readable answer may be billed.
 */
export async function drawImage(config: ModelConfig, prompt: string): Promise<Uint8Array> {
  let refused = false;
  try {
    const res = await fetch(`${config.baseUrl.replace(/\/$/, "")}/${config.model}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(config.apiKey ? { authorization: `Bearer ${config.apiKey}` } : {}),
      },
      // The cheapest mode and the smallest square: 512 × 512 is enough for a sketch.
      body: JSON.stringify({ prompt, mode: "cost", megapixels: 0.25, aspect_ratio: "1:1" }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) {
      refused = true;
      const detail = await res.text().catch(() => "");
      throw new Error(`HTTP ${res.status}: ${detail.slice(0, 300)}`);
    }
    const { images } = (await res.json()) as { images?: (string | null)[] };
    const base64 = images?.[0]?.replace(/^data:[^,]*,/, "");
    if (!base64) throw new Error("an answer with no picture");
    return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  } catch (error) {
    throw new ModelUnavailable(`${config.model}: ${String(error)}`, refused);
  }
}
