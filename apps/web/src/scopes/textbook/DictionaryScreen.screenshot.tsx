import { getProfilesGetDictionaryQueryKey } from "@airepetitor/contract/react-query";
import { expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { Dictionary } from "../../../../../libs/contract/src/client/api.schemas.ts";
import { DICTIONARY, PROFILE } from "../../screenshot/fixtures.ts";
import { matchScreen, show } from "../../screenshot/harness.tsx";
import { DictionaryScreen } from "./DictionaryScreen.tsx";

const open = (dictionary: Dictionary = DICTIONARY, language: "es" | "sr" = "es") =>
  show(<DictionaryScreen />, {
    at: `/profiles/${PROFILE.id}/dictionary`,
    route: "/profiles/:profileId/dictionary",
    inProfile: { profile: { ...PROFILE, language, name: "Язык" }, materials: [] },
    seed: (put) => put(getProfilesGetDictionaryQueryKey(PROFILE.id), dictionary),
  });

const search = () => page.getByRole("combobox");
const options = () => [...document.querySelectorAll('[role="option"]')].map((o) => o.textContent);
const letters = () =>
  [...document.querySelectorAll('main[aria-label="Словарь"] h2')].map((h) => h.textContent);
/** The text of the word the page marks. */
const marked = () => document.querySelector("li[aria-current]")?.textContent;

it("shows «Словарь» with its Topics and the words under letter headings", async () => {
  open();
  await expect.element(page.getByRole("heading", { name: "Словарь" })).toBeVisible();
  await matchScreen("dictionary");
});

it("shows only the words of the chosen Topic, in alphabetical order", async () => {
  open();
  await page.getByRole("button", { name: "Еда · 3" }).click();
  await expect
    .element(page.getByRole("button", { name: "Еда · 3" }))
    .toHaveAttribute("aria-pressed", "true");
  expect(letters()).toEqual(["A", "M", "Ñ"]);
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
  await page.getByRole("button", { name: "Дом и быт · 4" }).click();
  await search().fill("m");
  await userEvent.keyboard("{ArrowDown}{Enter}");
  await expect.element(page.getByRole("listbox")).not.toBeInTheDocument();
  expect(marked()).toContain("la manzana");
  expect(scroll.mock.contexts).toContain(document.querySelector("li[aria-current]"));
  await expect.element(search()).toHaveValue("manzana");
  await expect
    .element(page.getByRole("button", { name: "Все темы · 8" }))
    .toHaveAttribute("aria-pressed", "true");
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
  await expect.element(page.getByRole("heading", { name: "Словарь" })).toBeVisible();
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(360);
  await matchScreen("dictionary-phone", undefined, 360);
});
