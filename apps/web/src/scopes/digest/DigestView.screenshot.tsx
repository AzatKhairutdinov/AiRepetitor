import { expect, it } from "vitest";
import { cdp, page } from "vitest/browser";
import { Text } from "@/components/ui/text.tsx";
import type { Digest } from "../../../../../libs/contract/src/client/api.schemas.ts";
import { DIGEST, PROFILE } from "../../screenshot/fixtures.ts";
import { matchScreen, show } from "../../screenshot/harness.tsx";
import type { RuleChecks } from "../../shared/ruleChecks.ts";
import { DigestView } from "./DigestView.tsx";

/** «Здесь ошибка» that no test of this file presses: the card of a lesson tests the answers. */
const CHECKS: RuleChecks = {
  check: () => Promise.reject(new Error("not pressed")),
  takeBack: () => Promise.reject(new Error("not pressed")),
};

const LESSON = { profileId: PROFILE.id, materialId: "m1" };

const HEADING = (
  <Text as="h1" variant="title">
    Урок 1
  </Text>
);

const lesson = (digest: Digest = DIGEST, serbian = false) =>
  show(
    <DigestView
      lesson={LESSON}
      digest={digest}
      heading={HEADING}
      title="Past Simple"
      serbian={serbian}
      checks={CHECKS}
    />,
    { seed: () => undefined },
  );

/** The texts behind the yellow marker, in page order. */
const marked = () => [...document.querySelectorAll("mark.bg-marker")].map((m) => m.textContent);

/** A lesson with rule views: a table, and the simple table that code makes for a wrong one. */
const VIEWS: Digest = {
  about: "Урок про прошедшее время.",
  map: [],
  blocks: [
    {
      id: "b1",
      title: "Правильные глаголы",
      rules: ["Добавляем окончание -ed. Основа не меняется."],
      view: {
        kind: "table",
        table: {
          columns: ["Глагол", "Прошедшее время"],
          rows: [
            [
              { segments: [{ text: "work", changed: false }] },
              {
                segments: [
                  { text: "work", changed: false },
                  { text: "ed", changed: true },
                ],
              },
            ],
          ],
        },
      },
      examples: [{ target: "I worked there.", translation: "Я там работал.", marked: ["ed"] }],
    },
    {
      id: "b2",
      title: "Вопросы",
      rules: [],
      view: {
        kind: "simple",
        table: {
          columns: ["Форма", "Пример", "Перевод"],
          rows: [
            [
              { segments: [{ text: "Did", changed: false }] },
              {
                segments: [
                  { text: "Did", changed: true },
                  { text: " you work?", changed: false },
                ],
              },
              { segments: [{ text: "Ты работал?", changed: false }] },
            ],
          ],
        },
      },
      examples: [{ target: "Did you work?", translation: "Ты работал?", marked: ["Did"] }],
    },
  ],
  words: [],
};

it("shows the Digest as a squared page: the blocks and the words", async () => {
  lesson();
  await matchScreen("digest-view");
});

it("draws no line under a word that the Learner can tap", async () => {
  lesson();
  await expect.element(page.getByRole("article", { name: "Конспект" })).toBeVisible();
  const words = [...document.querySelectorAll('[data-slot="word"]')];
  expect(words.length).toBeGreaterThan(0);
  for (const word of words) {
    const { borderBottomStyle, textDecorationLine } = getComputedStyle(word);
    expect([borderBottomStyle, textDecorationLine]).toEqual(["none", "none"]);
  }
});

it("puts the marker behind each main phrase", async () => {
  lesson();
  await expect.element(page.getByRole("article", { name: "Конспект" })).toBeVisible();
  expect(marked()).toEqual(["прошедшее время", "окончание -ed"]);
});

it("marks the whole «О чём материал» of a lesson with no main phrase", async () => {
  const { keyPhrases: _, ...old } = DIGEST;
  lesson(old);
  await expect.element(page.getByRole("article", { name: "Конспект" })).toBeVisible();
  expect(marked()).toEqual([DIGEST.about]);
});

