// The real-stack check of file links (ADR 0014). It runs inside the throwaway network of
// deploy/compose.s3-check.yaml (`mise run check:s3-stack`), next to the real Caddy and the real Garage.
// The storage service of the API signs the links; the requests go to the proxy address with the "/s3"
// prefix, as the browser sends them. The unit tests use a fake S3 server and cannot see a signature
// that Garage refuses, or an answer that the upload plugin of the browser cannot take: this check can.
import { randomBytes } from "node:crypto";
import type { Env } from "../apps/api/src/shared/env.ts";
import { type UploadCall, objectStoreFor, storageFor } from "../apps/api/src/shared/storage.ts";
// Not through the scope's index.ts: that one exports the screens, which Node cannot load.
import {
  type UploadApi,
  createUploadSession,
  loadSender,
} from "../apps/web/src/scopes/intake/upload.ts";
import { presignGet } from "./s3-presign.ts";

const need = (name: string) => {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name}`);
  return value;
};

const env = {
  BETTER_AUTH_SECRET: "s3-stack-check",
  S3_ENDPOINT: need("S3_ENDPOINT"),
  S3_PUBLIC_ENDPOINT: need("S3_PUBLIC_ENDPOINT"),
  S3_REGION: need("S3_REGION"),
  S3_BUCKET: need("S3_BUCKET"),
  S3_ACCESS_KEY_ID: need("S3_ACCESS_KEY_ID"),
  S3_SECRET_ACCESS_KEY: need("S3_SECRET_ACCESS_KEY"),
} as Env;

/** The storage service as the API builds it; the origin is only for the local links, which S3 settings replace. */
const browser = storageFor(env, "http://api.invalid", "browser");
const worker = storageFor(env, "http://api.invalid", "worker");
const objects = objectStoreFor(env);

const TTL = 300;
const MIB = 1024 * 1024;
const OCTETS = "application/octet-stream";
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function assert(condition: boolean, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

/** The server answered 2xx, and the answer has no S3 error inside. */
async function okText(what: string, res: Response) {
  const text = await res.text();
  assert(res.ok && !text.includes("<Error>"), `${what}: ${res.status} ${text.slice(0, 300)}`);
  return text;
}

/** Read the text of an answer only when the answer failed: a good answer keeps its body for the bytes. */
async function assertOk(what: string, res: Response) {
  if (!res.ok) throw new Error(`${what}: ${res.status} ${(await res.text()).slice(0, 300)}`);
}

async function bytesOf(what: string, res: Response) {
  await assertOk(what, res);
  return Buffer.from(await res.arrayBuffer());
}

async function waitUntil(what: string, probe: () => Promise<boolean>) {
  const until = Date.now() + 120_000;
  let last = "no answer yet";
  while (Date.now() < until) {
    try {
      if (await probe()) return;
    } catch (error) {
      last = String(error);
    }
    await sleep(1000);
  }
  throw new Error(`${what}: not ready after 120 s (${last})`);
}

async function step(name: string, run: () => Promise<void>) {
  await run();
  console.log(`ok: ${name}`);
}

/** The XML of an upload in parts needs the id of the upload. */
async function createUpload(key: string) {
  const call = await browser.signUpload(key, { operation: "create", contentType: OCTETS }, TTL);
  const text = await okText(
    "create",
    await fetch(call.url, { method: "POST", headers: call.headers }),
  );
  const uploadId = /<UploadId>([^<]+)<\/UploadId>/.exec(text)?.[1];
  assert(uploadId !== undefined, `create: no upload id in ${text.slice(0, 300)}`);
  return uploadId;
}

async function uploadPart(key: string, uploadId: string, partNumber: number, body: Buffer) {
  const call = await browser.signUpload(
    key,
    { operation: "uploadPart", uploadId, partNumber },
    TTL,
  );
  const res = await fetch(call.url, {
    method: "PUT",
    headers: call.headers,
    body: new Uint8Array(body),
  });
  await okText(`part ${partNumber}`, res);
  const etag = res.headers.get("etag");
  assert(etag !== null, `part ${partNumber}: no ETag`);
  return etag;
}

/** The part of the browser's XMLHttpRequest that the upload plugin uses, over `fetch`. */
class FetchXhr {
  static readonly DONE = 4;
  readyState = 0;
  status = 0;
  statusText = "";
  responseText = "";
  withCredentials = false;
  upload = {};
  onload?: () => void;
  onerror?: () => void;
  private method = "GET";
  private url = "";
  private readonly headers = new Headers();
  private answered = new Headers();
  private readonly aborter = new AbortController();

  open(method: string, url: string) {
    this.method = method;
    this.url = url;
  }
  setRequestHeader(name: string, value: string) {
    this.headers.set(name, value);
  }
  getResponseHeader(name: string) {
    return this.answered.get(name);
  }
  abort() {
    this.aborter.abort();
  }
  send(body?: Blob | string | null) {
    void fetch(this.url, {
      method: this.method,
      headers: this.headers,
      body: body ?? null,
      signal: this.aborter.signal,
    })
      .then(async (res) => {
        this.responseText = await res.text();
        this.answered = res.headers;
        this.status = res.status;
        this.statusText = res.statusText;
        this.readyState = FetchXhr.DONE;
        this.onload?.();
      })
      .catch(() => {
        this.readyState = FetchXhr.DONE;
        this.onerror?.();
      });
  }
}

async function main() {
  await waitUntil("the file store", async () => (await objects.head("probe")) === null);
  await waitUntil("the proxy", async () => {
    await fetch(await browser.readLink("probe", TTL));
    return true;
  });

  // The key of the first file is also read by the control steps at the end.
  const file = randomBytes(2048);
  const fileKey = "check/write-link.bin";
  await step(
    "a browser write link stores a file, a browser read link returns its bytes",
    async () => {
      const link = await browser.writeLink(fileKey, OCTETS, TTL);
      await okText(
        "write",
        await fetch(link.url, { method: "PUT", headers: link.headers, body: file }),
      );
      const read = await bytesOf("read", await fetch(await browser.readLink(fileKey, TTL)));
      assert(read.equals(file), "read: the bytes differ from the bytes written");
    },
  );

  // Garage takes parts of any size but the last one from 5 MiB, as S3 does; use that to be safe.
  const parts = [randomBytes(5 * MIB), randomBytes(1024)];
  const partsKey = "check/upload-in-parts.bin";
  await step("an upload in parts runs from start to end, then the file reads back", async () => {
    const uploadId = await createUpload(partsKey);
    const etags: string[] = [];
    for (const [index, body] of parts.entries())
      etags.push(await uploadPart(partsKey, uploadId, index + 1, body));

    const list = await browser.signUpload(partsKey, { operation: "listParts", uploadId }, TTL);
    const listed = await okText("list parts", await fetch(list.url));
    for (const number of [1, 2]) {
      assert(
        listed.includes(`<PartNumber>${number}</PartNumber>`),
        `list parts: part ${number} is missing`,
      );
    }

    const done = await browser.signUpload(partsKey, { operation: "complete", uploadId }, TTL);
    const body = `<CompleteMultipartUpload>${etags
      .map(
        (etag, index) => `<Part><PartNumber>${index + 1}</PartNumber><ETag>${etag}</ETag></Part>`,
      )
      .join("")}</CompleteMultipartUpload>`;
    await okText(
      "complete",
      await fetch(done.url, { method: "POST", headers: done.headers, body }),
    );

    const read = await bytesOf("read", await fetch(await browser.readLink(partsKey, TTL)));
    assert(read.equals(Buffer.concat(parts)), "read: the bytes differ from the parts sent");
  });

  await step("an upload in parts that is aborted leaves no file", async () => {
    const key = "check/upload-aborted.bin";
    const uploadId = await createUpload(key);
    await uploadPart(key, uploadId, 1, parts[1]!);
    const abort = await browser.signUpload(key, { operation: "abort", uploadId }, TTL);
    const res = await fetch(abort.url, { method: "DELETE" });
    await assertOk("abort", res);
    assert((await objects.head(key)) === null, "abort: a file exists");
  });

  // The delete of an uploading Material: only the real store shows whether it lists and aborts.
  await step("a delete by prefix removes the files and the unfinished uploads", async () => {
    const stored = "check/removed/stored.bin";
    const other = "check/removed-not.bin";
    for (const key of [stored, other]) {
      const { url, headers } = await browser.writeLink(key, OCTETS, TTL);
      await assertOk("put", await fetch(url, { method: "PUT", headers, body: "kept or removed" }));
    }
    const key = "check/removed/unfinished.bin";
    const uploadId = await createUpload(key);
    await uploadPart(key, uploadId, 1, parts[1]!);

    await objects.deletePrefix("check/removed/");

    const list = await browser.signUpload(key, { operation: "listParts", uploadId }, TTL);
    const res = await fetch(list.url);
    assert(res.status === 404, `delete by prefix: the upload answers ${res.status}, not 404`);
    assert((await objects.head(stored)) === null, "delete by prefix: a file is left");
    assert((await objects.head(other)) !== null, "delete by prefix: a file outside it is gone");
  });

  await step("the worker read link returns the same bytes", async () => {
    const read = await bytesOf("worker read", await fetch(await worker.readLink(partsKey, TTL)));
    assert(read.equals(Buffer.concat(parts)), "worker read: the bytes differ from the parts sent");
  });

  // The upload code of the window, with its plugin. Garage sends no `Location` in the answer to
  // «complete», so the plugin reports a finished file as failed: only the real store shows whether
  // the window still ends the upload as done.
  await step("an upload through the plugin of the upload window ends as done", async () => {
    Object.assign(globalThis, { XMLHttpRequest: FetchXhr });
    const key = "check/upload-through-plugin.bin";
    const body = randomBytes(20 * MIB);
    const video = new File([new Uint8Array(body)], "video.mp4", { type: "video/mp4" });
    // The stack has no API: this one signs with the storage service and confirms by the stored size.
    const api: UploadApi = {
      async createMaterial() {
        const link = await browser.writeLink(key, video.type, TTL);
        return { id: "material", uploads: [{ sourceId: "source", ...link, multipart: true }] };
      },
      signUpload: (_materialId, _sourceId, call) =>
        browser.signUpload(
          key,
          call.operation === "create"
            ? { operation: "create", contentType: video.type }
            : (call as UploadCall),
          TTL,
        ),
      async confirm() {
        const size = (await objects.head(key))?.size;
        assert(size === video.size, `confirm: ${size} of ${video.size} bytes are stored`);
        return "queued";
      },
      async deleteMaterial() {},
    };

    const session = createUploadSession(api, () => loadSender(() => {}));
    const source = { fileName: video.name, mimeType: video.type, size: video.size };
    const outcome = await session.start([{ id: "file", file: video, source }]);
    assert(outcome.kind === "done", `upload: ${JSON.stringify(outcome)}`);

    const read = await bytesOf("read", await fetch(await browser.readLink(key, TTL)));
    assert(read.equals(body), "read: the bytes differ from the bytes of the file");
  });

  // The control: a link signed by hand. Signed for the path that Garage sees, it opens the file through
  // the proxy; signed for the path with "/s3", it gets 403. Without the second answer, this check
  // could not tell a signing fault from a green run; without the first, it could not tell a bad
  // signer from the fault.
  const proxy = new URL(need("S3_PUBLIC_ENDPOINT"));
  const prefix = proxy.pathname.replace(/\/+$/, "");
  const path = `/${env.S3_BUCKET}/${fileKey}`;
  const sign = (signedPath: string) =>
    presignGet({
      url: `${proxy.origin}${signedPath}`,
      accessKeyId: env.S3_ACCESS_KEY_ID!,
      secretAccessKey: env.S3_SECRET_ACCESS_KEY!,
      region: env.S3_REGION!,
      now: new Date(),
      expires: TTL,
    });
  await step("a link signed by hand for the path without the prefix opens the file", async () => {
    const query = new URL(sign(path)).search;
    const read = await bytesOf(
      "hand-signed read",
      await fetch(`${proxy.origin}${prefix}${path}${query}`),
    );
    assert(read.equals(file), "hand-signed read: the bytes differ from the bytes written");
  });
  await step("a link signed by hand with the prefix in the path gets 403", async () => {
    const res = await fetch(sign(`${prefix}${path}`));
    const text = await res.text();
    assert(res.status === 403, `expected 403, got ${res.status} ${text.slice(0, 300)}`);
  });
}

try {
  await main();
  console.log("s3-stack-check: all steps passed");
} catch (error) {
  console.error(`s3-stack-check failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
