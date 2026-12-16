import { describe, expect, it } from "vitest";
import { presignGet } from "./s3-presign.ts";

describe("presignGet", () => {
  // The example of "Authenticating requests: using query parameters" in the Amazon S3 documentation.
  it("makes the signature of the published example", () => {
    const link = presignGet({
      url: "https://examplebucket.s3.amazonaws.com/test.txt",
      accessKeyId: "AKIAIOSFODNN7EXAMPLE",
      secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
      region: "us-east-1",
      now: new Date("2013-05-24T00:00:00Z"),
      expires: 86400,
    });
    expect(link).toBe(
      "https://examplebucket.s3.amazonaws.com/test.txt" +
        "?X-Amz-Algorithm=AWS4-HMAC-SHA256" +
        "&X-Amz-Credential=AKIAIOSFODNN7EXAMPLE%2F20130524%2Fus-east-1%2Fs3%2Faws4_request" +
        "&X-Amz-Date=20130524T000000Z&X-Amz-Expires=86400&X-Amz-SignedHeaders=host" +
        "&X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404",
    );
  });

  it("signs the path it is given", () => {
    const options = {
      accessKeyId: "id",
      secretAccessKey: "secret",
      region: "garage",
      now: new Date("2026-12-16T12:00:00Z"),
      expires: 60,
    };
    const signature = (url: string) =>
      new URL(presignGet({ ...options, url })).searchParams.get("X-Amz-Signature");
    expect(signature("https://repetitor.local/s3/files/a")).not.toBe(
      signature("https://repetitor.local/files/a"),
    );
  });
});
