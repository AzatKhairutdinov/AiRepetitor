import { isMedia, kindOf } from "@airepetitor/formats";
import type {
  Material,
  MaterialStatus,
  NewSource,
  SkippedFile,
  SignUploadRequest,
  SignedUpload,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import { REASONS, UPLOAD_INTERRUPTED } from "./reasons.ts";

/** Whether the lesson says that its files are not all on the server, so they have to go again. */
export function sendingStopped({ status, errorReason }: Pick<Material, "status" | "errorReason">) {
  return status === "uploading" || (status === "failed" && errorReason === UPLOAD_INTERRUPTED);
}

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
  /** Names the file in the window; the file of a failed upload and its progress are told by it. */
  id: string;
  file: File;
  source: NewSource;
}

/** Every part of a file sent in parts but the last has this many bytes; a file of this size or less goes in one PUT. */
const PART_SIZE = 8 * 1024 * 1024;

/** What the API gave for one source: the signed link of one PUT, and whether the storage takes parts. */
export interface UploadTarget {
  sourceId: string;
  url: string;
  headers: Record<string, string>;
  multipart: boolean;
}

/** Asks the API to sign one call of an upload in parts for a source of the Material. */
export type SignUpload = (sourceId: string, call: SignUploadRequest) => Promise<SignedUpload>;

/** The request the plugin asks to sign; the plugin's own type is not exported. */
interface PluginRequest {
  method: string;
  key: string;
  uploadId?: string;
  partNumber?: number;
}

/** The call of an upload in parts that the plugin asks to sign; undefined for the one PUT of a small file. */
function callOf({ method, uploadId, partNumber }: PluginRequest): SignUploadRequest | undefined {
  if (method === "PUT" && !uploadId) return undefined;
  if (method === "POST")
    return uploadId ? { operation: "complete", uploadId } : { operation: "create" };
  if (uploadId) {
    if (method === "GET") return { operation: "listParts", uploadId };
    if (method === "DELETE") return { operation: "abort", uploadId };
    if (method === "PUT" && partNumber !== undefined) {
      return { operation: "uploadPart", uploadId, partNumber };
    }
  }
  throw new Error(`The upload asked to sign a ${method} request that it should not send`);
}

/** Sends files to their sources. The upload library is behind it, loaded when the window opens. */
export interface Sender {
  /**
   * Sends each file for the source at its place: a small file in one PUT to the link the API gave, a big
   * one in parts, with every call of the parts signed by `sign`. Resolves with the ids of the files that
   * failed for good.
   */
  send(
    files: { id: string; file: File }[],
    uploads: UploadTarget[],
    sign: SignUpload,
  ): Promise<string[]>;
  /** Goes on with the failed files: a file sent in parts continues with the parts the storage lacks. */
  retry(): Promise<string[]>;
  /** Stops every file on its way and forgets them. */
  cancel(): void;
}

/**
 * Loads Uppy (core and the S3 plugin) and makes a sender over it. The `import()` keeps the library out of
 * the main code: it loads when the window opens. A file larger than a part goes in parts through the
 * multipart mode of the plugin: the plugin itself creates, lists, sends and completes the parts at the
 * storage, and the API only signs each call. A smaller file goes in one PUT to the link the API signed
 * with the Material. The plugin tries a failed request again 3 times, after 150, 300 and 600 ms, on a
 * network error, 429 and 5xx, and waits while the browser is offline. When a file still fails, the retry
 * lists the parts the storage has and sends the missing ones only.
 */
