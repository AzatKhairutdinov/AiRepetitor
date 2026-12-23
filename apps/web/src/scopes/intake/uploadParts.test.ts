import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  MaterialStatus,
  SignUploadRequest,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import { REASONS } from "./reasons.ts";
import {
  ApiReason,
  type SignUpload,
  type UploadApi,
  type UploadTarget,
  createUploadSession,
  loadSender,
} from "./upload.ts";

const MIB = 1024 * 1024;
const STORAGE = "https://storage.test/s3/files/originals/m1/s1";
const SINGLE_LINK = `${STORAGE}?X-Amz-Signature=single`;

interface Call {
  method: string;
  url: URL;
  headers: Record<string, string>;
  size: number;
}
interface Answer {
  status: number;
  headers?: Record<string, string>;
  body?: string;
}

/**
 * An S3 that keeps the parts of its uploads in memory and logs every call. It answers like Garage
 * v1.0.1: the answer to «complete» has no `Location`, and a completed upload has no list of parts.
 */
class FakeS3 {
  calls: Call[] = [];
  parts = new Map<number, number>();
  stored: { size: number } | undefined;
  /** Part numbers whose send breaks the network while this is on. */
  breaking = new Set<number>();
  private uploads = 0;
  private completed = false;

  answer(call: Call): Answer | "network-error" {
    this.calls.push(call);
    const { method, url } = call;
    const partNumber = Number(url.searchParams.get("partNumber"));
    if (method === "PUT" && !url.searchParams.has("uploadId")) {
      this.stored = { size: call.size };
      return { status: 200, headers: { etag: '"single"' } };
    }
    if (method === "POST" && url.searchParams.has("uploads")) {
      this.uploads += 1;
      this.completed = false;
      return {
        status: 200,
        body: `<InitiateMultipartUploadResult><UploadId>u${this.uploads}</UploadId></InitiateMultipartUploadResult>`,
      };
    }
    if (method === "GET") {
      if (this.completed) {
        return {
          status: 404,
          headers: { "content-type": "application/xml" },
          body: "<Error><Code>NoSuchUpload</Code><Message>Upload not found</Message></Error>",
        };
      }
      const listed = [...this.parts.keys()]
        .sort((a, b) => a - b)
        .map((n) => `<Part><PartNumber>${n}</PartNumber><ETag>"e${n}"</ETag></Part>`);
      return { status: 200, body: `<ListPartsResult>${listed.join("")}</ListPartsResult>` };
    }
    if (method === "PUT") {
      if (this.breaking.has(partNumber)) return "network-error";
      this.parts.set(partNumber, call.size);
      return { status: 200, headers: { etag: `"e${partNumber}"` } };
    }
    if (method === "POST") {
      this.stored = { size: [...this.parts.values()].reduce((sum, size) => sum + size, 0) };
      this.completed = true;
      return {
        status: 200,
        body: `<CompleteMultipartUploadResult><Key>k</Key><ETag>"all"</ETag></CompleteMultipartUploadResult>`,
      };
    }
    return { status: 400 };
  }

  puts(partNumber: number) {
    return this.calls.filter(
      (c) => c.method === "PUT" && c.url.searchParams.get("partNumber") === String(partNumber),
    );
  }
}

