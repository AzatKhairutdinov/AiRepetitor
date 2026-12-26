// What the lesson model reads for an edit (ADR 0045): the contents of the Textbook, few Entries in
// full, and more of them when it asks.
import { describe, expect, it } from "vitest";
import type {
  Digest,
  RuleView,
  TextbookEdit,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import { digestWithoutPairs } from "../digest/index.ts";
import { embeddedPlaybook } from "../playbook/index.ts";
import { editWithoutPairs } from "./sheet.ts";
import {
  buildView,
  editRequest,
  fullEntries,
  moreEntries,
  sectionTitles,
  unseenEntries,
} from "./textbook.ts";

const titles = sectionTitles(embeddedPlaybook());

const digest = (...blocks: string[]): Digest => ({
  about: "Про прошедшее время.",
  map: [],
  blocks: blocks.map((title, i) => ({ id: `b${i}`, title, rules: [], examples: [] })),
  mistakes: [],
  words: [],
});
const edit = (part: Partial<TextbookEdit> = {}): TextbookEdit => ({
  createTopics: [],
  createEntries: [],
  updateEntries: [],
  upsertAngles: [],
  removeAngles: [],
  links: [],
  ...part,
});

const topicRow = (id: string, position: number) => ({
  id,
  profileId: "p",
  section: "grammar",
  title: `Тема ${position}`,
  position,
});
const entryRow = (id: string, topicId: string, title: string, rule: string, position = 0) => ({
  id,
  topicId,
  title,
  rule: JSON.stringify([rule]),
  tableJson: null as string | null,
  viewJson: null as string | null,
  exceptions: null,
  tenses: null,
  examples: "[]",
  position,
});

/** 100 Entries in 10 Topics; the titles of the first two Topics share a word with the lesson. */
const big = () =>
  buildView({
    topics: Array.from({ length: 10 }, (_, t) => topicRow(`t${t}`, t)),
    entries: Array.from({ length: 100 }, (_, i) => {
      const t = Math.floor(i / 10);
      const title = t < 2 ? `Прошедшее время ${i}` : `Артикли ${i}`;
      return entryRow(`e${i}`, `t${t}`, title, `Правило ${i}.`, i % 10);
    }),
    angles: [],
    links: [],
    sources: [{ entryId: "e95", materialId: "m1" }],
  });

const contents = (text: string) => text.match(/^ {2}- E\d+ «.*$/gm) ?? [];
const inFull = (text: string) => text.match(/^### E\d+ «.*$/gm) ?? [];

describe("editRequest: a Textbook of 100 Entries", () => {
  const view = big();
  const lesson = digest("Прошедшее время");
  const subject = { materialId: "m2", digest: lesson, previous: null };
  const request = editRequest(view, titles, subject, fullEntries(view, lesson, "m2"));

  it("gives one contents line for every Entry, and 12 Entries in full", () => {
    expect(contents(request)).toHaveLength(100);
    expect(inFull(request)).toHaveLength(12);
    expect(contents(request)).toContain("  - E100 «Артикли 99»: Правило 99.");
    expect(request).not.toContain("# Урок делают заново");
  });

  it("gives the Entries of the lesson in full too when the lesson is made again", () => {
    const full = fullEntries(view, lesson, "m1");
    const again = editRequest(view, titles, { ...subject, materialId: "m1", redo: true }, full);
    expect(inFull(again)).toHaveLength(13);
    expect(inFull(again)[0]).toContain("«Артикли 95»");
    expect(again).toContain("# Урок делают заново: его Пункты");
  });

  it("gives more Entries in full in a message of its own", () => {
    const more = moreEntries(view, ["e50", "e51", "gone"], "m2");
    expect(more).toMatch(/^# Ещё Пункты целиком\n\n### E\d+ «Артикли 50»/);
    expect(inFull(more)).toHaveLength(2);
    expect(more).toContain("Правило 51.");
  });

  it("finds the Entries that the edit changes but did not get in full", () => {
    const [seen, hidden] = ["e0", "e60"].map((id) => view.entryById.get(id)!.key);
    const changed = edit({
      updateEntries: [{ entry: seen! }, { entry: hidden! }, { entry: "ne1" }],
      upsertAngles: [{ entry: hidden!, heading: "Иначе", text: "Иначе." }],
    });
    expect(unseenEntries(view, changed, fullEntries(view, lesson, "m2"))).toEqual(["e60"]);
  });
});

const cell = (text: string) => ({ segments: [{ text, changed: false }] });
const wrongPair = { wrong: "en la mañana", right: cell("por la mañana") };
const realPair = { wrong: "en cocina", right: cell("en la cocina") };
const example = { target: "Por la mañana leo.", translation: "Утром я читаю." };
const correction = (...corrections: (typeof wrongPair)[]): RuleView => ({
  kind: "correction",
  corrections,
});

const viewRow = (rows: Partial<ReturnType<typeof entryRow>>) =>
  buildView({
    topics: [topicRow("t", 0)],
    entries: [
      {
        ...entryRow("e", "t", "Утро", "Скажите так."),
        viewJson: JSON.stringify(correction(wrongPair, realPair)),
        ...rows,
      },
    ],
    angles: [],
    links: [],
    sources: [],
  });

describe("contents list: the main form of an Entry", () => {
  const line = (rows: Partial<ReturnType<typeof entryRow>>) => {
    const view = viewRow({ viewJson: null, ...rows });
    const subject = { materialId: "m1", digest: digest(), previous: null };
    return contents(editRequest(view, titles, subject, []))[0];
  };

  it("is the first column of the table, else the start of the rule", () => {
    const table = { columns: ["Форма", "Лицо"], rows: [[cell("hablo"), cell("yo")]] };
    expect(line({ tableJson: JSON.stringify(table) })).toBe("  - E1 «Утро»: hablo");
    expect(line({})).toBe("  - E1 «Утро»: Скажите так.");
  });

  it("is cut to 80 characters", () => {
    const form = line({ rule: JSON.stringify(["а".repeat(200)]) })!.split(": ")[1];
    expect(form).toBe(`${"а".repeat(79)}…`);
  });
});

describe("pairs that are correct language", () => {
  const lesson: Digest = {
    ...digest(),
    mistakes: [
      { wrong: "en la mañana", right: "por la mañana", note: "Так говорят." },
      { wrong: "en cocina", right: "en la cocina", note: "Нужен артикль." },
    ],
    blocks: [
      {
        id: "b1",
        title: "Утро",
        rules: [],
        view: correction(wrongPair, realPair),
        examples: [example],
      },
    ],
  };

  it("leave «Частые ошибки» and the correction views of the Конспект", () => {
    const left = digestWithoutPairs(lesson, ["en la mañana"]);
    expect(left.mistakes.map((m) => m.wrong)).toEqual(["en cocina"]);
    expect(left.blocks[0]?.view).toEqual(correction(realPair));
  });

  it("leave a simple table in place of a correction view with no pair left", () => {
    const left = digestWithoutPairs(lesson, ["en la mañana", "en cocina"]);
    expect(left.mistakes).toEqual([]);
    expect(left.blocks[0]?.view).toMatchObject({
      kind: "simple",
      table: { rows: [[cell(example.target), cell(example.translation)]] },
    });
  });

  it("leave the correction views of the edit", () => {
    const changed = edit({
      createEntries: [
        {
          ref: "ne1",
          topic: "T1",
          title: "Вечер",
          rule: [],
          view: correction(wrongPair, realPair),
          examples: [example],
        },
      ],
      updateEntries: [{ entry: "E1", view: correction(wrongPair, realPair) }],
    });
    const left = editWithoutPairs(viewRow({}), changed, ["en la mañana"]);
    expect(left.createEntries[0]?.view).toEqual(correction(realPair));
    expect(left.updateEntries[0]?.view).toEqual(correction(realPair));
  });
});
