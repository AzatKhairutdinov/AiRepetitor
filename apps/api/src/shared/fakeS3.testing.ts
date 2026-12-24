// A small S3 server in memory for tests: path-style objects in the bucket "files", HeadObject, GetObject,
// PutObject, DeleteObject, ListObjectsV2, ListMultipartUploads and AbortMultipartUpload. Only a test
// imports this file; the app never does.

const xml = (body: string, status = 200) =>
  new Response(`<?xml version="1.0" encoding="UTF-8"?>${body}`, {
    status,
    headers: { "content-type": "application/xml" },
  });

const escaped = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;");

export class FakeS3 {
  requests: Request[] = [];
  objects = new Map<string, string>();
  /** The unfinished uploads in parts: the key of each upload id. */
  uploads = new Map<string, string>();
  /** How many entries one page of a list holds. */
  pageSize = 1000;
  /** The next calls answer with these statuses first. */
  failWith: number[] = [];

  handle = async (input: Request | string | URL): Promise<Response> => {
    const request = input instanceof Request ? input : new Request(input);
    this.requests.push(request);
    const failure = this.failWith.shift();
    if (failure) return xml(`<Error><Code>Busy</Code></Error>`, failure);
    const url = new URL(request.url);
    const key = decodeURIComponent(url.pathname.replace(/^\/files\/?/, ""));
    switch (request.method) {
      case "HEAD": {
        const text = this.objects.get(key);
        return text === undefined
          ? new Response(null, { status: 404 })
          : new Response(null, { headers: { "content-length": String(text.length) } });
      }
      case "GET": {
        if (url.searchParams.has("uploads")) return this.listUploads(url.searchParams);
        if (url.searchParams.has("list-type")) return this.listObjects(url.searchParams);
        const text = this.objects.get(key);
        return text === undefined
          ? xml(`<Error><Code>NoSuchKey</Code></Error>`, 404)
          : new Response(text);
      }
      case "PUT": {
        this.objects.set(key, await request.text());
        return new Response(null);
      }
      case "DELETE": {
        const uploadId = url.searchParams.get("uploadId");
        if (uploadId === null) this.objects.delete(key);
        else if (this.uploads.get(uploadId) === key) this.uploads.delete(uploadId);
        else return xml(`<Error><Code>NoSuchUpload</Code></Error>`, 404);
        return new Response(null, { status: 204 });
      }
      default:
        return new Response(null, { status: 405 });
    }
  };

  private listObjects(query: URLSearchParams) {
    const prefix = query.get("prefix") ?? "";
    const after = query.get("continuation-token") ?? "";
    const keys = [...this.objects.keys()].filter((k) => k.startsWith(prefix) && k > after).sort();
    const page = keys.slice(0, this.pageSize);
    const more =
      keys.length > page.length
        ? `<IsTruncated>true</IsTruncated><NextContinuationToken>${escaped(page.at(-1)!)}</NextContinuationToken>`
        : `<IsTruncated>false</IsTruncated>`;
    const contents = page.map((k) => `<Contents><Key>${escaped(k)}</Key></Contents>`).join("");
    return xml(`<ListBucketResult>${more}${contents}</ListBucketResult>`);
  }

  private listUploads(query: URLSearchParams) {
    const prefix = query.get("prefix") ?? "";
    const after = `${query.get("key-marker") ?? ""}\n${query.get("upload-id-marker") ?? ""}`;
    const uploads = [...this.uploads]
      .map(([id, key]) => ({ id, key, at: `${key}\n${id}` }))
      .filter((u) => u.key.startsWith(prefix) && u.at > after)
      .sort((a, b) => (a.at < b.at ? -1 : 1));
    const page = uploads.slice(0, this.pageSize);
    const last = page.at(-1);
    const more =
      last && uploads.length > page.length
        ? `<IsTruncated>true</IsTruncated><NextKeyMarker>${escaped(last.key)}</NextKeyMarker><NextUploadIdMarker>${last.id}</NextUploadIdMarker>`
        : `<IsTruncated>false</IsTruncated>`;
    const entries = page
      .map((u) => `<Upload><Key>${escaped(u.key)}</Key><UploadId>${u.id}</UploadId></Upload>`)
      .join("");
    return xml(`<ListMultipartUploadsResult>${more}${entries}</ListMultipartUploadsResult>`);
  }
}