it("shows each rule as a table, with the marker on the point of its examples", async () => {
  lesson(VIEWS);
  await expect.element(page.getByRole("article", { name: "Конспект" })).toBeVisible();
  expect(document.querySelectorAll("table")).toHaveLength(2);
  // The examples of a simple table are its rows, so they are not listed a second time.
  expect(marked()).toEqual(["ed", "Did"]);
});

it("shows no Russian paragraph, and the explanation only after «Почему?»", async () => {
  lesson(VIEWS);
  const why = page.getByText(VIEWS.blocks[0]!.rules[0]!);
  await expect.element(page.getByText("Ты работал?")).toBeVisible();
  await expect.element(page.getByText(VIEWS.about)).not.toBeInTheDocument();
  await expect.element(why).not.toBeInTheDocument();
  await page.getByRole("button", { name: "Почему?" }).click();
  await expect.element(why).toBeVisible();
});

it("shows the table and the explanation of a Serbian rule in Cyrillic", async () => {
  lesson(
    {
      ...VIEWS,
      blocks: [
        {
          id: "b1",
          title: "Настоящее время",
          rules: ["Форма sam — для «я»."],
          view: {
            kind: "table",
            table: {
              columns: ["ja + sam"],
              rows: [[{ segments: [{ text: "Ja sam", changed: false }] }]],
            },
          },
          examples: [{ target: "Ja sam ovde.", translation: "Я здесь.", marked: ["sam"] }],
        },
      ],
    },
    true,
  );
  await page.getByRole("button", { name: "Ћирилица" }).click();
  await page.getByRole("button", { name: "Почему?" }).click();
  await expect.element(page.getByText("ја + сам")).toBeVisible();
  await expect.element(page.getByText("Форма сам — для «я».")).toBeVisible();
  expect(marked()).toEqual(["сам"]);
});

/** The headings of the word lists, in page order. */
const wordHeadings = () =>
  [...document.querySelectorAll("section:has(dl) h2")].map((h) => h.textContent);
/** Each word with its translation, as the page writes them. */
const wordLines = () => [...document.querySelectorAll("dl > div")].map((d) => d.textContent);

it("shows the verbs first, then the other words under their topics", async () => {
  lesson({
    ...VIEWS,
    words: [
      { word: "la cama", translation: "кровать", group: { verb: false, topic: "Спальня" } },
      { word: "comer", translation: "есть", group: { verb: true } },
      { word: "el horno", translation: "духовка", group: { verb: false, topic: "Кухня" } },
      { word: "lavar", translation: "мыть", note: "правильный", group: { verb: true } },
    ],
  });
  await expect.element(page.getByRole("article", { name: "Конспект" })).toBeVisible();
  expect(wordHeadings()).toEqual(["Глаголы урока", "Спальня", "Кухня"]);
  expect(wordLines()).toEqual([
    "comer – есть",
    "lavar – мыть – правильный",
    "la cama – кровать",
    "el horno – духовка",
  ]);
});

it("shows the words of an older lesson as one list «Слова»", async () => {
  lesson();
  await expect.element(page.getByRole("article", { name: "Конспект" })).toBeVisible();
  expect(wordHeadings()).toEqual(["Слова"]);
  const term = document.querySelector("dt")!;
  expect(getComputedStyle(term, "::after").content).toBe('" — "');
});

it("shows the grouped words of a Serbian lesson in Cyrillic", async () => {
  lesson(
    { ...VIEWS, words: [{ word: "spavati", translation: "спать", group: { verb: true } }] },
    true,
  );
  await page.getByRole("button", { name: "Ћирилица" }).click();
  await expect.element(page.getByText("спавати")).toBeVisible();
  expect(wordLines()).toEqual(["спавати – спать"]);
});

