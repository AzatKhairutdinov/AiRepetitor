// File storage port: the rest of the code only sees links, and reads, writes and deletes of files.
// With S3 settings: any S3-compatible server (Garage, R2, AWS S3) through presigned links and the S3 API.
// Without them (default, dev and tests): links to this API's /storage route, signed with an HMAC and
// an expiry, and reads and deletes through the R2 binding.
import { AwsClient } from "aws4fetch";
import { Hono } from "hono";
import type { Env } from "./env.ts";

interface WriteLink {
  url: string;
  /** Headers the PUT must carry. */
  headers: Record<string, string>;
}

/** Reads, checks and deletes of files. */
export interface ObjectStore {
  /** The size of the file, or null when there is none. */
  head(key: string): Promise<{ size: number } | null>;
  /** The text of the file, or null when there is none. */
  readText(key: string): Promise<string | null>;
  /** The bytes of the file, or null when there is none. */
  readBytes(key: string): Promise<Uint8Array | null>;
  /** Writes a file from the server; a browser writes through `writeLink`. */
  write(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
  /** Deletes the files; a file that is not there is no error. */
  delete(keys: string[]): Promise<void>;
  /**
   * Deletes every file under the prefix and aborts every unfinished upload in parts under it. The
   * R2 binding of dev and tests takes no upload in parts, so it only deletes files.
   */
  deletePrefix(prefix: string): Promise<void>;
}

/**
 * A call of an upload in parts that the browser makes itself: the plugin of the upload window creates,
 * lists, sends and completes the parts at the S3 server, and the API only signs each call.
 */
export type UploadCall =
  | { operation: "create"; contentType: string }
  | { operation: "listParts" | "complete" | "abort"; uploadId: string }
  | { operation: "uploadPart"; uploadId: string; partNumber: number };

export interface Storage extends ObjectStore {
  writeLink(key: string, contentType: string, ttlSeconds: number): Promise<WriteLink>;
  readLink(key: string, ttlSeconds: number): Promise<string>;
  /** The signed request of one call of an upload in parts, for the file at `key` only. Needs S3 settings. */
  signUpload(key: string, call: UploadCall, ttlSeconds: number): Promise<WriteLink>;
}

/** Who opens the links: the browser uses the public address of the S3 server, the worker the internal one. */
export type LinkAudience = "browser" | "worker";

const DEFAULT_BUCKET = "airepetitor-files";
/** DeleteObject calls in flight at once. */
const DELETE_CONCURRENCY = 8;
/** R2 deletes up to 1000 keys per call. */
const R2_DELETE_BATCH = 1000;
/** A transient answer (429, 5xx) is tried again this many times. */
const S3_RETRIES = 3;

export interface S3Settings {
  /** Where the API and the worker reach the server. */
  endpoint: string;
  /** Where the browser reaches the server; the endpoint when not set. */
  publicEndpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
}

/** The S3 settings, from the generic names or, as a fallback, the old R2 names; null when there are none. */
export function s3Settings(env: Env): S3Settings | null {
  const endpoint =
    env.S3_ENDPOINT ??
    (env.R2_ACCOUNT_ID ? `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com` : undefined);
  const accessKeyId = env.S3_ACCESS_KEY_ID ?? env.R2_ACCESS_KEY_ID;
  const secretAccessKey = env.S3_SECRET_ACCESS_KEY ?? env.R2_SECRET_ACCESS_KEY;
  if (!endpoint || !accessKeyId || !secretAccessKey) return null;
  const bare = (address: string) => address.replace(/\/+$/, "");
  return {
    endpoint: bare(endpoint),
    publicEndpoint: bare(env.S3_PUBLIC_ENDPOINT ?? endpoint),
    region: env.S3_REGION ?? "auto",
    bucket: env.S3_BUCKET ?? env.R2_BUCKET ?? DEFAULT_BUCKET,
    accessKeyId,
    secretAccessKey,
  };
}

/** Links with the S3 server when S3 settings are set, local signed links otherwise. */
export function storageFor(env: Env, origin: string, audience: LinkAudience = "browser"): Storage {
  const s3 = s3Settings(env);
  if (s3) return s3Storage(s3, audience === "worker" ? s3.endpoint : s3.publicEndpoint);
  return localSignedStorage(env, origin);
}

/** Reads, checks and deletes of files. It needs no links, so no address. */
export function objectStoreFor(env: Env): ObjectStore {
  const s3 = s3Settings(env);
  return s3 ? s3Storage(s3, s3.endpoint) : bindingStore(env);
}

// --- S3 ----------------------------------------------------------------------------------------

const unescapeXml = (text: string) =>
  text
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&amp;", "&");

/** The text of the first `<name>` element of a small XML answer. */
const xmlText = (xml: string, name: string) => {
  const found = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(xml);
  return found ? unescapeXml(found[1]!) : undefined;
};

/** Every `<name>` element of a list answer. */
const xmlElements = (xml: string, name: string) =>
  xml.match(new RegExp(`<${name}>[\\s\\S]*?</${name}>`, "g")) ?? [];

const encodeKey = (key: string) => key.split("/").map(encodeURIComponent).join("/");

/** The calls of this API go to the internal endpoint; the links point at `linkBase`. */
function s3Storage(s: S3Settings, linkBase: string): Storage {
  const client = new AwsClient({
    service: "s3",
    region: s.region,
    accessKeyId: s.accessKeyId,
    secretAccessKey: s.secretAccessKey,
    retries: S3_RETRIES,
  });
  const address = (base: string, key: string, query: Record<string, string> = {}) => {
    // An empty key is the bucket itself, for the lists.
    const url = new URL(`${base}/${s.bucket}${key ? `/${encodeKey(key)}` : ""}`);
    for (const [name, value] of Object.entries(query)) url.searchParams.set(name, value);
    return url.toString();
  };
  const call = (key: string, init: RequestInit, query?: Record<string, string>) =>
    client.fetch(address(s.endpoint, key, query), init);
  const fail = async (what: string, res: Response): Promise<never> => {
    const code = xmlText(await res.text().catch(() => ""), "Code");
    throw new Error(`S3 ${what} failed: ${res.status}${code ? ` ${code}` : ""}`);
  };
  const signedLink = async (
    method: "GET" | "PUT" | "POST" | "DELETE",
    key: string,
    ttl: number,
    query: Record<string, string>,
    headers: Record<string, string> = {},
  ) => {
    // A proxy in front of the server may remove a path prefix of `linkBase` (Caddy removes "/s3",
    // ADR 0014), so the server sees the path without it. The signature covers the path the server
    // sees: sign for the address without the prefix, then add the prefix to the link.
    const { origin, pathname } = new URL(linkBase);
    const prefix = pathname.replace(/\/+$/, "");
    const signed = await client.sign(
      new Request(address(origin, key, { ...query, "X-Amz-Expires": String(ttl) }), {
        method,
        headers,
      }),
      { aws: { signQuery: true, allHeaders: Object.keys(headers).length > 0 } },
    );
    const link = signed.url.toString();
    return `${origin}${prefix}${link.slice(origin.length)}`;
  };

  const remove = async (keys: string[]) => {
    for (let i = 0; i < keys.length; i += DELETE_CONCURRENCY) {
      await Promise.all(
        keys.slice(i, i + DELETE_CONCURRENCY).map(async (key) => {
          const res = await call(key, { method: "DELETE" });
          if (!res.ok && res.status !== 404) await fail("delete", res);
          await res.body?.cancel();
        }),
      );
    }
  };
  const list = async (query: Record<string, string>) => {
    const res = await call("", { method: "GET" }, query);
    if (!res.ok) return fail("list", res);
    return res.text();
  };
  // An upload that is gone already answers 404: it was aborted or completed meanwhile.
  const abortUploads = async (prefix: string) => {
    let marker: Record<string, string> | null = {};
    while (marker) {
      const page: string = await list({ uploads: "", prefix, ...marker });
      for (const upload of xmlElements(page, "Upload")) {
        const res = await call(
          xmlText(upload, "Key")!,
          { method: "DELETE" },
          { uploadId: xmlText(upload, "UploadId")! },
        );
        if (!res.ok && res.status !== 404) await fail("abort", res);
        await res.body?.cancel();
      }
      marker =
        xmlText(page, "IsTruncated") === "true"
          ? {
              "key-marker": xmlText(page, "NextKeyMarker")!,
              "upload-id-marker": xmlText(page, "NextUploadIdMarker")!,
            }
          : null;
    }
  };

  return {
    async head(key) {
      const res = await call(key, { method: "HEAD" });
      if (res.status === 404) return null;
      if (!res.ok) return fail("head", res);
      return { size: Number(res.headers.get("content-length")) };
    },
    async readText(key) {
      const res = await call(key, { method: "GET" });
      if (res.status === 404) {
        await res.body?.cancel();
        return null;
      }
      if (!res.ok) return fail("read", res);
      return res.text();
    },
    async readBytes(key) {
      const res = await call(key, { method: "GET" });
      if (res.status === 404) {
        await res.body?.cancel();
        return null;
      }
      if (!res.ok) return fail("read", res);
      return new Uint8Array(await res.arrayBuffer());
    },
    async write(key, bytes, contentType) {
      const res = await call(key, {
        method: "PUT",
        // A copy: by its type, fetch takes no view of a buffer that may be shared.
        body: new Uint8Array(bytes),
        headers: { "content-type": contentType },
      });
      if (!res.ok) await fail("write", res);
      await res.body?.cancel();
    },
    delete: remove,
    async deletePrefix(prefix) {
      // Uploads first: one that completes meanwhile leaves a file that the list below finds.
      await abortUploads(prefix);
      let next: Record<string, string> | null = {};
      while (next) {
        const page: string = await list({ "list-type": "2", prefix, ...next });
        await remove(xmlElements(page, "Contents").map((found) => xmlText(found, "Key")!));
        next =
          xmlText(page, "IsTruncated") === "true"
            ? { "continuation-token": xmlText(page, "NextContinuationToken")! }
            : null;
      }
    },

    async writeLink(key, contentType, ttl) {
      const headers = { "content-type": contentType };
      return { url: await signedLink("PUT", key, ttl, {}, headers), headers };
    },
    readLink: (key, ttl) => signedLink("GET", key, ttl, {}),
    async signUpload(key, request, ttl) {
      // The headers are signed with the link; the browser must send them as they are.
      const sign = async (
        method: "GET" | "PUT" | "POST" | "DELETE",
        query: Record<string, string>,
        headers: Record<string, string> = {},
      ) => ({ url: await signedLink(method, key, ttl, query, headers), headers });
      switch (request.operation) {
        case "create":
          return sign("POST", { uploads: "" }, { "content-type": request.contentType });
        case "listParts":
          return sign("GET", { uploadId: request.uploadId });
        case "uploadPart":
          return sign("PUT", {
            uploadId: request.uploadId,
            partNumber: String(request.partNumber),
          });
        case "complete":
          return sign("POST", { uploadId: request.uploadId });
        case "abort":
          return sign("DELETE", { uploadId: request.uploadId });
      }
    },
  };
}

// --- The R2 binding ------------------------------------------------------------------------------

/** Reads, checks and deletes through the R2 binding. It reads `env.FILES` on each call, so a test can swap it. */
function bindingStore(env: Env): ObjectStore {
  return {
    async head(key) {
      const object = await env.FILES.head(key);
      return object ? { size: object.size } : null;
    },
    async readText(key) {
      const object = await env.FILES.get(key);
      return object ? object.text() : null;
    },
    async readBytes(key) {
      const object = await env.FILES.get(key);
      return object ? new Uint8Array(await object.arrayBuffer()) : null;
    },
    async write(key, bytes, contentType) {
      await env.FILES.put(key, bytes, { httpMetadata: { contentType } });
    },
    async delete(keys) {
      for (let i = 0; i < keys.length; i += R2_DELETE_BATCH)
        await env.FILES.delete(keys.slice(i, i + R2_DELETE_BATCH));
    },
    async deletePrefix(prefix) {
      let cursor: string | undefined;
      do {
        const page = await env.FILES.list({ prefix, ...(cursor ? { cursor } : {}) });
        // A page holds at most 1000 keys, as many as one delete takes.
        if (page.objects.length > 0) await env.FILES.delete(page.objects.map((o) => o.key));
        cursor = page.truncated ? page.cursor : undefined;
      } while (cursor);
    },
  };
}

// --- Local signed links ------------------------------------------------------

const encoder = new TextEncoder();

async function hmac(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(`storage:${secret}`),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(message)));
  return btoa(String.fromCharCode(...mac))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

