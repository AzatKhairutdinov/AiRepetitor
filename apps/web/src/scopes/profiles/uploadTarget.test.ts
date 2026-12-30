import { describe, expect, it } from "vitest";
import type { Profile } from "../../../../../libs/contract/src/client/api.schemas.ts";
import { uploadTarget } from "./uploadTarget.ts";

const notebook = (id: string, language: Profile["language"], readOnly?: boolean): Profile => ({
  id,
  language,
  name: language,
  createdAt: "2026-03-01T08:00:00Z",
  ...(readOnly && { readOnly }),
});

describe("uploadTarget", () => {
  const former = notebook("p1", "es", true);
  const own = [former, notebook("p2", "en"), notebook("p3", "es")];

  it("loads into the own notebook of the language from a read-only notebook", () => {
    expect(uploadTarget(former, own)).toBe("p3");
  });

  it("loads into the notebook itself when it takes lessons", () => {
    expect(uploadTarget(notebook("p4", "es"), own)).toBe("p4");
  });
});
