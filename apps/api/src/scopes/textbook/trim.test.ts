// The trim of an edit that no review accepted (ADR 0027): only the smallest wrong part goes.
import type { ReviewError } from "@airepetitor/flows";
import { describe, expect, it } from "vitest";
import type { Digest, TextbookEdit } from "../../../../../libs/contract/src/server/api.schemas.ts";
import { embeddedPlaybook } from "../playbook/index.ts";
import { trimSheets } from "./edit.ts";
import { buildView, sectionTitles } from "./textbook.ts";
import { trimEdit } from "./trim.ts";

const playbook = embeddedPlaybook();
const kitchen = { target: "La mesa está en la cocina.", translation: "Стол на кухне." };
const floor = { target: "El suelo está frío.", translation: "Пол холодный." };
const digest: Digest = {
  about: "Про дом.",
  map: [],
  blocks: [{ id: "b1", title: "Дом", rules: ["Комнаты."], examples: [kitchen, floor] }],
  mistakes: [],
  words: [],
};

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
  dictionaryWords: [],
  ...part,
});
const input = {
  view,
  titles: sectionTitles(playbook),
  materialId: "m1",
  digest,
  checks: playbook.checks,
};
const trim = (part: Partial<TextbookEdit>, remarks: ReviewError[] = []) =>
  trimEdit(input, edit(part), remarks);
const remark = (quote: string, kind: ReviewError["kind"] = "факт"): ReviewError => ({
  kind,
  quote,
  fix: "Уберите.",
});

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
const mesa = { topic: "Дом", word: "mesa", article: "la", translation: "стол" };
const hablar = { topic: "Общение", word: "hablar", preposition: "de", translation: "говорить" };
const traer = { topic: "Дом", word: "traer", translation: "принести" };

describe("trimEdit: the smallest part a remark names", () => {
  it("removes a table row and a rule line, and keeps the rule", () => {
    const out = trim({ createTopics: [home], createEntries: [rooms] }, [
      remark("Перед кухней всегда стоит la.", "добавлено"),
      remark("suelo | el", "добавлено"),
    ]);
    expect(out.edit.createEntries).toEqual([
      {
        ...rooms,
        rule: ["Комнаты называют с артиклем."],
        table: { ...rooms.table, rows: [[cell("mesa"), cell("la")]] },
      },
    ]);
    expect(out).toMatchObject({ skipped: [], empty: false });
  });

  it("removes a wrong article or preposition, and keeps the word", () => {
    const out = trim({ dictionaryWords: [mesa, hablar] }, [remark("la mesa"), remark("hablar de")]);
    expect(out.edit.dictionaryWords).toEqual([
      { topic: "Дом", word: "mesa", translation: "стол" },
      { topic: "Общение", word: "hablar", translation: "говорить" },
    ]);
    expect(out.skipped).toEqual([]);
  });

  it("takes the article out of a word that repeats it", () => {
    const out = trim({ dictionaryWords: [{ ...mesa, word: "el mesa", article: "el" }] }, [
      remark("артикль у «el mesa»: el"),
    ]);
    expect(out.edit.dictionaryWords).toEqual([{ topic: "Дом", word: "mesa", translation: "стол" }]);
    expect(out.skipped).toEqual([]);
  });

  it("removes a word example the Code Check finds wrong, and keeps the word", () => {
    const out = trim({ dictionaryWords: [{ ...traer, example: "Traigo pan." }] });
    expect(out.edit.dictionaryWords).toEqual([traer]);
    expect(out.skipped).toEqual([]);
  });

  it("removes the only example of a new rule, and keeps the rule", () => {
    const out = trim({ createTopics: [home], createEntries: [rooms] }, [remark(kitchen.target)]);
    expect(out.edit.createEntries).toEqual([{ ...rooms, examples: [] }]);
    expect(out.skipped).toEqual([]);
  });

  it("skips a word with a wrong translation, and names it", () => {
    const out = trim({ dictionaryWords: [mesa, traer] }, [remark("traer — принести")]);
    expect(out.edit.dictionaryWords).toEqual([mesa]);
    expect(out).toMatchObject({ skipped: ["traer"], empty: false });
  });

  it("skips a whole wrong rule with what points to it, and names it", () => {
    const out = trim(
      {
        createTopics: [home],
        createEntries: [rooms],
        upsertAngles: [{ entry: "ne1", heading: "Через дом", text: "Осмотрите дом." }],
        links: [{ entry: "E1", seeAlso: "ne1" }],
        dictionaryWords: [mesa],
      },
      [remark("Комнаты", "добавлено")],
    );
    expect(out.edit).toEqual(edit({ dictionaryWords: [mesa] }));
    expect(out).toMatchObject({ skipped: ["Комнаты"], empty: false });
  });
});

