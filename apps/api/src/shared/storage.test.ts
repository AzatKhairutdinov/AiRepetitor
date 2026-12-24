import { AwsClient } from "aws4fetch";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Env } from "./env.ts";
import { FakeS3 } from "./fakeS3.testing.ts";
import { type UploadCall, objectStoreFor, s3Settings, storageFor } from "./storage.ts";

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

  it("signs the browser's link for the path without the proxy prefix", async () => {
    // Caddy removes "/s3" before Garage sees the request, so Garage checks the signature of "/files/...".
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-12-16T12:00:00Z"));
      const storage = storageFor(s3Env(), "");
      const link = new URL(await storage.readLink("texts/m/s", ttl));
      expect(link.pathname).toBe("/s3/files/texts/m/s");

      const client = new AwsClient({
        service: "s3",
        region: "garage",
        accessKeyId: "key-id",
        secretAccessKey: "key-secret",
      });
      const seen = await client.sign(
        new Request(`https://repetitor.local/files/texts/m/s?X-Amz-Expires=${ttl}`),
        { aws: { signQuery: true } },
      );
      expect(link.searchParams.get("X-Amz-Signature")).toBe(
        new URL(seen.url).searchParams.get("X-Amz-Signature"),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the signed path when the public address has no prefix", async () => {
    const storage = storageFor(s3Env({ S3_PUBLIC_ENDPOINT: "https://files.example.com/" }), "");
    const read = new URL(await storage.readLink("a b/c", ttl));
    expect(read.origin).toBe("https://files.example.com");
    expect(read.pathname).toBe("/files/a%20b/c");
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

  it("signs each call of an upload in parts for the file at its key only", async () => {
    const storage = storageFor(s3Env(), "");
    const key = "originals/m/s";
    const signed = async (call: UploadCall) => {
      const { url, headers } = await storage.signUpload(key, call, ttl);
      const link = new URL(url);
      expect(link.origin + link.pathname).toBe("https://repetitor.local/s3/files/originals/m/s");
      expect(link.searchParams.get("X-Amz-Expires")).toBe(String(ttl));
      expect(link.searchParams.get("X-Amz-Signature")).toBeTruthy();
      return { link, headers };
    };

    const create = await signed({ operation: "create", contentType: "video/mp4" });
    expect(create.link.searchParams.has("uploads")).toBe(true);
    expect(create.headers).toEqual({ "content-type": "video/mp4" });
    expect(create.link.searchParams.get("X-Amz-SignedHeaders")).toContain("content-type");

    const list = await signed({ operation: "listParts", uploadId: "up&1" });
    expect(list.link.searchParams.get("uploadId")).toBe("up&1");
    expect(list.headers).toEqual({});

    const part = await signed({ operation: "uploadPart", uploadId: "up&1", partNumber: 3 });
    expect(part.link.searchParams.get("uploadId")).toBe("up&1");
    expect(part.link.searchParams.get("partNumber")).toBe("3");

    const complete = await signed({ operation: "complete", uploadId: "up&1" });
    expect(complete.link.searchParams.get("uploadId")).toBe("up&1");
    expect(complete.link.searchParams.has("partNumber")).toBe(false);

    const abort = await signed({ operation: "abort", uploadId: "up&1" });
    expect(abort.link.searchParams.get("uploadId")).toBe("up&1");
  });

  it("signs a different request for each operation", async () => {
    const storage = storageFor(s3Env(), "");
    const signatures = await Promise.all(
      (
        [
          { operation: "listParts", uploadId: "u" },
          { operation: "complete", uploadId: "u" },
          { operation: "abort", uploadId: "u" },
          { operation: "uploadPart", uploadId: "u", partNumber: 1 },
          { operation: "uploadPart", uploadId: "u", partNumber: 2 },
        ] satisfies UploadCall[]
      ).map(async (call) =>
        new URL((await storage.signUpload("k", call, ttl)).url).searchParams.get("X-Amz-Signature"),
      ),
    );
    expect(new Set(signatures).size).toBe(signatures.length);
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

  it("writes a file from the server, and reads its bytes", async () => {
    const store = objectStoreFor(s3Env());
    await store.write("pictures/p.jpg", new TextEncoder().encode("jpeg"), "image/jpeg");
    expect(s3.requests[0]!.headers.get("content-type")).toBe("image/jpeg");
    expect(await store.readBytes("pictures/p.jpg")).toEqual(new TextEncoder().encode("jpeg"));
    expect(await store.readBytes("pictures/none.jpg")).toBeNull();
    s3.failWith = [403];
    await expect(store.write("k", new Uint8Array(), "image/jpeg")).rejects.toThrow(
      "S3 write failed: 403 Busy",
    );
  });

  it("deletes each key with one DeleteObject call, also keys that are not there", async () => {
    const keys = Array.from({ length: 20 }, (_, i) => `originals/m/${i}`);
    for (const key of keys.slice(0, 15)) s3.objects.set(key, "x");
    await objectStoreFor(s3Env()).delete(keys);
    expect(s3.objects.size).toBe(0);
    expect(s3.requests.map((r) => r.method)).toEqual(keys.map(() => "DELETE"));
  });

  it("deletes the files and aborts the unfinished uploads under a prefix, page by page", async () => {
    s3.pageSize = 2;
    for (const i of [1, 2, 3, 4, 5]) {
      s3.objects.set(`originals/m/${i}`, "x");
      s3.uploads.set(`up&${i}`, `originals/m/${i}`);
    }
    s3.objects.set("originals/mm/1", "x");
    s3.uploads.set("other", "originals/mm/1");

    await objectStoreFor(s3Env()).deletePrefix("originals/m/");

    expect([...s3.objects.keys()]).toEqual(["originals/mm/1"]);
    expect([...s3.uploads.keys()]).toEqual(["other"]);
    const [first] = s3.requests;
    expect(new URL(first!.url).pathname).toBe("/files");
    expect(new URL(first!.url).searchParams.get("prefix")).toBe("originals/m/");
  });

  it("takes an upload that is gone already as aborted", async () => {
    s3.uploads.set("u", "originals/m/1");
    // Aborted or completed between the list and the abort.
    vi.stubGlobal("fetch", async (request: Request) => {
      if (request.method === "DELETE") s3.uploads.clear();
      return s3.handle(request);
    });
    await objectStoreFor(s3Env()).deletePrefix("originals/m/");
    expect(s3.requests.map((r) => r.method)).toEqual(["GET", "DELETE", "GET"]);
  });

  it("fails when a list or an abort of a prefix answers with an error", async () => {
    const store = objectStoreFor(s3Env());
    s3.failWith = [403];
    await expect(store.deletePrefix("originals/m/")).rejects.toThrow("S3 list failed: 403 Busy");
    s3.uploads.set("u", "originals/m/1");
    vi.stubGlobal("fetch", async (request: Request) => {
      if (request.method === "DELETE") s3.failWith = [403];
      return s3.handle(request);
    });
    await expect(store.deletePrefix("originals/m/")).rejects.toThrow("S3 abort failed: 403 Busy");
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
    // Pages of 2 keys; the cursor is the last key of the page before.
    list: async ({ prefix, cursor = "" }: { prefix: string; cursor?: string }) => {
      const keys = [...objects.keys()].filter((k) => k.startsWith(prefix) && k > cursor).sort();
      const page = keys.slice(0, 2);
      return {
        objects: page.map((key) => ({ key })),
        truncated: keys.length > page.length,
        cursor: page.at(-1),
      };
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

  it("deletes the files under a prefix through the R2 binding, page by page", async () => {
    const { bucket, objects } = fakeBucket();
    for (const i of [1, 2, 3, 4, 5]) objects.set(`originals/m/${i}`, "x");
    objects.set("originals/mm/1", "x");
    const store = objectStoreFor({ BETTER_AUTH_SECRET: "secret", FILES: bucket } as Env);
    await store.deletePrefix("originals/m/");
    expect([...objects.keys()]).toEqual(["originals/mm/1"]);
  });

  it("writes and reads bytes through the R2 binding", async () => {
    const put = vi.fn(async () => {});
    const bytes = new Uint8Array([255, 216, 255]);
    const bucket = { put, get: async () => ({ arrayBuffer: async () => bytes.buffer }) };
    const store = objectStoreFor({ BETTER_AUTH_SECRET: "secret", FILES: bucket } as never);
    await store.write("pictures/p.jpg", bytes, "image/jpeg");
    expect(put).toHaveBeenCalledWith("pictures/p.jpg", bytes, {
      httpMetadata: { contentType: "image/jpeg" },
    });
    expect(await store.readBytes("pictures/p.jpg")).toEqual(bytes);
  });

  it("needs S3 settings for an upload in parts", async () => {
    const storage = storageFor({ BETTER_AUTH_SECRET: "secret" } as Env, "http://app:8080");
    await expect(
      storage.signUpload("k", { operation: "complete", uploadId: "u" }, 60),
    ).rejects.toThrow("needs S3 settings");
  });
});