const payload = (method: string, key: string, expires: number) => `${method}\n${key}\n${expires}`;

function localSignedStorage(env: Env, origin: string): Storage {
  const secret = env.BETTER_AUTH_SECRET;
  const link = async (method: "GET" | "PUT", key: string, ttl: number) => {
    const expires = Math.floor(Date.now() / 1000) + ttl;
    const sig = await hmac(secret, payload(method, key, expires));
    return `${origin}/storage/${key}?expires=${expires}&sig=${sig}`;
  };
  return {
    ...bindingStore(env),
    async writeLink(key, contentType, ttl) {
      return { url: await link("PUT", key, ttl), headers: { "content-type": contentType } };
    },
    readLink: (key, ttl) => link("GET", key, ttl),
    signUpload: async () => {
      throw new Error("An upload in parts needs S3 settings");
    },
  };
}

/** Constant-time comparison of two strings. */
export function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** R2 needs a body of known length: workerd's FixedLengthStream, or a buffer under Node tests. */
async function knownLengthBody(request: Request, length: number) {
  if (typeof FixedLengthStream === "undefined") return request.arrayBuffer();
  const fixed = new FixedLengthStream(length);
  void request.body!.pipeTo(fixed.writable);
  return fixed.readable;
}

/**
 * The local stand-in for R2's presigned links. Not part of the product API (no TypeSpec):
 * it carries raw file bytes and mirrors what R2 does for a presigned PUT or GET.
 */
