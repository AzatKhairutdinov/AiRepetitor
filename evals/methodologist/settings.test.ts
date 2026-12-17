// Offline check of the key of the eval: the file of local settings, and the message without a key.
import { describe, expect, it } from "vitest";
import { KEY_MISSING, SETTINGS_FILE, readKey, readVariantSettings } from "./settings.ts";

describe("readKey", () => {
  it("reads the key from the lines of the settings file", () => {
    expect(readKey("WORKER_TOKEN=a\nDEEPINFRA_API_KEY=abc123\nBETTER_AUTH_URL=x\n")).toBe("abc123");
  });

  it("drops quotes and spaces around the value", () => {
    expect(readKey('DEEPINFRA_API_KEY = "abc123"\r\n')).toBe("abc123");
    expect(readKey("DEEPINFRA_API_KEY='abc123'")).toBe("abc123");
  });

  it("takes the last line, as a dotenv file does", () => {
    expect(readKey("DEEPINFRA_API_KEY=old\nDEEPINFRA_API_KEY=new")).toBe("new");
  });

  it("has no key when the file, the line or the value is missing", () => {
    expect(readKey(null)).toBeNull();
    expect(readKey("WORKER_TOKEN=a")).toBeNull();
    expect(readKey("DEEPINFRA_API_KEY=")).toBeNull();
    expect(readKey("# DEEPINFRA_API_KEY=abc")).toBeNull();
    expect(readKey("OTHER_DEEPINFRA_API_KEY=abc")).toBeNull();
  });
});

describe("readVariantSettings", () => {
  it("reads the TypeSafe key, the Cloudflare account id and the Cloudflare token", () => {
    const text =
      "DEEPINFRA_API_KEY=d\nTYPESAFE_API_KEY=t\nCLOUDFLARE_ACCOUNT_ID=acc\nCLOUDFLARE_API_TOKEN=tok\n";
    expect(readVariantSettings(text)).toEqual({
      typesafeKey: "t",
      cloudflareAccountId: "acc",
      cloudflareToken: "tok",
    });
  });

  it("gives null for each setting that is empty or missing", () => {
    expect(readVariantSettings("TYPESAFE_API_KEY=\nCLOUDFLARE_API_TOKEN=tok")).toEqual({
      typesafeKey: null,
      cloudflareAccountId: null,
      cloudflareToken: "tok",
    });
    expect(readVariantSettings(null)).toEqual({
      typesafeKey: null,
      cloudflareAccountId: null,
      cloudflareToken: null,
    });
  });

  it("reads a named setting with readKey and leaves the DeepInfra default alone", () => {
    expect(readKey("TYPESAFE_API_KEY=t", "TYPESAFE_API_KEY")).toBe("t");
    expect(readKey("TYPESAFE_API_KEY=t")).toBeNull();
  });
});

describe("the message without a key", () => {
  it("says that the key is needed and where to put it", () => {
    expect(KEY_MISSING).toContain("needs a DeepInfra key");
    expect(KEY_MISSING).toContain(SETTINGS_FILE);
    expect(KEY_MISSING).toContain("DEEPINFRA_API_KEY");
  });
});
