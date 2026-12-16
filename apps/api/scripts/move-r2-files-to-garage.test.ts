import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { S3Settings } from "../src/shared/storage.ts";
import { listOldFiles, moveFiles } from "./move-r2-files-to-garage.ts";

const S3: S3Settings = {
  endpoint: "http://garage:3900",
  publicEndpoint: "https://repetitor.local/s3",
  region: "garage",
  bucket: "files",
  accessKeyId: "key-id",
  secretAccessKey: "key-secret",
};

const MIB = 1024 * 1024;

const SCHEMA = `
CREATE TABLE _mf_objects (key TEXT PRIMARY KEY, blob_id TEXT, version TEXT NOT NULL, size INTEGER NOT NULL,
  etag TEXT NOT NULL, uploaded INTEGER NOT NULL, checksums TEXT NOT NULL, http_metadata TEXT NOT NULL,
  custom_metadata TEXT NOT NULL);
CREATE TABLE _mf_multipart_parts (upload_id TEXT NOT NULL, part_number INTEGER NOT NULL, blob_id TEXT NOT NULL,
  size INTEGER NOT NULL, etag TEXT NOT NULL, checksum_md5 TEXT NOT NULL, object_key TEXT,
  PRIMARY KEY (upload_id, part_number));
`;

/** An old data folder, made like the one `wrangler dev --local --persist-to` writes. */
class OldFolder {
  readonly dir = mkdtempSync(join(tmpdir(), "r2-"));
  readonly blobs = join(this.dir, "v3", "r2", "airepetitor-files", "blobs");
  readonly db: DatabaseSync;

  constructor() {
    mkdirSync(this.blobs, { recursive: true });
    const dbDir = join(this.dir, "v3", "r2", "miniflare-R2BucketObject");
    mkdirSync(dbDir);
    this.db = new DatabaseSync(join(dbDir, "0a1b.sqlite"));
    this.db.exec(SCHEMA);
  }

  /** An object with one blob. `contentType` is stored as R2 does. A blob can be left out to break the file. */
  add(key: string, content: Buffer, options: { contentType?: string; withBlob?: boolean } = {}) {
    const blobId = `blob-${key.replaceAll("/", "_")}`;
    if (options.withBlob !== false) writeFileSync(join(this.blobs, blobId), content);
    this.insert(key, blobId, content.length, options.contentType);
  }

  /** An object made in parts: no blob of its own, its parts in order. */
  addInParts(key: string, parts: Buffer[]) {
    parts.forEach((part, index) => {
      const blobId = `part-${key.replaceAll("/", "_")}-${index + 1}`;
      writeFileSync(join(this.blobs, blobId), part);
      this.db
        .prepare("INSERT INTO _mf_multipart_parts VALUES ('u', ?, ?, ?, 'e', 'm', ?)")
        .run(index + 1, blobId, part.length, key);
    });
    this.insert(
      key,
      null,
      parts.reduce((n, p) => n + p.length, 0),
    );
  }

  private insert(key: string, blobId: string | null, size: number, contentType?: string) {
    this.db
      .prepare("INSERT INTO _mf_objects VALUES (?, ?, 'v', ?, 'e', 0, '{}', ?, '{}')")
      .run(key, blobId, size, JSON.stringify(contentType ? { contentType } : {}));
  }

  close() {
    this.db.close();
  }
}

/** A small S3 server in memory: HEAD, PUT, and the calls of an upload in parts. */
class FakeS3 {
  requests: { method: string; key: string; query: string }[] = [];
  objects = new Map<string, { bytes: Buffer; contentType: string | null }>();
  uploads = new Map<string, Map<number, Buffer>>();
  /** A PUT of one of these keys answers 403. */
  forbidden = new Set<string>();

