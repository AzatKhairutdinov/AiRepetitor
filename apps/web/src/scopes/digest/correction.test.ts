import { describe, expect, it } from "vitest";
import type {
  Digest,
  DigestBlock,
  RuleView,
  TableCell,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import {
  cleanDigest,
  exampleColumns,
  takesExamples,
  withCell,
  withExample,
  withNewExample,
  withoutExample,
  withoutRow,
} from "./correction.ts";

const cell = (text: string, changed = ""): TableCell => ({
  segments: changed
    ? [
        { text: text.slice(0, -changed.length), changed: false },
        { text: changed, changed: true },
      ]
    : [{ text, changed: false }],
});

/** A table that repeats the examples of its topic in its last two columns. */
const view: RuleView = {
  kind: "simple",
  table: {
    columns: ["Кто", "Пример", "Перевод"],
    rows: [
      [cell("yo"), cell("hablo"), cell("я говорю")],
      [cell("tú"), cell("hablas"), cell("ты говоришь")],
    ],
  },
  fork: {
    question: "Кто говорит?",
    branches: [
      { label: "я", form: "-o", example: "hablo" },
      { label: "ты", form: "-as", example: "hablas" },
    ],
  },
};

const block: DigestBlock = {
  id: "b1",
  title: "Настоящее время",
  rules: ["Окончание зависит от лица."],
  view,
  examples: [
    { target: "hablo", translation: "я говорю" },
    { target: "hablas", translation: "ты говоришь" },
  ],
};

const formsOnly: DigestBlock = {
  id: "b2",
  title: "Формы",
  rules: [],
  view: { kind: "simple", table: { columns: ["Кто", "Форма"], rows: [[cell("yo"), cell("soy")]] } },
  examples: [],
};

const digest: Digest = { about: "Урок.", map: [], blocks: [block], words: [] };

const texts = (b: DigestBlock) =>
  b.view!.table!.rows.map((row) => row.map((c) => c.segments.map((s) => s.text).join("")));

describe("the table of a topic", () => {
  it("has the examples in its last two columns only when they are «Пример» and «Перевод»", () => {
    expect(exampleColumns(view)).toEqual({ target: 1, translation: 2 });
    expect(exampleColumns(formsOnly.view)).toBeUndefined();
    expect(takesExamples(block)).toBe(true);
    expect(takesExamples(formsOnly)).toBe(false);
    expect(takesExamples({ ...formsOnly, view: undefined })).toBe(true);
  });

  it("changes the example and the fork together with a cell of an example", () => {
    const next = withCell(block, 0, 1, "canto");
    expect(next.examples[0]).toEqual({ target: "canto", translation: "я говорю" });
    expect(texts(next)[0]).toEqual(["yo", "canto", "я говорю"]);
    expect(next.view!.fork!.branches.map((b) => b.example)).toEqual(["canto", "hablas"]);
    expect(withCell(block, 1, 2, "ты говоришь громко").examples[1]!.translation).toBe(
      "ты говоришь громко",
    );
  });

  it("keeps the mark of a changing part that still stands in the new text", () => {
    const marked: DigestBlock = {
      ...formsOnly,
      view: {
        kind: "simple",
        table: { columns: ["Форма"], rows: [[cell("hablamos", "amos")]] },
      },
    };
    const next = withCell(marked, 0, 0, "cantamos");
    expect(next.view!.table!.rows[0]![0]!.segments).toEqual([
      { text: "cant", changed: false },
      { text: "amos", changed: true },
    ]);
    expect(withCell(marked, 0, 0, "").view!.table!.rows[0]![0]!.segments).toEqual([]);
  });

  it("changes the row with its example", () => {
    const next = withExample(block, 1, { target: "cantas" });
    expect(next.examples[1]!.target).toBe("cantas");
    expect(next.view!.fork!.branches[1]!.example).toBe("cantas");
  });

  it("gets an empty row with a new example", () => {
    const next = withNewExample(block);
    expect(next.examples.at(-1)).toEqual({ target: "", translation: "" });
    expect(next.view!.table!.rows.at(-1)).toEqual([
      { segments: [] },
      { segments: [] },
      { segments: [] },
    ]);
    expect(withNewExample(formsOnly).view).toBe(formsOnly.view);
  });

  it("loses a row together with its example", () => {
    for (const next of [withoutRow(block, 0), withoutExample(block, 0)]) {
      expect(next.examples).toEqual([block.examples[1]]);
      expect(texts(next)).toEqual([["tú", "hablas", "ты говоришь"]]);
      expect(next.view!.fork!.branches.map((b) => b.example)).toEqual(["", "hablas"]);
    }
    expect(texts(withoutRow(formsOnly, 0))).toEqual([]);
  });
});

describe("cleanDigest", () => {
  it("keeps a lesson with no emptied field as it is", () => {
    expect(cleanDigest(digest).blocks[0]).toEqual(block);
  });

  it("removes an emptied rule, example, row, word and note", () => {
    const next = cleanDigest({
      ...digest,
      blocks: [
        {
          ...block,
          rules: ["", "  ", "Окончание зависит от лица."],
          examples: [{ target: " ", translation: "я говорю" }, block.examples[1]!],
        },
        {
          ...formsOnly,
          view: {
            kind: "simple",
            table: { columns: ["Форма"], rows: [[cell("")], [cell("soy")]] },
          },
        },
      ],
      words: [
        { word: "", translation: "дом" },
        { word: "casa", translation: "дом", note: " " },
      ],
    });
    expect(next.blocks[0]!.rules).toEqual(["Окончание зависит от лица."]);
    expect(next.blocks[0]!.examples).toEqual([block.examples[1]]);
    expect(texts(next.blocks[0]!)).toEqual([["tú", "hablas", "ты говоришь"]]);
    expect(texts(next.blocks[1]!)).toEqual([["soy"]]);
    expect(next.words).toEqual([{ word: "casa", translation: "дом" }]);
  });

  it("removes a topic with nothing left in it", () => {
    const emptied: DigestBlock = {
      id: "b3",
      title: "",
      rules: [""],
      view: { kind: "lines", lines: [""] },
      examples: [{ target: "", translation: "" }],
    };
    expect(cleanDigest({ ...digest, blocks: [emptied, formsOnly] }).blocks).toHaveLength(1);
  });
});
