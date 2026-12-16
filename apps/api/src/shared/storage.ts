// File storage port: the rest of the code only sees links, and reads, checks and deletes of files.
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

/** A part of an upload in parts, as the server lists it. */
export interface UploadedPart {
  partNumber: number;
  etag: string;
  size: number;
}

/** Reads, checks and deletes of files, and the calls of an upload in parts. */
export interface ObjectStore {
  /** The size of the file, or null when there is none. */
  head(key: string): Promise<{ size: number } | null>;
  /** The text of the file, or null when there is none. */
  readText(key: string): Promise<string | null>;
  /** Deletes the files; a file that is not there is no error. */
  delete(keys: string[]): Promise<void>;
  /** Starts an upload in parts and returns its id. Needs S3 settings. */
  createMultipart(key: string, contentType: string): Promise<string>;
  /** The parts the server has for the upload, by part number. Needs S3 settings. */
  listParts(key: string, uploadId: string): Promise<UploadedPart[]>;
  /** Joins the parts into the file. Needs S3 settings. */
  completeMultipart(
    key: string,
    uploadId: string,
    parts: Pick<UploadedPart, "partNumber" | "etag">[],
  ): Promise<void>;
  /** Drops the upload and its parts. Needs S3 settings. */
  abortMultipart(key: string, uploadId: string): Promise<void>;
}

export interface Storage extends ObjectStore {
  writeLink(key: string, contentType: string, ttlSeconds: number): Promise<WriteLink>;
  readLink(key: string, ttlSeconds: number): Promise<string>;
  /** A link for the PUT of one part of an upload in parts. Needs S3 settings. */
  partLink(key: string, uploadId: string, partNumber: number, ttlSeconds: number): Promise<string>;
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

const escapeXml = (text: string) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

/** The inner text of every `<name>` element of a small XML answer. */
const xmlBlocks = (xml: string, name: string) =>
  [...xml.matchAll(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`, "g"))].map((m) => m[1]!);

const xmlText = (xml: string, name: string) => {
  const [block] = xmlBlocks(xml, name);
  return block === undefined ? undefined : unescapeXml(block);
};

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
    const url = new URL(`${base}/${s.bucket}/${encodeKey(key)}`);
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
    method: "GET" | "PUT",
    key: string,
    ttl: number,
    query: Record<string, string>,
    headers: Record<string, string> = {},
  ) => {
    const signed = await client.sign(
      new Request(address(linkBase, key, { ...query, "X-Amz-Expires": String(ttl) }), {
        method,
        headers,
      }),
      { aws: { signQuery: true, allHeaders: Object.keys(headers).length > 0 } },
    );
    return signed.url.toString();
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
    async delete(keys) {
      for (let i = 0; i < keys.length; i += DELETE_CONCURRENCY) {
        await Promise.all(
          keys.slice(i, i + DELETE_CONCURRENCY).map(async (key) => {
            const res = await call(key, { method: "DELETE" });
            if (!res.ok && res.status !== 404) await fail("delete", res);
            await res.body?.cancel();
          }),
        );
      }
    },

    async createMultipart(key, contentType) {
      const res = await call(
        key,
        { method: "POST", headers: { "content-type": contentType } },
        { uploads: "" },
      );
      if (!res.ok) return fail("create of an upload in parts", res);
      const uploadId = xmlText(await res.text(), "UploadId");
      if (!uploadId) throw new Error("S3 create of an upload in parts gave no upload id");
      return uploadId;
    },
    async listParts(key, uploadId) {
      const parts: UploadedPart[] = [];
      let marker = "0";
      for (;;) {
        const res = await call(key, { method: "GET" }, { uploadId, "part-number-marker": marker });
        if (!res.ok) return fail("list of parts", res);
        const xml = await res.text();
        for (const block of xmlBlocks(xml, "Part")) {
          parts.push({
            partNumber: Number(xmlText(block, "PartNumber")),
            etag: xmlText(block, "ETag") ?? "",
            size: Number(xmlText(block, "Size")),
          });
        }
        const next = xmlText(xml, "NextPartNumberMarker");
        if (xmlText(xml, "IsTruncated") !== "true" || !next) return parts;
        marker = next;
      }
    },
    async completeMultipart(key, uploadId, parts) {
      const body =
        "<CompleteMultipartUpload>" +
        parts
          .map(
            (p) =>
              `<Part><PartNumber>${p.partNumber}</PartNumber><ETag>${escapeXml(p.etag)}</ETag></Part>`,
          )
          .join("") +
        "</CompleteMultipartUpload>";
      const res = await call(
        key,
        { method: "POST", headers: { "content-type": "application/xml" }, body },
        { uploadId },
      );
      if (!res.ok) return fail("complete of an upload in parts", res);
      // S3 can answer 200 and still carry an error in the body.
      const answer = await res.text();
      if (/<Error>/.test(answer)) {
        throw new Error(
          `S3 complete of an upload in parts failed: ${xmlText(answer, "Code") ?? ""}`,
        );
      }
    },
    async abortMultipart(key, uploadId) {
      const res = await call(key, { method: "DELETE" }, { uploadId });
      if (!res.ok && res.status !== 404) await fail("abort of an upload in parts", res);
      await res.body?.cancel();
    },

    async writeLink(key, contentType, ttl) {
      const headers = { "content-type": contentType };
      return { url: await signedLink("PUT", key, ttl, {}, headers), headers };
    },
    readLink: (key, ttl) => signedLink("GET", key, ttl, {}),
    partLink: (key, uploadId, partNumber, ttl) =>
      signedLink("PUT", key, ttl, { uploadId, partNumber: String(partNumber) }),
  };
}

// --- The R2 binding ------------------------------------------------------------------------------

const needsS3 = async (): Promise<never> => {
  throw new Error("An upload in parts needs S3 settings");
};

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
    async delete(keys) {
      for (let i = 0; i < keys.length; i += R2_DELETE_BATCH)
        await env.FILES.delete(keys.slice(i, i + R2_DELETE_BATCH));
    },
    createMultipart: needsS3,
    listParts: needsS3,
    completeMultipart: needsS3,
    abortMultipart: needsS3,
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
    partLink: needsS3,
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
