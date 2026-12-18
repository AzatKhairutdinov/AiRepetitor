import { describe, expect, it } from "vitest";
import { PLAYBOOK_EDITION } from "../../playbook.generated.ts";
import { REPLY_LANGUAGE, embeddedPlaybook, standardsFor } from "./index.ts";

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

describe("standardsFor the embedded edition", () => {
  const playbook = embeddedPlaybook();
  const base = playbook.file("content/standards/base.md");

  it("names the reply language from one place", () => {
    expect(REPLY_LANGUAGE).toBe("ru");
    const text = standardsFor(playbook, { agent: "tutor", prompt: "chat.md", learnedLanguage: "" });
    expect(text).toContain("Write every word in Russian.");
    expect(text).not.toContain("{reply_language}");
    expect(text).toContain(base.split("\n")[0]!);
  });

  it("gives the Tutor «Правка чужого текста» only when it revises", () => {
    const revise = playbook.file("content/standards/revise.md").trim();
    const call = { learnedLanguage: "Английский" };
    expect(standardsFor(playbook, { agent: "tutor", prompt: "revise.md", ...call })).toContain(
      revise,
    );
    expect(
      standardsFor(playbook, { agent: "tutor", prompt: "textbook-revise.md", ...call }),
    ).toContain(revise);
    expect(standardsFor(playbook, { agent: "tutor", prompt: "digest.md", ...call })).not.toContain(
      revise,
    );
  });

  it("gives the Methodologist «Строгий регистр» and «База»", () => {
    const strict = playbook.file("content/standards/strict.md").trim();
    for (const prompt of ["digest.md", "textbook.md"] as const) {
      const text = standardsFor(playbook, { agent: "methodologist", prompt, learnedLanguage: "" });
      expect(text).toContain(strict);
      expect(text).toContain("Write every word in Russian.");
    }
    const tutor = standardsFor(playbook, {
      agent: "tutor",
      prompt: "digest.md",
      learnedLanguage: "",
    });
    expect(tutor).not.toContain(strict);
  });

  it("adds the Serbian pack for a Serbian Profile only", () => {
    const serbian = playbook.file("content/standards/learned/sr.md").trim();
    const call = { agent: "tutor", prompt: "digest.md" } as const;
    expect(standardsFor(playbook, { ...call, learnedLanguage: "Сербский" })).toContain(serbian);
    expect(standardsFor(playbook, { ...call, learnedLanguage: "Английский" })).not.toContain(
      serbian,
    );
  });

  it("keeps the stop words out of the text, and the old rules file is gone", () => {
    const text = standardsFor(playbook, {
      agent: "tutor",
      prompt: "digest.md",
      learnedLanguage: "Сербский",
    });
    expect(playbook.checks.stopWords.length).toBeGreaterThan(0);
    for (const word of playbook.checks.stopWords) expect(text.toLowerCase()).not.toContain(word);
    expect(playbook.has("content/plain-russian.md")).toBe(false);
  });

  it("gives the old Russian rules to an edition without standards", () => {
    const files: Record<string, string> = { "content/plain-russian.md": "Простой русский." };
    const old = {
      has: (path: string) => path in files,
      file: (path: string) => files[path]!,
    };
    expect(
      standardsFor(
        { ...playbook, ...old },
        { agent: "tutor", prompt: "chat.md", learnedLanguage: "Сербский" },
      ),
    ).toBe("Простой русский.");
  });
});