describe("trimEdit: a change of an old rule", () => {
  const added = { target: kitchen.target, translation: kitchen.translation };
  const change = { entry: "E1", examples: [oldExample, added] };

  it("keeps the old rule when the added line is wrong", () => {
    const out = trim({ updateEntries: [{ ...change, rule: [OLD_LINE, "Лишняя строка."] }] }, [
      remark("Лишняя строка.", "добавлено"),
    ]);
    expect(out.edit.updateEntries).toEqual([change]);
    expect(out.skipped).toEqual([]);
  });

  it("skips the part of the change that would lose an old line", () => {
    const out = trim({ updateEntries: [{ ...change, rule: [OLD_LINE, "Новая строка."] }] }, [
      remark(OLD_LINE),
    ]);
    expect(out.edit.updateEntries).toEqual([change]);
  });

  it("names the rule when nothing of the change goes in", () => {
    const out = trim({ updateEntries: [{ entry: "E1", rule: ["Другая строка."] }] });
    expect(out.edit.updateEntries).toEqual([]);
    expect(out).toMatchObject({ skipped: ["Pretérito indefinido: -ar"], empty: true });
  });
});

describe("trimEdit: a remark with no place", () => {
  const part = { createTopics: [home], createEntries: [rooms], dictionaryWords: [mesa] };

  it("skips every rule change for a repeated rule, and adds the words", () => {
    const out = trim(part, [remark("Это уже сказано в другом месте Учебника.", "дубль")]);
    expect(out.edit).toEqual(edit({ dictionaryWords: [mesa] }));
    expect(out).toMatchObject({ skipped: ["Комнаты"], empty: false });
  });

  it("leaves nothing for another kind of remark", () => {
    const out = trim(part, [remark("Это нигде не стоит в тексте правки.", "добавлено")]);
    expect(out).toMatchObject({ skipped: ["Комнаты", "mesa"], empty: true });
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

  it("removes the second of a word named twice", () => {
    const out = trim({ dictionaryWords: [mesa, { ...mesa, translation: "парта" }] });
    expect(out.edit.dictionaryWords).toEqual([mesa]);
    expect(out.skipped).toEqual([]);
  });

  it("skips a change that is too long or points nowhere", () => {
    const long = { columns: ["Слово"], rows: Array.from({ length: 201 }, () => [cell("mesa")]) };
    const out = trim({
      createEntries: [{ ...plain, table: long }],
      upsertAngles: [{ entry: "E9", heading: "Иначе", text: "Иначе." }],
      dictionaryWords: [mesa],
    });
    expect(out.edit).toEqual(edit({ dictionaryWords: [mesa] }));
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
  const sheets = (part: Partial<TextbookEdit>, remarks: ReviewError[] = []) =>
    trimSheets(input, edit(part), remarks);
  const simple = {
    kind: "simple",
    table: {
      columns: ["Пример", "Перевод"],
      rows: [[cell(kitchen.target), cell(kitchen.translation)]],
    },
  };
  const created = { createTopics: [home], createEntries: [rooms] };

  it("shows a simple table in place of a view that the report faults", () => {
    const out = sheets(created, [remark("Формула: en")]);
    expect(out.edit.createEntries).toEqual([{ ...rooms, view: simple }]);
    expect(out).toMatchObject({ skipped: [], empty: false });
  });

  it("shows a simple table where there is no view", () => {
    const { view: _, ...bare } = rooms;
    const out = sheets({ createTopics: [home], createEntries: [bare] });
    expect(out.edit.createEntries).toEqual([{ ...bare, view: simple }]);
    expect(out.skipped).toEqual([]);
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
    const out = trimSheets(older, edit({ createTopics: [home], createEntries: [bare] }), []);
    expect(out.edit.createEntries).toEqual([bare]);
  });
});
