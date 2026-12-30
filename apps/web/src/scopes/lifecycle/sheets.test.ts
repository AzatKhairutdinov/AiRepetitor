import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  Dictionary,
  Digest,
  MaterialList,
  Textbook,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import { DIGEST, TEXTBOOK } from "../../screenshot/fixtures.ts";
import type { Block, Run } from "./sheet.ts";
import { type Choice, type Notebook, fileName, makeSheet } from "./sheets.ts";

const SPANISH: Notebook = { id: "p1", language: "es", name: "Испанский" };

const DICTIONARY: Dictionary = {
  choices: [],
  topics: [
    {
      id: "d1",
      title: "Путешествия",
      words: [
        {
          id: "w1",
          word: "manta",
          article: "la",
          translation: "плед",
          example: "Necesito otra manta.",
          known: true,
        },
        { id: "w2", word: "conducir", translation: "водить", form: "yo conduzco" },
        { id: "w3", word: "hablar", translation: "говорить", form: "yo hablo", regularForm: true },
      ],
    },
    {
      id: "d2",
      title: "Разобрать",
      unsorted: true,
      words: [
        {
          id: "w4",
          word: "go",
          translation: "идти",
          principalParts: [{ form: "went", irregular: true }, { form: "gone" }],
          hasForms: true,
        },
        { id: "w5", word: "soñar", preposition: "con", translation: "мечтать о" },
      ],
    },
    { id: "d3", title: "Пустая", words: [] },
  ],
};

/** A lesson in the form of today: each Topic has its view. */
const VIEWED: Digest = {
  about: "Урок о том, кто это и где это.",
  map: [],
  blocks: [
    {
      id: "b1",
      title: "Soy и estoy",
      rules: ["Soy говорит, кто это, estoy — где это."],
      view: {
        kind: "fork",
        fork: {
          question: "О чём вы говорите?",
          branches: [
            { label: "Кто это", form: "soy", example: "Soy Ana." },
            { label: "Где это", form: "estoy", example: "Estoy aquí." },
          ],
        },
        formulas: [
          {
            parts: [
              { text: "estar", changed: false },
              { text: "ndo", changed: true },
            ],
            result: "estando",
          },
        ],
      },
      examples: [
        { target: "Soy Ana.", translation: "Я Ана." },
        { target: "Estoy aquí.", translation: "Я здесь." },
      ],
    },
  ],
  words: [{ word: "aquí", translation: "здесь" }],
};

const lessons = (...ids: string[]): MaterialList => ({
  // The API lists the newest lesson first.
  items: ids.map((id) => ({
    id,
    profileId: "p1",
    title: `Тема ${id}`,
    status: "digestReady" as const,
    createdAt: "2026-03-14T09:00:00Z",
  })),
});

/** What the app answers to each read; an address without an answer is a 404. */
let answers: Record<string, unknown>;

