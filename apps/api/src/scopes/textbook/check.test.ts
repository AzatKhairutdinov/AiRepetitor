import { describe, expect, it } from "vitest";
import type { TextbookEdit } from "../../../../../libs/contract/src/server/api.schemas.ts";
import { embeddedPlaybook } from "../playbook/index.ts";
import { checkEdit } from "./index.ts";
import { buildView } from "./textbook.ts";

const checks = embeddedPlaybook().checks;
const example = [{ target: "Hablé con mi madre.", translation: "Я поговорил с мамой." }];

/** A Textbook with the Topic «Прошедшие времена» (grammar) and the Entry «Pretérito indefinido: -ar». */
const view = buildView({
  topics: [
    { id: "topic-1", profileId: "p", section: "grammar", title: "Прошедшие времена", position: 0 },
  ],
  entries: [
    {
      id: "entry-1",
      topicId: "topic-1",
      title: "Pretérito indefinido: -ar",
      rule: JSON.stringify(["Глаголы на -ar получают окончания -é, -aste, -ó."]),
      tableJson: null,
      examples: JSON.stringify(example),
      position: 0,
    },
  ],
  angles: [],
  links: [],
  sources: [],
});

const entry = (ref: string, title: string, topic = "T1") => ({
  ref,
  topic,
  title,
  rule: ["Правило."],
  examples: example,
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
const check = (part: Partial<TextbookEdit>) => checkEdit(view, edit(part), checks, "m1");

describe("checkEdit: a repeated Topic", () => {
  const topic = (title: string, section: "grammar" | "vocabulary" = "grammar") => ({
    createTopics: [{ ref: "t1", section, title }],
    createEntries: [entry("n1", "Новый пункт", "t1")],
  });

  it("finds a Topic whose title has the same stems", () => {
    expect(check(topic("Прошедшее время"))).toEqual([
      "Тема «Прошедшее время» уже есть (T1): дополните её.",
    ]);
  });

  it("finds a Topic with the same title in other letters and order", () => {
    expect(check(topic("времена, ПРОШЕДШИЕ"))).toHaveLength(1);
  });

  it("lets a Topic with other stems pass", () => {
    expect(check(topic("Прошедшие времена: неправильные глаголы"))).toEqual([]);
    expect(check(topic("Будущие времена"))).toEqual([]);
  });

  it("looks only inside the Section", () => {
    expect(check(topic("Прошедшее время", "vocabulary"))).toEqual([]);
  });

  it("finds two new Topics that repeat each other", () => {
    const v = check({
      createTopics: [
        { ref: "t1", section: "vocabulary", title: "Слова о еде" },
        { ref: "t2", section: "vocabulary", title: "Слово о еде" },
      ],
      createEntries: [entry("n1", "Первый", "t1"), entry("n2", "Второй", "t2")],
    });
    expect(v).toEqual(["Тема «Слово о еде» повторяет новую Тему «Слова о еде»: оставьте одну."]);
  });
});

describe("checkEdit: a repeated Entry", () => {
  const created = (...titles: string[]) =>
    check({ createEntries: titles.map((t, i) => entry(`n${i + 1}`, t)) });

  it("finds an Entry with the same title word for word", () => {
    expect(created("Pretérito Indefinido: -ar")).toEqual([
      "Пункт «Pretérito Indefinido: -ar» уже есть (E1): обновите его.",
    ]);
  });

  it("finds an Entry when the share of common stems reaches 0.75", () => {
    expect(created("Глаголы на -ar в pretérito indefinido")).toEqual([
      "Пункт «Глаголы на -ar в pretérito indefinido» уже есть (E1): обновите его.",
    ]);
  });

  it("keeps «ar», «er» and «ir» apart", () => {
    expect(created("Pretérito indefinido: -er и -ir")).toEqual([]);
    expect(created("Pretérito indefinido: ser и ir")).toEqual([]);
  });

  it("lets a title with other stems pass", () => {
    expect(created("Слова о времени", "Ударение в словах")).toEqual([]);
  });

  it("finds two new Entries that repeat each other", () => {
    expect(created("Артикли в испанском", "Артикль в испанском")).toEqual([
      "Пункт «Артикль в испанском» повторяет новый Пункт «Артикли в испанском»: оставьте один.",
    ]);
  });

  it("compares a title of function words only word for word", () => {
    expect(created("Из в на", "На в из")).toEqual([]);
    expect(created("Из в на", "Из в на")).toHaveLength(1);
    expect(created("Из в на", "О не за")).toEqual([]);
  });
});