export async function loadSender(
  onProgress: (id: string, fraction: number) => void,
): Promise<Sender> {
  const [{ default: Uppy }, { default: AwsS3 }] = await Promise.all([
    import("@uppy/core"),
    import("@uppy/aws-s3"),
  ]);
  // Uppy makes the id of a file itself; the maps tie it to the id the window gave the file.
  const targetOf = new Map<string, UploadTarget>();
  const idOf = new Map<string, string>();
  let signUpload: SignUpload | undefined;
  const uppy = new Uppy();
  uppy.use(AwsS3, {
    shouldUseMultipart: (file) =>
      targetOf.get(file.id)?.multipart === true && (file.size ?? 0) > PART_SIZE,
    getChunkSize: () => PART_SIZE,
    // The id of the file in Uppy is the key the plugin asks to sign, so the signer finds the source of that file.
    generateObjectKey: (file) => file.id,
    signRequest: (request: PluginRequest) => {
      const target = targetOf.get(request.key);
      if (!target || !signUpload) throw new Error(`No upload for ${request.key}`);
      const call = callOf(request);
      if (!call) return { url: target.url, headers: target.headers };
      return signUpload(target.sourceId, call);
    },
  });
  uppy.on("upload-progress", (file, progress) => {
    if (file && progress.bytesTotal) {
      onProgress(idOf.get(file.id) ?? file.id, progress.bytesUploaded / progress.bytesTotal);
    }
  });
  uppy.on("upload-success", (file) => {
    if (file) onProgress(idOf.get(file.id) ?? file.id, 1);
  });
  const failedIds = () =>
    uppy
      .getFiles()
      .filter((file) => file.error)
      .map((file) => idOf.get(file.id) ?? file.id);
  return {
    async send(files, uploads, sign) {
      signUpload = sign;
      files.forEach(({ id, file }, i) => {
        // The relative path keeps two files of the same name, type and size apart.
        const uppyId = uppy.addFile({
          name: file.name,
          type: file.type,
          data: file,
          meta: { relativePath: id },
        });
        targetOf.set(uppyId, uploads[i]!);
        idOf.set(uppyId, id);
      });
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
    title: string | undefined,
    skipped: SkippedFile[],
  ): Promise<{ id: string; uploads: UploadTarget[] }>;
  /** Signs one call of an upload in parts; a refusal throws. */
  signUpload(materialId: string, sourceId: string, call: SignUploadRequest): Promise<SignedUpload>;
  /** Asks the server to take the Material once every file is stored in full; gives its status. */
  confirm(materialId: string): Promise<MaterialStatus>;
  deleteMaterial(materialId: string): Promise<void>;
}

/** A failure the API explained to the Learner in Russian. */
export class ApiReason extends Error {}

/** The server keeps the Material: it took its files already, so it refuses the delete. */
export class AlreadyAccepted extends Error {}

/** The server has no such Material at confirm: the Learner removed it while its files were sent. */
export class MaterialRemoved extends Error {}

export type Outcome =
  | { kind: "done"; materialId: string }
  | { kind: "failed"; reason: string }
  | { kind: "removed" }
  | { kind: "cancelled" };

/**
 * One upload of one batch: make the Material, send the files, confirm. `retry` goes on from the step that
 * failed and keeps what is done, so the same Material is used and no second one is made. `cancel` stops
 * the files and deletes the Material, if one was made, so no half-made Material stays in the list. A
 * Material whose files the server accepted stays. A Material removed elsewhere ends the upload as
 * `removed`: no step is left to try again.
 */
export function createUploadSession(api: UploadApi, loadSender: () => Promise<Sender>) {
  let batch: { files: Outgoing[]; title?: string; skipped: SkippedFile[] } | undefined;
  let material: { id: string; uploads: UploadTarget[] } | undefined;
  let creating: Promise<unknown> | undefined;
  let confirming: Promise<MaterialStatus> | undefined;
  let sender: Sender | undefined;
  let sent = false;
  let started = false;
  let cancelled = false;

  const reasonOf = (e: unknown, fallback: string) =>
    e instanceof ApiReason ? e.message : fallback;
  // Kept for `cancel`, which needs the answer before it deletes anything.
  const confirm = (materialId: string) => (confirming = api.confirm(materialId));

  async function go(): Promise<Outcome> {
    if (!batch || cancelled) return { kind: "cancelled" };
    if (!material) {
      try {
        creating = api
          .createMaterial(
            batch.files.map((f) => f.source),
            batch.title,
            batch.skipped,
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
      const materialId = material!.id;
      const failed = started
        ? await sender.retry()
        : await sender.send(
            batch.files.map(({ id, file }) => ({ id, file })),
            material!.uploads,
            (sourceId, call) => api.signUpload(materialId, sourceId, call),
          );
      started = true;
      if (cancelled) return { kind: "cancelled" };
      if (failed.length > 0) {
        // A file reported as failed can be complete: Garage sends no `Location` in the answer to
        // «complete», so the plugin throws on a finished upload. The server compares the stored size
        // of each file, so ask it first. It takes a failed Material without that comparison.
        const status = await confirm(materialId).catch((e: unknown) =>
          e instanceof MaterialRemoved ? ("removed" as const) : undefined,
        );
        if (cancelled) return { kind: "cancelled" };
        if (status === "removed") return { kind: "removed" };
        if (status === undefined || status === "failed") {
          return { kind: "failed", reason: REASONS.upload };
        }
        return { kind: "done", materialId };
      }
      sent = true;
    }
    const materialId = material!.id;
    const failure = await confirm(materialId).then(
      () => undefined,
      (e: unknown): Outcome =>
        e instanceof MaterialRemoved
          ? { kind: "removed" }
          : { kind: "failed", reason: reasonOf(e, REASONS.confirm) },
    );
    // After «Отмена», `cancel` reads the same answer and says what becomes of the Material.
    if (cancelled) return { kind: "cancelled" };
    return failure ?? { kind: "done", materialId };
  }

  return {
    start(files: Outgoing[], title?: string, skipped: SkippedFile[] = []) {
      batch = { files, skipped, ...(title ? { title } : {}) };
      return go();
    },
    retry: go,
    /**
     * Gives `done` when the server accepted the files: the Material stays, for the window to open.
     * Throws when the Material could not be deleted; call it again to try again.
     */
    async cancel(): Promise<Extract<Outcome, { kind: "done" | "cancelled" }>> {
      cancelled = true;
      sender?.cancel();
      await creating?.catch(() => undefined);
      if (!material) return { kind: "cancelled" };
      const materialId = material.id;
      // A confirm on its way decides first: no delete goes while the server may take the files.
      const status = await confirming?.catch(() => undefined);
      if (status !== undefined && status !== "failed") return { kind: "done", materialId };
      try {
        await api.deleteMaterial(materialId);
      } catch (e) {
        if (e instanceof AlreadyAccepted) return { kind: "done", materialId };
        throw e;
      }
      material = undefined;
      return { kind: "cancelled" };
    },
  };
}
