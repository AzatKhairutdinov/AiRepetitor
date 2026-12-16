// A small S3 server in memory for tests: path-style objects in the bucket "files", HeadObject, GetObject
// and DeleteObject. Only a test imports this file; the app never does.

const xml = (body: string, status = 200) =>
  new Response(`<?xml version="1.0" encoding="UTF-8"?>${body}`, {
    status,
    headers: { "content-type": "application/xml" },
  });

export class FakeS3 {
  requests: Request[] = [];
  objects = new Map<string, string>();
  /** The next calls answer with these statuses first. */
  failWith: number[] = [];

  handle = async (input: Request | string | URL): Promise<Response> => {
    const request = input instanceof Request ? input : new Request(input);
    this.requests.push(request);
    const failure = this.failWith.shift();
    if (failure) return xml(`<Error><Code>Busy</Code></Error>`, failure);
    const key = decodeURIComponent(new URL(request.url).pathname.replace(/^\/files\//, ""));
    switch (request.method) {
      case "HEAD": {
        const text = this.objects.get(key);
        return text === undefined
          ? new Response(null, { status: 404 })
          : new Response(null, { headers: { "content-length": String(text.length) } });
      }
      case "GET": {
        const text = this.objects.get(key);
        return text === undefined
          ? xml(`<Error><Code>NoSuchKey</Code></Error>`, 404)
          : new Response(text);
      }
      case "DELETE":
        this.objects.delete(key);
        return new Response(null, { status: 204 });
      default:
        return new Response(null, { status: 405 });
    }
  };
}
