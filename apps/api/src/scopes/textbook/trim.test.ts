// The trim of an edit that its fixes did not make right (ADR 0027): only the smallest wrong part
// that a Code Check violation names goes.
import { describe, expect, it } from "vitest";
import type { TextbookEdit } from "../../../../../libs/contract/src/server/api.schemas.ts";
import { embeddedPlaybook } from "../playbook/index.ts";
import { trimSheets } from "./edit.ts";
import { buildView, leftOutEntries, sectionTitles } from "./textbook.ts";
import { trimEdit } from "./trim.ts";

const playbook = embeddedPlaybook();
const kitchen = { target: "La mesa está en la cocina.", translation: "Стол на кухне." };
const floor = { target: "El suelo está frío.", translation: "Пол холодный." };

/** A Textbook with one Topic (T1) and one Entry (E1). */
const OLD_LINE = "Глаголы на -ar получают окончания -é, -aste, -ó.";
const oldExample = { target: "Hablé con mi madre.", translation: "Я поговорил с мамой." };
const view = buildView({
  topics: [
    { id: "topic-1", profileId: "p", section: "grammar", title: "Прошедшие времена", position: 0 },
  ],
  entries: [
    {
      id: "entry-1",
      topicId: "topic-1",
      title: "Pretérito indefinido: -ar",
      rule: JSON.stringify([OLD_LINE]),
      tableJson: null,
      viewJson: null,
      exceptions: null,
      tenses: null,
      examples: JSON.stringify([oldExample]),
      position: 0,
    },
  ],
  angles: [],
  links: [],
  sources: [],
});

const edit = (part: Partial<TextbookEdit>): TextbookEdit => ({
  createTopics: [],
  createEntries: [],
  updateEntries: [],
  upsertAngles: [],
  removeAngles: [],
  links: [],
  ...part,
});
const input = {
  view,
  titles: sectionTitles(playbook),
  materialId: "m1",
  checks: playbook.checks,
};
const trim = (part: Partial<TextbookEdit>) => trimEdit(input, edit(part));
/** A translation that is not plain Russian: a Code Check names the example that holds it. */
const unplain = { target: kitchen.target, translation: "Данный стол." };

const cell = (text: string) => ({ segments: [{ text, changed: false }] });
const home = { ref: "nt1", section: "grammar" as const, title: "Дом" };
const rooms = {
  ref: "ne1",
  topic: "nt1",
  title: "Комнаты",
  rule: ["Комнаты называют с артиклем.", "Перед кухней всегда стоит la."],
  view: { kind: "formula" as const, formulas: [{ parts: [cell("en").segments[0]!] }] },
  table: {
    columns: ["Слово", "Артикль"],
    rows: [
      [cell("mesa"), cell("la")],
      [cell("suelo"), cell("el")],
    ],
  },
  examples: [kitchen],
};

describe("trimEdit: the smallest part a violation names", () => {
  it("removes a table row and a rule line, and keeps the rule", () => {
    const long = cell("это очень длинная подпись из многих разных слов для одной клетки таблицы");
    const table = { ...rooms.table, rows: [...rooms.table.rows, [cell("silla"), long]] };
    const out = trim({
      createTopics: [home],
      createEntries: [{ ...rooms, rule: [rooms.rule[0]!, "Данный стол."], table }],
    });
    expect(out.edit.createEntries).toEqual([{ ...rooms, rule: [rooms.rule[0]!] }]);
    expect(out).toMatchObject({ skipped: [], empty: false });
  });

  it("removes the only example of a new rule, and keeps the rule", () => {
    const out = trim({
      createTopics: [home],
      createEntries: [{ ...rooms, examples: [unplain] }],
    });
    expect(out.edit.createEntries).toEqual([{ ...rooms, examples: [] }]);
    expect(out.skipped).toEqual([]);
  });

  it("skips a whole wrong rule with what points to it, and names it", () => {
    const out = trim({
      createEntries: [{ ...rooms, topic: "T9" }],
      upsertAngles: [{ entry: "ne1", heading: "Через дом", text: "Осмотрите дом." }],
      links: [{ entry: "E1", seeAlso: "ne1" }],
    });
    expect(out.edit).toEqual(edit({}));
    expect(out).toMatchObject({ skipped: ["Комнаты"], empty: true });
  });
});

describe("trimEdit: a change of an old rule", () => {
  const added = { target: kitchen.target, translation: kitchen.translation };
  const change = { entry: "E1", examples: [oldExample, added] };

  it("keeps the old rule when the added line may not go in", () => {
    const out = trim({ updateEntries: [{ ...change, rule: [OLD_LINE, "Лишняя строка."] }] });
    expect(out.edit.updateEntries).toEqual([change]);
    expect(out.skipped).toEqual([]);
  });

  it("skips the part of the change that would lose an old example", () => {
    const out = trim({ updateEntries: [{ entry: "E1", examples: [added] }] });
    expect(out.edit.updateEntries).toEqual([]);
    expect(out).toMatchObject({ skipped: ["Pretérito indefinido: -ar"], empty: true });
  });

  it("names the rule when nothing of the change goes in", () => {
    const out = trim({ updateEntries: [{ entry: "E1", rule: ["Другая строка."] }] });
    expect(out.edit.updateEntries).toEqual([]);
    expect(out).toMatchObject({ skipped: ["Pretérito indefinido: -ar"], empty: true });
  });
});

