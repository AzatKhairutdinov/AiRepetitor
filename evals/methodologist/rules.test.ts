// Offline check of the comparison of two sets of rules: the three counts, the lines of the report,
// and the verdict. No model, no key, no database.
import { describe, expect, it } from "vitest";
import { embeddedPlaybook } from "../../apps/api/src/scopes/playbook/index.ts";
import type { CaseResult } from "./metrics.ts";
import {
  type RulesCounts,
  type RulesEntry,
  addEntry,
  countRules,
  formatEntry,
  formatRulesReport,
  readRulesFile,
  wordsOutsideQuotes,
  worseThan,
} from "./rules.ts";

const result = (fixes: string[], kinds: string[] = []): CaseResult => ({
  caseId: "case",
  findings: kinds.map((kind) => ({ kind, quote: "q" })),
  fixes,
  calls: [],
});

const counts = (over: Partial<RulesCounts> = {}): RulesCounts => ({
  violations: 2,
  plainRussian: 3,
  englishWords: 0,
  materials: 29,
  ...over,
});
const run = (
  revision: number | null,
  edition: string,
  over?: Partial<RulesCounts>,
): RulesEntry => ({
  status: "run",
  choice: revision === null ? `Edition ${edition}` : `revision ${revision}`,
  revision,
  edition,
  counts: counts(over),
});

describe("wordsOutsideQuotes", () => {
  it("finds the words in Latin letters outside quotation marks", () => {
    expect(wordsOutsideQuotes("Замените слово на example и ещё на it's")).toEqual([
      "example",
      "it's",
    ]);
  });

  it("leaves what stands in quotation marks, in every kind of mark", () => {
    expect(
      wordsOutsideQuotes('Пишите «Ayer comí paella» и "yo como" и “él come” и „ella come“.'),
    ).toEqual([]);
  });

  it("counts a word of the learned language that stands outside quotes", () => {
    expect(wordsOutsideQuotes("Пример: Ayer comí paella.")).toEqual(["Ayer", "comí", "paella"]);
  });

  it("finds none in Russian text, in Cyrillic words with digits and signs", () => {
    expect(wordsOutsideQuotes("Глагол стоит в форме 2-го лица: пишите проще.")).toEqual([]);
  });
});

describe("countRules", () => {
  const checks = {
    ...embeddedPlaybook().checks,
    forbiddenWords: [],
    stopWords: ["вау"],
    maxSentenceWords: 7,
  };
  const results = [
    result(
      ["Это очень хорошо и ещё очень длинно сказано.", "Вау, так нельзя."],
      ["простой русский", "факт"],
    ),
    result(["Замените «Ayer comí» на example here."], ["простой русский"]),
  ];

  it("counts the violations of the code check of the Edition in the Russian text of the Methodologist", () => {
    // A sentence of eight words, and a stop word.
    expect(countRules(results, checks).violations).toBe(2);
    expect(countRules(results, { ...checks, stopWords: [] }).violations).toBe(1);
  });

  it("counts the findings «простой русский» and the English words outside quotes", () => {
    expect(countRules(results, checks)).toMatchObject({
      plainRussian: 2,
      englishWords: 2,
      materials: 2,
    });
  });

  it("counts a result with no text of the Methodologist as clean", () => {
    expect(countRules([{ caseId: "c", findings: [], calls: [] }], checks)).toEqual({
      violations: 0,
      plainRussian: 0,
      englishWords: 0,
      materials: 1,
    });
  });
});

describe("the lines of the report", () => {
  it("shows the revision number, the Edition hash and the three counts", () => {
    expect(formatEntry(run(2, "abc"))).toBe(
      "Правила: ревизия 2, Редакция abc. Нарушений проверок кода: 2. Замечаний «простой русский»: 3. Английских слов вне кавычек: 0. Материалов: 29.",
    );
  });

  it("says there is no revision for an Edition that is none", () => {
    expect(formatEntry(run(null, "old"))).toContain("ревизия нет, Редакция old.");
  });

  it("says «не прогнано» with the reason, and no number", () => {
    const line = formatEntry({
      status: "not run",
      choice: "current revision",
      reason: "no database file.",
    });
    expect(line).toBe("Правила (current revision): не прогнано. no database file.");
    expect(line).not.toMatch(/\d/);
  });
});

describe("the file of the lines", () => {
  it("reads a missing or broken file as an empty report", () => {
    expect(readRulesFile(null)).toEqual({ entries: [] });
    expect(readRulesFile("not json")).toEqual({ entries: [] });
    expect(readRulesFile('{"entries": 3}')).toEqual({ entries: [] });
  });

  it("keeps the lines of the old and the new Edition, and replaces a rerun of the same Edition", () => {
    let file = addEntry({ entries: [] }, run(null, "old"));
    file = addEntry(file, run(2, "new"));
    file = addEntry(file, run(2, "new", { violations: 1 }));
    expect(file.entries.map((e) => (e.status === "run" ? e.edition : e.status))).toEqual([
      "old",
      "new",
    ]);
    expect(file.entries[1]).toMatchObject({ counts: { violations: 1 } });
  });

  it("drops a «не прогнано» of the same choice when the run is made", () => {
    const notRun: RulesEntry = { status: "not run", choice: "revision 2", reason: "no key" };
    const file = addEntry(addEntry({ entries: [] }, notRun), run(2, "new"));
    expect(file.entries).toHaveLength(1);
    expect(file.entries[0]!.status).toBe("run");
    // A second «не прогнано» of the same choice replaces the first.
    const again = addEntry(addEntry({ entries: [] }, notRun), { ...notRun, reason: "no D1 file" });
    expect(again.entries).toEqual([{ ...notRun, reason: "no D1 file" }]);
  });
});

describe("worseThan", () => {
  it("is empty when the new rules give no more violations or findings, and no English words", () => {
    expect(worseThan(counts(), counts())).toEqual([]);
    expect(worseThan(counts(), counts({ violations: 0, plainRussian: 1 }))).toEqual([]);
  });

  it("names each measure that got worse", () => {
    expect(
      worseThan(counts(), counts({ violations: 3, plainRussian: 4, englishWords: 1 })),
    ).toEqual([
      "нарушений проверок кода больше: 3 против 2",
      "замечаний «простой русский» больше: 4 против 3",
      "английских слов вне кавычек: 1, а должно быть 0",
    ]);
  });
});

describe("formatRulesReport", () => {
  it("compares the run with the highest revision to the run with the lowest, in any order of runs", () => {
    const report = formatRulesReport({
      entries: [run(2, "new", { violations: 1 }), run(null, "old")],
    });
    expect(report.split("\n")).toHaveLength(3);
    expect(report).toMatch(/Новые правила не хуже прежних\.$/);
  });

  it("says when the new rules are worse", () => {
    const report = formatRulesReport({
      entries: [run(null, "old"), run(2, "new", { violations: 5 })],
    });
    expect(report).toMatch(
      /Новые правила хуже прежних: нарушений проверок кода больше: 5 против 2\.$/,
    );
  });

  it("makes no comparison from one run, and shows the run that was not made", () => {
    const report = formatRulesReport({
      entries: [run(2, "new"), { status: "not run", choice: "Edition old", reason: "no key" }],
    });
    expect(report).toContain("Правила (Edition old): не прогнано. no key");
    expect(report).toContain("Сравнения нет");
    expect(report).not.toContain("не хуже");
  });

  it("makes no comparison from no run", () => {
    expect(formatRulesReport({ entries: [] })).toBe(
      "Сравнения нет: для него нужны два прогона на разных Редакциях.",
    );
  });
});
