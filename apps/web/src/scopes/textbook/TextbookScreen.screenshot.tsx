import {
  getProfilesGetDictionaryQueryKey,
  getProfilesGetTextbookQueryKey,
} from "@airepetitor/contract/react-query";
import { expect, it, onTestFinished, vi } from "vitest";
import { page } from "vitest/browser";
import { blockDomId } from "@/shared/study/parts.tsx";
import { DICTIONARY, PROFILE, TEXTBOOK } from "../../screenshot/fixtures.ts";
import { matchScreen, show } from "../../screenshot/harness.tsx";
import { TextbookScreen } from "./TextbookScreen.tsx";

const whole = `/profiles/${PROFILE.id}/textbook`;

const LIST = 'nav[aria-label="Темы учебника"]';
const SHEET = "article section.bg-ivory";

/** Where a part of the page is. */
const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();

/** The room for the screen on the paper of the page, between its margins. */
const paper = () => {
  const sheet = document.querySelector('[data-slot="page"]')!;
  const { paddingLeft, paddingRight } = getComputedStyle(sheet);
  const { left, right } = sheet.getBoundingClientRect();
  return { left: left + parseFloat(paddingLeft), right: right - parseFloat(paddingRight) };
};

const wayBack = () => page.getByRole("link", { name: "← Весь учебник" });

const open = (at: string, route: string) =>
  show(<TextbookScreen />, {
    at,
    route,
    inProfile: { profile: PROFILE, materials: [] },
    seed: (put) => {
      put(getProfilesGetTextbookQueryKey(PROFILE.id), TEXTBOOK);
      put(getProfilesGetDictionaryQueryKey(PROFILE.id), DICTIONARY);
    },
  });

it("shows the Textbook of the Profile with every Section", async () => {
  open(whole, "/profiles/:profileId/textbook");
  await expect.element(page.getByRole("heading", { name: "Прошедшее время" })).toBeVisible();
  // The first sheet is level with the list and reaches the right margin of the page.
  expect(box(SHEET).top).toBeCloseTo(box(LIST).top, 0);
  expect(box(SHEET).right).toBeCloseTo(paper().right, 0);
  await matchScreen("textbook-screen");
});

it("shows one Topic with no «← Весь учебник» beside the list", async () => {
  open(`${whole}/t1`, "/profiles/:profileId/textbook/:topicId");
  await expect.element(page.getByRole("heading", { name: "Прошедшее время" })).toBeVisible();
  expect(wayBack().query()).toBeNull();
  await matchScreen("textbook-topic");
});

it("shows the Textbook on a phone 360 px wide, with no sideways scroll", async () => {
  await page.viewport(360, 800);
  open(whole, "/profiles/:profileId/textbook");
  await expect.element(page.getByRole("heading", { name: "Прошедшее время" })).toBeVisible();
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(360);
  for (const part of [LIST, SHEET]) {
    expect(box(part).left).toBeCloseTo(paper().left, 0);
    expect(box(part).right).toBeCloseTo(paper().right, 0);
  }
  await matchScreen("textbook-phone", undefined, 360);
});

it("shows one Topic on a phone with «← Весь учебник» on its sheet", async () => {
  await page.viewport(360, 800);
  open(`${whole}/t1`, "/profiles/:profileId/textbook/:topicId");
  await expect.element(wayBack()).toBeVisible();
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(360);
  await matchScreen("textbook-topic-phone", undefined, 360);
});

it("leads a «см. также» link to its rule, not to the start of the page", async () => {
  const toRule = vi.spyOn(Element.prototype, "scrollIntoView");
  const toStart = vi.spyOn(window, "scrollTo");
  onTestFinished(() => {
    toRule.mockRestore();
    toStart.mockRestore();
  });
  open(whole, "/profiles/:profileId/textbook");
  await page.getByRole("link", { name: "Неправильные глаголы" }).click();
  await expect
    .poll(() => toRule.mock.contexts)
    .toContain(document.getElementById(blockDomId("e2")));
  expect(toStart).not.toHaveBeenCalled();
});
