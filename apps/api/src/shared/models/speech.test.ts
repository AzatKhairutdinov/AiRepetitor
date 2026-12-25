import { afterEach, describe, expect, it, vi } from "vitest";
import type { ModelConfig } from "./chat.ts";
import { transcribe } from "./speech.ts";

const config: ModelConfig = { baseUrl: "https://model.test/v1/", model: "vendor/m", apiKey: "k" };

afterEach(() => vi.unstubAllGlobals());

const answering = (...responses: (() => Response)[]) => {
  const fetch = vi.fn(async (_url: string, _init: RequestInit) =>
    (responses.length > 1 ? responses.shift()! : responses[0]!)(),
  );
  vi.stubGlobal("fetch", fetch);
  return fetch;
};

const heard = () => Response.json({ text: " La manta. ", duration: 2.5 });
const clip = (type: string) => new Blob([new Uint8Array([1, 2, 3])], { type });
const noPause = { pauses: [0, 0] };

describe("transcribe", () => {
  it("sends the recording with its language and reads the text and the length", async () => {
    const fetch = answering(heard);
    expect(await transcribe(config, clip("audio/mp4"), "es")).toEqual({
      text: " La manta. ",
      seconds: 2.5,
    });
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe("https://model.test/v1/audio/transcriptions");
    expect(init.headers).toEqual({ authorization: "Bearer k" });
    const form = init.body as FormData;
    expect((form.get("file") as File).name).toBe("speech.m4a");
    expect(Object.fromEntries([...form].filter(([name]) => name !== "file"))).toEqual({
      model: "vendor/m",
      language: "es",
      response_format: "verbose_json",
      temperature: "0",
    });
  });

  it.each([429, 503])("tries a call again that was refused with HTTP %i", async (status) => {
    const fetch = answering(() => new Response("busy", { status }), heard);
    expect((await transcribe(config, clip("audio/webm"), "es", noPause)).seconds).toBe(2.5);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("gives up after its retries and says that a refusal asks no money", async () => {
    const fetch = answering(() => new Response("busy", { status: 429 }));
    await expect(transcribe(config, clip("audio/webm"), "es", noPause)).rejects.toMatchObject({
      refused: true,
    });
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("does not try again a call that was refused for another cause", async () => {
    const fetch = answering(() => new Response("no key", { status: 401 }));
    await expect(transcribe(config, clip("audio/webm"), "es", noPause)).rejects.toMatchObject({
      refused: true,
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("does not try again a call that may be paid", async () => {
    const fetch = answering(() => Response.json({}));
    await expect(transcribe(config, clip("audio/webm"), "es", noPause)).rejects.toMatchObject({
      refused: false,
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