it("keeps the marker on the same phrases while a Serbian lesson shows in Cyrillic", async () => {
  lesson(
    {
      ...DIGEST,
      about: "Урок про glagol biti в настоящем времени.",
      blocks: [
        {
          id: "b1",
          title: "Правильные глаголы",
          rules: ["У biti есть краткие формы."],
          examples: [{ target: "Ja sam ovde.", translation: "Я здесь." }],
        },
      ],
      keyPhrases: ["glagol biti", "краткие формы"],
    },
    true,
  );
  await page.getByRole("button", { name: "Ћирилица" }).click();
  await expect.element(page.getByText("Ја сам овде.")).toBeVisible();
  expect(marked()).toEqual(["glagol biti", "краткие формы"]);
});

const cell = (text: string) => ({ segments: [{ text, changed: false }] });

/** A lesson with one rule of each other view. */
const KINDS: Digest = {
  about: "Урок.",
  map: [],
  blocks: [
    {
      id: "b1",
      title: "Sam или jesam",
      rules: [],
      view: {
        kind: "fork",
        fork: {
          question: "Что говорю?",
          branches: [
            { label: "рассказ", form: "sam", example: "Ja sam ovde." },
            { label: "ответ", form: "jesam", example: "Jesam." },
          ],
        },
      },
      examples: [
        { target: "Ja sam ovde.", translation: "Я здесь.", marked: ["sam"] },
        { target: "Jesam.", translation: "Да.", marked: ["Jesam"] },
        { target: "Ti si tu.", translation: "Ты тут.", marked: ["si"] },
      ],
    },
    {
      id: "b2",
      title: "Прошедшее время",
      rules: [],
      view: {
        kind: "table",
        table: { columns: ["Форма"], rows: [[cell("bio")]] },
        formulas: [
          {
            parts: [
              { text: "sam", changed: false },
              { text: "bio", changed: true },
            ],
            result: "sam bio",
          },
        ],
      },
      examples: [],
    },
    {
      id: "b3",
      title: "Место",
      rules: [],
      view: { kind: "picture", picture: [{ place: "on", form: "na", caption: "на" }] },
      examples: [],
    },
    {
      id: "b4",
      title: "Как часто",
      rules: [],
      view: {
        kind: "scale",
        scale: [
          { form: "uvek", caption: "всегда" },
          { form: "nikad", caption: "никогда" },
        ],
      },
      examples: [],
    },
  ],
  words: [],
};

const texts = (selector: string) =>
  [...document.querySelectorAll(selector)].map((e) => e.textContent);

it("shows each kind of view", async () => {
  lesson(KINDS);
  await expect.element(page.getByText("Что говорю?")).toBeVisible();
  await expect.element(page.getByText("sam bio")).toBeVisible();
  await expect.element(page.getByRole("figure")).toMatchTextContent("na — на: точка на предмете");
  await expect.element(page.getByText("никогда")).toBeVisible();
  await expect.element(page.getByText("Я здесь.")).toBeVisible();
});

it("lists a fork's examples beside it, and keeps in a branch a sentence with no example", async () => {
  const [fork, ...others] = KINDS.blocks;
  const { question, branches } = fork!.view!.fork!;
  lesson({
    ...KINDS,
    blocks: [
      {
        ...fork!,
        view: {
          kind: "fork",
          fork: {
            question,
            branches: [...branches, { label: "отказ", form: "nisam", example: "Nisam." }],
          },
        },
      },
      ...others,
    ],
  });
  await expect.element(page.getByText("Что говорю?")).toBeVisible();
  expect(texts("[data-slot=fork] li")).toEqual(["рассказsam", "ответjesam", "отказnisamNisam."]);
  expect(texts("#study-b1 ul:not([data-slot=fork] ul) li > span:first-child")).toEqual([
    "Ja sam ovde.",
    "Jesam.",
    "Ti si tu.",
  ]);
  expect(marked()).toEqual(["sam", "Jesam", "si"]);
});