/** Plays the browser's XMLHttpRequest against the fake S3. */
function installXhr(s3: FakeS3) {
  class FakeXhr {
    static DONE = 4;
    readyState = 0;
    status = 0;
    statusText = "";
    responseText = "";
    withCredentials = false;
    upload: { onprogress?: (event: unknown) => void } = {};
    onload?: () => void;
    onerror?: () => void;
    private method = "GET";
    private url = "";
    private requestHeaders: Record<string, string> = {};
    private responseHeaders: Record<string, string> = {};

    open(method: string, url: string) {
      this.method = method;
      this.url = url;
    }
    setRequestHeader(name: string, value: string) {
      this.requestHeaders[name.toLowerCase()] = value;
    }
    getResponseHeader(name: string) {
      return this.responseHeaders[name.toLowerCase()] ?? null;
    }
    abort() {}
    send(body?: Blob | string | null) {
      const size = typeof body === "string" ? body.length : (body?.size ?? 0);
      setTimeout(() => {
        const answer = s3.answer({
          method: this.method,
          url: new URL(this.url),
          headers: this.requestHeaders,
          size,
        });
        this.readyState = FakeXhr.DONE;
        if (answer === "network-error") return this.onerror?.();
        this.status = answer.status;
        this.responseHeaders = answer.headers ?? {};
        this.responseText = answer.body ?? "";
        this.onload?.();
      }, 0);
    }
  }
  vi.stubGlobal("XMLHttpRequest", FakeXhr);
}

/** A signer that, like the API, signs the call it is asked for: the call is in the query of the link. */
function fakeSigner(refuse: string[] = []) {
  const signed: { sourceId: string; call: SignUploadRequest }[] = [];
  const sign: SignUpload = async (sourceId, call) => {
    if (refuse.includes(sourceId)) throw new Error("Материал не найден");
    signed.push({ sourceId, call });
    const url = new URL(STORAGE);
    if (call.operation === "create") url.searchParams.set("uploads", "");
    else url.searchParams.set("uploadId", call.uploadId ?? "");
    if (call.operation === "uploadPart")
      url.searchParams.set("partNumber", String(call.partNumber));
    return { url: url.toString(), headers: { "x-amz-signed": call.operation } };
  };
  return { sign, signed };
}

function target(sourceId = "s1", multipart = true): UploadTarget {
  return { sourceId, url: SINGLE_LINK, headers: { "content-type": "application/pdf" }, multipart };
}

function file(name: string, size: number) {
  return new File([new Uint8Array(size)], name, { type: "application/pdf" });
}

