import { getProfileMaterialsListMaterialsQueryKey } from "@airepetitor/contract/react-query";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  lastClass,
  lastSide,
  lessonToOpen,
  rememberClass,
  rememberLesson,
  rememberProfile,
  rememberSide,
  useStartProfileId,
} from "./lastOpened.ts";

const lesson = (id: string, createdAt: string) => ({
  id,
  profileId: "p1",
  status: "digestReady" as const,
  createdAt,
});
// The newest first, as the API lists them.
const LESSONS = [lesson("new", "2026-03-02T00:00:00Z"), lesson("old", "2026-03-01T00:00:00Z")];

const profile = (id: string) => ({
  id,
  language: "en" as const,
  name: id,
  createdAt: "2026-01-01T00:00:00Z",
});
const PROFILES = [profile("p1"), profile("p2")];

beforeEach(() => {
  const stored = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
  });
});
afterEach(() => void vi.unstubAllGlobals());

describe("lessonToOpen", () => {
  it("takes the lesson last opened on this device, else the newest", () => {
    expect(lessonToOpen("p1", LESSONS)).toBe("new");
    rememberLesson("p1", "old");
    expect(lessonToOpen("p1", LESSONS)).toBe("old");
    // Each language remembers its own lesson.
    expect(lessonToOpen("p2", LESSONS)).toBe("new");
  });

  it("takes the newest lesson when the last one is gone, and none without lessons", () => {
    rememberLesson("p1", "removed");
    expect(lessonToOpen("p1", LESSONS)).toBe("new");
    expect(lessonToOpen("p1", [])).toBeUndefined();
  });

  it("takes the newest lesson when the browser blocks storage", () => {
    const blocked = () => {
      throw new Error("blocked");
    };
    vi.stubGlobal("localStorage", { getItem: blocked, setItem: blocked });
    rememberLesson("p1", "old");
    expect(lessonToOpen("p1", LESSONS)).toBe("new");
  });
});

describe("the cabinet on this device", () => {
  it("remembers the class and the side of the app that it showed last", () => {
    expect(lastClass()).toBeNull();
    expect(lastSide()).toBeUndefined();
    rememberClass("c2");
    rememberSide("tutor");
    expect(lastClass()).toBe("c2");
    expect(lastSide()).toBe("tutor");
  });
});

describe("useStartProfileId", () => {
  /** The language the app opens with, given the lessons already read, by language. */
  const start = (profiles: typeof PROFILES, read: Record<string, typeof LESSONS> = {}) => {
    const client = new QueryClient();
    for (const [id, items] of Object.entries(read))
      client.setQueryData(getProfileMaterialsListMaterialsQueryKey(id), {
        status: 200,
        data: { items },
      });
    function Probe() {
      return useStartProfileId(profiles) ?? "waits";
    }
    return renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <Probe />
      </QueryClientProvider>,
    );
  };

  it("takes the language last used on this device", () => {
    rememberProfile("p2");
    expect(start(PROFILES)).toBe("p2");
  });

  it("takes the only language without reading lessons", () => {
    expect(start([profile("p1")])).toBe("p1");
  });

  it("takes the language of the newest lesson on a new device", () => {
    const newer = [lesson("es", "2026-04-01T00:00:00Z")];
    expect(start(PROFILES, { p1: LESSONS, p2: newer })).toBe("p2");
    expect(start(PROFILES, { p1: LESSONS, p2: [] })).toBe("p1");
    expect(start(PROFILES, { p1: [], p2: [] })).toBe("p1");
  });

  it("waits for the lessons that decide, and takes none without a language", () => {
    expect(start(PROFILES, { p1: LESSONS })).toBe("waits");
    expect(start([])).toBe("waits");
  });
});
