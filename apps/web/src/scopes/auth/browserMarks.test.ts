import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { coverSeen, markSignedIn, rememberCover, signedInBefore } from "./browserMarks.ts";

/** A store in memory, with the calls of the browser's that the marks use. */
function memoryStore() {
  const items = new Map<string, string>();
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
  };
}

describe("browser marks of the entry", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStore());
    vi.stubGlobal("sessionStorage", memoryStore());
  });
  afterEach(() => void vi.unstubAllGlobals());

  it("knows nobody in a new browser", () => {
    expect(signedInBefore()).toBe(false);
    expect(coverSeen()).toBe(false);
  });

  it("remembers that somebody signed in", () => {
    markSignedIn();
    expect(signedInBefore()).toBe(true);
  });

  it("counts a browser that opened a language before the mark existed", () => {
    localStorage.setItem("airepetitor.lastProfile", "p1");
    expect(signedInBefore()).toBe(true);
  });

  it("remembers the cover for the tab only", () => {
    rememberCover();
    expect(coverSeen()).toBe(true);
    vi.stubGlobal("sessionStorage", memoryStore());
    expect(coverSeen()).toBe(false);
  });

  it("works when the browser has no storage", () => {
    vi.stubGlobal("localStorage", undefined);
    vi.stubGlobal("sessionStorage", undefined);
    expect(() => {
      markSignedIn();
      rememberCover();
    }).not.toThrow();
    expect(signedInBefore()).toBe(false);
    expect(coverSeen()).toBe(false);
  });
});