  handle = async (input: Request | string | URL): Promise<Response> => {
    const request = input instanceof Request ? input : new Request(input);
    const url = new URL(request.url);
    const key = decodeURIComponent(url.pathname.replace(/^\/files\//, ""));
    this.requests.push({ method: request.method, key, query: url.search });
    const uploadId = url.searchParams.get("uploadId");
    const body = Buffer.from(await request.arrayBuffer());
    if (request.method === "HEAD") {
      const found = this.objects.get(key);
      return found
        ? new Response(null, { headers: { "content-length": String(found.bytes.length) } })
        : new Response(null, { status: 404 });
    }
    if (request.method === "PUT" && this.forbidden.has(key)) {
      return new Response("<Error><Code>AccessDenied</Code></Error>", { status: 403 });
    }
    if (request.method === "POST" && url.searchParams.has("uploads")) {
      this.uploads.set("up-1", new Map());
      return new Response(
        "<InitiateMultipartUploadResult><UploadId>up-1</UploadId></InitiateMultipartUploadResult>",
      );
    }
    if (request.method === "PUT" && uploadId) {
      const number = Number(url.searchParams.get("partNumber"));
      this.uploads.get(uploadId)!.set(number, body);
      return new Response(null, { headers: { etag: `"etag-${number}"` } });
    }
    if (request.method === "POST" && uploadId) {
      const parts = this.uploads.get(uploadId)!;
      const bytes = Buffer.concat(
        [...parts.keys()].sort((a, b) => a - b).map((n) => parts.get(n)!),
      );
      this.objects.set(key, { bytes, contentType: null });
      return new Response("<CompleteMultipartUploadResult/>");
    }
    if (request.method === "DELETE" && uploadId) {
      this.uploads.delete(uploadId);
      return new Response(null, { status: 204 });
    }
    if (request.method === "PUT") {
      this.objects.set(key, { bytes: body, contentType: request.headers.get("content-type") });
      return new Response(null);
    }
    return new Response("unexpected", { status: 500 });
  };
}

describe("move the files of the R2 emulation to Garage", () => {
  let old: OldFolder;
  let s3: FakeS3;
  let lines: string[];
  const move = () => moveFiles({ dataDir: old.dir, s3: S3, log: (line) => lines.push(line) });

  beforeEach(() => {
    old = new OldFolder();
    s3 = new FakeS3();
    lines = [];
    vi.stubGlobal("fetch", s3.handle);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    old.close();
    rmSync(old.dir, { recursive: true, force: true });
  });

  it("lists the files with their blobs, also for an object made in parts", () => {
    old.add("a/one.pdf", Buffer.from("one"), { contentType: "application/pdf" });
    old.addInParts("b/two.mp4", [Buffer.from("ab"), Buffer.from("cd")]);
    const files = listOldFiles(old.dir);
    expect(files.map((f) => [f.key, f.size, f.contentType, f.blobs.length])).toEqual([
      ["a/one.pdf", 3, "application/pdf", 1],
      ["b/two.mp4", 4, "application/octet-stream", 2],
    ]);
  });

  it("copies each file with its content type and checks the size of the copy", async () => {
    old.add("a/one.pdf", Buffer.from("one"), { contentType: "application/pdf" });
    old.addInParts("b/two.mp4", [Buffer.from("ab"), Buffer.from("cd")]);
    old.add("c/empty.txt", Buffer.alloc(0));

    const results = await move();

    expect(results.map((r) => r.status)).toEqual(["copied", "copied", "copied"]);
    expect(s3.objects.get("a/one.pdf")).toEqual({
      bytes: Buffer.from("one"),
      contentType: "application/pdf",
    });
    expect(s3.objects.get("b/two.mp4")!.bytes.toString()).toBe("abcd");
    expect(s3.objects.get("c/empty.txt")!.bytes.length).toBe(0);
    // Each copy is checked with a HEAD after the upload.
    expect(s3.requests.filter((r) => r.method === "HEAD" && r.key === "a/one.pdf")).toHaveLength(2);
    expect(lines.at(-1)).toBe(
      "Done: 3 copied, 0 already there, 0 failed. The old folder is untouched.",
    );
  });

  it("sends a big file in parts and keeps its bytes", async () => {
    const big = Buffer.alloc(9 * MIB + 5, "x");
    big.write("start", 0);
    big.write("end", big.length - 3);
    old.add("big.mp4", big);

    const [result] = await move();

    expect(result!.status).toBe("copied");
    expect(s3.uploads.size).toBe(1);
    const parts = s3.requests.filter((r) => r.method === "PUT" && r.query.includes("partNumber"));
    expect(parts).toHaveLength(2);
    expect(s3.objects.get("big.mp4")!.bytes.equals(big)).toBe(true);
  });

  it("skips a file that is in Garage with the same size, so a second run changes nothing", async () => {
    old.add("a/one.pdf", Buffer.from("one"));
    await move();
    s3.requests.length = 0;

    const results = await move();

    expect(results.map((r) => r.status)).toEqual(["already there"]);
    expect(s3.requests.filter((r) => r.method !== "HEAD")).toEqual([]);
  });

  it("copies again a file that is in Garage with another size", async () => {
    old.add("a/one.pdf", Buffer.from("one"));
    s3.objects.set("a/one.pdf", { bytes: Buffer.from("o"), contentType: null });

    const [result] = await move();

    expect(result!.status).toBe("copied");
    expect(s3.objects.get("a/one.pdf")!.bytes.toString()).toBe("one");
  });

  it("keeps the other files when one fails, and says why", async () => {
    old.add("a/lost.pdf", Buffer.from("lost"), { withBlob: false });
    old.add("b/refused.pdf", Buffer.from("refused"));
    old.add("c/fine.pdf", Buffer.from("fine"));
    s3.forbidden.add("b/refused.pdf");

    const results = await move();

    expect(results.map((r) => [r.key, r.status])).toEqual([
      ["a/lost.pdf", "failed"],
      ["b/refused.pdf", "failed"],
      ["c/fine.pdf", "copied"],
    ]);
    expect(results[1]!.reason).toBe("copy failed: 403 AccessDenied");
    expect(s3.objects.has("c/fine.pdf")).toBe(true);
    expect(lines.at(-1)).toContain("1 copied, 0 already there, 2 failed");
  });

  it("drops the upload in parts when a part fails", async () => {
    old.add("big.mp4", Buffer.alloc(9 * MIB, "x"));
    s3.forbidden.add("big.mp4");

    const [result] = await move();

    expect(result!.status).toBe("failed");
    expect(s3.uploads.size).toBe(0);
    expect(s3.objects.size).toBe(0);
  });

  it("never changes the old folder", async () => {
    old.add("a/one.pdf", Buffer.from("one"));

    await move();

    expect(readFileSync(join(old.blobs, "blob-a_one.pdf"), "utf8")).toBe("one");
  });

  it("stops when the data folder has no emulation, instead of reporting no files", () => {
    const empty = mkdtempSync(join(tmpdir(), "r2-empty-"));
    expect(() => listOldFiles(empty)).toThrow(/no folder/);
    rmSync(empty, { recursive: true });
  });
});