export const localStorageRoutes = new Hono<{ Bindings: Env }>();

localStorageRoutes.on(["GET", "PUT"], "/storage/:key{.+}", async (c) => {
  const key = c.req.param("key");
  const expires = Number(c.req.query("expires"));
  const sig = c.req.query("sig") ?? "";
  const method = c.req.method as "GET" | "PUT";
  if (!Number.isFinite(expires) || expires < Date.now() / 1000) return c.text("Link expired", 403);
  if (!sameText(sig, await hmac(c.env.BETTER_AUTH_SECRET, payload(method, key, expires)))) {
    return c.text("Bad signature", 403);
  }
  if (method === "PUT") {
    const length = Number(c.req.header("content-length"));
    if (!c.req.raw.body || !Number.isFinite(length)) return c.text("Content-Length required", 411);
    await c.env.FILES.put(key, await knownLengthBody(c.req.raw, length), {
      httpMetadata: { contentType: c.req.header("content-type") ?? "application/octet-stream" },
    });
    return c.body(null, 200);
  }
  // ffprobe and ffmpeg seek in recordings with Range requests, as R2 serves them.
  const range = parseRange(c.req.header("range"));
  const object = await c.env.FILES.get(key, range ? { range } : {});
  if (!object) return c.text("Not found", 404);
  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set("accept-ranges", "bytes");
  const served = object.range as { offset?: number; length?: number; suffix?: number } | undefined;
  if (range && served && "body" in object) {
    const offset =
      served.suffix !== undefined ? Math.max(0, object.size - served.suffix) : (served.offset ?? 0);
    const length = Math.min(served.length ?? object.size - offset, object.size - offset);
    headers.set("content-length", String(length));
    headers.set("content-range", `bytes ${offset}-${offset + length - 1}/${object.size}`);
    return new Response(object.body, { status: 206, headers });
  }
  headers.set("content-length", String(object.size));
  return new Response("body" in object ? object.body : null, { headers });
});

/** One `bytes=` range as R2 takes it; anything else serves the whole object. */
function parseRange(header: string | undefined): R2Range | undefined {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header?.trim() ?? "");
  if (!m || (m[1] === "" && m[2] === "")) return undefined;
  if (m[1] === "") return { suffix: Number(m[2]) };
  const offset = Number(m[1]);
  return m[2] === "" ? { offset } : { offset, length: Number(m[2]) - offset + 1 };
}