it("shows the study text of each view of a Serbian lesson in Cyrillic", async () => {
  lesson(KINDS, true);
  await page.getByRole("button", { name: "Ћирилица" }).click();
  await expect.element(page.getByText("сам био")).toBeVisible();
  const text = document.querySelector("article")!.textContent;
  for (const word of ["јесам", "увек", "на — на: точка на предмете"]) expect(text).toContain(word);
});

it("fits each view to the screen of a phone", async () => {
  await page.viewport(360, 740);
  lesson(KINDS);
  await expect.element(page.getByText("Что говорю?")).toBeVisible();
  const root = document.documentElement;
  expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth);
});

/** A retelling: short lines under short headings, and nothing else to show. */
const RETELLING: Digest = {
  about: "Письмо о квартире в Мадриде.",
  map: [{ title: "Квартира", blockId: "b1" }],
  blocks: [
    {
      id: "b1",
      title: "Квартира",
      rules: [],
      view: {
        kind: "lines",
        lines: ["Автор снял квартиру в Мадриде", "Рядом с домом есть парк"],
      },
      examples: [],
    },
    {
      id: "b2",
      title: "Соседи",
      rules: [],
      view: { kind: "lines", lines: ["Соседи шумят по вечерам"] },
      examples: [],
    },
  ],
  words: [],
  keyPhrases: [],
};

it("shows a retelling as short lines under headings, on a phone with no sideways scroll", async () => {
  await page.viewport(360, 800);
  lesson(RETELLING);
  const article = page.getByRole("article", { name: "Конспект" });
  await expect.element(article).toBeVisible();
  expect([...article.element().querySelectorAll("h2, li")].map((e) => e.textContent)).toEqual([
    "Квартира",
    "Автор снял квартиру в Мадриде",
    "Рядом с домом есть парк",
    "Соседи",
    "Соседи шумят по вечерам",
  ]);
  await expect.element(page.getByText(RETELLING.about)).not.toBeInTheDocument();
  await expect.element(page.getByRole("button", { name: "Почему?" })).not.toBeInTheDocument();
  await expect.element(mistake()).not.toBeInTheDocument();
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(360);
});

const rect = (element: Element) => element.getBoundingClientRect();
const heading = (name: string) => rect(page.getByRole("heading", { name }).element());
const button = () => rect(page.getByRole("button", { name: "Почему?" }).element());
const mistake = () => page.getByRole("button", { name: "Здесь ошибка" });
/** «Здесь ошибка» of a topic. */
const mistakeAt = (blockId: string) =>
  rect(
    mistake()
      .elements()
      .find((e) => e.closest(`#study-${blockId}`))!,
  );
/** The phrase of the first example in the right column of a topic. */
const phrase = (blockId: string) =>
  document.querySelector(`#study-${blockId} > div > div:last-child li > span`)!;
/** The left column of a topic. */
const leftColumn = (section: Element) =>
  section.querySelector(':scope > [data-slot="spread-row"] > div')!;
const noSidewaysScroll = () => {
  const root = document.documentElement;
  expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth);
};

it("shows a topic in two columns at 1280 px, its first example level with its table", async () => {
  show(
    <DigestView
      lesson={LESSON}
      digest={VIEWS}
      heading={HEADING}
      title="Past Simple"
      serbian={false}
      checks={CHECKS}
    />,
    { inShell: true, seed: () => undefined },
  );
  await expect.element(page.getByText("Я там работал.")).toBeVisible();
  const title = heading("Правильные глаголы");
  const table = rect(document.querySelector("#study-b1 table")!);
  const example = rect(phrase("b1"));
  // The name stays on the left sheet, and both columns stand under it.
  expect(example.left).toBeGreaterThan(title.right);
  expect(table.top).toBeGreaterThan(title.bottom);
  expect(example.top).toBeGreaterThan(title.bottom);
  expect(example.top).toBeLessThan(table.bottom);
  expect(example.bottom).toBeGreaterThan(table.top);
  // The table stays left of the examples, and «Почему?» under them.
  expect(table.right).toBeLessThan(example.left);
  expect(button().left).toBeCloseTo(rect(document.querySelector("#study-b1 ul")!).left, 0);
  expect(button().top).toBeGreaterThan(example.bottom);
});

