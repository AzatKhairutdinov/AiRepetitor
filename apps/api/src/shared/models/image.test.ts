import { afterEach, describe, expect, it, vi } from "vitest";
import type { ModelConfig } from "./chat.ts";
import { drawImage } from "./image.ts";

const config: ModelConfig = { baseUrl: "https://model.test/v1/", model: "vendor/m", apiKey: "k" };

afterEach(() => vi.unstubAllGlobals());

const answering = (response: () => Response) => {
  const fetch = vi.fn(async (_url: string, _init: RequestInit) => response());
  vi.stubGlobal("fetch", fetch);
  return fetch;
};

describe("drawImage", () => {
  it("asks for one small square picture and reads the data URL", async () => {
    const fetch = answering(() => Response.json({ images: ["data:image/jpeg;base64,/9j/"] }));
    expect(await drawImage(config, "a cat")).toEqual(new Uint8Array([255, 216, 255]));
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe("https://model.test/v1/vendor/m");
    expect(init.headers).toMatchObject({ authorization: "Bearer k" });
    expect(JSON.parse(String(init.body))).toEqual({
      prompt: "a cat",
      mode: "cost",
      megapixels: 0.25,
      aspect_ratio: "1:1",
    });
  });

  it.each([429, 503, 401])("says that an HTTP %i asks no money", async (status) => {
    const fetch = answering(() => new Response("no", { status }));
    await expect(drawImage(config, "a cat")).rejects.toMatchObject({ refused: true });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("does not say so when there is no readable answer", async () => {
    answering(() => Response.json({ images: [] }));
    await expect(drawImage(config, "a cat")).rejects.toMatchObject({ refused: false });
    vi.stubGlobal("fetch", () => Promise.reject(new TypeError("fetch failed")));
    await expect(drawImage(config, "a cat")).rejects.toMatchObject({ refused: false });
  });
});
