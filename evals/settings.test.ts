// Offline check of the key of an eval: the file of local settings, and the message without a key.
import { describe, expect, it } from "vitest";
import { KEY_MISSING, SETTINGS_FILE, readKey } from "./settings.ts";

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

  it("reads a named setting and leaves the DeepInfra default alone", () => {
    expect(readKey("OPENAI_API_KEY=o", "OPENAI_API_KEY")).toBe("o");
    expect(readKey("OPENAI_API_KEY=o")).toBeNull();
  });
});

describe("the message without a key", () => {
  it("says that the key is needed and where to put it", () => {
    expect(KEY_MISSING).toContain("needs a DeepInfra key");
    expect(KEY_MISSING).toContain(SETTINGS_FILE);
    expect(KEY_MISSING).toContain("DEEPINFRA_API_KEY");
  });
});
