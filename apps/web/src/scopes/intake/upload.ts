import { isMedia, kindOf } from "@airepetitor/formats";
import type { NewSource } from "../../../../../libs/contract/src/client/api.schemas.ts";
import { REASONS } from "./reasons.ts";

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

/** A file of the Learner that goes to the Tutor, with the facts the API needs to make its source. */
export interface Outgoing {
  /** Names the file in the window; the signed link of the file is found by it. */
  id: string;
  file: File;
  source: NewSource;
}

/** The signed link the API gave for one source. */
export interface UploadLink {
  url: string;
  headers: Record<string, string>;
}

/** Sends files to their signed links. The upload library is behind it, loaded when the window opens. */
export interface Sender {
  /** Sends each file to the link at its place; resolves with the ids of the files that failed for good. */
  send(files: { id: string; file: File }[], links: UploadLink[]): Promise<string[]>;
  /** Sends the failed files again to the same links. */
  retry(): Promise<string[]>;
  /** Stops every file on its way and forgets them. */
  cancel(): void;
}

/**
 * Loads Uppy (core and the S3 plugin) and makes a sender over it. The `import()` keeps the library out of
 * the main code: it loads when the window opens. One PUT per file (no multipart), to the links the API
 * signed. The plugin tries a failed request again 3 times, after 150, 300 and 600 ms, on a network error,
 * 429 and 5xx; after that the file counts as failed.
 */
export async function loadSender(
  onProgress: (id: string, fraction: number) => void,
): Promise<Sender> {
  const [{ default: Uppy }, { default: AwsS3 }] = await Promise.all([
    import("@uppy/core"),
    import("@uppy/aws-s3"),
  ]);
  const linkOf = new Map<string, UploadLink>();
  const uppy = new Uppy();
  uppy.use(AwsS3, {
    shouldUseMultipart: false,
    // The id of the file is the key the plugin asks to sign, so the signer finds the link of that file.
    generateObjectKey: (file) => file.id,
    signRequest: ({ key }) => {
      const link = linkOf.get(key);
      if (!link) throw new Error(`No upload link for ${key}`);
      return link;
    },
  });
  uppy.on("upload-progress", (file, progress) => {
    if (file && progress.bytesTotal) {
      onProgress(file.id, progress.bytesUploaded / progress.bytesTotal);
    }
  });
  uppy.on("upload-success", (file) => {
    if (file) onProgress(file.id, 1);
  });
  const failedIds = () =>
    uppy
      .getFiles()
      .filter((file) => file.error)
      .map((file) => file.id);
  return {
    async send(files, links) {
      files.forEach(({ id }, i) => linkOf.set(id, links[i]!));
      uppy.addFiles(
        files.map(({ id, file }) => ({ id, name: file.name, type: file.type, data: file })),
      );
      await uppy.upload();
      return failedIds();
    },
    async retry() {
      await uppy.retryAll();
      return failedIds();
    },
    cancel: () => uppy.cancelAll(),
  };
}

/** The calls to the API that the upload makes. A failed call throws; an `ApiReason` carries the API's own words. */
export interface UploadApi {
  createMaterial(
    sources: NewSource[],
    title?: string,
  ): Promise<{ id: string; links: UploadLink[] }>;
  confirm(materialId: string): Promise<void>;
  deleteMaterial(materialId: string): Promise<void>;
}

/** A failure the API explained to the Learner in Russian. */
export class ApiReason extends Error {}

export type Outcome =
  | { kind: "done"; materialId: string }
  | { kind: "failed"; reason: string }
  | { kind: "cancelled" };

/**
 * One upload of one batch: make the Material, send the files, confirm. `retry` goes on from the step that
 * failed and keeps what is done, so the same Material is used and no second one is made. `cancel` stops
 * the files and deletes the Material, if one was made, so no half-made Material stays in the list.
 */
export function createUploadSession(api: UploadApi, loadSender: () => Promise<Sender>) {
  let batch: { files: Outgoing[]; title?: string } | undefined;
  let material: { id: string; links: UploadLink[] } | undefined;
  let creating: Promise<unknown> | undefined;
  let sender: Sender | undefined;
  let sent = false;
  let started = false;
  let cancelled = false;

  const reasonOf = (e: unknown, fallback: string) =>
    e instanceof ApiReason ? e.message : fallback;

  async function go(): Promise<Outcome> {
    if (!batch || cancelled) return { kind: "cancelled" };
    if (!material) {
      try {
        creating = api
          .createMaterial(
            batch.files.map((f) => f.source),
            batch.title,
          )
          .then((made) => (material = made));
        await creating;
      } catch (e) {
        return { kind: "failed", reason: reasonOf(e, REASONS.start) };
      }
      // The Learner cancelled while the Material was being made: `cancel` deletes it.
      if (cancelled) return { kind: "cancelled" };
    }
    if (!sent) {
      try {
        sender ??= await loadSender();
      } catch {
        return { kind: "failed", reason: REASONS.library };
      }
      if (cancelled) return { kind: "cancelled" };
      const failed = started
        ? await sender.retry()
        : await sender.send(
            batch.files.map(({ id, file }) => ({ id, file })),
            material!.links,
          );
      started = true;
      if (cancelled) return { kind: "cancelled" };
      if (failed.length > 0) return { kind: "failed", reason: REASONS.upload };
      sent = true;
    }
    try {
      await api.confirm(material!.id);
    } catch (e) {
      return { kind: "failed", reason: reasonOf(e, REASONS.confirm) };
    }
    return { kind: "done", materialId: material!.id };
  }

  return {
    start(files: Outgoing[], title?: string) {
      batch = { files, ...(title ? { title } : {}) };
      return go();
    },
    retry: go,
    /** Throws when the Material could not be deleted; call it again to try again. */
    async cancel() {
      cancelled = true;
      sender?.cancel();
      await creating?.catch(() => undefined);
      if (material) {
        await api.deleteMaterial(material.id);
        material = undefined;
      }
    },
  };
}
