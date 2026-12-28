import {
  getProfilesGetDictionaryQueryKey,
  getProfilesGetDictionaryWordFormsQueryKey,
} from "@airepetitor/contract/react-query";
import { expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type {
  Dictionary,
  DictionaryWordForms,
  VerbPersonForm,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import { DICTIONARY, PROFILE } from "../../screenshot/fixtures.ts";
import { expectFullSheets, matchScreen, parkPointer, show } from "../../screenshot/harness.tsx";
import { DictionaryScreen } from "./DictionaryScreen.tsx";

/**
 * Draws the screen. The function it gives back puts a new answer of the Dictionary on it. `forms` is
 * the answer of «Спряжение» of the word «v1».
 */
const open = (
  dictionary: Dictionary = DICTIONARY,
  language: "es" | "sr" | "en" | "fr" = "es",
  forms?: DictionaryWordForms,
) => {
  let answer: (next: Dictionary) => void = () => undefined;
  const name = { es: "Испанский", sr: "Сербский", en: "Английский", fr: "Французский" }[language];
  show(<DictionaryScreen />, {
    at: `/profiles/${PROFILE.id}/dictionary`,
    route: "/profiles/:profileId/dictionary",
    inProfile: { profile: { ...PROFILE, language, name }, materials: [] },
    seed: (put) => {
      answer = (next) => put(getProfilesGetDictionaryQueryKey(PROFILE.id), next);
      answer(dictionary);
      if (forms) put(getProfilesGetDictionaryWordFormsQueryKey(PROFILE.id, "v1"), forms);
    },
  });
  return answer;
};

const heading = (name: string) => page.getByRole("heading", { level: 1, name });
const button = (name: string) => page.getByRole("button", { name });
const search = () => page.getByRole("searchbox", { name: "Найти слово" });
const list = () => page.getByRole("list", { name: "Слова" });
/** The button of the row of a word; the buttons of its details start with other words. */
const row = (word: string) => list().getByRole("button", { name: new RegExp(`^${word}`) });
/** The texts of the rows, in their order. */
const inList = () =>
  [...document.querySelectorAll('[aria-label="Слова"] > li > button')].map((b) => b.textContent);
/** The text of the row of the word the card shows. */
const current = () =>
  document.querySelector('[aria-label="Слова"] button[aria-current]')?.textContent;
/** How many words are open under their rows. */
const openRows = () => document.querySelectorAll('[aria-label="Слова"] > li > div').length;
const wordCard = () => page.getByRole("region", { name: "Карточка слова" });
const cardTitle = (name: string) =>
  wordCard().getByRole("heading", { level: 2, name, exact: true });
/** The button that opens the list of Topics. */
const topicList = () => page.getByRole("button", { name: /^Тема:/ });
const chosenTopic = (title: string) =>
  page.getByRole("button", { name: new RegExp(`^Тема:\\s*${title}$`) });
const shown = (selector: string) => !!document.querySelector(selector)?.checkVisibility();
const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
/** The left, top, width and height of the sheets on the screen and of their fold. */
const sheets = () =>
  ["spread", "spread-fold"].map((slot) => {
    const { left, top, width, height } = box(`main:not([hidden]) [data-slot="${slot}"]`);
    return { left, top, width, height };
  });
const topicButton = (word: string, topic: string) =>
  button(`Тема слова ${word}: ${topic}. Изменить`);
const dialog = () => page.getByRole("dialog");
const choice = (topic: string) => dialog().getByRole("button", { name: topic, exact: true });
/** Opens the list of Topics and chooses the one with this name and number of words. */
const chooseTopic = async (title: string, count: number) => {
  await topicList().click();
  await dialog()
    .getByRole("button", { name: new RegExp(`^${title}\\s*${count}$`) })
    .click();
  await expect.element(dialog()).not.toBeInTheDocument();
};
/** The rows of the list of Topics, each with its number of words. Opens the list and closes it. */
const topicRows = async () => {
  await topicList().click();
  await expect.element(dialog()).toBeVisible();
  const rows = [...document.querySelectorAll('[data-slot="picker-rows"] button')];
  const texts = rows.map((b) => b.textContent);
  await userEvent.keyboard("{Escape}");
  await expect.element(dialog()).not.toBeInTheDocument();
  return texts;
};
const watchScroll = () => {
  const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
  onTestFinished(() => void scroll.mockRestore());
  return scroll;
};

/**
 * A stand-in for the API of the moves and the marks: each save gets the next status, 200 when none is
 * left. Reading the Dictionary again never ends, so the page shows what the change made of it. Gives
 * back the bodies of the saves.
 */
const moves = (...statuses: number[]) => {
  const sent: unknown[] = [];
  vi.stubGlobal("fetch", (_url: string, init?: RequestInit) => {
    if (init?.method !== "PUT") return new Promise<Response>(() => undefined);
    sent.push(JSON.parse(String(init.body)));
    const status = statuses.shift() ?? 200;
    const body = status === 200 ? { previousTopicId: "old" } : { message: "Слово не найдено" };
    return Promise.resolve(Response.json(body, { status }));
  });
  return sent;
};

/** A Dictionary too long for the screen: two Topics of 60 words. */
const LONG: Dictionary = {
  choices: [],
  topics: ["Город", "Дом и быт"].map((title, t) => ({
    id: `lt${t}`,
    title,
    words: Array.from({ length: 60 }, (_, i) => ({
      id: `l${t}-${i}`,
      word: `palabra ${t}-${i}`,
      translation: "слово",
    })),
  })),
};

/** A word and a Topic with names that do not fit in one line of a phone. */
const LONG_NAMES: Dictionary = {
  choices: [],
  topics: [
    {
      id: "nt",
      title: "Достопримечательности и путешествия по незнакомым местам",
      words: [
        {
          id: "n1",
          word: "electroencefalografista",
          article: "el",
          translation: "электроэнцефалографист",
          example: "El electroencefalografista llega mañana por la mañana.",
          known: true,
        },
      ],
    },
  ],
};

it("marks a word «Знаю», and removes the mark by «Отменить» or «Вернуть в тренировки»", async () => {
  open();
  const sent = moves();
  await row("la manta").click();
  await button("Уже знаю: la manta").click();
  await expect.element(page.getByText("Слово «manta» отмечено «Знаю»")).toBeVisible();
  await expect.element(row("la manta").getByRole("img", { name: "Знаю" })).toBeVisible();
  await button("Отменить").click();
  await button("Уже знаю: la manta").click();
  await button("Вернуть в тренировки: la manta").click();
  await expect.element(button("Уже знаю: la manta")).toBeVisible();
  await vi.waitFor(() =>
    expect(sent).toEqual([{ known: true }, { known: false }, { known: true }, { known: false }]),
  );
});

it("says that a mark was not saved, and saves it by «Повторить»", async () => {
  open();
  moves(500);
  await row("la manta").click();
  await button("Уже знаю: la manta").click();
  await expect
    .element(page.getByText("Не получилось отметить «manta». Отметки «Знаю» нет."))
    .toBeVisible();
  await expect.element(button("Уже знаю: la manta")).toBeVisible();
  await button("Повторить").click();
  await expect.element(button("Вернуть в тренировки: la manta")).toBeVisible();
});

it("shows the words in one column on the left sheet and the card of the first word on the right", async () => {
  open();
  await expect.element(heading("Словарь")).toBeVisible();
  await expect.element(cardTitle("la almohada")).toBeVisible();
  expect(inList()).toHaveLength(9);
  expect(current()).toContain("la almohada");
  const rows = [...list().element().querySelectorAll(":scope > li")];
  expect(new Set(rows.map((li) => li.getBoundingClientRect().left)).size).toBe(1);
  expect(list().element().querySelector("h2, h3")).toBeNull();
  expectFullSheets();
  await matchScreen("dictionary");
});

it("shows the number of words of each Topic in the list of Topics", async () => {
  open();
  expect(await topicRows()).toEqual([
    "Все слова9",
    "Разобрать1",
    "Дом и быт4",
    "Еда3",
    "Чувства и отношения между людьми1",
  ]);
});

it.each([900, 899, 360])(
  "puts the card beside the words only where a window %i px wide has two sheets",
  async (width) => {
    await page.viewport(width, 800);
    open();
    await expect.element(heading("Словарь")).toBeVisible();
    expect(shown('[aria-label="Карточка слова"]')).toBe(width >= 900);
    expect(openRows()).toBe(0);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
    if (width >= 900)
      expect(box('[aria-label="Слова"]').right).toBeLessThanOrEqual(
        box('[aria-label="Карточка слова"]').left,
      );
  },
);

it("shows only the words of the chosen Topic, with the first one in the card", async () => {
  open();
  await row("la manta").click();
  await chooseTopic("Еда", 3);
  await expect.element(chosenTopic("Еда")).toBeVisible();
  await expect.element(cardTitle("el arroz")).toBeVisible();
  expect(inList()).toEqual(["el arrozрис", "la manzanaяблоко", "el ñoquiньокки"]);
});

it("shows all words when the chosen Topic becomes empty", async () => {
  const answer = open();
  await chooseTopic("Еда", 3);
  await expect.element(chosenTopic("Еда")).toBeVisible();
  answer({ ...DICTIONARY, topics: DICTIONARY.topics.filter((t) => t.title !== "Еда") });
  await expect.element(chosenTopic("Все слова")).toBeVisible();
  expect(inList()).toHaveLength(6);
});

it.each([1280, 900])(
  "scrolls the words inside the left sheet of a window %i px wide",
  async (width) => {
    await page.viewport(width, 800);
    open(LONG);
    await expect.element(wordCard()).toBeVisible();
    const words = list().element();
    expect(words.scrollHeight).toBeGreaterThan(words.clientHeight);
    expect(words.getBoundingClientRect().bottom).toBeLessThanOrEqual(window.innerHeight);
    const top = box('[aria-label="Карточка слова"]').top;
    words.scrollTop = 1000;
    expect(words.scrollTop).toBe(1000);
    expect(box('[aria-label="Карточка слова"]').top).toBe(top);
    expect(window.scrollY).toBe(0);
  },
);

it.each([1280, 360])(
  "starts the words and the row lines on the line of the title, in a window %i px wide",
  async (width) => {
    await page.viewport(width, 800);
    open();
    await expect.element(row("la manta")).toBeVisible();
    const title = heading("Словарь").element().getBoundingClientRect().left;
    const button = row("la manta").element();
    const text = document.createRange();
    text.selectNodeContents(button);
    expect(text.getBoundingClientRect().left).toBeCloseTo(title, 0);
    expect(button.parentElement!.getBoundingClientRect().left).toBeCloseTo(title, 0);
    // The highlight reaches a little left, and the box that scrolls clips none of the outline.
    const highlight = button.getBoundingClientRect().left;
    expect(highlight).toBeLessThan(title);
    const outline = 4;
    expect(highlight - outline).toBeGreaterThanOrEqual(box('[aria-label="Слова"]').left);
  },
);

it("starts the list of another Topic at its top", async () => {
  open(LONG);
  await expect.element(wordCard()).toBeVisible();
  list().element().scrollTop = 1000;
  await chooseTopic("Дом и быт", 60);
  expect(list().element().scrollTop).toBe(0);
});

it("shows only the words that match the typed text", async () => {
  open();
  await search().fill("m");
  await expect.poll(inList).toEqual(["la mantaодеяло; плед", "la manzanaяблоко"]);
  await expect.element(cardTitle("la manta")).toBeVisible();
  await matchScreen("dictionary-search");
});

it("looks among all words, and keeps the chosen word when the search is cleared", async () => {
  open();
  await chooseTopic("Дом и быт", 4);
  await search().fill("m");
  await expect.element(chosenTopic("Все слова")).toBeVisible();
  await row("la manzana").click();
  await expect.element(cardTitle("la manzana")).toBeVisible();
  await search().fill("");
  await expect.poll(inList).toHaveLength(9);
  expect(current()).toContain("la manzana");
});

it("opens a found word under its row on a phone, and lets the keyboard go", async () => {
  await page.viewport(360, 800);
  open();
  await search().fill("прост");
  await row("la sábana").click();
  await expect.element(row("la sábana")).toHaveAttribute("aria-expanded", "true");
  await expect.element(button("Уже знаю: la sábana")).toBeVisible();
  expect(document.activeElement).not.toBe(search().element());
});

it("says that there is no such word", async () => {
  open();
  await search().fill("xyz");
  await expect.element(page.getByText("Такого слова нет. Проверьте буквы.")).toBeVisible();
  expect(inList()).toEqual([]);
});

it("changes the list and the card with the script of Serbian, and finds a word in Latin", async () => {
  const words = ["voda", "cvet", "čaj"].map((word, i) => ({
    id: `s${i}`,
    word,
    translation: "слово",
  }));
  open({ ...DICTIONARY, topics: [{ id: "st", title: "Город", words }] }, "sr");
  await expect.element(cardTitle("cvet")).toBeVisible();
  expect(inList()).toEqual(["cvetслово", "čajслово", "vodaслово"]);
  await page.getByRole("button", { name: "Ћирилица" }).click();
  await expect.element(cardTitle("вода")).toBeVisible();
  expect(inList()).toEqual(["водаслово", "цветслово", "чајслово"]);
  await search().fill("vo");
  await expect.poll(inList).toEqual(["водаслово"]);
});

it("says that words will come after the first material", async () => {
  open({ ...DICTIONARY, topics: [] });
  await expect
    .element(page.getByText("Здесь появятся слова после первого материала."))
    .toBeVisible();
  expectFullSheets();
  await matchScreen("dictionary-empty");
});

it("keeps the sheets as wide as the page with two short words, whichever is chosen", async () => {
  const words = [
    { id: "s1", word: "mar", translation: "море" },
    { id: "s2", word: "sol", translation: "солнце" },
  ];
  open({ ...DICTIONARY, topics: [{ id: "st", title: "Город", words }] });
  await expect.element(cardTitle("mar")).toBeVisible();
  expectFullSheets();
  await row("sol").click();
  await expect.element(cardTitle("sol")).toBeVisible();
  expectFullSheets();
  // With no message at the bottom, the page ends where the sheets end.
  const pageRow = document.querySelector('[data-slot="page"] > div')!;
  expect(pageRow.getBoundingClientRect().bottom).toBeCloseTo(box('[data-slot="spread"]').bottom);
});

const LONG_WORD = "electroencefalografista".repeat(6);

/** A Dictionary with a very long word, and with a card and a list longer than a sheet. */
const UNEVEN: Dictionary = {
  choices: [],
  topics: [
    {
      id: "ut1",
      title: "Город",
      words: [
        { id: "u1", word: "mar", translation: "море" },
        { id: "u2", word: LONG_WORD, translation: "электроэнцефалографист".repeat(6) },
        {
          id: "u3",
          word: "sol",
          translation: "солнце",
          example: "Quiero una almohada más blanda. ".repeat(60),
        },
        ...LONG.topics[0]!.words,
      ],
    },
    {
      id: "ut2",
      title: "Достопримечательности и путешествия по незнакомым местам",
      words: [{ id: "u4", word: "paño", translation: "тряпка" }],
    },
  ],
};

it.each([1280, 900])(
  "keeps the sheets in one place and of one size, whatever is on them, %i px wide",
  async (width) => {
    await page.viewport(width, 800);
    const answer = open(UNEVEN);
    await expect.element(wordCard()).toBeVisible();
    const before = sheets();
    for (const word of ["mar", LONG_WORD, "sol"]) {
      await row(word).click();
      await expect.element(cardTitle(word)).toBeVisible();
      expect(sheets()).toEqual(before);
    }
    // The long card and the long list scroll inside their own sheets.
    for (const part of [wordCard().element().parentElement!, list().element()]) {
      expect(part.scrollHeight).toBeGreaterThan(part.clientHeight);
      expect(part.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        box('[data-slot="spread"]').bottom,
      );
    }
    await chooseTopic(UNEVEN.topics[1]!.title, 1);
    await expect.element(cardTitle("paño")).toBeVisible();
    expect(sheets()).toEqual(before);
    await search().fill("море");
    await expect.poll(inList).toEqual(["marморе"]);
    expect(sheets()).toEqual(before);
    await search().fill("xyz");
    await expect.element(page.getByText("Такого слова нет. Проверьте буквы.")).toBeVisible();
    expect(sheets()).toEqual(before);
    answer({ ...UNEVEN, topics: [] });
    await expect
      .element(page.getByText("Здесь появятся слова после первого материала."))
      .toBeVisible();
    expect(sheets()).toEqual(before);
  },
);

it("moves the focus to the card by Enter on a row, and back by Escape", async () => {
  open();
  await expect.element(wordCard()).toBeVisible();
  (row("la manta").element() as HTMLElement).focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(cardTitle("la manta")).toBeVisible();
  await expect.element(wordCard()).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  await expect.element(row("la manta")).toHaveFocus();
  await userEvent.keyboard("{Enter}{Tab}{Escape}");
  await expect.element(row("la manta")).toHaveFocus();
});

it("opens a word under its row by a tap and closes it by the next one, with no scroll", async () => {
  await page.viewport(768, 800);
  const scroll = watchScroll();
  open();
  await expect.element(heading("Словарь")).toBeVisible();
  expect(openRows()).toBe(0);
  await row("la manta").click();
  await expect.element(row("la manta")).toHaveAttribute("aria-expanded", "true");
  await expect.element(list().getByRole("button", { name: "Уже знаю: la manta" })).toBeVisible();
  await expect.element(wordCard()).not.toBeInTheDocument();
  await row("la manta").click();
  await expect.element(row("la manta")).toHaveAttribute("aria-expanded", "false");
  expect(openRows()).toBe(0);
  await row("la manta").click();
  await chooseTopic("Дом и быт", 4);
  await expect.element(chosenTopic("Дом и быт")).toBeVisible();
  expect(openRows()).toBe(0);
  expect(scroll).not.toHaveBeenCalled();
  await row("la manta").click();
  await expect.element(button("Уже знаю: la manta")).toBeVisible();
  // No hover look on the row under the pointer.
  await parkPointer();
  await matchScreen("dictionary-tablet", undefined, 768);
});

it("shows «Словарь» on a phone 360 px wide, on one sheet", async () => {
  await page.viewport(360, 800);
  open();
  await expect.element(heading("Словарь")).toBeVisible();
  await expect.element(chosenTopic("Все слова")).toBeVisible();
  expect(openRows()).toBe(0);
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(360);
  await matchScreen("dictionary-phone", undefined, 360);
});

it("wraps long words and names of Topics on a phone", async () => {
  await page.viewport(360, 800);
  open(LONG_NAMES);
  await chooseTopic(LONG_NAMES.topics[0]!.title, 1);
  await expect.element(chosenTopic(LONG_NAMES.topics[0]!.title)).toBeVisible();
  await row("el electroencefalografista").click();
  await expect.element(button("Вернуть в тренировки: el electroencefalografista")).toBeVisible();
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(360);
});

it("opens the window of all Topics of a word, those of life first, with its own marked", async () => {
  open();
  await row("la manta").click();
  await topicButton("la manta", "Дом и быт").click();
  await expect.element(dialog()).toBeVisible();
  await expect.element(dialog()).toHaveAccessibleName("la manta – одеяло; плед");
  await expect
    .element(dialog())
    .toHaveAccessibleDescription("Сейчас в теме «Дом и быт». Куда перенести?");
  const sheet = dialog().element();
  const groups = sheet.querySelectorAll('[data-slot="picker-rows"] > p');
  expect([...groups].map((title) => title.textContent)).toEqual([
    "По темам жизни",
    "Общие, для любого разговора",
  ]);
  expect(sheet.querySelectorAll('[data-slot="picker-rows"] button')).toHaveLength(23);
  expect(sheet.querySelector("button[aria-current]")?.textContent).toBe("Дом и быт");
  await matchScreen("dictionary-topics", dialog());
});

it("closes the window by the cross, Escape, a tap outside and its own Topic, with no change", async () => {
  open();
  const sent = moves();
  await row("la manta").click();
  const opener = topicButton("la manta", "Дом и быт");
  const closers = [
    () => dialog().getByRole("button", { name: "Закрыть" }).click(),
    () => userEvent.keyboard("{Escape}"),
    () =>
      userEvent.click(document.querySelector('[data-slot="dialog-overlay"]')!, {
        position: { x: 5, y: 5 },
      }),
    () => choice("Дом и быт").click(),
  ];
  for (const close of closers) {
    await opener.click();
    await expect.element(dialog()).toBeVisible();
    await close();
    await expect.element(dialog()).not.toBeInTheDocument();
    await expect.element(opener).toHaveFocus();
  }
  expect(sent).toEqual([]);
  expect(current()).toContain("la manta");
});

it("moves a word at once, says so, keeps it in the card and takes it back on «Отменить»", async () => {
  open();
  const sent = moves();
  await row("el tinte").click();
  await topicButton("el tinte", "не выбрана").click();
  await expect
    .element(dialog())
    .toHaveAccessibleDescription("Приложение не уверено. В какую тему положить?");
  await choice("Здоровье и уход").click();

  await expect.element(page.getByText("«tinte» теперь в теме «Здоровье и уход»")).toBeVisible();
  await expect.element(topicButton("el tinte", "Здоровье и уход")).toBeVisible();
  expect(await topicRows()).toContain("Здоровье и уход1");
  await expect.element(cardTitle("el tinte")).toBeVisible();
  expect(sent).toEqual([{ topic: "health" }]);

  await button("Отменить").click();
  await expect.element(topicButton("el tinte", "не выбрана")).toBeVisible();
  await expect.element(button("Отменить")).not.toBeInTheDocument();
  await expect.element(cardTitle("el tinte")).toBeVisible();
  await expect.poll(() => sent).toEqual([{ topic: "health" }, { topicId: "dt0" }]);
  expect(await topicRows()).toContain("Разобрать1");
});

it("shows the moved word in the card and the message at the bottom", async () => {
  open();
  moves();
  await row("el tinte").click();
  await topicButton("el tinte", "не выбрана").click();
  await choice("Здоровье и уход").click();
  await expect.element(button("Отменить")).toBeVisible();
  // No hover look on the row under the pointer.
  await parkPointer();
  await matchScreen("dictionary-moved");
});

it("shows the next word when a move takes the card word out, and that word on «Отменить»", async () => {
  open();
  moves();
  await chooseTopic("Дом и быт", 4);
  await row("la manta").click();
  await topicButton("la manta", "Дом и быт").click();
  await choice("Здоровье и уход").click();
  await expect.element(cardTitle("la sábana")).toBeVisible();
  expect(current()).toContain("la sábana");
  await expect.element(topicButton("la sábana", "Дом и быт")).toHaveFocus();
  await button("Отменить").click();
  await expect.element(cardTitle("la manta")).toBeVisible();
  expect(current()).toContain("la manta");
});

it("shows the word before when a move takes the last word of the list out", async () => {
  open();
  moves();
  await chooseTopic("Дом и быт", 4);
  await row("la sábana").click();
  await topicButton("la sábana", "Дом и быт").click();
  await choice("Здоровье и уход").click();
  await expect.element(cardTitle("la manta")).toBeVisible();
});

it("shows all words when a move empties the Topic, and the word again on «Отменить»", async () => {
  open();
  moves();
  await chooseTopic("Разобрать", 1);
  await topicButton("el tinte", "не выбрана").click();
  await choice("Здоровье и уход").click();
  await expect.element(chosenTopic("Все слова")).toBeVisible();
  await expect.element(cardTitle("la almohada")).toBeVisible();
  await button("Отменить").click();
  await expect.element(cardTitle("el tinte")).toBeVisible();
  expect(current()).toContain("el tinte");
});

it("offers to take a move back for 7 seconds", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  onTestFinished(() => void vi.useRealTimers());
  open();
  moves();
  await row("la manta").click();
  await topicButton("la manta", "Дом и быт").click();
  await choice("Еда и кухня").click();
  await expect.element(button("Отменить")).toBeVisible();
  await vi.advanceTimersByTimeAsync(5000);
  await expect.element(button("Отменить")).toBeVisible();
  await vi.advanceTimersByTimeAsync(2000);
  await expect.element(button("Отменить")).not.toBeInTheDocument();
});

it("keeps the card when a move is not saved, and tries again on «Повторить»", async () => {
  open();
  const sent = moves(404);
  await chooseTopic("Дом и быт", 4);
  await row("la manta").click();
  await topicButton("la manta", "Дом и быт").click();
  await choice("Здоровье и уход").click();

  const failure = page.getByText(
    "Не получилось перенести «manta». Слово осталось в теме «Дом и быт».",
  );
  await expect.element(failure).toBeVisible();
  await expect.element(row("la manta")).toBeVisible();
  await expect.element(cardTitle("la sábana")).toBeVisible();

  await button("Повторить").click();
  await expect.element(page.getByText("«manta» теперь в теме «Здоровье и уход»")).toBeVisible();
  await expect.element(row("la manta")).not.toBeInTheDocument();
  await expect.element(cardTitle("la sábana")).toBeVisible();
  await expect.element(failure).not.toBeInTheDocument();
  expect(sent).toEqual([{ topic: "health" }, { topic: "health" }]);
});

it("opens no other word on a narrow screen after a move, and the moved one on «Отменить»", async () => {
  await page.viewport(768, 800);
  const scroll = watchScroll();
  open();
  moves();
  await chooseTopic("Дом и быт", 4);
  await row("la manta").click();
  await topicButton("la manta", "Дом и быт").click();
  await choice("Здоровье и уход").click();
  await expect.element(row("la manta")).not.toBeInTheDocument();
  expect(openRows()).toBe(0);
  await button("Отменить").click();
  await expect.element(row("la manta")).toHaveAttribute("aria-expanded", "true");
  await expect.element(button("Уже знаю: la manta")).toBeVisible();
  expect(scroll).not.toHaveBeenCalled();
});

it("opens the window from the bottom on a phone", async () => {
  await page.viewport(360, 800);
  open();
  await row("el tinte").click();
  await topicButton("el tinte", "не выбрана").click();
  await expect.element(dialog()).toBeVisible();
  const sheet = dialog().element().getBoundingClientRect();
  expect([sheet.left, sheet.width, sheet.bottom]).toEqual([0, 360, window.innerHeight]);
  await matchScreen("dictionary-topics-phone", dialog(), 360);
});

/** A Dictionary of two verbs; only «conducir» has a ready table. */
const VERBS: Dictionary = {
  choices: [],
  topics: [
    {
      id: "vt",
      title: "Город",
      words: [
        {
          id: "v1",
          word: "conducir",
          translation: "водить",
          form: "yo conduzco",
          hasForms: true,
        },
        { id: "v2", word: "hablar", translation: "говорить" },
      ],
    },
  ],
};

const FRENCH_VERBS: Dictionary = {
  choices: [],
  topics: [
    {
      id: "vt",
      title: "Город",
      words: [
        {
          id: "v1",
          word: "se lever",
          translation: "вставать",
          form: "je me lève",
          hasForms: true,
        },
      ],
    },
  ],
};

const PERSONS = ["yo", "tú", "él / ella", "nosotros", "vosotros", "ellos / ellas"];
/** A card of the window; a form with «*» is one that does not follow the rule. */
const card = (name: string, use: string, forms: string, persons = PERSONS) => ({
  name,
  use,
  forms: forms.split(", ").map((form, i): VerbPersonForm => {
    const person = persons[i]!;
    return form.endsWith("*")
      ? { person, form: form.slice(0, -1), irregular: true }
      : { person, form };
  }),
});

const CREDIT = "Verb forms: Wiktionary contributors. Licence CC BY-SA 4.0. No warranty.";
const CONDUCIR: DictionaryWordForms = {
  verb: "conducir",
  translation: "водить",
  gerund: { form: "conduciendo" },
  participle: { form: "conducido" },
  groups: [
    {
      title: "Настоящее и прошедшее",
      tenses: [
        {
          ...card(
            "Presente",
            "что делаю сейчас или обычно",
            "conduzco*, conduces, conduce, conducimos, conducís, conducen",
          ),
          passed: true,
          example: {
            before: "Yo ",
            form: "conduzco",
            after: " despacio.",
            translation: "Я вожу медленно.",
          },
        },
        card(
          "Pretérito indefinido",
          "что сделал однажды в прошлом",
          "conduje*, condujiste*, condujo*, condujimos*, condujisteis*, condujeron*",
        ),
        {
          ...card(
            "Pretérito imperfecto",
            "что делал раньше, часто",
            "conducía, conducías, conducía, conducíamos, conducíais, conducían",
          ),
          passed: true,
        },
        card(
          "Pretérito perfecto",
          "что уже сделал, и это важно сейчас",
          "he conducido, has conducido, ha conducido, hemos conducido, habéis conducido, han conducido",
        ),
      ],
    },
    {
      title: "Желание и просьба",
      tenses: [
        card("Imperativo", "просьба или приказ", "conduce, conduzca*, conducid", [
          "tú",
          "él / ella",
          "vosotros",
        ]),
      ],
    },
  ],
  credits: [CREDIT],
};

/** The verb of a Profile whose «Учебник» teaches no tense. */
const NOTHING_PASSED: DictionaryWordForms = {
  ...CONDUCIR,
  groups: CONDUCIR.groups.map((group) => ({
    ...group,
    tenses: group.tenses.map((tense) => ({ ...tense, passed: false, example: undefined })),
  })),
};

/** An English Dictionary of one verb with a ready table. */
const ENGLISH_VERBS: Dictionary = {
  choices: [],
  topics: [
    {
      id: "vt",
      title: "Город",
      words: [
        {
          id: "v1",
          word: "go",
          translation: "идти, ехать",
          principalParts: [
            { form: "went", irregular: true },
            { form: "gone", irregular: true },
          ],
          hasForms: true,
        },
      ],
    },
  ],
};

/** A card of an English tense with its example; the first ones are of tenses of «Учебник». */
const englishCard = (
  name: string,
  [before, form, after, translation]: [string, string, string, string],
  passed = false,
) => ({ name, passed, example: { before, form, after, translation } });

const GO: DictionaryWordForms = {
  verb: "go",
  translation: "идти, ехать",
  groups: [],
  row: [
    { form: "go", note: "основа" },
    { form: "goes", note: "he, she, it" },
    { form: "went", irregular: true, note: "вчера" },
    { form: "gone", irregular: true, note: "после have" },
    { form: "going", note: "прямо сейчас" },
  ],
  cards: [
    englishCard("Present Simple", ["I ", "go", " to work.", "Я хожу на работу."], true),
    englishCard("Past Simple", ["I ", "went", " home.", "Я пошёл домой."], true),
    englishCard("Present Continuous", ["I am ", "going", " home.", "Я иду домой."], true),
    englishCard("Present Perfect", ["She has ", "gone", ".", "Она ушла."]),
    englishCard("Future Simple", ["I will ", "go", " tomorrow.", "Я пойду завтра."]),
    englishCard("Past Continuous", ["I was ", "going", " home.", "Я шёл домой."]),
  ],
  credits: [CREDIT],
};

const conjugation = () => button("Спряжение: conducir");
/** The page «Спряжение», which takes the place of the words. */
const view = () => page.getByRole("main", { name: /^Спряжение:/ });
const back = () => button("Вернуться в словарь");
const legend = () => page.getByText("Красным отмечено то, что не по правилу.");
const passedButton = () => button("Пройденные");
const allButton = () => button("Все времена");
const title = (name: string) => page.getByRole("heading", { name, exact: true });

it("opens «Спряжение» of a verb with its forms, the irregular ones marked", async () => {
  open(VERBS, "es", CONDUCIR);
  await row("hablar").click();
  await expect.element(cardTitle("hablar")).toBeVisible();
  await expect.element(button("Спряжение: hablar")).not.toBeInTheDocument();
  await row("conducir").click();
  await conjugation().click();
  await expect.element(view()).toHaveAccessibleName("Спряжение: conducir");
  await expect.element(heading("conducir")).toBeVisible();
  await expect.element(view()).toMatchTextContent("водить");
  await expect.element(view()).toMatchTextContent("Gerundio: conduciendo · Participio: conducido");
  await expect.element(legend()).toBeVisible();
  await expect.element(page.getByText(CREDIT)).toBeInTheDocument();
  await expect.element(page.getByRole("link", { name: "Все источники и лицензии" })).toBeVisible();
  expectFullSheets();
  await matchScreen("dictionary-verb", view());
});

it("opens on «Пройденные» with the tenses of «Учебник» only, and shows every tense by «Все времена»", async () => {
  open(VERBS, "es", CONDUCIR);
  await conjugation().click();
  await expect.element(passedButton()).toHaveAttribute("aria-pressed", "true");
  await expect.element(allButton()).toHaveAttribute("aria-pressed", "false");
  await expect.element(title("Presente")).toBeVisible();
  await expect.element(title("Pretérito imperfecto")).toBeVisible();
  await expect.element(title("Pretérito indefinido")).not.toBeInTheDocument();
  await expect.element(title("Настоящее и прошедшее")).not.toBeInTheDocument();
  // «Pretérito imperfecto» has no checked example: its card has none.
  await expect.element(page.getByText("Я вожу медленно.")).toBeVisible();
  const marked = [...view().element().querySelectorAll("mark")];
  expect(marked.map((mark) => mark.textContent)).toEqual(["conduzco"]);
  expect(marked[0]!.parentElement!.textContent).toBe("Yo conduzco despacio.Я вожу медленно.");
  await allButton().click();
  await expect.element(allButton()).toHaveAttribute("aria-pressed", "true");
  await expect.element(title("Настоящее и прошедшее")).toBeVisible();
  await expect.element(title("Желание и просьба")).toBeInTheDocument();
  await expect.element(title("Pretérito indefinido")).toBeVisible();
  await expect.element(title("Imperativo")).toBeInTheDocument();
  await matchScreen("dictionary-verb-all", view());
});

it("opens on «Все времена» with no passed tense, and says so on «Пройденные»", async () => {
  open(VERBS, "es", NOTHING_PASSED);
  await conjugation().click();
  await expect.element(allButton()).toHaveAttribute("aria-pressed", "true");
  await expect.element(title("Imperativo")).toBeInTheDocument();
  await passedButton().click();
  await expect.element(passedButton()).toHaveAttribute("aria-pressed", "true");
  await expect.element(page.getByText("В «Учебнике» пока нет времён.")).toBeVisible();
  await expect.element(title("Presente")).not.toBeInTheDocument();
  await matchScreen("dictionary-verb-none-passed", view());
});

it("shows the line about red only while a red form is on the screen", async () => {
  const [group] = CONDUCIR.groups;
  // «Пройденные» has no red form, «Все времена» has the red «conduje».
  const tenses = [group!.tenses[1]!, group!.tenses[2]!];
  open(VERBS, "es", { ...CONDUCIR, groups: [{ ...group!, tenses }] });
  await conjugation().click();
  await expect.element(view()).toMatchTextContent("conducíamos");
  await expect.element(legend()).not.toBeInTheDocument();
  await allButton().click();
  await expect.element(legend()).toBeVisible();
});

it("shows the forms of the head of a French verb above its tables, the irregular ones marked", async () => {
  const head = [
    { label: "Participes", form: { form: "parlant" } },
    { form: { form: "parlé", irregular: true } },
  ];
  open(VERBS, "fr", { ...CONDUCIR, gerund: undefined, participle: undefined, head, groups: [] });
  await conjugation().click();
  await expect.element(view()).toMatchTextContent("Participes: parlant · parlé");
  await expect.element(legend()).toBeVisible();
});

it("shows a French verb with its head and its tables by person", async () => {
  const persons = ["je", "tu", "il / elle", "nous", "vous", "ils / elles"];
  const tense = (name: string, use: string, forms: string) => card(name, use, forms, persons);
  open(FRENCH_VERBS, "fr", {
    verb: "se lever",
    translation: "вставать",
    head: [{ label: "Participes", form: { form: "se levant" } }, { form: { form: "levé" } }],
    groups: [
      {
        title: "Настоящее и прошедшее",
        tenses: [
          {
            ...tense(
              "Présent",
              "что делаю сейчас или обычно",
              "me lève*, te lèves*, se lève*, nous levons, vous levez, se lèvent*",
            ),
            passed: true,
            example: {
              before: "Je ",
              form: "me lève",
              after: " tôt.",
              translation: "Я встаю рано.",
            },
          },
          tense(
            "Passé composé",
            "что сделал в прошлом",
            "me suis levé, t'es levé, s'est levé, nous sommes levés, vous êtes levés, se sont levés",
          ),
        ],
      },
      {
        title: "Желание и просьба",
        tenses: [
          tense(
            "Subjonctif présent",
            "после «хочу, чтобы…»",
            "me lève*, te lèves*, se lève*, nous levions, vous leviez, se lèvent*",
          ),
        ],
      },
    ],
    credits: [CREDIT],
  });
  await button("Спряжение: se lever").click();
  await expect.element(view()).toMatchTextContent("Participes: se levant · levé");
  await allButton().click();
  await expect.element(title("Subjonctif présent")).toBeInTheDocument();
  await matchScreen("dictionary-verb-french", view());
});

it.each([1280, 900])(
  "stands the tenses in level pairs on two sheets, %i px wide",
  async (width) => {
    await page.viewport(width, 800);
    open(VERBS, "es", CONDUCIR);
    await conjugation().click();
    await allButton().click();
    const at = (name: string) => title(name).element().getBoundingClientRect();
    // «Presente» has an example and its neighbour none: the next pair still starts level.
    for (const [left, right] of [
      ["Presente", "Pretérito indefinido"],
      ["Pretérito imperfecto", "Pretérito perfecto"],
    ] as const) {
      expect(at(right).top).toBeCloseTo(at(left).top, 0);
      expect(at(right).left).toBeGreaterThanOrEqual(at(left).right);
    }
  },
);

it.each([1280, 900])(
  "keeps the place and the width of the sheets in «Спряжение», %i px wide",
  async (width) => {
    await page.viewport(width, 800);
    open(VERBS, "es", CONDUCIR);
    await expect.element(conjugation()).toBeVisible();
    const before = sheets();
    // «Спряжение» may be longer than the words.
    const sides = (parts: ReturnType<typeof sheets>) =>
      parts.map((part) => [part.left, part.top, part.width]);
    await conjugation().click();
    await expect.element(title("Presente")).toBeVisible();
    expect(sides(sheets())).toEqual(sides(before));
    await allButton().click();
    await expect.element(title("Pretérito indefinido")).toBeVisible();
    expect(sides(sheets())).toEqual(sides(before));
    await back().click();
    await expect.element(view()).not.toBeInTheDocument();
    expect(sheets()).toEqual(before);
  },
);

it.each([1280, 360])(
  "returns to the same word at the same place from «Спряжение», %i px wide",
  async (width) => {
    await page.viewport(width, 800);
    // The last word of a long list.
    const verb = { id: "v1", word: "zurcir", translation: "штопать", hasForms: true };
    const topics = [...LONG.topics, { id: "zt", title: "Шитьё", words: [verb] }];
    open({ ...LONG, topics }, "es", { ...CONDUCIR, verb: "zurcir" });
    await row("zurcir").click();
    const opener = button("Спряжение: zurcir");
    await expect.element(opener).toBeVisible();
    opener.element().scrollIntoView({ block: "center" });
    const place = () => [window.scrollY, list().element().scrollTop];
    const before = place();
    expect(Math.max(...before)).toBeGreaterThan(0);
    await opener.click();
    await expect.element(view()).toHaveAccessibleName("Спряжение: zurcir");
    await back().click();
    await expect.element(view()).not.toBeInTheDocument();
    await expect.element(opener).toHaveFocus();
    expect(place()).toEqual(before);
    if (width >= 900) expect(current()).toContain("zurcir");
    else await expect.element(row("zurcir")).toHaveAttribute("aria-expanded", "true");
  },
);

it("shows an English verb with one row of forms and an example on each card, with no table", async () => {
  open(ENGLISH_VERBS, "en", GO);
  await button("Спряжение: go").click();
  await expect.element(view()).toHaveAccessibleName("Спряжение: go");
  await expect.element(view()).toMatchTextContent("после have");
  await expect.element(legend()).toBeVisible();
  await expect.element(title("Present Continuous")).toBeVisible();
  await expect.element(title("Present Perfect")).not.toBeInTheDocument();
  await allButton().click();
  await expect.element(title("Past Continuous")).toBeInTheDocument();
  const sheet = view().element();
  expect(sheet.querySelector("table")).toBeNull();
  const red = [...sheet.querySelectorAll("li .text-changed")].map((form) => form.textContent);
  expect(red).toEqual(["went", "gone"]);
  const marked = [...sheet.querySelectorAll("mark")].map((mark) => mark.textContent);
  expect(marked).toEqual(["go", "went", "going", "gone", "go", "going"]);
  await matchScreen("dictionary-verb-english", view());
});

it("leaves out the card of a tense that has no example yet", async () => {
  const [, ...written] = GO.cards!;
  const cards = [{ name: "Present Simple", passed: true }, ...written];
  open(ENGLISH_VERBS, "en", { ...GO, cards });
  await button("Спряжение: go").click();
  await expect.element(title("Past Simple")).toBeVisible();
  await expect.element(title("Present Simple")).not.toBeInTheDocument();
});

it.each([1280, 360])(
  "keeps the row of forms of an English verb clear of its cards, %i px wide",
  async (width) => {
    await page.viewport(width, 800);
    open(ENGLISH_VERBS, "en", GO);
    // On a phone the button stands under the open row.
    if (width < 900) await row("go").click();
    await button("Спряжение: go").click();
    await expect.element(title("Present Simple")).toBeVisible();
    const forms = view().element().querySelector("ul")!;
    const boxes = [...forms.children];
    const lowest = Math.max(...boxes.map((box) => box.getBoundingClientRect().bottom));
    // The gap between the parts of the sheets, «mt-6».
    const cards = forms.parentElement!.nextElementSibling!;
    expect(cards.getBoundingClientRect().top - lowest).toBeCloseTo(24);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
  },
);

it("shows «Спряжение» on one sheet of a phone", async () => {
  await page.viewport(360, 800);
  open(VERBS, "es", CONDUCIR);
  await row("conducir").click();
  await conjugation().click();
  await expect.element(title("Presente")).toBeVisible();
  const at = (name: string) => title(name).element().getBoundingClientRect();
  expect(at("Pretérito imperfecto").top).toBeGreaterThan(at("Presente").bottom);
  expect(back().element().getBoundingClientRect().bottom).toBeLessThanOrEqual(at("conducir").top);
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(360);
  await matchScreen("dictionary-verb-phone", view(), 360);
});

it("closes «Спряжение» by «Вернуться в словарь» and by Escape", async () => {
  open(VERBS, "es", CONDUCIR);
  for (const close of [() => back().click(), () => userEvent.keyboard("{Escape}")]) {
    await conjugation().click();
    await expect.element(view()).toHaveFocus();
    await close();
    await expect.element(view()).not.toBeInTheDocument();
    await expect.element(conjugation()).toHaveFocus();
  }
});

it("closes «Спряжение» by «Словарь» in the top menu", async () => {
  open(VERBS, "es", CONDUCIR);
  await conjugation().click();
  await expect.element(view()).toBeVisible();
  await page.getByRole("link", { name: "Словарь", exact: true }).click();
  await expect.element(view()).not.toBeInTheDocument();
  await expect.element(cardTitle("conducir")).toBeVisible();
});

it("says why «Спряжение» could not load, and loads it by «Повторить»", async () => {
  open(VERBS);
  const answers = [
    Response.json({ message: "Формы этого слова не найдены" }, { status: 404 }),
    Response.json(CONDUCIR),
  ];
  vi.stubGlobal("fetch", () => Promise.resolve(answers.shift()));
  await conjugation().click();
  await expect.element(page.getByText("Формы этого слова не найдены")).toBeVisible();
  await button("Повторить").click();
  await expect.element(view()).toMatchTextContent("conduzco");
  await expect.element(button("Повторить")).not.toBeInTheDocument();
});

const SERBIAN_VERBS: Dictionary = {
  choices: [],
  topics: [
    {
      id: "vt",
      title: "Город",
      words: [{ id: "v1", word: "raditi", translation: "работать", hasForms: true }],
    },
  ],
};

const SERBIAN_PERSONS = ["ja", "ti", "on / ona", "mi", "vi", "oni / one"];
const serbianCard = (name: string, use: string, forms: string, persons = SERBIAN_PERSONS) =>
  card(name, use, forms, persons);

const RADITI: DictionaryWordForms = {
  verb: "raditi",
  translation: "работать",
  pair: "uraditi",
  groups: [
    {
      title: "Главные времена",
      tenses: [
        serbianCard("Prezent", "что делаю сейчас или обычно", "radim, radiš, radi, radimo"),
        {
          ...serbianCard(
            "Perfekat",
            "что делал; мужской / женский род",
            "radio/radila sam, radio/radila si, radio/radila je, radili/radile smo",
          ),
          passed: true,
          example: {
            before: "Juče sam ",
            form: "radila",
            after: ".",
            translation: "Вчера я работала.",
          },
        },
      ],
    },
    {
      title: "Условие и просьба",
      tenses: [
        serbianCard("Imperativ", "просьба или приказ", "radi, radimo, radite", ["ti", "mi", "vi"]),
      ],
    },
  ],
  credits: [CREDIT],
};

it("shows «Спряжение» of a Serbian verb in Latin or Cyrillic, as the Learner chose", async () => {
  open(SERBIAN_VERBS, "sr", RADITI);
  await button("Ћирилица").click();
  await button("Спряжение: радити").click();
  await expect.element(view()).toHaveAccessibleName("Спряжение: радити");
  await expect.element(view()).toMatchTextContent("Пара: радити / урадити");
  await expect.element(view()).toMatchTextContent("радио/радила сам");
  await expect.element(title("Перфекат")).toBeVisible();
  expect(view().element().querySelector("mark")?.textContent).toBe("радила");
  await matchScreen("dictionary-verb-serbian-cyrillic", view());
  await back().click();
  await button("Latinica").click();
  await button("Спряжение: raditi").click();
  await expect.element(view()).toMatchTextContent("Пара: raditi / uraditi");
  await expect.element(view()).toMatchTextContent("radio/radila sam");
  await matchScreen("dictionary-verb-serbian", view());
});

it("shows no pair in the head of a verb with none", async () => {
  open(SERBIAN_VERBS, "sr", { ...RADITI, pair: undefined });
  // The app keeps the choice of the script, so this test makes its own.
  await button("Latinica").click();
  await button("Спряжение: raditi").click();
  await expect.element(title("Perfekat")).toBeVisible();
  await expect.element(view()).not.toMatchTextContent("Пара:");
});
