import type { StartedUpload } from "../../../../../libs/contract/src/client/api.schemas.ts";
import { describe, expect, it, vi } from "vitest";
import { type SendPart, uploadFile } from "./upload.ts";

const MB = 1024 * 1024;
const part = (partNumber: number) => ({ partNumber, url: `https://s3/part/${partNumber}` });
const started = (partNumbers: number[]): StartedUpload => ({
  sourceId: "s1",
  partSize: 8 * MB,
  headers: {},
  parts: partNumbers.map(part),
});
const file = new File([new Uint8Array(20 * MB)], "lesson.mp3");
const noWait = () => Promise.resolve();

describe("uploadFile", () => {
  it("sends each part to its link and reports progress over the whole file", async () => {
    const sent: { url: string; size: number }[] = [];
    const sendPart: SendPart = async (url, _headers, body, onProgress) => {
      onProgress(body.size / 2);
      sent.push({ url, size: body.size });
    };
    const progress: number[] = [];
    await uploadFile({
      file,
      start: async () => started([1, 2, 3]),
      onProgress: (f) => progress.push(f),
      sendPart,
      wait: noWait,
    });
    expect(sent).toEqual([
      { url: "https://s3/part/1", size: 8 * MB },
      { url: "https://s3/part/2", size: 8 * MB },
      { url: "https://s3/part/3", size: 4 * MB },
    ]);
    expect(progress).toEqual([0.2, 0.4, 0.6, 0.8, 0.9, 1]);
  });

  it("sends the headers of the start with every part", async () => {
    const seen: Record<string, string>[] = [];
    await uploadFile({
      file,
      start: async () => ({ ...started([1]), headers: { "Content-Type": "audio/mpeg" } }),
      onProgress: () => undefined,
      sendPart: async (_url, headers) => {
        seen.push(headers);
      },
      wait: noWait,
    });
    expect(seen).toEqual([{ "Content-Type": "audio/mpeg" }]);
  });

  it("counts the parts the server has already as sent", async () => {
    const progress: number[] = [];
    await uploadFile({
      file,
      start: async () => started([3]),
      onProgress: (f) => progress.push(f),
      sendPart: async () => undefined,
      wait: noWait,
    });
    expect(progress[0]).toBeCloseTo(16 / 20);
    expect(progress.at(-1)).toBe(1);
  });

  it("waits after a network error, asks again and sends only the missing parts", async () => {
    const starts = [started([1, 2, 3]), started([2, 3])];
    const start = vi.fn(async () => starts.shift()!);
    const sent: string[] = [];
    let broken = false;
    const sendPart: SendPart = async (url) => {
      if (url.endsWith("/2") && !broken) {
        broken = true;
        throw new Error("network");
      }
      sent.push(url);
    };
    const wait = vi.fn(noWait);
    const progress: number[] = [];
    await uploadFile({ file, start, onProgress: (f) => progress.push(f), sendPart, wait });
    expect(wait).toHaveBeenCalledTimes(1);
    expect(start).toHaveBeenCalledTimes(2);
    expect(sent).toEqual(["https://s3/part/1", "https://s3/part/2", "https://s3/part/3"]);
    // Progress never goes back after the break.
    expect(progress).toEqual([...progress].sort((a, b) => a - b));
    expect(progress.at(-1)).toBe(1);
  });

  it("goes on when the start call itself has no network", async () => {
    const start = vi
      .fn<() => Promise<StartedUpload>>()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValue(started([1]));
    const sendPart = vi.fn<SendPart>(async () => undefined);
    await uploadFile({ file, start, onProgress: () => undefined, sendPart, wait: noWait });
    expect(sendPart).toHaveBeenCalledTimes(1);
  });

  it("gives up with the network error after a bounded number of breaks in a row", async () => {
    const start = vi.fn(async () => started([1]));
    const wait = vi.fn(noWait);
    const sendPart: SendPart = async () => {
      throw new Error("network");
    };
    await expect(
      uploadFile({ file, start, onProgress: () => undefined, sendPart, wait }),
    ).rejects.toThrow("network");
    expect(wait).toHaveBeenCalledTimes(10);
    expect(start).toHaveBeenCalledTimes(11);
  });

  it("does not wait for an error that waiting cannot fix", async () => {
    const wait = vi.fn(noWait);
    await expect(
      uploadFile({
        file,
        start: async () => {
          throw new Error("Материал уже загружен");
        },
        onProgress: () => undefined,
        sendPart: async () => undefined,
        wait,
      }),
    ).rejects.toThrow("Материал уже загружен");
    expect(wait).not.toHaveBeenCalled();
  });
});
