import { describe, expect, it } from "vitest";
import {
  type StandardsConfig,
  type StandardsSource,
  canonicalStandardsConfig,
  parseStandardsConfig,
  standardsFor,
} from "./standards.ts";

const config: StandardsConfig = {
  assignments: {
    tutor: { blocks: ["base", "revise"], replyPacks: ["ru"], learnedPacks: ["sr"] },
    methodologist: { blocks: ["strict", "base"], replyPacks: ["ru"], learnedPacks: ["sr"] },
  },
  stopWords: ["по сути", "уникальный"],
  replyPacks: [{ code: "ru", name: "Русский", promptName: "Russian" }],
  learnedPacks: [{ code: "sr", name: "Сербский" }],
};

const files: Record<string, string> = {
  "content/standards.json": canonicalStandardsConfig(config),
  "content/standards/base.md": "BASE in {reply_language}. Follow the {reply_language} rules.\n",
  "content/standards/revise.md": "REVISE\n",
  "content/standards/strict.md": "STRICT\n",
  "content/standards/reply/ru.md": "ПАКЕТ РУССКИЙ\n",
  "content/standards/learned/sr.md": "ПАКЕТ СЕРБСКИЙ\n",
  "content/plain-russian.md": "СТАРЫЕ ПРАВИЛА\n",
};

const source = (
  override: Record<string, string> = {},
  drop: readonly string[] = [],
): StandardsSource => {
  const all = { ...files, ...override };
  for (const path of drop) delete all[path];
  return {
    has: (path) => path in all,
    file(path) {
      const text = all[path];
      if (text === undefined) throw new Error(`no ${path}`);
      return text;
    },
  };
};

const withConfig = (change: (c: StandardsConfig) => void) => {
  const copy = structuredClone(config);
  change(copy);
  return source({ "content/standards.json": canonicalStandardsConfig(copy) });
};

const base = "BASE in Russian. Follow the Russian rules.";

describe("standardsFor the Tutor", () => {
  it.each(["chat.md", "digest.md", "textbook.md"] as const)(
    "gives «База» and the packs for %s",
    (prompt) => {
      expect(
        standardsFor(source(), {
          agent: "tutor",
          prompt,
          learnedLanguage: "Сербский",
          replyLanguage: "ru",
        }),
      ).toBe(`${base}\n\nПАКЕТ РУССКИЙ\n\nПАКЕТ СЕРБСКИЙ`);
    },
  );

  it.each(["revise.md", "textbook-revise.md"] as const)(
    "adds «Правка чужого текста» after «База» for %s",
    (prompt) => {
      expect(
        standardsFor(source(), {
          agent: "tutor",
          prompt,
          learnedLanguage: "Сербский",
          replyLanguage: "ru",
        }),
      ).toBe(`${base}\n\nREVISE\n\nПАКЕТ РУССКИЙ\n\nПАКЕТ СЕРБСКИЙ`);
    },
  );

  // A fix call also has the system message of the writing call, which holds «База» and the packs.
  it.each(["digest-fix.md", "textbook-fix.md"] as const)(
    "gives only «Правка чужого текста» for %s",
    (prompt) => {
      expect(
        standardsFor(source(), {
          agent: "tutor",
          prompt,
          learnedLanguage: "Сербский",
          replyLanguage: "ru",
        }),
      ).toBe("REVISE");
    },
  );
});

describe("standardsFor the Methodologist", () => {
  it.each(["digest.md", "textbook.md"] as const)(
    "gives «База» and «Строгий регистр» for %s",
    (prompt) => {
      expect(
        standardsFor(source(), {
          agent: "methodologist",
          prompt,
          learnedLanguage: "Сербский",
          replyLanguage: "ru",
        }),
      ).toBe(`${base}\n\nSTRICT\n\nПАКЕТ РУССКИЙ\n\nПАКЕТ СЕРБСКИЙ`);
    },
  );
});

describe("standardsFor the packs", () => {
  const call = { agent: "tutor", prompt: "digest.md", replyLanguage: "ru" } as const;

  it("adds no learned-language text for a language without a pack", () => {
    const text = standardsFor(source(), { ...call, learnedLanguage: "Английский" });
    expect(text).toBe(`${base}\n\nПАКЕТ РУССКИЙ`);
  });

  it("finds the pack by the language name in any case", () => {
    expect(standardsFor(source(), { ...call, learnedLanguage: "сербский" })).toContain(
      "ПАКЕТ СЕРБСКИЙ",
    );
  });

  it("leaves out a block or a pack that the agent does not get", () => {
    const text = standardsFor(
      withConfig((c) => {
        c.assignments.tutor = { blocks: [], replyPacks: [], learnedPacks: [] };
      }),
      { ...call, learnedLanguage: "Сербский" },
    );
    expect(text).toBe("");
  });

  it("names the reply language from the pack, even when its text is off", () => {
    const text = standardsFor(
      withConfig((c) => {
        c.assignments.tutor.replyPacks = [];
        c.replyPacks[0]!.promptName = "Ruthenian";
      }),
      { ...call, learnedLanguage: "Английский" },
    );
    expect(text).toBe("BASE in Ruthenian. Follow the Ruthenian rules.");
  });

  it("fails when the reply language has no pack", () => {
    expect(() =>
      standardsFor(source(), { ...call, replyLanguage: "de", learnedLanguage: "Сербский" }),
    ).toThrow(/no reply pack "de"/);
  });

  it("never puts the stop words in the text", () => {
    const text = standardsFor(source(), { ...call, learnedLanguage: "Сербский" });
    for (const word of config.stopWords) expect(text).not.toContain(word);
  });
});

describe("standardsFor an old Edition", () => {
  it("gives the old Russian rules when the Edition has no standards", () => {
    const old = source({}, ["content/standards.json"]);
    for (const agent of [
      { agent: "tutor", prompt: "revise.md" },
      { agent: "methodologist", prompt: "digest.md" },
    ] as const)
      expect(
        standardsFor(old, { ...agent, learnedLanguage: "Сербский", replyLanguage: "ru" }),
      ).toBe(files["content/plain-russian.md"]);
  });
});

describe("standards.json", () => {
  it("is read and written back the same", () => {
    const text = canonicalStandardsConfig(config);
    expect(parseStandardsConfig(text)).toEqual(config);
    expect(canonicalStandardsConfig(parseStandardsConfig(text))).toBe(text);
    expect(text.endsWith("}\n")).toBe(true);
  });

  it("names the field that is wrong", () => {
    expect(() => parseStandardsConfig("{}")).toThrow(/assignments is missing/);
    const broken = JSON.parse(canonicalStandardsConfig(config));
    broken.assignments.tutor.blocks = ["base", "loud"];
    expect(() => parseStandardsConfig(JSON.stringify(broken))).toThrow(/unknown block "loud"/);
    broken.assignments.tutor.blocks = [];
    broken.replyPacks = [{ code: "ru", name: "Русский" }];
    expect(() => parseStandardsConfig(JSON.stringify(broken))).toThrow(/needs a "promptName"/);
  });
});
