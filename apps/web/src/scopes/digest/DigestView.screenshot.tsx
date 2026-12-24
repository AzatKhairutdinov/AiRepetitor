import { expect, it } from "vitest";
import { page } from "vitest/browser";
import type { Digest } from "../../../../../libs/contract/src/client/api.schemas.ts";
import { DIGEST } from "../../screenshot/fixtures.ts";
import { matchScreen, show } from "../../screenshot/harness.tsx";
import { DigestView } from "./DigestView.tsx";

const lesson = (digest: Digest = DIGEST, serbian = false) =>
  show(<DigestView digest={digest} title="Past Simple" language="Английский" serbian={serbian} />, {
    seed: () => undefined,
  });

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
  mistakes: [{ wrong: "I goed", right: "I went", note: "Это неправильный глагол." }],
  words: [],
};

it("shows the Digest as a squared page: the blocks, the mistakes and the words", async () => {
  lesson();
  await matchScreen("digest-view");
});

it("draws only a line under a word with a hint, with no box around it", async () => {
  lesson();
  await expect.element(page.getByRole("article", { name: "Конспект" })).toBeVisible();
  const word = document.querySelector('[role="tooltip"]')!.parentElement!;
  const { borderTopWidth, borderRightWidth, borderLeftWidth, borderBottomStyle } =
    getComputedStyle(word);
  expect([borderTopWidth, borderRightWidth, borderLeftWidth]).toEqual(["0px", "0px", "0px"]);
  expect(borderBottomStyle).toBe("dotted");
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
  await expect.element(page.getByText("I went")).toBeVisible();
  await expect.element(page.getByText(VIEWS.about)).not.toBeInTheDocument();
  await expect.element(page.getByText("Это неправильный глагол.")).not.toBeInTheDocument();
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
      mistakes: [],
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
  mistakes: [],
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
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(360);
});
