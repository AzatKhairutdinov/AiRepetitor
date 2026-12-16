// One-off move of the files of Materials from the R2 emulation of `wrangler dev --local` (the folder
// `v3/r2` of the data volume) to Garage, the S3-compatible file storage (ADR 0014). Run it once, with
// the app and the worker stopped (README, «Where things live»). It reads the old folder and never
// changes or deletes it. It is safe to run again: a file that is in Garage with the right size is skipped.
//
// Environment: DATA_DIR (default /data) and the S3 names of prod.env. S3_ENDPOINT may stay empty
// before the move; the script then uses Garage inside Docker, http://garage:3900.
import { createReadStream, existsSync, readdirSync, statSync } from "node:fs";
import { join, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { AwsClient } from "aws4fetch";
import type { Env } from "../src/shared/env.ts";
import { s3Settings, type S3Settings } from "../src/shared/storage.ts";

/** The bucket of the R2 binding (`bucket_name` in wrangler.prod.toml); it names the folder of the blobs. */
const R2_BUCKET = "airepetitor-files";
const GARAGE_ENDPOINT = "http://garage:3900";
/** A file bigger than this goes in parts of this size, so a break costs one part, not the file. */
const PART_BYTES = 8 * 1024 * 1024;
const S3_RETRIES = 3;
const DEFAULT_CONTENT_TYPE = "application/octet-stream";

/** A file of the old folder: its key, its size, the content type and the blobs that hold its bytes in order. */
export interface OldFile {
  key: string;
  size: number;
  contentType: string;
  blobs: string[];
}

export type MoveStatus = "copied" | "already there" | "failed";

export interface MoveResult {
  key: string;
  size: number;
  status: MoveStatus;
  /** Why a file failed. */
  reason?: string;
}

interface ObjectRow {
  key: string;
  blob_id: string | null;
  size: number;
  http_metadata: string;
}

/** The databases of the emulation: the `.sqlite` files under `v3/r2` that are not in a folder of blobs. */
function databasesIn(r2Dir: string): string[] {
  return readdirSync(r2Dir, { recursive: true, encoding: "utf8" })
    .filter((path) => path.endsWith(".sqlite") && !path.split(sep).includes("blobs"))
    .map((path) => join(r2Dir, path));
}

/** The files the emulation holds. Throws when the folder is missing, so a wrong volume is not "no files". */
export function listOldFiles(dataDir: string): OldFile[] {
  const r2Dir = join(dataDir, "v3", "r2");
  if (!existsSync(r2Dir)) {
    throw new Error(
      `There is no folder ${r2Dir}. Check that the data volume is mounted at ${dataDir}.`,
    );
  }
  const blobPath = (id: string) => join(r2Dir, R2_BUCKET, "blobs", id);
  const files: OldFile[] = [];
  for (const path of databasesIn(r2Dir)) {
    const db = new DatabaseSync(path, { readOnly: true });
    try {
      const hasObjects = db
        .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = '_mf_objects'")
        .get();
      if (!hasObjects) continue;
      const rows = db
        .prepare("SELECT key, blob_id, size, http_metadata FROM _mf_objects ORDER BY key")
        .all() as unknown as ObjectRow[];
      // An object made in parts has no blob of its own: its parts are the blobs, in part order.
      const parts = db.prepare(
        "SELECT blob_id FROM _mf_multipart_parts WHERE object_key = ? ORDER BY part_number",
      );
      for (const row of rows) {
        const blobIds =
          row.blob_id === null
            ? (parts.all(row.key) as unknown as { blob_id: string }[]).map((part) => part.blob_id)
            : [row.blob_id];
        const metadata = JSON.parse(row.http_metadata) as { contentType?: string };
        files.push({
          key: row.key,
          size: row.size,
          contentType: metadata.contentType ?? DEFAULT_CONTENT_TYPE,
          blobs: blobIds.map(blobPath),
        });
      }
    } finally {
      db.close();
    }
  }
  return files;
}

/** The bytes of the blobs, one after the other, cut into buffers of `chunkBytes` (the last one is shorter). */
async function* chunksOf(paths: string[], chunkBytes: number): AsyncGenerator<Buffer> {
  let pending: Buffer[] = [];
  let pendingBytes = 0;
  for (const path of paths) {
    for await (const piece of createReadStream(path) as AsyncIterable<Buffer>) {
      pending.push(piece);
      pendingBytes += piece.length;
      if (pendingBytes < chunkBytes) continue;
      const all = Buffer.concat(pending, pendingBytes);
      let offset = 0;
      for (; all.length - offset >= chunkBytes; offset += chunkBytes) {
        yield all.subarray(offset, offset + chunkBytes);
      }
      pending = offset < all.length ? [all.subarray(offset)] : [];
      pendingBytes = all.length - offset;
    }
  }
  if (pendingBytes > 0) yield Buffer.concat(pending, pendingBytes);
}

const unescapeXml = (text: string) =>
  text
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&amp;", "&");
const escapeXml = (text: string) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const xmlText = (xml: string, name: string) => {
  const match = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(xml);
  return match ? unescapeXml(match[1]!) : undefined;
};

/** The S3 calls the move needs, against the bucket of `settings`. */
function s3Calls(settings: S3Settings) {
  const client = new AwsClient({
    service: "s3",
    region: settings.region,
    accessKeyId: settings.accessKeyId,
    secretAccessKey: settings.secretAccessKey,
    retries: S3_RETRIES,
  });
  const address = (key: string, query: Record<string, string> = {}) => {
    const encoded = key.split("/").map(encodeURIComponent).join("/");
    const url = new URL(`${settings.endpoint}/${settings.bucket}/${encoded}`);
    for (const [name, value] of Object.entries(query)) url.searchParams.set(name, value);
    return url.toString();
  };
  const ok = async (what: string, res: Response) => {
    if (res.ok) return res;
    const code = xmlText(await res.text().catch(() => ""), "Code");
    throw new Error(`${what} failed: ${res.status}${code ? ` ${code}` : ""}`);
  };
  const call = async (
    what: string,
    key: string,
    init: RequestInit,
    query?: Record<string, string>,
  ) => ok(what, await client.fetch(address(key, query), init));

  return {
    /** The size of the file in Garage, or null when there is none. */
    async head(key: string): Promise<number | null> {
      const res = await client.fetch(address(key), { method: "HEAD" });
      if (res.status === 404) return null;
      await ok("check of the copy", res);
      return Number(res.headers.get("content-length"));
    },
    async put(key: string, contentType: string, body: Buffer) {
      await call("copy", key, { method: "PUT", headers: { "content-type": contentType }, body });
    },
    /** Sends the chunks as the parts of one upload; drops the upload when a part fails. */
    async putInParts(key: string, contentType: string, chunks: AsyncIterable<Buffer>) {
      const created = await call(
        "start of the copy in parts",
        key,
        { method: "POST", headers: { "content-type": contentType } },
        { uploads: "" },
      );
      const uploadId = xmlText(await created.text(), "UploadId");
      if (!uploadId) throw new Error("start of the copy in parts gave no upload id");
      try {
        const parts: { partNumber: number; etag: string }[] = [];
        for await (const chunk of chunks) {
          const partNumber = parts.length + 1;
          const res = await call(
            `copy of part ${partNumber}`,
            key,
            { method: "PUT", body: chunk },
            { uploadId, partNumber: String(partNumber) },
          );
          await res.body?.cancel();
          const etag = res.headers.get("etag");
          if (!etag) throw new Error(`copy of part ${partNumber} gave no ETag`);
          parts.push({ partNumber, etag });
        }
        const body =
          "<CompleteMultipartUpload>" +
          parts
            .map(
              (p) =>
                `<Part><PartNumber>${p.partNumber}</PartNumber><ETag>${escapeXml(p.etag)}</ETag></Part>`,
            )
            .join("") +
          "</CompleteMultipartUpload>";
        const done = await call(
          "end of the copy in parts",
          key,
          { method: "POST", headers: { "content-type": "application/xml" }, body },
          { uploadId },
        );
        // S3 can answer 200 and still carry an error in the body.
        const answer = await done.text();
        if (/<Error>/.test(answer)) {
          throw new Error(`end of the copy in parts failed: ${xmlText(answer, "Code") ?? ""}`);
        }
      } catch (error) {
        await client.fetch(address(key, { uploadId }), { method: "DELETE" }).catch(() => undefined);
        throw error;
      }
    },
  };
}

export interface MoveOptions {
  dataDir: string;
  s3: S3Settings;
  log: (line: string) => void;
}

/** Copies every old file to Garage and checks the size of each copy. One bad file does not stop the others. */
export async function moveFiles({ dataDir, s3, log }: MoveOptions): Promise<MoveResult[]> {
  const files = listOldFiles(dataDir);
  const calls = s3Calls(s3);
  log(`Found ${files.length} file(s) in ${dataDir}/v3/r2. Target: ${s3.endpoint}/${s3.bucket}`);
  const results: MoveResult[] = [];
  for (const file of files) {
    const result: MoveResult = { key: file.key, size: file.size, status: "copied" };
    try {
      const onDisk = file.blobs.reduce((total, path) => total + statSync(path).size, 0);
      if (onDisk !== file.size) {
        throw new Error(`the old folder holds ${onDisk} bytes, its database says ${file.size}`);
      }
      if ((await calls.head(file.key)) === file.size) {
        result.status = "already there";
      } else if (file.size > PART_BYTES) {
        await calls.putInParts(file.key, file.contentType, chunksOf(file.blobs, PART_BYTES));
      } else {
        // The file fits in one chunk; an empty file has none.
        let body = Buffer.alloc(0);
        for await (const chunk of chunksOf(file.blobs, PART_BYTES)) body = chunk;
        await calls.put(file.key, file.contentType, body);
      }
      const copied = await calls.head(file.key);
      if (copied !== file.size) {
        throw new Error(`the copy has ${copied ?? "no"} bytes, the file has ${file.size}`);
      }
    } catch (error) {
      result.status = "failed";
      result.reason = error instanceof Error ? error.message : String(error);
    }
    log(
      `${result.status.padEnd(13)} ${String(result.size).padStart(12)} bytes  ${result.key}` +
        (result.reason ? `\n  reason: ${result.reason}` : ""),
    );
    results.push(result);
  }
  const count = (status: MoveStatus) => results.filter((r) => r.status === status).length;
  log(
    `Done: ${count("copied")} copied, ${count("already there")} already there, ${count("failed")} failed. ` +
      "The old folder is untouched.",
  );
  return results;
}

if (import.meta.main) {
  const settings = s3Settings({
    ...process.env,
    S3_ENDPOINT: process.env.S3_ENDPOINT || GARAGE_ENDPOINT,
  } as unknown as Env);
  if (!settings) {
    console.error("Set S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY (prod.env) and run again.");
    process.exit(1);
  }
  try {
    const results = await moveFiles({
      dataDir: process.env.DATA_DIR || "/data",
      s3: settings,
      log: console.log,
    });
    if (results.some((r) => r.status === "failed")) {
      console.error(
        "Some files were not copied. Run the script again: it skips the files that are there.",
      );
      process.exit(1);
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
