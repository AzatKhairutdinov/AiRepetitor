import { getProfilesGetDictionaryQueryKey } from "@airepetitor/contract/react-query";
import { expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { Dictionary } from "../../../../../libs/contract/src/client/api.schemas.ts";
import { DICTIONARY, PROFILE } from "../../screenshot/fixtures.ts";
import { matchScreen, show } from "../../screenshot/harness.tsx";
import { DictionaryScreen } from "./DictionaryScreen.tsx";

/** Draws the screen. The function it gives back puts a new answer of the Dictionary on it. */
const open = (dictionary: Dictionary = DICTIONARY, language: "es" | "sr" = "es") => {
  let answer: (next: Dictionary) => void = () => undefined;
  const name = language === "es" ? "Испанский" : "Сербский";
  show(<DictionaryScreen />, {
    at: `/profiles/${PROFILE.id}/dictionary`,
    route: "/profiles/:profileId/dictionary",
    inProfile: { profile: { ...PROFILE, language, name }, materials: [] },
    seed: (put) => {
      answer = (next) => put(getProfilesGetDictionaryQueryKey(PROFILE.id), next);
      answer(dictionary);
    },
  });
  return answer;
};

const heading = (name: string) => page.getByRole("heading", { level: 1, name });
const button = (name: string) => page.getByRole("button", { name });
const search = () => page.getByRole("combobox");
const options = () => [...document.querySelectorAll('[role="option"]')].map((o) => o.textContent);
const letters = () =>
  [...document.querySelectorAll('main[aria-label="Словарь"] h2')].map((h) => h.textContent);
/** For each column of the words, the height on the screen of its first letter. */
const columnTops = () => {
  const tops = new Map<number, number>();
  for (const letter of document.querySelectorAll('main[aria-label="Словарь"] h2')) {
    // The box of the text itself, so the space around the heading does not matter.
    const text = document.createRange();
    text.selectNodeContents(letter);
    const { left, top } = text.getBoundingClientRect();
    tops.set(left, Math.min(top, tops.get(left) ?? top));
  }
  return [...tops.values()];
};
/** The text of the word the page marks. */
const marked = () => document.querySelector("li[aria-current]")?.textContent;

it("shows «Словарь» with its Topics and the words under letter headings", async () => {
  open();
  await expect.element(heading("Все слова")).toBeVisible();
  await matchScreen("dictionary");
});

it("starts the first letters of both columns at the same height", async () => {
  open();
  await expect.element(heading("Все слова")).toBeVisible();
  const [left, right] = columnTops();
  expect(right).toBe(left);
});

it("shows only the words of the chosen Topic, in alphabetical order, under its name", async () => {
  open();
  await button("Еда · 3").click();
  await expect.element(button("Еда · 3")).toHaveAttribute("aria-pressed", "true");
  await expect.element(heading("Еда")).toBeVisible();
  expect(letters()).toEqual(["A", "M", "Ñ"]);
});

it("shows all words when the chosen Topic becomes empty", async () => {
  const answer = open();
  await button("Еда · 3").click();
  await expect.element(heading("Еда")).toBeVisible();
  answer({ topics: DICTIONARY.topics.filter((t) => t.title !== "Еда") });
  await expect.element(heading("Все слова")).toBeVisible();
  await expect.element(button("Все · 6")).toHaveAttribute("aria-pressed", "true");
});

it("suggests words with their translations from the first letter", async () => {
  open();
  await search().fill("m");
  await expect.element(page.getByRole("listbox")).toBeVisible();
  expect(options()).toEqual(["la mantaодеяло; плед", "la manzanaяблоко"]);
  await matchScreen("dictionary-search");
});

it("marks the word chosen by the keys, among all words", async () => {
  const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
  onTestFinished(() => void scroll.mockRestore());
  open();
  await button("Дом и быт · 4").click();
  await search().fill("m");
  await userEvent.keyboard("{ArrowDown}{Enter}");
  await expect.element(page.getByRole("listbox")).not.toBeInTheDocument();
  expect(marked()).toContain("la manzana");
  expect(scroll.mock.contexts).toContain(document.querySelector("li[aria-current]"));
  await expect.element(search()).toHaveValue("manzana");
  await expect.element(button("Все · 9")).toHaveAttribute("aria-pressed", "true");
  await expect.element(heading("Все слова")).toBeVisible();
});

it("marks the word chosen by a click or a tap, and lets the keyboard of a phone go", async () => {
  open();
  await search().fill("под");
  await page.getByRole("option", { name: /la almohada/ }).click();
  await expect.element(page.getByRole("listbox")).not.toBeInTheDocument();
  expect(marked()).toContain("la almohada");
  expect(document.activeElement).not.toBe(search().element());
});

it("closes the suggestions by Escape", async () => {
  open();
  await search().fill("m");
  await userEvent.keyboard("{Escape}");
  await expect.element(page.getByRole("listbox")).not.toBeInTheDocument();
  expect(marked()).toBeUndefined();
});

it("says that there is no such word", async () => {
  open();
  await search().fill("xyz");
  await expect.element(page.getByText("Такого слова пока нет в словаре")).toBeVisible();
});

it("orders Serbian words by the script on the screen, and finds them in Latin", async () => {
  const words = ["voda", "cvet", "čaj"].map((word, i) => ({
    id: `s${i}`,
    word,
    translation: "слово",
  }));
  open({ topics: [{ id: "st", title: "Город", words }] }, "sr");
  await expect.element(page.getByRole("heading", { name: "Č" })).toBeVisible();
  expect(letters()).toEqual(["C", "Č", "V"]);
  await page.getByRole("button", { name: "Ћирилица" }).click();
  expect(letters()).toEqual(["В", "Ц", "Ч"]);
  await search().fill("vo");
  await expect.element(page.getByRole("option", { name: /вода/ })).toBeVisible();
});

it("says that words will come after the first material", async () => {
  open({ topics: [] });
  await expect
    .element(page.getByText("Здесь появятся слова после первого материала."))
    .toBeVisible();
  await matchScreen("dictionary-empty");
});

it("shows «Словарь» on a phone 360 px wide, with no sideways scroll", async () => {
  await page.viewport(360, 800);
  open();
  await expect.element(heading("Все слова")).toBeVisible();
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(360);
  await matchScreen("dictionary-phone", undefined, 360);
});