it("keeps a fork, a scale and a table inside their column", async () => {
  lesson({
    ...KINDS,
    blocks: KINDS.blocks.map((b) => ({
      ...b,
      examples: [{ target: "Uvek sam tu.", translation: "Я всегда тут." }],
    })),
  });
  await expect.element(page.getByText("Что говорю?")).toBeVisible();
  for (const part of document.querySelectorAll("[data-slot=fork], [data-slot=scale], table")) {
    const section = part.closest("section")!;
    expect(part.scrollWidth).toBeLessThanOrEqual(part.clientWidth);
    expect(rect(part).right).toBeLessThan(rect(phrase(section.id.slice("study-".length))).left);
  }
  noSidewaysScroll();
});

/** The number of lines that the text of an element takes. */
const textLines = (element: Element) => {
  const range = document.createRange();
  range.selectNodeContents(element);
  return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
};

// One sheet at 820 px, and the notebook just open at 920 and 1000 px.
it.each([820, 920, 1000])("keeps the words of a wide table whole, %i px wide", async (width) => {
  await page.viewport(width, 800);
  const columns = ["Местоимение", "Утверждение", "Отрицание", "Исключение"];
  const view = { kind: "table" as const, table: { columns, rows: [columns.map(cell)] } };
  show(
    <DigestView
      lesson={LESSON}
      digest={{ ...VIEWS, blocks: [{ ...VIEWS.blocks[0]!, view }] }}
      heading={HEADING}
      title="Past Simple"
      serbian={false}
      checks={CHECKS}
    />,
    { inShell: true, seed: () => undefined },
  );
  await expect.element(page.getByText("Я там работал.")).toBeVisible();
  for (const part of document.querySelectorAll("th, td")) expect(textLines(part)).toBe(1);
  // The table is wider than half of the sheet, so the examples stand under it.
  expect(rect(phrase("b1")).top).toBeGreaterThan(
    rect(document.querySelector("#study-b1 table")!).bottom,
  );
  noSidewaysScroll();
});

it("shows the parts of a topic one under another on a phone, also in Serbian Cyrillic", async () => {
  await page.viewport(360, 800);
  lesson(VIEWS, true);
  await page.getByRole("button", { name: "Ћирилица" }).click();
  await expect.element(page.getByText("Я там работал.")).toBeVisible();
  const tops = [
    heading("Правильные глаголы"),
    rect(document.querySelector("#study-b1 table")!),
    rect(phrase("b1")),
    button(),
    mistakeAt("b1"),
  ].map((r) => r.top);
  expect(tops).toEqual([...tops].sort((a, b) => a - b));
  noSidewaysScroll();
});

it("writes each translation on its own line under its phrase, with no arrow", async () => {
  lesson(VIEWS);
  await expect.element(page.getByText("Я там работал.")).toBeVisible();
  const translation = page.getByText("Я там работал.").element();
  expect(rect(translation).top).toBeGreaterThanOrEqual(rect(phrase("b1")).bottom);
  expect(document.querySelector("article")!.textContent).not.toContain("→");
});

it("keeps a rule with nothing for the right on the left sheet", async () => {
  lesson(KINDS);
  await expect.element(page.getByText("sam bio")).toBeVisible();
  const section = document.querySelector("#study-b2")!;
  expect(rect(leftColumn(section)).width).toBeCloseTo(rect(section).width / 2, 0);
});

