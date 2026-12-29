// What the lesson model reads for an edit (ADR 0045): the contents of the Textbook, few Entries in
// full, and more of them when it asks. And what a fix of an edit may answer (ADR 0048).
import { describe, expect, it } from "vitest";
import type { Digest, TextbookEdit } from "../../../../../libs/contract/src/server/api.schemas.ts";
import { embeddedPlaybook } from "../playbook/index.ts";
import {
  buildView,
  checkEdit,
  editFixShape,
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
  originId: null,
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
  mistakeName: null,
  originId: null,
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
    lessons: [],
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
const viewRow = (rows: Partial<ReturnType<typeof entryRow>>) =>
  buildView({
    topics: [topicRow("t", 0)],
    entries: [{ ...entryRow("e", "t", "Утро", "Скажите так."), ...rows }],
    angles: [],
    links: [],
    sources: [],
    lessons: [],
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

describe("editFixShape: the lists and Entries of a fix", () => {
  const checks = embeddedPlaybook().checks;
  const example = { target: "Hablé con Ana.", translation: "Я поговорил с Аной." };
  /** «m1» gave the rule of E1 and only an Angle of E2. */
  const view = buildView({
    topics: [topicRow("t", 0)],
    entries: [
      entryRow("e1", "t", "Pretérito indefinido", "Окончание -é.", 0),
      entryRow("e2", "t", "Предлоги места", "Скажите так.", 1),
    ],
    angles: [
      {
        entryId: "e2",
        materialId: "m1",
        heading: "Где",
        text: "Где предмет.",
        createdAt: new Date(0),
      },
    ],
    links: [],
    sources: [
      { entryId: "e1", materialId: "m1" },
      { entryId: "e2", materialId: "m0" },
    ],
    lessons: [],
  });
  const fixOf = (part: Partial<TextbookEdit>, redo = false) => {
    const written = edit(part);
    return editFixShape(view, written, checkEdit(view, written, checks, "m1", redo));
  };
  /** Each list of the shape with the Entries it may name, or «any». */
  const lists = (shape: ReturnType<typeof fixOf>) => {
    type List = { items: { properties: { entry?: { enum?: string[] } } } };
    const { properties } = shape.responseFormat().schema as { properties: Record<string, List> };
    return Object.fromEntries(
      Object.entries(properties).map(([name, { items }]) => [
        name,
        items.properties.entry?.enum ?? "any",
      ]),
    );
  };
  const tooMany = { entry: "E1", examples: [example, example, example] };
  const repeated = {
    ref: "ne1",
    topic: "T1",
    title: "Pretérito indefinido",
    rule: ["Правило."],
    examples: [example],
  };

  it("holds only the list of the faulted operation, with its Entry", () => {
    const shape = fixOf({ updateEntries: [tooMany] });
    expect(lists(shape)).toEqual({ updateEntries: ["E1"] });
    expect(shape.read(JSON.stringify({ updateEntries: [{ entry: "E1" }] })).ok).toBe(true);
    expect(shape.read(JSON.stringify({ updateEntries: [{ entry: "E2" }] })).ok).toBe(false);
    expect(shape.read(JSON.stringify({ updateEntries: [], links: [] })).ok).toBe(false);
  });

  it("lets a new Пункт that repeats one update the named Пункт", () => {
    expect(lists(fixOf({ createEntries: [repeated] }))).toEqual({
      createEntries: "any",
      updateEntries: ["E1"],
      upsertAngles: ["E1"],
    });
  });

  it("lets a Пункт that the edit left out be written as the remark asks, or dropped", () => {
    expect(lists(fixOf({}, true))).toEqual({
      createEntries: "any",
      updateEntries: ["E1"],
      upsertAngles: ["E2"],
      dropEntries: ["E1", "E2"],
    });
  });

  it("names no Entry where the edit names one that is not there", () => {
    expect(lists(fixOf({ updateEntries: [{ ...tooMany, entry: "E9" }] }))).toEqual({
      createTopics: "any",
      createEntries: "any",
      updateEntries: "any",
    });
  });
});
