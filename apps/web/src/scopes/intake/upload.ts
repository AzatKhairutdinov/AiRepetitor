import { materialsStartUpload } from "@airepetitor/contract/react-query";
import { isMedia, kindOf } from "@airepetitor/formats";
import type { StartedUpload } from "../../../../../libs/contract/src/client/api.schemas.ts";

/** Reads audio/video duration from the media metadata; undefined when the browser cannot read it. */
export function mediaDuration(file: File): Promise<number | undefined> {
  const kind = kindOf(file.name, file.type);
  if (!kind || !isMedia(kind)) return Promise.resolve(undefined);
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const media = document.createElement(kind === "video" ? "video" : "audio");
    const done = (seconds?: number) => {
      clearTimeout(timer);
      URL.revokeObjectURL(url);
      media.removeAttribute("src");
      resolve(seconds !== undefined && Number.isFinite(seconds) ? seconds : undefined);
    };
    const timer = setTimeout(() => done(), 5000);
    media.preload = "metadata";
    media.onloadedmetadata = () => done(media.duration);
    media.onerror = () => done();
    media.src = url;
  });
}

/** A part PUT or a start call the server answered with a failure status. */
class UploadHttpError extends Error {
  readonly status: number;

  constructor(status: number) {
    super(`HTTP ${status}`);
    this.status = status;
  }
}

/** Waits after a network error: seconds that grow, then a minute and a half in all, before it gives up. */
const RETRY_DELAYS_MS = [1000, 2000, 4000, 8000, 15000, 15000, 15000, 15000, 15000, 15000];

/** A break the upload can survive: no network, a busy server, or a link that ran out. */
function retryable(e: unknown): boolean {
  if (e instanceof TypeError) return true; // fetch has no network
  if (e instanceof UploadHttpError) return e.status === 403 || e.status === 429 || e.status >= 500;
  return e instanceof Error && e.message === "network";
}

/** PUTs one part to its link, reporting the bytes sent so far. */
export type SendPart = (
  url: string,
  headers: Record<string, string>,
  body: Blob,
  onProgress: (loaded: number) => void,
) => Promise<void>;

export const sendPart: SendPart = (url, headers, body, onProgress) =>
  new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    for (const [name, value] of Object.entries(headers)) xhr.setRequestHeader(name, value);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded);
    };
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new UploadHttpError(xhr.status));
    xhr.onerror = () => reject(new Error("network"));
    xhr.send(body);
  });

/** Asks the server which parts of one file it still needs, with a link for each. */
export async function startParts(materialId: string, sourceId: string): Promise<StartedUpload> {
  const res = await materialsStartUpload(materialId, sourceId);
  if (res.status === 200) return res.data;
  if (res.status >= 500) throw new UploadHttpError(res.status);
  throw new Error(res.data.message);
}

interface UploadFile {
  file: File;
  /** Asks the server for the missing parts: first the whole file, after a break what is left. */
  start: () => Promise<StartedUpload>;
  /** Called with the share of the whole file that has arrived, from 0 to 1, never going back. */
  onProgress: (fraction: number) => void;
  sendPart?: SendPart;
  wait?: (ms: number) => Promise<void>;
}

/**
 * Sends the missing parts of one file one after another. After a network break it waits, asks the
 * server again and sends only the parts still missing; a bounded number of breaks in a row is
 * survived, then the last error is thrown.
 */
export async function uploadFile({
  file,
  start,
  onProgress,
  sendPart: send = sendPart,
  wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}: UploadFile): Promise<void> {
  let reported = 0;
  const report = (bytes: number) => {
    const fraction = file.size > 0 ? Math.min(bytes / file.size, 1) : 1;
    if (fraction <= reported) return;
    reported = fraction;
    onProgress(fraction);
  };
  let breaks = 0;
  for (;;) {
    try {
      const { parts, partSize, headers } = await start();
      // Part n holds the bytes from (n - 1) * partSize; the last one ends with the file.
      const ranges = parts.map((p) => ({
        url: p.url,
        from: (p.partNumber - 1) * partSize,
        to: Math.min(p.partNumber * partSize, file.size),
      }));
      let done = file.size - ranges.reduce((sum, r) => sum + (r.to - r.from), 0);
      report(done);
      for (const { url, from, to } of ranges) {
        const before = done;
        await send(url, headers, file.slice(from, to), (loaded) => report(before + loaded));
        done += to - from;
        report(done);
        breaks = 0;
      }
      return;
    } catch (e) {
      const delay = RETRY_DELAYS_MS[breaks];
      if (!retryable(e) || delay === undefined) throw e;
      breaks += 1;
      await wait(delay);
    }
  }
}
