// Upload rules shared by the upload window (checked before upload) and the API (checked again).

export type SourceKind = "pdf" | "image" | "document" | "audio" | "video";

/** Accepted extensions and the kind of Source each one becomes. */
const KIND_BY_EXTENSION: Readonly<Record<string, SourceKind>> = {
  pdf: "pdf",
  jpg: "image",
  jpeg: "image",
  png: "image",
  heic: "image",
  webp: "image",
  docx: "document",
  odt: "document",
  rtf: "document",
  txt: "document",
  md: "document",
  pptx: "document",
  mp3: "audio",
  m4a: "audio",
  aac: "audio",
  opus: "audio",
  amr: "audio",
  wav: "audio",
  ogg: "audio",
  mp4: "video",
  mov: "video",
  webm: "video",
  mkv: "video",
};

/** MIME types browsers report when they know nothing about the file; the extension alone decides then. */
const GENERIC_MIMES: readonly string[] = ["application/octet-stream", "binary/octet-stream"];

/** MIME types browsers report for the accepted extensions; an empty or generic MIME is allowed (browsers often omit it). */
const MIME_PREFIXES_BY_KIND: Readonly<Record<SourceKind, readonly string[]>> = {
  pdf: ["application/pdf"],
  image: ["image/"],
  document: [
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.oasis.opendocument.text",
    "application/rtf",
    "text/rtf",
    "text/plain",
    "text/markdown",
    "text/x-markdown",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    "application/octet-stream",
  ],
  // Some browsers and phones report `video/mp4` or `video/3gpp` for an m4a, aac or amr voice note.
  audio: ["audio/", "application/ogg", "video/ogg", "video/mp4", "video/3gpp"],
  video: ["video/", "application/octet-stream"],
};

/** 1 GB per file. */
export const MAX_FILE_BYTES = 1_000_000_000;

/** 2 hours of audio or video. */
export const MAX_MEDIA_SECONDS = 2 * 60 * 60;

/** The `accept` attribute for the file input. */
export const ACCEPT = Object.keys(KIND_BY_EXTENSION)
  .map((ext) => `.${ext}`)
  .join(",");

export const UNSUPPORTED_FORMAT = "Этот формат пока не поддерживается";
export const EMPTY_FILE = "Файл пустой";
export const TOO_LARGE = "Файл больше 1 ГБ";
export const TOO_LONG = "Запись длиннее 2 часов";

export interface FileFacts {
  fileName: string;
  mimeType: string;
  size: number;
  /** Seconds, when the browser could read it from the media metadata. */
  durationSeconds?: number;
}

export type Verdict = { ok: true; kind: SourceKind } | { ok: false; reason: string };

function extensionOf(fileName: string): string {
  const dot = fileName.lastIndexOf(".");
  return dot < 0 ? "" : fileName.slice(dot + 1).toLowerCase();
}

/**
 * The Source kind for a file, or null when the format is not accepted.
 * The extension `webm` holds video or audio: a MIME type that starts with `audio/` makes it audio
 * (a voice recording of the browser), any other makes it video.
 */
export function kindOf(fileName: string, mimeType: string): SourceKind | null {
  const extension = extensionOf(fileName);
  const mime = mimeType.toLowerCase();
  if (extension === "webm" && mime.startsWith("audio/")) return "audio";
  const kind = KIND_BY_EXTENSION[extension];
  if (!kind) return null;
  if (mime === "" || GENERIC_MIMES.includes(mime)) return kind;
  return MIME_PREFIXES_BY_KIND[kind].some((p) => mime.startsWith(p)) ? kind : null;
}

export const isMedia = (kind: SourceKind) => kind === "audio" || kind === "video";

/** Checks format, that the file is not empty, size and (for media with known duration) length. */
export function checkFile(file: FileFacts): Verdict {
  const kind = kindOf(file.fileName, file.mimeType);
  if (!kind) return { ok: false, reason: UNSUPPORTED_FORMAT };
  if (file.size <= 0) return { ok: false, reason: EMPTY_FILE };
  if (file.size > MAX_FILE_BYTES) return { ok: false, reason: TOO_LARGE };
  if (
    isMedia(kind) &&
    file.durationSeconds !== undefined &&
    file.durationSeconds > MAX_MEDIA_SECONDS
  ) {
    return { ok: false, reason: TOO_LONG };
  }
  return { ok: true, kind };
}

export * from "./standards.ts";

/**
 * A rough count of the tokens of a text, for the Team to see what a rule costs per call:
 * an ASCII character (a Latin letter, a space, a digit) is a quarter of a token, any other
 * (Russian, Serbian) a third.
 * It is calibrated on the first standards: «База» about 300, «Русский» about 250.
 */
export function estimateTokens(text: string): number {
  let latin = 0;
  let other = 0;
  for (const char of text) {
    if (char.charCodeAt(0) < 128) latin += 1;
    else other += 1;
  }
  return Math.ceil(latin / 4 + other / 3);
}
