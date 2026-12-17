import { describe, expect, it } from "vitest";
import { PLAYBOOK_EDITION } from "../../playbook.generated.ts";
import { embeddedPlaybook } from "./index.ts";

describe("embeddedPlaybook", () => {
  it("reads the files and the checks of the embedded edition", () => {
    const playbook = embeddedPlaybook();
    expect(playbook.edition).toBe(PLAYBOOK_EDITION);
    expect(playbook.file("content/methodologist/digest.md")).toContain("Методист");
    expect(playbook.checks.forbiddenWords.length).toBeGreaterThan(0);
  });

  it("says which file is missing", () => {
    expect(() => embeddedPlaybook().file("content/none.md")).toThrow(/has no content\/none\.md/);
  });
});
