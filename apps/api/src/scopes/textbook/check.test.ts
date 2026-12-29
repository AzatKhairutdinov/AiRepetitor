import { describe, expect, it } from "vitest";
import type { TextbookEdit } from "../../../../../libs/contract/src/server/api.schemas.ts";
import { embeddedPlaybook } from "../playbook/index.ts";
import { cleanSheets } from "./sheet.ts";
import {
  buildView,
  checkEdit,
  faultedEdit,
  faultedOperations,
  keptRefs,
  lessonBlock,
  withFixedOperations,
} from "./textbook.ts";

const checks = embeddedPlaybook().checks;
const example = [{ target: "Hablé con mi madre.", translation: "Я поговорил с мамой." }];

/** A Textbook with the Topic «Прошедшие времена» (grammar) and the Entry «Pretérito indefinido: -ar». */
const view = buildView({
  topics: [
    {
      id: "topic-1",
      profileId: "p",
      originId: null,
      section: "grammar",
      title: "Прошедшие времена",
      position: 0,
    },
  ],
  entries: [
    {
      id: "entry-1",
      topicId: "topic-1",
      title: "Pretérito indefinido: -ar",
      rule: JSON.stringify(["Глаголы на -ar получают окончания -é, -aste, -ó."]),
      tableJson: null,
      viewJson: null,
      exceptions: null,
      tenses: null,
      mistakeName: null,
      originId: null,
      examples: JSON.stringify(example),
      position: 0,
    },
  ],
  angles: [],
  links: [],
  sources: [],
  lessons: [],
});