describe("upload through the Uppy S3 plugin", () => {
  let s3: FakeS3;

  beforeEach(() => {
    s3 = new FakeS3();
    installXhr(s3);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("sends a small file in one PUT to the link of its source, and signs nothing", async () => {
    const sender = await loadSender(() => {});
    const { sign, signed } = fakeSigner();

    const failed = await sender.send([{ id: "f0", file: file("a.pdf", 1000) }], [target()], sign);

    expect(failed).toEqual([]);
    expect(signed).toEqual([]);
    expect(s3.calls).toHaveLength(1);
    expect(s3.calls[0]!.method).toBe("PUT");
    expect(s3.calls[0]!.url.toString()).toBe(SINGLE_LINK);
    expect(s3.stored).toEqual({ size: 1000 });
  });

  it("sends two files that look the same, each to the link of its own source", async () => {
    const sender = await loadSender(() => {});
    const { sign } = fakeSigner();
    const same = file("a.pdf", 1000);

    const failed = await sender.send(
      [
        { id: "f0", file: same },
        { id: "f1", file: same },
      ],
      [
        { ...target("s1"), url: `${SINGLE_LINK}-0` },
        { ...target("s2"), url: `${SINGLE_LINK}-1` },
      ],
      sign,
    );

    expect(failed).toEqual([]);
    expect(s3.calls.map((c) => c.url.search).sort()).toEqual([
      "?X-Amz-Signature=single-0",
      "?X-Amz-Signature=single-1",
    ]);
  });

  it("sends a big file in one PUT when the storage takes no parts", async () => {
    const sender = await loadSender(() => {});
    const { sign, signed } = fakeSigner();

    const failed = await sender.send(
      [{ id: "f0", file: file("big.pdf", 12 * MIB) }],
      [target("s1", false)],
      sign,
    );

    expect(failed).toEqual([]);
    expect(signed).toEqual([]);
    expect(s3.calls).toHaveLength(1);
    expect(s3.stored).toEqual({ size: 12 * MIB });
  });

  describe("a file in parts, through the upload session", () => {
    const SIZE = 20 * MIB;
    const done = { kind: "done", materialId: "m1" };
    const failed = { kind: "failed", reason: REASONS.upload };

    /**
     * A session of one file with the real sender. Its API signs like the real one, and confirms only
     * when the stored size matches, as the server does.
     */
    function session(sourceId = "s1", refuse: string[] = []) {
      const { sign, signed } = fakeSigner(refuse);
      const confirm = vi.fn(async (): Promise<MaterialStatus> => {
        if (s3.stored?.size !== SIZE) throw new ApiReason("Файл big.pdf не загрузился до конца");
        return "queued";
      });
      const api: UploadApi = {
        createMaterial: async () => ({ id: "m1", uploads: [target(sourceId)] }),
        signUpload: (_materialId, source, call) => sign(source, call),
        confirm,
        deleteMaterial: async () => {},
      };
      const upload = createUploadSession(api, () => loadSender(() => {}));
      const big = file("big.pdf", SIZE);
      const source = { fileName: big.name, mimeType: big.type, size: big.size };
      return {
        start: () => upload.start([{ id: "f0", file: big, source }]),
        retry: () => upload.retry(),
        signed,
        confirm,
      };
    }

    const sentParts = () => s3.calls.filter((c) => c.url.searchParams.has("partNumber")).length;

    it("ends the first try with done, each call signed for its source", async () => {
      const { start, signed } = session("s7");

      expect(await start()).toEqual(done);

      expect(signed.every((s) => s.sourceId === "s7")).toBe(true);
      const operations = signed.map((s) => s.call.operation);
      expect(operations[0]).toBe("create");
      expect(operations.at(-1)).toBe("complete");
      const partNumbers = signed
        .flatMap((s) => (s.call.operation === "uploadPart" ? [s.call.partNumber] : []))
        .sort();
      expect(partNumbers).toEqual([1, 2, 3]);
      expect(signed.every((s) => s.call.operation === "create" || s.call.uploadId === "u1")).toBe(
        true,
      );
      expect([...s3.parts.values()]).toEqual([8 * MIB, 8 * MIB, 4 * MIB]);
      expect(s3.stored).toEqual({ size: SIZE });
    });

    it("sends only the missing parts on retry after a network break, in the same upload", async () => {
      const { start, retry, signed } = session();
      s3.breaking.add(2);

      expect(await start()).toEqual(failed);
      expect(s3.stored).toBeUndefined();
      expect([...s3.parts.keys()].sort()).toEqual([1, 3]);

      s3.breaking.clear();
      const sentBefore = [s3.puts(1).length, s3.puts(3).length];
      expect(await retry()).toEqual(done);

      expect([s3.puts(1).length, s3.puts(3).length]).toEqual(sentBefore);
      expect(s3.puts(2).at(-1)!.size).toBe(8 * MIB);
      expect(signed.filter((s) => s.call.operation === "create")).toHaveLength(1);
      expect(signed.some((s) => s.call.operation === "listParts")).toBe(true);
      expect(s3.stored).toEqual({ size: SIZE });
    }, 20_000);

    it("sends no part again on retry after a failed confirm", async () => {
      const { start, retry, signed, confirm } = session();
      confirm.mockRejectedValueOnce(new Error("network"));

      expect(await start()).toEqual(failed);
      const sentBefore = sentParts();
      expect(await retry()).toEqual(done);

      expect(sentParts()).toBe(sentBefore);
      expect(signed.filter((s) => s.call.operation === "create")).toHaveLength(1);
    });

    it("does not report a Material that the server marked failed as sent", async () => {
      const { start, retry, confirm } = session();
      confirm.mockResolvedValue("failed");

      expect(await start()).toEqual(failed);
      expect(await retry()).toEqual(failed);
    });

    it("fails and calls no storage when the API refuses to sign for its source", async () => {
      const { start } = session("someone-elses", ["someone-elses"]);

      expect(await start()).toEqual(failed);
      expect(s3.calls).toEqual([]);
    });
  });
});
