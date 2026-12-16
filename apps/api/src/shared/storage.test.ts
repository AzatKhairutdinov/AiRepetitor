import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Env } from "./env.ts";
import { objectStoreFor, s3Settings, storageFor } from "./storage.ts";

const INTERNAL = "http://garage:3900";
const PUBLIC = "https://repetitor.local/s3";

const s3Env = (extra: Partial<Env> = {}) =>
  ({
    BETTER_AUTH_SECRET: "secret",
    S3_ENDPOINT: INTERNAL,
    S3_PUBLIC_ENDPOINT: PUBLIC,
    S3_REGION: "garage",
    S3_BUCKET: "files",
    S3_ACCESS_KEY_ID: "key-id",
    S3_SECRET_ACCESS_KEY: "key-secret",
    ...extra,
  }) as Env;

const xml = (body: string, status = 200) =>
  new Response(`<?xml version="1.0" encoding="UTF-8"?>${body}`, {
    status,
    headers: { "content-type": "application/xml" },
  });

/** A small S3 server in memory: path-style objects, DeleteObject, and the calls of an upload in parts. */
class FakeS3 {
  requests: Request[] = [];
  objects = new Map<string, string>();
  /** Parts by upload id: part number to the text and its ETag. */
  uploads = new Map<string, Map<number, { text: string; etag: string }>>();
  /** Lists parts in pages of this many, to test the paging. */
  pageSize = 1000;
  /** The next calls answer with these statuses first. */
  failWith: number[] = [];