describe("trimEdit: Code Check violations", () => {
  const plain = { ...rooms, topic: "T1" };

  it("keeps the first two examples", () => {
    const third = { target: "Hay una mesa.", translation: "Есть стол." };
    const out = trim({ createEntries: [{ ...plain, examples: [kitchen, floor, third] }] });
    expect(out.edit.createEntries[0]?.examples).toEqual([kitchen, floor]);
  });

  it("removes a line that is not plain Russian", () => {
    const out = trim({ createEntries: [{ ...plain, rule: ["Комнаты.", "Данный стол."] }] });
    expect(out.edit.createEntries[0]?.rule).toEqual(["Комнаты."]);
  });

  it("skips a change that is too long or points nowhere", () => {
    const long = { columns: ["Слово"], rows: Array.from({ length: 201 }, () => [cell("mesa")]) };
    const out = trim({
      createEntries: [{ ...plain, table: long }],
      upsertAngles: [{ entry: "E9", heading: "Иначе", text: "Иначе." }],
    });
    expect(out.edit).toEqual(edit({}));
    expect(out.skipped).toEqual(["Комнаты"]);
  });

  it("moves the rules of a repeated new Topic into the known one", () => {
    const out = trim({
      createTopics: [{ ...home, title: "Прошедшие времена" }],
      createEntries: [rooms],
    });
    expect(out.edit).toEqual(edit({ createEntries: [plain] }));
    expect(out.skipped).toEqual([]);
  });
});

describe("trimSheets: a new sheet that stays wrong", () => {
  const sheets = (part: Partial<TextbookEdit>) => trimSheets(input, edit(part));
  const simple = {
    kind: "simple",
    table: {
      columns: ["Пример", "Перевод"],
      rows: [[cell(kitchen.target), cell(kitchen.translation)]],
    },
  };
  it("shows a simple table where there is no view", () => {
    const { view: _, ...bare } = rooms;
    const out = sheets({ createTopics: [home], createEntries: [bare] });
    expect(out.edit.createEntries).toEqual([{ ...bare, view: simple }]);
    expect(out.skipped).toEqual([]);
  });

  const formula = (result: string, ...parts: string[]) => ({
    parts: parts.map((text) => ({ text, changed: false })),
    result,
  });
  const sound = formula("en la", "en", "la");
  const unbuilt = formula("paso", "yo", "paso");
  const viewed = (view: object) => ({
    createTopics: [home],
    createEntries: [{ ...rooms, table: undefined, view } as TextbookEdit["createEntries"][number]],
  });
  const viewOf = (out: ReturnType<typeof sheets>) => out.edit.createEntries[0]?.view;
  const table = { kind: "table", table: rooms.table, formulas: [sound, unbuilt] };

  it("removes only the wrong formula of a table view", () => {
    const out = sheets(viewed(table));
    expect(viewOf(out)).toEqual({ ...table, formulas: [sound] });
    expect(out.skipped).toEqual([]);
  });

  it("shows a simple table in place of a wrong formula view", () => {
    const out = sheets(viewed({ kind: "formula", formulas: [unbuilt] }));
    expect(viewOf(out)).toEqual(simple);
  });

  const equal = { wrong: "No me gustáis", right: cell("No me gustáis") };
  const real = { wrong: "en cocina", right: cell("en la cocina") };

  it("removes a pair of two equal sides from a correction view", () => {
    const out = sheets(viewed({ kind: "correction", corrections: [equal, real] }));
    expect(viewOf(out)).toEqual({ kind: "correction", corrections: [real] });
  });

  it("shows a simple table where a correction view has no pair left", () => {
    const out = sheets(viewed({ kind: "correction", corrections: [equal] }));
    expect(viewOf(out)).toEqual(simple);
  });

  it("cuts a long explanation to three sentences", () => {
    const rule = ["Это стол. Это стул.", "Это дом. Это пол."];
    const out = sheets({ createTopics: [home], createEntries: [{ ...rooms, rule }] });
    expect(out.edit.createEntries[0]?.rule).toEqual(["Это стол. Это стул.", "Это дом."]);
    expect(out.skipped).toEqual([]);
  });

  it("builds no table for instructions from before the views", () => {
    const { view: _, ...bare } = rooms;
    const older = { ...input, checks: { ...playbook.checks, maxCaptionWords: undefined } };
    const out = trimSheets(older, edit({ createTopics: [home], createEntries: [bare] }));
    expect(out.edit.createEntries).toEqual([bare]);
  });
});

describe("trimEdit: a lesson made again", () => {
  /** E1 is the Entry of the fixture above, and its rule is from `m1`. */
  const lesson = buildView({
    topics: [{ id: "topic-1", profileId: "p", section: "grammar", title: "Времена", position: 0 }],
    entries: [
      {
        id: "entry-1",
        topicId: "topic-1",
        title: "Окончания",
        rule: JSON.stringify([OLD_LINE]),
        tableJson: null,
        viewJson: null,
        exceptions: null,
        tenses: null,
        examples: JSON.stringify([oldExample]),
        position: 0,
      },
    ],
    angles: [],
    links: [],
    sources: [{ entryId: "entry-1", materialId: "m1" }],
  });
  const redo = (part: Partial<TextbookEdit>) =>
    trimEdit({ ...input, view: lesson, redo: true }, edit(part));

  it("keeps a rule written again without its wrong example and with no old line", () => {
    const whole = { entry: "E1", rule: ["Новая строка."], view: rooms.view, examples: [unplain] };
    const out = redo({ updateEntries: [whole] });
    expect(out.edit.updateEntries).toEqual([{ ...whole, examples: [] }]);
    expect(leftOutEntries(lesson, out.edit, "m1")).toEqual([]);
  });

  it("counts a dropped Пункт as something to apply", () => {
    const out = redo({ dropEntries: [{ entry: "E1" }] });
    expect(out.edit.dropEntries).toEqual([{ entry: "E1" }]);
    expect(out.empty).toBe(false);
  });
});
