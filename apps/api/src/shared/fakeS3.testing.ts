// A small S3 server in memory for tests: path-style objects in the bucket "files", DeleteObject, and the
// calls of an upload in parts. Only a test imports this file; the app never does.

const xml = (body: string, status = 200) =>
  new Response(`<?xml version="1.0" encoding="UTF-8"?>${body}`, {
    status,
    headers: { "content-type": "application/xml" },
  });

export class FakeS3 {
  requests: Request[] = [];
  objects = new Map<string, string>();
  /** Parts by upload id: part number to the text and its ETag. */
  uploads = new Map<string, Map<number, { text: string; etag: string }>>();
  /** Lists parts in pages of this many, to test the paging. */
  pageSize = 1000;
  /** Uploads started so far; makes the upload ids differ. */
  started = 0;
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
          const id = `up&${++this.started}`;
          this.uploads.set(id, new Map());
          return xml(
            `<InitiateMultipartUploadResult><UploadId>${id.replaceAll("&", "&amp;")}</UploadId></InitiateMultipartUploadResult>`,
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