it("puts «Почему?» alone at the right of a rule with no examples", async () => {
  lesson({ ...VIEWS, blocks: [{ ...VIEWS.blocks[0]!, examples: [] }] });
  await expect.element(page.getByRole("button", { name: "Почему?" })).toBeVisible();
  expect(button().left).toBeGreaterThan(heading("Правильные глаголы").right);
  await page.getByRole("button", { name: "Почему?" }).click();
  await expect.element(page.getByText(VIEWS.blocks[0]!.rules[0]!)).toBeVisible();
  await page.getByRole("button", { name: "Почему?" }).click();
  await expect.element(page.getByText(VIEWS.blocks[0]!.rules[0]!)).not.toBeInTheDocument();
});

it("puts «Здесь ошибка» under «Почему?», and under the scheme with nothing at the right", async () => {
  lesson(VIEWS);
  await expect.element(page.getByText("Я там работал.")).toBeVisible();
  expect(mistake().elements()).toHaveLength(2);
  const table = (blockId: string) => rect(document.querySelector(`#study-${blockId} table`)!);
  expect(mistakeAt("b1").top).toBeGreaterThanOrEqual(button().bottom);
  expect(mistakeAt("b1").left).toBeGreaterThan(table("b1").right);
  expect(mistakeAt("b2").top).toBeGreaterThanOrEqual(table("b2").bottom);
  expect(
    document.querySelector("#study-b2 > div > div:last-child")!.textContent,
    "the right sheet of a rule with nothing for it",
  ).toBe("");
});

it("puts «Здесь ошибка» at each rule of an older lesson, also with no scheme", async () => {
  const [first, second] = DIGEST.blocks;
  lesson({ ...DIGEST, blocks: [first!, { ...second!, examples: [] }] });
  await expect.element(page.getByText("We walked to school.")).toBeVisible();
  expect(mistake().elements()).toHaveLength(2);
  expect(mistakeAt("b1").top).toBeGreaterThan(rect(phrase("b1")).bottom);
  expect(mistakeAt("b1").left).toBeGreaterThan(
    rect(document.querySelector("#study-b1 table")!).right,
  );
  const paragraph = rect(document.querySelector("#study-b2 p")!);
  expect(mistakeAt("b2").top).toBeGreaterThanOrEqual(paragraph.bottom);
});

it("offers «Вернуть, как было» at a rule with a fix that the lesson names", async () => {
  lesson({ ...VIEWS, openFixes: { b2: "c1" } });
  const back = page.getByRole("button", { name: "Вернуть, как было" });
  await expect.element(back).toBeVisible();
  expect(back.element().closest("section")!.id).toBe("study-b2");
});

it("shows the paragraphs and the table of an older lesson beside its examples", async () => {
  lesson();
  await expect.element(page.getByText("We walked to school.")).toBeVisible();
  const example = rect(phrase("b1"));
  expect(example.left).toBeGreaterThan(rect(document.querySelector("#study-b1 table")!).right);
  expect(example.top).toBeGreaterThan(heading("Правильные глаголы").bottom);
  expect(example.top).toBeLessThan(rect(document.querySelector("#study-b1 p")!).bottom);
});

/** The width of the line over a part of the page. */
const line = (element: Element) => getComputedStyle(element).borderTopWidth;

it("draws a thin line before the words, and none over a topic", async () => {
  lesson();
  await expect.element(page.getByRole("article", { name: "Конспект" })).toBeVisible();
  expect(document.querySelectorAll('section[id^=study-] [data-slot="spread-lines"]')).toHaveLength(
    0,
  );
  expect(line(document.querySelector("section:has(dl) h2")!.parentElement!)).toBe("1px");
});

it("names the topic on screen in the list on top, and scrolls to the chosen one", async () => {
  await page.viewport(1280, 400);
  lesson();
  await page.getByRole("button", { name: "Тема: Правильные глаголы" }).click();
  await page.getByRole("button", { name: "Неправильные глаголы", exact: true }).click();
  const chosen = page.getByRole("button", { name: "Тема: Неправильные глаголы" });
  await expect.element(chosen).toBeVisible();
  await expect.poll(() => window.scrollY).toBeGreaterThan(0);
  // The person moves the page back: the list follows.
  window.dispatchEvent(new WheelEvent("wheel"));
  window.scrollTo({ top: 0, behavior: "instant" });
  await expect
    .element(page.getByRole("button", { name: "Тема: Правильные глаголы" }))
    .toBeVisible();
});