  handle = async (input: Request | string | URL): Promise<Response> => {
    const request = input instanceof Request ? input : new Request(input);
    this.requests.push(request);
    const failure = this.failWith.shift();
    if (failure) return xml(`<Error><Code>Busy</Code></Error>`, failure);
    const url = new URL(request.url);
    const key = decodeURIComponent(url.pathname.replace(/^\/files\//, ""));
    const uploadId = url.searchParams.get("uploadId");
    const parts = uploadId ? this.uploads.get(uploadId) : undefined;
    switch (request.method) {
      case "HEAD": {
        const text = this.objects.get(key);
        return text === undefined
          ? new Response(null, { status: 404 })
          : new Response(null, { headers: { "content-length": String(text.length) } });
      }
      case "GET": {
        if (uploadId)
          return parts
            ? this.list(url, parts)
            : xml(`<Error><Code>NoSuchUpload</Code></Error>`, 404);
        const text = this.objects.get(key);
        return text === undefined
          ? xml(`<Error><Code>NoSuchKey</Code></Error>`, 404)
          : new Response(text);
      }
      case "DELETE":
        if (uploadId) {
          if (!parts) return xml(`<Error><Code>NoSuchUpload</Code></Error>`, 404);
          this.uploads.delete(uploadId);
        } else this.objects.delete(key);
        return new Response(null, { status: 204 });
      case "POST": {
        if (url.searchParams.has("uploads")) {
          this.uploads.set("up&1", new Map());
          return xml(
            `<InitiateMultipartUploadResult><UploadId>up&amp;1</UploadId></InitiateMultipartUploadResult>`,
          );
        }
        const body = await request.text();
        const wanted = [...body.matchAll(/<PartNumber>(\d+)<\/PartNumber><ETag>(.*?)<\/ETag>/g)];
        const text = wanted.map((m) => parts?.get(Number(m[1]))?.text ?? "").join("");
        const known = wanted.every(
          (m) => parts?.get(Number(m[1]))?.etag === m[2]!.replaceAll("&quot;", '"'),
        );
        if (!parts || !known) return xml(`<Error><Code>InvalidPart</Code></Error>`);
        this.objects.set(key, text);
        this.uploads.delete(uploadId!);
        return xml(
          `<CompleteMultipartUploadResult><ETag>"done"</ETag></CompleteMultipartUploadResult>`,
        );
      }
      default:
        return new Response(null, { status: 405 });
    }
  };

  private list(url: URL, parts: Map<number, { text: string; etag: string }>) {
    const after = Number(url.searchParams.get("part-number-marker"));
    const numbers = [...parts.keys()].sort((a, b) => a - b).filter((n) => n > after);
    const page = numbers.slice(0, this.pageSize);
    const truncated = numbers.length > page.length;
    return xml(
      `<ListPartsResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">` +
        `<IsTruncated>${truncated}</IsTruncated>` +
        (truncated ? `<NextPartNumberMarker>${page.at(-1)}</NextPartNumberMarker>` : "") +
        page
          .map((n) => {
            const part = parts.get(n)!;
            const etag = part.etag.replaceAll('"', "&quot;");
            return `<Part><PartNumber>${n}</PartNumber><ETag>${etag}</ETag><Size>${part.text.length}</Size></Part>`;
          })
          .join("") +
        `</ListPartsResult>`,
    );
  }

  addPart(uploadId: string, partNumber: number, text: string) {
    this.uploads.get(uploadId)!.set(partNumber, { text, etag: `"etag-${partNumber}"` });
  }
}

let s3: FakeS3;
beforeEach(() => {
  s3 = new FakeS3();
  vi.stubGlobal("fetch", s3.handle);
});
afterEach(() => vi.unstubAllGlobals());

describe("s3Settings", () => {
  it("is null without an endpoint and both keys", () => {
    expect(s3Settings({ BETTER_AUTH_SECRET: "s" } as Env)).toBeNull();
    expect(s3Settings({ S3_ENDPOINT: INTERNAL, S3_ACCESS_KEY_ID: "k" } as Env)).toBeNull();
  });

  it("takes the generic names, and the public endpoint defaults to the endpoint", () => {
    expect(
      s3Settings(s3Env({ S3_PUBLIC_ENDPOINT: undefined, S3_ENDPOINT: `${INTERNAL}/` })),
    ).toEqual({
      endpoint: INTERNAL,
      publicEndpoint: INTERNAL,
      region: "garage",
      bucket: "files",
      accessKeyId: "key-id",
      secretAccessKey: "key-secret",
    });
  });

  it("fills the same values from the old R2 names", () => {
    const env = {
      R2_ACCOUNT_ID: "acc",
      R2_ACCESS_KEY_ID: "r2-id",
      R2_SECRET_ACCESS_KEY: "r2-secret",
      R2_BUCKET: "r2-bucket",
    } as Env;
    expect(s3Settings(env)).toEqual({
      endpoint: "https://acc.r2.cloudflarestorage.com",
      publicEndpoint: "https://acc.r2.cloudflarestorage.com",
      region: "auto",
      bucket: "r2-bucket",
      accessKeyId: "r2-id",
      secretAccessKey: "r2-secret",
    });
    expect(s3Settings({ ...env, R2_BUCKET: undefined } as Env)?.bucket).toBe("airepetitor-files");
  });

  it("lets a generic name win over the old one", () => {
    const env = s3Env({ R2_ACCOUNT_ID: "acc", R2_ACCESS_KEY_ID: "r2-id", R2_BUCKET: "r2-bucket" });
    expect(s3Settings(env)).toMatchObject({
      endpoint: INTERNAL,
      accessKeyId: "key-id",
      bucket: "files",
    });
  });
});

describe("links of the S3 storage", () => {
  const ttl = 600;

  it("signs the browser's links for the public address and they expire", async () => {
    const storage = storageFor(s3Env(), "http://app:8080");
    const write = await storage.writeLink("originals/m/s", "text/plain", ttl);
    const url = new URL(write.url);
    expect(url.origin + url.pathname).toBe(`${PUBLIC}/files/originals/m/s`);
    expect(url.searchParams.get("X-Amz-Expires")).toBe(String(ttl));
    expect(url.searchParams.get("X-Amz-Signature")).toBeTruthy();
    expect(url.searchParams.get("X-Amz-Credential")).toContain("/garage/s3/");
    expect(url.searchParams.get("X-Amz-SignedHeaders")).toContain("content-type");
    expect(write.headers).toEqual({ "content-type": "text/plain" });

    const read = new URL(await storage.readLink("texts/m/s", ttl));
    expect(read.origin + read.pathname).toBe("https://repetitor.local/s3/files/texts/m/s");
    expect(read.searchParams.get("X-Amz-Expires")).toBe(String(ttl));
  });

  it("signs the worker's links for the internal address", async () => {
    const storage = storageFor(s3Env(), "http://app:8080", "worker");
    const read = new URL(await storage.readLink("originals/m/s", ttl));
    expect(read.origin).toBe(INTERNAL);
    expect(read.pathname).toBe("/files/originals/m/s");
    const write = new URL((await storage.writeLink("texts/m/s", "text/markdown", ttl)).url);
    expect(write.origin).toBe(INTERNAL);
  });

  it("signs a link for the same address differently from one for another address", async () => {
    const browser = await storageFor(s3Env(), "").readLink("k", ttl);
    const worker = await storageFor(s3Env(), "", "worker").readLink("k", ttl);
    expect(new URL(browser).searchParams.get("X-Amz-Signature")).not.toBe(
      new URL(worker).searchParams.get("X-Amz-Signature"),
    );
  });

  it("signs a link for one part of an upload in parts", async () => {
    const url = new URL(await storageFor(s3Env(), "").partLink("originals/m/s", "up&1", 3, ttl));
    expect(url.origin + url.pathname).toBe("https://repetitor.local/s3/files/originals/m/s");
    expect(url.searchParams.get("uploadId")).toBe("up&1");
    expect(url.searchParams.get("partNumber")).toBe("3");
    expect(url.searchParams.get("X-Amz-Expires")).toBe(String(ttl));
  });

  it("falls back to the internal address when there is no public one", async () => {
    const storage = storageFor(s3Env({ S3_PUBLIC_ENDPOINT: undefined }), "");
    expect(new URL(await storage.readLink("k", ttl)).origin).toBe(INTERNAL);
  });
});

describe("files on the S3 server", () => {
  it("checks the size of a file, and gives null for a file that is not there", async () => {
    s3.objects.set("originals/m/s", "hello");
    const store = objectStoreFor(s3Env());
    expect(await store.head("originals/m/s")).toEqual({ size: 5 });
    expect(await store.head("originals/m/none")).toBeNull();
    const [first] = s3.requests;
    expect(first!.url).toBe(`${INTERNAL}/files/originals/m/s`);
    expect(first!.headers.get("authorization")).toContain("Credential=key-id/");
  });

  it("reads a text, and gives null for a file that is not there", async () => {
    s3.objects.set("texts/m/s", "# Заголовок");
    const store = objectStoreFor(s3Env());
    expect(await store.readText("texts/m/s")).toBe("# Заголовок");
    expect(await store.readText("texts/m/none")).toBeNull();
  });

  it("deletes each key with one DeleteObject call, also keys that are not there", async () => {
    const keys = Array.from({ length: 20 }, (_, i) => `originals/m/${i}`);
    for (const key of keys.slice(0, 15)) s3.objects.set(key, "x");
    await objectStoreFor(s3Env()).delete(keys);
    expect(s3.objects.size).toBe(0);
    expect(s3.requests.map((r) => r.method)).toEqual(keys.map(() => "DELETE"));
  });

  it("fails when the server answers with an error", async () => {
    s3.failWith = [403];
    await expect(objectStoreFor(s3Env()).head("k")).rejects.toThrow("S3 head failed: 403");
    s3.failWith = [403];
    await expect(objectStoreFor(s3Env()).delete(["k"])).rejects.toThrow(
      "S3 delete failed: 403 Busy",
    );
  });

  it("tries again after a transient answer", async () => {
    s3.objects.set("k", "abc");
    s3.failWith = [503];
    expect(await objectStoreFor(s3Env()).head("k")).toEqual({ size: 3 });
    expect(s3.requests).toHaveLength(2);
  });
});

describe("an upload in parts on the S3 server", () => {
  it("starts, lists, finishes and cancels an upload", async () => {
    const store = objectStoreFor(s3Env());
    const uploadId = await store.createMultipart("originals/m/s", "video/mp4");
    expect(uploadId).toBe("up&1");
    expect(s3.requests[0]!.method).toBe("POST");
    expect(new URL(s3.requests[0]!.url).searchParams.has("uploads")).toBe(true);
    expect(s3.requests[0]!.headers.get("content-type")).toBe("video/mp4");

    s3.addPart(uploadId, 1, "aaa");
    s3.addPart(uploadId, 2, "bb");
    const parts = await store.listParts("originals/m/s", uploadId);
    expect(parts).toEqual([
      { partNumber: 1, etag: '"etag-1"', size: 3 },
      { partNumber: 2, etag: '"etag-2"', size: 2 },
    ]);

    await store.completeMultipart("originals/m/s", uploadId, parts);
    expect(await store.head("originals/m/s")).toEqual({ size: 5 });
  });

  it("lists every page of parts", async () => {
    s3.pageSize = 2;
    const store = objectStoreFor(s3Env());
    const uploadId = await store.createMultipart("k", "text/plain");
    for (let n = 1; n <= 5; n++) s3.addPart(uploadId, n, "x");
    const parts = await store.listParts("k", uploadId);
    expect(parts.map((p) => p.partNumber)).toEqual([1, 2, 3, 4, 5]);
  });

  it("fails when the server answers 200 with an error to the finish", async () => {
    const store = objectStoreFor(s3Env());
    const uploadId = await store.createMultipart("k", "text/plain");
    await expect(
      store.completeMultipart("k", uploadId, [{ partNumber: 1, etag: '"missing"' }]),
    ).rejects.toThrow("S3 complete of an upload in parts failed: InvalidPart");
  });

  it("cancels an upload, and a second cancel is no error", async () => {
    const store = objectStoreFor(s3Env());
    const uploadId = await store.createMultipart("k", "text/plain");
    await store.abortMultipart("k", uploadId);
    expect(s3.uploads.size).toBe(0);
    await store.abortMultipart("k", uploadId);
  });
});

/** The R2 binding: only the calls the store makes. */
function fakeBucket() {
  const objects = new Map<string, string>();
  const deletes: string[][] = [];
  const bucket = {
    head: async (key: string) => (objects.has(key) ? { size: objects.get(key)!.length } : null),
    get: async (key: string) => (objects.has(key) ? { text: async () => objects.get(key)! } : null),
    delete: async (keys: string[]) => {
      deletes.push(keys);
      for (const key of keys) objects.delete(key);
    },
  };
  return { bucket: bucket as unknown as R2Bucket, objects, deletes };
}

describe("without S3 settings", () => {
  it("keeps the local signed links", async () => {
    const env = { BETTER_AUTH_SECRET: "secret" } as Env;
    const storage = storageFor(env, "http://app:8080", "worker");
    const read = new URL(await storage.readLink("originals/m/s", 60));
    expect(read.origin).toBe("http://app:8080");
    expect(read.pathname).toBe("/storage/originals/m/s");
    expect(Number(read.searchParams.get("expires"))).toBeGreaterThan(Date.now() / 1000);
    expect(read.searchParams.get("sig")).toBeTruthy();
    const write = await storage.writeLink("k", "text/plain", 60);
    expect(write.url).toContain("/storage/k?expires=");
    expect(write.headers).toEqual({ "content-type": "text/plain" });
  });

  it("reads, checks and deletes through the R2 binding", async () => {
    const { bucket, objects, deletes } = fakeBucket();
    objects.set("texts/m/s", "hello");
    const store = objectStoreFor({ BETTER_AUTH_SECRET: "secret", FILES: bucket } as Env);
    expect(await store.head("texts/m/s")).toEqual({ size: 5 });
    expect(await store.head("texts/m/none")).toBeNull();
    expect(await store.readText("texts/m/s")).toBe("hello");
    expect(await store.readText("texts/m/none")).toBeNull();

    const keys = Array.from({ length: 2500 }, (_, i) => `k${i}`);
    await store.delete(keys);
    expect(deletes.map((batch) => batch.length)).toEqual([1000, 1000, 500]);
    expect(s3.requests).toHaveLength(0);
  });

  it("needs S3 settings for an upload in parts", async () => {
    const store = objectStoreFor({ BETTER_AUTH_SECRET: "secret" } as Env);
    await expect(store.createMultipart("k", "text/plain")).rejects.toThrow("needs S3 settings");
  });
});