beforeEach(() => {
  answers = {
    "/profiles/p1/dictionary": DICTIONARY,
    "/profiles/p1/textbook": TEXTBOOK,
    "/profiles/p1/materials": lessons("m2", "m1"),
    "/materials/m1/digest": DIGEST,
    "/materials/m2/digest": VIEWED,
  };
  vi.stubGlobal("fetch", async (url: string) =>
    url in answers ? Response.json(answers[url]) : Response.json({}, { status: 404 }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const runs = (text: Block["text"]): Exclude<Run, string>[] =>
  (Array.isArray(text) ? text : [text ?? ""]).map((r) => (typeof r === "string" ? { text: r } : r));

/** Every block of the file, from top to bottom. */
const blocks = (list: Block[]): Block[] =>
  list.flatMap((b) => [
    b,
    ...blocks(b.stack ?? []),
    ...blocks(b.columns ?? []),
    ...blocks(b.table?.body.flat() ?? []),
  ]);

/** The text of the file, one line for each block that has one. */
const lines = (list: Block[]) =>
  blocks(list)
    .filter((b) => b.text !== undefined)
    .map((b) =>
      runs(b.text)
        .map((r) => r.text)
        .join(""),
    );

/** The parts of the file that are red and bold. */
const changed = (list: Block[]) =>
  blocks(list)
    .flatMap((b) => (Array.isArray(b.text) ? runs(b.text) : []))
    .filter((r) => r.style === "changed")
    .map((r) => r.text);

const made = async (choice: Choice, cyrillic = false) =>
  (await makeSheet(choice, cyrillic)).content;

describe("the file of «Словарь»", () => {
  const choice: Choice = { part: "dictionary", notebook: SPANISH };

  it("has all words with translations, in the groups and order of the page", async () => {
    expect(lines(await made(choice))).toEqual([
      "Словарь",
      "Разобрать",
      "go – идти",
      "went, gone",
      "soñar con – мечтать о",
      "Путешествия",
      "conducir – водить",
      "yo conduzco",
      "hablar – говорить",
      "yo hablo",
      "la manta – плед",
    ]);
  });

  it("shows red what is red on the card of a word", async () => {
    expect(changed(await made(choice))).toEqual(["went", "conduzco"]);
  });

  it("has no example, no «Знаю» mark and no «Спряжение» table", async () => {
    const content = await made(choice);
    expect(JSON.stringify(content)).not.toMatch(/Necesito|Знаю|Спряжение/);
    expect(blocks(content).some((b) => b.table)).toBe(false);
  });

  it("writes Serbian in Cyrillic while the screen shows it so", async () => {
    const serbian: Notebook = { ...SPANISH, language: "sr" };
    answers["/profiles/p1/dictionary"] = {
      choices: [],
      topics: [
        { id: "d1", title: "Кућа", words: [{ id: "w1", word: "ćebe", translation: "плед" }] },
      ],
    } satisfies Dictionary;
    const choice: Choice = { part: "dictionary", notebook: serbian };
    expect(lines(await made(choice, true))).toContain("ћебе – плед");
    expect(lines(await made(choice, false))).toContain("ćebe – плед");
  });

  it("keeps the letters of another language, whatever script is chosen for Serbian", async () => {
    expect(lines(await made(choice, true))).toContain("la manta – плед");
  });

  it("has the texts as they are at the press", async () => {
    await made(choice);
    answers["/profiles/p1/dictionary"] = {
      choices: [],
      topics: [
        { id: "d1", title: "Дом", words: [{ id: "w1", word: "cama", translation: "кровать" }] },
      ],
    } satisfies Dictionary;
    expect(lines(await made(choice))).toContain("cama – кровать");
  });
});

describe("the file of a lesson", () => {
  const lesson = (materialId: string): Choice => ({
    part: "lesson",
    notebook: SPANISH,
    materialId,
  });

  it("has the name, the rules with «Почему?» opened, the examples and the words", async () => {
    expect(lines(await made(lesson("m2")))).toEqual([
      "Урок 2",
      "Тема m2",
      "Soy и estoy",
      "estar + ndo → estando",
      "О чём вы говорите?",
      "Кто это",
      "soy",
      "Где это",
      "estoy",
      "Soy Ana. → Я Ана.",
      "Estoy aquí. → Я здесь.",
      "Почему?",
      "Soy говорит, кто это, estoy — где это.",
      "Слова",
      "aquí – здесь",
    ]);
  });

  it("gives the question of a fork and «Почему?» the space of a new part above", async () => {
    const text = JSON.stringify(await made(lesson("m2")));
    for (const heading of ["О чём вы говорите?", "Почему?"])
      expect(text).toContain(
        JSON.stringify({ text: heading, style: "label", margin: [0, 8, 0, 0] }),
      );
  });

  it("has the texts of the page of a lesson made in an older form", async () => {
    const text = lines(await made(lesson("m1")));
    expect(text.slice(0, 7)).toEqual([
      "Урок 1",
      "Тема m1",
      DIGEST.about,
      "Правильные глаголы",
      "К глаголу добавляют окончание -ed.",
      "После -e остаётся только -d.",
      "Глагол",
    ]);
    expect(text).toContain("walked");
    expect(text).toContain("We walked to school. → Мы шли в школу пешком.");
    expect(text).toContain("dance – танцевать – глагол и существительное");
    expect(text).not.toContain("Почему?");
    expect(changed(await made(lesson("m1")))).toEqual(["ed", "d"]);
  });

  it("keeps a rule with its examples on one page", async () => {
    const together = (await made(lesson("m2"))).find((b) => b.unbreakable);
    expect(lines([together!])).toContain("Estoy aquí. → Я здесь.");
    expect(lines([together!])).toContain("Soy и estoy");
  });
});

describe("the file of «Учебник»", () => {
  const choice: Choice = { part: "textbook", notebook: SPANISH };

  it("starts with a list of contents that names the sections and topics", async () => {
    const content = await made(choice);
    expect(content[1]!.toc).toBeDefined();
    expect(lines(blocks(content).filter((b) => b.tocItem))).toEqual([
      "Грамматика",
      "Прошедшее время",
      "Речевые функции",
      "Путешествия",
    ]);
  });

  it("has all rules with their tables, examples and «См. также» as text", async () => {
    const text = lines(await made(choice));
    for (const expected of [
      "Past Simple",
      "Правильные глаголы получают окончание -ed.",
      "walked",
      "We walked to school. → Мы шли в школу пешком.",
      "Из урока 12",
      "См. также: Неправильные глаголы",
      "В дороге",
      "I need a ticket. → Мне нужен билет.",
    ])
      expect(text).toContain(expected);
  });

  it("has «Исключения» and «Почему?» opened for a rule with a view", async () => {
    answers["/profiles/p1/textbook"] = {
      sections: [
        {
          key: "grammar",
          title: "Грамматика",
          topics: [
            {
              id: "t1",
              title: "Артикли",
              entries: [
                {
                  id: "e1",
                  title: "El и la",
                  rule: ["Род слова виден по артиклю."],
                  view: { kind: "simple" },
                  exceptions: ["el agua"],
                  examples: [],
                  seeAlso: [],
                  angles: [{ heading: "Из урока 3", text: "Окончание -a не всегда женское." }],
                },
              ],
            },
          ],
        },
      ],
    } satisfies Textbook;
    expect(lines(await made(choice)).slice(1)).toEqual([
      "Грамматика",
      "Артикли",
      "El и la",
      "Исключения",
      "• el agua",
      "Почему?",
      "Род слова виден по артиклю.",
      "Из урока 3",
      "Окончание -a не всегда женское.",
    ]);
  });
});

describe("the file of a whole notebook", () => {
  const choice: Choice = { part: "notebook", notebook: SPANISH };
  const parts = async () => {
    const content = await made(choice);
    return lines(content.filter((b) => b.style === "part"));
  };

  it("has the lessons from the oldest, then «Учебник», then «Словарь», each from a new page", async () => {
    const content = await made(choice);
    expect(await parts()).toEqual(["Урок 1", "Урок 2", "Учебник", "Словарь"]);
    expect(lines(content.filter((b) => b.pageBreak === "before"))).toEqual([
      "Урок 2",
      "Учебник",
      "Словарь",
    ]);
  });

  it("leaves out what has nothing to show", async () => {
    delete answers["/materials/m2/digest"];
    answers["/profiles/p1/textbook"] = { sections: [] } satisfies Textbook;
    expect(await parts()).toEqual(["Урок 1", "Словарь"]);
  });
});

describe("the name of a file", () => {
  it.each([
    [{ part: "dictionary", notebook: SPANISH } as Choice, "Bluepen, Испанский, Словарь"],
    [{ part: "textbook", notebook: SPANISH } as Choice, "Bluepen, Испанский, Учебник"],
    [
      { part: "lesson", notebook: SPANISH, materialId: "m1" } as Choice,
      "Bluepen, Испанский, Урок 1",
    ],
    [{ part: "notebook", notebook: SPANISH } as Choice, "Bluepen, Испанский"],
  ])("names %o", async (choice, title) => {
    expect((await makeSheet(choice, false)).title).toBe(title);
  });

  it("holds no sign that a file name cannot hold", () => {
    expect(fileName('Испанский · из класса «A1/B2: "утро"?»')).toBe(
      "Bluepen, Испанский · из класса «A1-B2- -утро--»",
    );
  });
});

describe("a read for a file", () => {
  const choice: Choice = { part: "dictionary", notebook: SPANISH };

  it("is tried again after a failure that may pass", async () => {
    vi.useFakeTimers();
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("offline"))
      .mockResolvedValueOnce(Response.json({}, { status: 503 }))
      .mockResolvedValueOnce(Response.json(DICTIONARY));
    vi.stubGlobal("fetch", fetch);
    const sheet = makeSheet(choice, false);
    await vi.runAllTimersAsync();
    await expect(sheet).resolves.toMatchObject({ notebook: "Испанский" });
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("gives up after three attempts, and no file is made", async () => {
    vi.useFakeTimers();
    const fetch = vi.fn().mockRejectedValue(new TypeError("offline"));
    vi.stubGlobal("fetch", fetch);
    const failed = expect(makeSheet(choice, false)).rejects.toThrow("offline");
    await vi.runAllTimersAsync();
    await failed;
    expect(fetch).toHaveBeenCalledTimes(3);
  });
});