/** Where each element starts from the left, one value for each column. */
const columns = (selector: string) =>
  new Set([...document.querySelectorAll(selector)].map((e) => Math.round(rect(e).left))).size;

const word = (word: string, topic?: string) => ({
  word,
  translation: "слово",
  group: { verb: topic === undefined, topic },
});

/** Three groups of the same height, so they fill both sheets. */
const GROUPED: Digest = {
  ...VIEWS,
  words: [
    word("comer"),
    word("beber"),
    word("la cama", "Спальня"),
    word("la manta", "Спальня"),
    word("el horno", "Кухня"),
    word("la olla", "Кухня"),
  ],
};

it("puts whole groups of words on both sheets, and in one column on a phone", async () => {
  lesson(GROUPED);
  await expect.element(page.getByText("la olla")).toBeVisible();
  expect(columns("section:has(dl)")).toBe(2);
  // A group that broke between two columns would have two boxes.
  for (const group of document.querySelectorAll("section:has(dl)"))
    expect(group.getClientRects()).toHaveLength(1);
  await page.viewport(360, 800);
  expect(columns("section:has(dl)")).toBe(1);
  noSidewaysScroll();
});

it("keeps the two lines of a long word list heading together on a phone", async () => {
  await page.viewport(360, 800);
  const topic = "Чувства и отношения между людьми";
  lesson({ ...VIEWS, words: [word("la envidia", topic)] });
  const title = page.getByRole("heading", { name: topic });
  await expect.element(title).toBeVisible();
  expect(getComputedStyle(title.element()).lineHeight).toBe("32px");
  expect(rect(title.element()).height).toBe(72);
});

it("puts the one list «Слова» in three columns", async () => {
  lesson({
    ...VIEWS,
    words: ["comer", "beber", "vivir"].map((w) => ({ word: w, translation: "слово" })),
  });
  await expect.element(page.getByText("vivir")).toBeVisible();
  expect(columns("dl > div")).toBe(3);
});

it("keeps the narrow width of a retelling, with no lines", async () => {
  lesson(RETELLING);
  await expect.element(page.getByText("Соседи шумят по вечерам")).toBeVisible();
  // 48rem less the two margins of the sheets: the width that the lines of a retelling keep.
  expect(heading("Квартира").width).toBeCloseTo(624, 0);
  expect(line(document.querySelector("#study-b2")!)).toBe("0px");
});

it("prints each topic on one page, a rule with no examples on the full width", async () => {
  // The width of the text of an A4 page: 210 mm less the two margins of 15 mm.
  await page.viewport(680, 900);
  lesson({
    ...VIEWS,
    blocks: [VIEWS.blocks[0]!, { ...VIEWS.blocks[0]!, id: "b2", examples: [] }],
  });
  await expect.element(page.getByText("Я там работал.")).toBeVisible();
  const mistakes = mistake().elements();
  expect(mistakes).toHaveLength(2);
  await cdp().send("Emulation.setEmulatedMedia", { media: "print" });
  try {
    for (const part of mistakes) expect(part.checkVisibility()).toBe(false);
    const [both, ruleOnly] = [...document.querySelectorAll("section[id^=study-]")];
    expect(getComputedStyle(both!).breakInside).toBe("avoid");
    expect(rect(phrase("b1")).left).toBeGreaterThan(rect(both!.querySelector("table")!).right);
    expect(rect(leftColumn(ruleOnly!)).width).toBeCloseTo(rect(ruleOnly!).width, 0);
  } finally {
    await cdp().send("Emulation.setEmulatedMedia", { media: "" });
  }
});
