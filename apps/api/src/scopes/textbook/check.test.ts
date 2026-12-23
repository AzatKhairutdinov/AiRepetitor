import { describe, expect, it } from "vitest";
import type { Digest, TextbookEdit } from "../../../../../libs/contract/src/server/api.schemas.ts";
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
  dictionaryWords: [],
  ...part,
});

/** A Digest with an example and a table whose cell has a changing part. */
const digest: Digest = {
  about: "Про дом.",
  map: [],
  blocks: [
    {
      id: "b1",
      title: "Дом",
      rules: ["Правило."],
      table: {
        columns: ["Форма"],
        rows: [
          [
            {
              segments: [
                { text: "com", changed: false },
                { text: "o en casa", changed: true },
              ],
            },
          ],
        ],
      },
      examples: [{ target: "La mesa está en la cocina.", translation: "Стол на кухне." }],
    },
  ],
  mistakes: [],
  words: [],
};
const check = (part: Partial<TextbookEdit>) => checkEdit(view, edit(part), checks, "m1", digest);

describe("checkEdit: a repeated Topic", () => {
  const topic = (title: string, section: "grammar" | "functions" = "grammar") => ({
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
    expect(check(topic("Прошедшее время", "functions"))).toEqual([]);
  });

  it("finds two new Topics that repeat each other", () => {
    const v = check({
      createTopics: [
        { ref: "t1", section: "functions", title: "Слова о еде" },
        { ref: "t2", section: "functions", title: "Слово о еде" },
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
    expect(created("Pretérito indefinido: hacer")).toEqual([]);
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

describe("checkEdit: the words for the Dictionary", () => {
  const word = (fields: Record<string, string> = {}) => ({
    topic: "Дом",
    word: "mesa",
    article: "la",
    translation: "стол",
    ...fields,
  });
  const checkWords = (...dictionaryWords: ReturnType<typeof word>[]) => check({ dictionaryWords });

  it("lets an example that stands word for word in the Digest pass", () => {
    expect(checkWords(word({ example: "la mesa está en la cocina" }))).toEqual([]);
    expect(checkWords(word({ example: "como en casa" }))).toEqual([]);
    expect(checkWords(word({ example: "" }))).toEqual([]);
  });

  it("finds an example that the Digest does not have word for word", () => {
    for (const example of ["La mesa está en la sala.", "mesa está en la coc"])
      expect(checkWords(word({ example }))).toEqual([
        `Пример слова «mesa» не стоит дословно в Конспекте: «${example}». Возьмите фразу из Конспекта или уберите пример.`,
      ]);
  });

  /** A long sentence, a mistake and a phrase with no final mark, which its Russian follows. */
  const room: Digest = {
    ...digest,
    blocks: [
      {
        id: "b1",
        title: "Спальня",
        rules: [
          "En la cama hay una sábana, una manta rosada, hay 2 almohadas blancas y unos cojines rosados, uno amarillo de forma redonda y uno de lunares. Al lado está la mesita.",
        ],
        examples: [{ target: "Pon el cojín en el sofá", translation: "Положи подушку на диван" }],
      },
    ],
    mistakes: [{ wrong: "Yo gusta el té", right: "Me gusta el té" }],
  };
  const inRoom = (example: string) =>
    checkEdit(view, edit({ dictionaryWords: [word({ example })] }), checks, "m1", room);

  it("lets an example that leaves out the middle of one sentence pass", () => {
    for (const example of [
      "En la cama hay unos cojines rosados, uno amarillo de forma redonda y uno de lunares.",
      "En la cama hay una sábana y uno de lunares.",
      "Pon el sofá.",
    ])
      expect(inRoom(example)).toEqual([]);
    expect(checkWords(word({ example: "La mesa en la cocina." }))).toEqual([]);
  });

  it.each([
    ["joins two sentences", "En la cama hay la mesita."],
    ["joins a phrase and its Russian", "Pon el cojín на диван"],
    ["joins a mistake and its correction", "Yo gusta me gusta el té"],
    [
      "does not keep the start of its sentence",
      "La cama hay unos cojines rosados y uno de lunares.",
    ],
    ["does not keep the end of its sentence", "En la cama hay unos cojines rosados."],
    ["leaves out two runs of words", "En la cama hay unos cojines, uno amarillo y uno de lunares."],
    [
      "has a word that its sentence does not have",
      "En la cama hay unos cojines rojos y uno de lunares.",
    ],
    [
      "repeats a word of its sentence",
      "En la cama hay una sábana, una manta rosada, hay 2 almohadas blancas y unos cojines rosados, uno amarillo de forma redonda y uno de de lunares.",
    ],
  ])("refuses an example that %s", (_, example) => {
    expect(inRoom(example)).toEqual([expect.stringContaining("не стоит дословно")]);
  });

  it("finds an empty word, translation and Topic", () => {
    expect(checkWords(word({ word: " " }))).toEqual([
      "В словах для Словаря есть пустое слово: впишите его или уберите запись.",
    ]);
    expect(checkWords(word({ translation: " " }))).toEqual(["У слова «mesa» нет перевода."]);
    expect(checkWords(word({ topic: "" }))).toEqual(["У слова «mesa» не названа тема."]);
  });

  it("finds one word named twice, with its article or without it", () => {
    expect(checkWords(word(), word({ word: "La Mesa" }))).toEqual([
      "Слово «Mesa» названо для Словаря дважды: оставьте одну запись.",
    ]);
  });

  it("lets a translation be a forbidden word or a stop word", () => {
    for (const translation of ["вопрос", "урок, задание", "кроме того"])
      expect(checkWords(word({ translation }))).toEqual([]);
  });

  it("keeps the sentence limit of a translation and checks the Russian of a Topic title", () => {
    const long = "стол ".repeat(checks.maxSentenceWords + 1).trim();
    expect(checkWords(word({ translation: long }))).toEqual([
      expect.stringContaining("Предложение длиннее"),
    ]);
    expect(checkWords(word({ topic: "Урок" }))).toEqual([
      "Запретное слово «урок» в тексте: «Урок».",
    ]);
  });

  it("reads an edit from before the Dictionary, which has no list", () => {
    const old = edit({});
    delete (old as Partial<TextbookEdit>).dictionaryWords;
    expect(checkEdit(view, old, checks, "m1", digest)).toEqual([]);
  });
});