const cell = (text: string) => ({ segments: [{ text, changed: false }] });
const table = (...rows: string[]) => ({ columns: ["Форма"], rows: rows.map((r) => [cell(r)]) });
const entry = (ref: string, title: string, topic = "T1") => ({
  ref,
  topic,
  title,
  rule: ["Правило."],
  view: { kind: "table" as const, table: table("-é") },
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

const messages = (...args: Parameters<typeof checkEdit>) =>
  checkEdit(...args).map((v) => v.message);
const check = (part: Partial<TextbookEdit>) => messages(view, edit(part), checks, "m1");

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

describe("checkEdit: the sheets", () => {
  const hay = { target: "Hay una mesa.", translation: "Есть стол." };
  const esta = { target: "La mesa está aquí.", translation: "Стол здесь." };
  const branch = (label: string, form: string, named: string) => ({ label, form, example: named });
  const branches = [
    branch("что есть", "hay", hay.target),
    branch("где стоит", "está", esta.target),
  ];
  const fork = (of = branches) => ({
    kind: "fork" as const,
    fork: { question: "О чём речь?", branches: of },
  });
  const row = (id: string, title: string, parts: object, position: number) => ({
    id,
    topicId: "topic-1",
    title,
    rule: JSON.stringify(["Старое правило."]),
    viewJson: null,
    tableJson: null,
    exceptions: null,
    tenses: null,
    mistakeName: null,
    originId: null,
    examples: JSON.stringify(example),
    position,
    ...parts,
  });
  const pairs = (...of: (typeof hay)[]) => ({
    columns: ["Пример", "Перевод"],
    rows: of.map((x) => [cell(x.target), cell(x.translation)]),
  });
  /**
   * E1 and E2 are old sheets, E1 with a table and an angle of `m1`; E3 and E4 are new ones, E4
   * with a `simple` table.
   */
  const sheets = buildView({
    topics: [
      {
        id: "topic-1",
        profileId: "p",
        originId: null,
        section: "grammar",
        title: "Глаголы",
        position: 0,
      },
    ],
    entries: [
      row("old-1", "Окончания", { tableJson: JSON.stringify(table("-é")) }, 0),
      row("old-2", "Артикли", {}, 1),
      row("new-1", "Hay и está", { viewJson: JSON.stringify(fork()) }, 2),
      row(
        "new-2",
        "Где мебель",
        {
          viewJson: JSON.stringify({ kind: "simple", table: pairs(hay) }),
          examples: JSON.stringify([hay]),
        },
        3,
      ),
    ],
    angles: [
      {
        entryId: "old-1",
        materialId: "m1",
        heading: "Иначе",
        text: "Иначе.",
        createdAt: new Date(0),
      },
    ],
    links: [],
    sources: [],
    lessons: [],
  });
  const checkSheets = (part: Partial<TextbookEdit>, rules = checks) =>
    messages(sheets, edit(part), rules, "m1");
  const created = (parts: object) => ({
    createEntries: [{ ...entry("n1", "Предлоги места"), ...parts }],
  });
  const long = "Раз. Два. Три. Четыре.";
  const caption = "очень длинная подпись из семи разных слов";

  it("lets a new sheet with a view pass", () => {
    expect(checkSheets(created({ view: fork(), examples: [hay, esta] }))).toEqual([]);
  });

  it("asks for the view of a new sheet", () => {
    expect(checkSheets(created({ view: undefined }))).toEqual([
      expect.stringContaining("нет вида правила"),
    ]);
  });

  it("limits the captions of a view, of a table and of the exceptions", () => {
    for (const parts of [
      { view: { kind: "table", table: table(caption) } },
      { table: table(caption) },
      { exceptions: [caption] },
    ])
      expect(checkSheets(created(parts))).toEqual([expect.stringContaining("длиннее 6 слов")]);
  });

  const formula = (result: string, ...parts: string[]) => ({
    parts: parts.map((text) => ({ text, changed: false })),
    result,
  });
  it.each([
    ["yo + paso → paso", formula("paso", "yo", "paso")],
    ["глагол + форма „я“ → tengo", formula("tengo", "глагол", "форма „я“")],
  ])("refuses a new sheet with the formula «%s»", (_, wrong) => {
    expect(
      checkSheets(created({ view: { kind: "formula", formulas: [wrong] }, examples: [hay] })),
    ).toEqual([expect.stringContaining("не собирается из своих частей")]);
  });

  it("lets a change leave out a wrong formula of an older lesson", () => {
    const sound = formula("al", "a", "el");
    const view = (...formulas: ReturnType<typeof formula>[]) => ({
      kind: "formula" as const,
      formulas,
    });
    const older = buildView({
      topics: [
        {
          id: "topic-1",
          profileId: "p",
          originId: null,
          section: "grammar",
          title: "Глаголы",
          position: 0,
        },
      ],
      entries: [
        row(
          "old-1",
          "Слияние",
          { viewJson: JSON.stringify(view(sound, formula("paso", "yo", "paso"))) },
          0,
        ),
      ],
      angles: [],
      links: [],
      sources: [],
      lessons: [],
    });
    const change = { entry: "E1", view: view(sound) };
    expect(messages(older, edit({ updateEntries: [change] }), checks, "m1")).toEqual([]);
  });

  it("limits each explanation to three sentences", () => {
    expect(checkSheets(created({ rule: [long] }))).toEqual([
      expect.stringContaining("объяснение длиннее трёх предложений"),
    ]);
    expect(
      checkSheets({ upsertAngles: [{ entry: "E3", heading: "Через дом", text: long }] }),
    ).toEqual([expect.stringContaining("длиннее трёх предложений")]);
  });

  it("keeps every old branch of a new sheet", () => {
    const update = (view: ReturnType<typeof fork>) =>
      checkSheets({ updateEntries: [{ entry: "E3", view, examples: [hay, esta] }] });
    const added = branch("кто это", "es", esta.target);
    expect(update(fork([...branches, added]))).toEqual([]);
    expect(update(fork([branches[0]!, added]))).toEqual([
      expect.stringContaining("пропали прежние строки или ветки: «está — La mesa está aquí.»"),
    ]);
  });

  it("keeps a simple table simple when a lesson adds a row with a long translation", () => {
    const byWindow = {
      target: "La mesa está junto a la ventana.",
      translation: "Стол стоит здесь, у окна в большой комнате.",
    };
    const added = pairs(hay, byWindow);
    for (const change of [
      { view: { kind: "table" as const, table: added } },
      { view: { kind: "simple" as const, table: added } },
      { table: added },
    ]) {
      const cleaned = cleanSheets(
        edit({ updateEntries: [{ entry: "E4", ...change }] }),
        true,
        sheets,
      );
      expect(cleaned.updateEntries).toEqual([
        { entry: "E4", view: { kind: "simple", table: added } },
      ]);
      expect(messages(sheets, cleaned, checks, "m1")).toEqual([]);
    }
  });

  it("lets an old sheet take only table rows and examples", () => {
    expect(
      checkSheets({
        updateEntries: [{ entry: "E1", table: table("-é", "-aste"), examples: [...example, hay] }],
        upsertAngles: [{ entry: "E1", heading: "Проще", text: "Проще." }],
      }),
    ).toEqual([]);
  });

  it.each([
    ["a new rule text", { updateEntries: [{ entry: "E1", rule: ["Новое правило."] }] }],
    ["a view", { updateEntries: [{ entry: "E1", view: fork() }] }],
    ["exceptions", { updateEntries: [{ entry: "E1", exceptions: ["mapa"] }] }],
    ["a new table", { updateEntries: [{ entry: "E2", table: table("-é") }] }],
    ["a table that lost a row", { updateEntries: [{ entry: "E1", table: table("-aste") }] }],
    ["a lost example", { updateEntries: [{ entry: "E1", examples: [hay] }] }],
    ["a new angle", { upsertAngles: [{ entry: "E2", heading: "Проще", text: "Проще." }] }],
    ["a new link", { links: [{ entry: "E2", seeAlso: "E3" }] }],
  ])("refuses %s on an old sheet", (_, part) => {
    expect(checkSheets(part)).toEqual([expect.stringContaining("старый, без вида")]);
  });

  it("checks no sheet for instructions from before the views", () => {
    const older = { ...checks, maxCaptionWords: undefined };
    expect(checkSheets(created({ view: undefined, rule: [long] }), older)).toEqual([]);
    expect(
      checkSheets({ updateEntries: [{ entry: "E2", rule: ["Новое правило."] }] }, older),
    ).toEqual([]);
  });
});

describe("checkEdit: a lesson made again", () => {
  const row = (id: string, title: string, position: number) => ({
    id,
    topicId: "topic-1",
    title,
    rule: JSON.stringify(["Старое правило."]),
    viewJson: null,
    tableJson: null,
    exceptions: null,
    tenses: null,
    mistakeName: null,
    originId: null,
    examples: JSON.stringify(example),
    position,
  });
  /**
   * The rule of E1, an old sheet, is from `m1`; E2 has only an Angle of `m1`; E3 is from another
   * lesson.
   */
  const lessons = buildView({
    topics: [
      {
        id: "topic-1",
        profileId: "p",
        originId: null,
        section: "grammar",
        title: "Глаголы",
        position: 0,
      },
    ],
    entries: [row("a", "Окончания", 0), row("b", "Артикли", 1), row("c", "Предлоги", 2)],
    angles: [
      {
        entryId: "b",
        materialId: "m1",
        heading: "Иначе",
        text: "Иначе.",
        createdAt: new Date(0),
      },
    ],
    links: [],
    sources: [
      { entryId: "a", materialId: "m1" },
      { entryId: "b", materialId: "m2" },
      { entryId: "c", materialId: "m2" },
    ],
    lessons: [],
  });
  const redo = (part: Partial<TextbookEdit>) => messages(lessons, edit(part), checks, "m1", true);
  const whole = {
    entry: "E1",
    rule: ["Новое правило."],
    view: { kind: "table" as const, table: table("-aste") },
    examples: example,
  };
  const angle = (ref: string) => ({ entry: ref, heading: "Проще", text: "Проще." });
  const leftOut = (title: string) =>
    expect.stringContaining(`«${title}» дал этот урок, а правка его пропускает`);

  it("returns an edit that leaves out a Пункт of the lesson", () => {
    expect(redo({})).toEqual([leftOut("Окончания"), leftOut("Артикли")]);
    expect(redo({ upsertAngles: [angle("E1"), angle("E2")] })).toEqual([leftOut("Окончания")]);
  });

  it("takes each Пункт of the lesson written again or dropped", () => {
    expect(redo({ updateEntries: [whole], upsertAngles: [angle("E2")] })).toEqual([]);
    expect(redo({ dropEntries: [{ entry: "E1" }, { entry: "E2" }] })).toEqual([]);
  });

  it("checks a rule written again as a new sheet", () => {
    const update = { entry: "E1", rule: ["Новое правило."], examples: example };
    expect(redo({ updateEntries: [update], dropEntries: [{ entry: "E2" }] })).toEqual([
      expect.stringContaining("нет вида правила"),
    ]);
  });

  it("returns a drop of another lesson's Пункт, or of a Пункт it also writes", () => {
    const drops = [{ entry: "E1" }, { entry: "E2" }];
    expect(redo({ dropEntries: [...drops, { entry: "E3" }] })).toEqual([
      expect.stringContaining("Пункт E3 этот урок не давал"),
    ]);
    expect(redo({ dropEntries: drops, updateEntries: [whole] })).toEqual([
      expect.stringContaining("и написан заново, и убран"),
    ]);
    expect(messages(lessons, edit({ dropEntries: drops }), checks, "m1")).toHaveLength(2);
  });

  it("marks a Пункт that another lesson also gave, by a source mark alone too", () => {
    const shared = buildView({
      topics: [
        {
          id: "topic-1",
          profileId: "p",
          originId: null,
          section: "grammar",
          title: "Глаголы",
          position: 0,
        },
      ],
      entries: [row("a", "Окончания", 0), row("b", "Артикли", 1)],
      angles: [],
      links: [],
      sources: [
        { entryId: "a", materialId: "m1" },
        { entryId: "b", materialId: "m1" },
        { entryId: "b", materialId: "m2" },
      ],
      lessons: [],
    });
    const list = lessonBlock(shared, "m1");
    expect(list).toContain("- E1 «Окончания»: весь Пункт");
    expect(list).toContain("- E2 «Артикли» (общий): весь Пункт");
  });
});

describe("the fix of an edit", () => {
  const long = "Раз. Два. Три. Четыре.";
  const update = { entry: "E1", examples: [...example, ...example] };
  const angle = (text: string) => ({ entry: "E1", heading: "Проще", text });
  const written = edit({
    createTopics: [{ ref: "t1", section: "grammar", title: "Прошедшее время" }],
    createEntries: [entry("n1", "Новый пункт", "t1"), entry("n2", "Другой пункт")],
    updateEntries: [update],
    upsertAngles: [{ ...angle("Проще."), entry: "n1" }],
    links: [{ entry: "n1", seeAlso: "E1" }],
  });
  const topicFault = [{ message: "Тема уже есть.", operation: "createTopics.0" }];

  it("names the operation of each violation, also of a plain-Russian one", () => {
    const violations = checkEdit(
      view,
      edit({
        createEntries: [entry("n1", "Предлоги места"), { ...entry("n2", "Артикли"), rule: [long] }],
        upsertAngles: [angle("Это является правилом.")],
      }),
      checks,
      "m1",
    );
    expect([...new Set(violations.map((v) => v.operation))].sort()).toEqual([
      "createEntries.1",
      "upsertAngles.0",
    ]);
  });

  it("asks for an operation with the ones that point to its new Topic or Пункт", () => {
    const faulted = faultedOperations(written, topicFault);
    expect([...faulted]).toEqual([
      "createTopics.0",
      "createEntries.0",
      "upsertAngles.0",
      "links.0",
    ]);
    expect(faultedEdit(written, faulted)).toEqual({
      createTopics: written.createTopics,
      createEntries: [written.createEntries[0]],
      upsertAngles: written.upsertAngles,
      links: written.links,
    });
    expect(keptRefs(written, faulted)).toEqual(["n2 «Другой пункт»"]);
  });

  it("changes only the faulted operations, each in its place", () => {
    const fixed = entry("n1", "Новое название", "T1");
    const other = { ...entry("n2", "Чужой пункт"), rule: ["Не то."] };
    const result = withFixedOperations(
      written,
      edit({ createEntries: [other, fixed], updateEntries: [{ entry: "E1", examples: [] }] }),
      [{ message: "Плохо.", operation: "createEntries.0" }],
    );
    expect(result).toEqual({
      ...written,
      createEntries: [fixed, written.createEntries[1]],
      upsertAngles: [],
      links: [],
    });
  });

  it("adds a new operation of the fix and removes a faulted one with no answer", () => {
    const fixed = { entry: "E1", examples: example };
    const result = withFixedOperations(written, edit({ updateEntries: [fixed] }), [
      { message: "Плохо.", operation: "createEntries.1" },
    ]);
    expect(result).toEqual({
      ...written,
      createEntries: [written.createEntries[0]],
      // `update` of E1 was right, so the answer with its key is not taken.
      updateEntries: [update],
    });
    const added = withFixedOperations(
      edit({ createEntries: [entry("n1", "Предлоги места")] }),
      edit({ updateEntries: [fixed] }),
      [{ message: "Повтор.", operation: "createEntries.0" }],
    );
    expect(added.createEntries).toEqual([]);
    expect(added.updateEntries).toEqual([fixed]);
  });
});
