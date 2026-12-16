// A presigned S3 GET link (AWS Signature Version 4), made by hand with node:crypto.
// The real-stack check (s3-stack-check.ts) uses it as a control that does not share code with the
// storage service: it can sign for any path, also for the wrong one.
import { createHash, createHmac } from "node:crypto";

export interface PresignOptions {
  /** The address the signature covers: the host and the path. */
  url: string;
  accessKeyId: string;
  secretAccessKey: string;
  region: string;
  now: Date;
  /** How long the link works, in seconds. */
  expires: number;
}

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
const hmac = (key: string | Buffer, text: string) =>
  createHmac("sha256", key).update(text).digest();
const encode = (text: string) =>
  encodeURIComponent(text).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );

/** The link: `url` without a query, plus the query that carries the signature. */
export function presignGet(options: PresignOptions): string {
  const { accessKeyId, secretAccessKey, region } = options;
  const url = new URL(options.url);
  const amzDate = options.now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const day = amzDate.slice(0, 8);
  const scope = `${day}/${region}/s3/aws4_request`;
  const query = Object.entries({
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${accessKeyId}/${scope}`,
    "X-Amz-Date": amzDate,
    "X-Amz-Expires": String(options.expires),
    "X-Amz-SignedHeaders": "host",
  })
    .map(([name, value]) => `${encode(name)}=${encode(value)}`)
    .sort()
    .join("&");
  const request = ["GET", url.pathname, query, `host:${url.host}\n`, "host", "UNSIGNED-PAYLOAD"];
  const toSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256(request.join("\n"))].join("\n");
  const signingKey = ["s3", "aws4_request"].reduce(
    (key, part) => hmac(key, part),
    hmac(hmac(`AWS4${secretAccessKey}`, day), region),
  );
  const signature = hmac(signingKey, toSign).toString("hex");
  return `${url.origin}${url.pathname}?${query}&X-Amz-Signature=${signature}`;
}
