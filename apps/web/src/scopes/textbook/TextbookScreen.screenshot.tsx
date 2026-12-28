import {
  getProfilesGetDictionaryQueryKey,
  getProfilesGetTextbookQueryKey,
} from "@airepetitor/contract/react-query";
import { expect, it, onTestFinished, vi } from "vitest";
import { cdp, page } from "vitest/browser";
import type {
  Textbook,
  TextbookEntry,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import { blockDomId } from "@/shared/study/parts.tsx";
import { DICTIONARY, PROFILE, TEXTBOOK } from "../../screenshot/fixtures.ts";
import { expectFullSheets, matchScreen, show } from "../../screenshot/harness.tsx";
import { TextbookScreen } from "./TextbookScreen.tsx";

const whole = `/profiles/${PROFILE.id}/textbook`;
const WHOLE_ROUTE = "/profiles/:profileId/textbook";
const TOPIC_ROUTE = "/profiles/:profileId/textbook/:topicId";

const BAR = '[data-slot="spread-bar"]';

const rule = (id: string, title: string): TextbookEntry => ({
  id,
  title,
  rule: Array.from({ length: 4 }, () => "Правильные глаголы получают окончание -ed."),
  examples: [{ target: "We walked to school.", translation: "Мы шли в школу пешком." }],
  seeAlso: [],
  angles: [],
});

const textbookOf = (topics: [string, TextbookEntry[]][]): Textbook => ({
  sections: [
    {
      key: "grammar",
      title: "Грамматика",
      topics: topics.map(([title, entries], i) => ({ id: `t${i + 1}`, title, entries })),
    },
  ],
});

/** A textbook taller than the window: its last Topic can reach the top of the page. */
const LONG = textbookOf(
  ["Прошедшее время", "Артикли", "Путешествия"].map((title, i) => [
    title,
    [1, 2, 3, 4].map((n) => rule(`e${i + 1}-${n}`, `Правило ${n}`)),
  ]),
);

/** A rule that compares two forms, under long German and Serbian Cyrillic words. */
const COMPARED = textbookOf([
  [
    "Donaudampfschifffahrtsgesellschaftskapitän и предшколско васпитање",
    [
      {
        ...rule("e1", "Hay или está"),
        view: {
          kind: "fork",
          fork: {
            question: "Предмет уже известен?",
            branches: [
              { form: "hay", label: "Предмет новый.", example: "Hay un árbol." },
              {
                form: "está",
                label: "Предмет уже известен, и вы говорите, где он сейчас стоит или лежит.",
                example: "El árbol está aquí.",
              },
            ],
          },
        },
        examples: [
          { target: "Hay un árbol.", translation: "Там есть дерево." },
          { target: "El árbol está aquí.", translation: "Дерево здесь." },
        ],
      },
    ],
  ],
]);

/** Where a part of the page is. */
const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();

/** The rows of each of the two compared forms: the form, when to take it and its example. */
const forms = () =>
  [...document.querySelectorAll('[data-slot="contrast-form"]')].map((form) =>
    [...form.children].map((row) => row.getBoundingClientRect()),
  );

/** The button of the topic list, by the Topic that it names. */
const topicList = (topic: string) => page.getByRole("button", { name: `Тема: ${topic}` });

const open = (at: string, route: string, textbook = TEXTBOOK) =>
  show(<TextbookScreen />, {
    at,
    route,
    inProfile: { profile: PROFILE, materials: [] },
    seed: (put) => {
      put(getProfilesGetTextbookQueryKey(PROFILE.id), textbook);
      put(getProfilesGetDictionaryQueryKey(PROFILE.id), DICTIONARY);
    },
  });

it("shows the Textbook of the Profile with every Section in one notebook", async () => {
  open(whole, WHOLE_ROUTE);
  await expect.element(page.getByRole("heading", { name: "Прошедшее время" })).toBeVisible();
  await expect.element(page.getByRole("heading", { name: "Путешествия" })).toBeVisible();
  expectFullSheets();
  await matchScreen("textbook-screen");
});

it("shows the whole notebook at the link of a Topic", async () => {
  open(`${whole}/t2`, TOPIC_ROUTE);
  await expect.element(topicList("Путешествия")).toBeVisible();
  await expect.element(page.getByRole("heading", { name: "Прошедшее время" })).toBeVisible();
  await matchScreen("textbook-topic");
});

it("shows the Textbook on a phone 360 px wide, with no sideways scroll", async () => {
  await page.viewport(360, 800);
  open(whole, WHOLE_ROUTE);
  await expect.element(page.getByRole("heading", { name: "Прошедшее время" })).toBeVisible();
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(360);
  await matchScreen("textbook-phone", undefined, 360);
});

it("shows the link of a Topic on a phone, with no sideways scroll", async () => {
  await page.viewport(360, 800);
  open(`${whole}/t2`, TOPIC_ROUTE);
  await expect.element(topicList("Путешествия")).toBeVisible();
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(360);
  await matchScreen("textbook-topic-phone", undefined, 360);
});

it("goes to the chosen Topic, keeps the topic list on top and names the Topic on screen", async () => {
  open(whole, WHOLE_ROUTE, LONG);
  await topicList("Прошедшее время").click();
  await page.getByRole("button", { name: "Путешествия" }).click();
  await expect.poll(() => box("#topic-t3").top).toBeLessThan(200);
  // The list stands where it sticks, over the start of the Topic and not on its heading.
  expect(box(BAR).top).toBeCloseTo(
    parseFloat(getComputedStyle(document.querySelector(BAR)!).top),
    0,
  );
  expect(box(BAR).bottom).toBeLessThanOrEqual(box("#topic-t3").top);
  await expect.element(topicList("Путешествия")).toBeVisible();

  // A move of the person: the list names the Topic on screen again.
  window.dispatchEvent(new WheelEvent("wheel"));
  window.scrollTo(0, 0);
  await expect.element(topicList("Прошедшее время")).toBeVisible();
});

it("opens the notebook at the Topic of its link", async () => {
  open(`${whole}/t2`, TOPIC_ROUTE, LONG);
  await expect.poll(() => box("#topic-t2").top).toBeLessThan(200);
  expect(box("#topic-t2").top).toBeGreaterThan(0);
  await expect.element(topicList("Артикли")).toBeVisible();
});

it("shows the rule of a link from «Тренажёр»", async () => {
  const id = blockDomId("e2-3");
  open(`${whole}/t2#${id}`, TOPIC_ROUTE, LONG);
  await expect.poll(() => box(`#${id}`).top).toBeLessThan(200);
  expect(box(`#${id}`).top).toBeGreaterThan(0);
});

it("puts two compared forms on the two sheets, with their lines level", async () => {
  open(whole, WHOLE_ROUTE, COMPARED);
  await expect.element(page.getByRole("heading", { name: "Hay или está" })).toBeVisible();
  const [left, right] = forms();
  expect(left).toHaveLength(3);
  for (const [i, row] of left!.entries()) {
    expect(right![i]!.top).toBeCloseTo(row.top, 0);
    expect(right![i]!.left).toBeGreaterThanOrEqual(row.right);
  }
});

it("puts two compared forms one under the other on a phone", async () => {
  await page.viewport(360, 800);
  open(whole, WHOLE_ROUTE, COMPARED);
  await expect.element(page.getByRole("heading", { name: "Hay или está" })).toBeVisible();
  const [first, second] = forms();
  expect(second![0]!.top).toBeGreaterThanOrEqual(first![2]!.bottom);
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(360);
});

it("leads a «см. также» link to its rule, not to the start of the page", async () => {
  const toRule = vi.spyOn(Element.prototype, "scrollIntoView");
  const toStart = vi.spyOn(window, "scrollTo");
  onTestFinished(() => {
    toRule.mockRestore();
    toStart.mockRestore();
  });
  open(whole, WHOLE_ROUTE);
  await page.getByRole("link", { name: "Неправильные глаголы" }).click();
  await expect
    .poll(() => toRule.mock.contexts)
    .toContain(document.getElementById(blockDomId("e2")));
  expect(toStart).not.toHaveBeenCalled();
});

it("marks the page as jumping while a «см. также» link moves it", async () => {
  const motion = (value: "reduce" | "no-preference") =>
    cdp().send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-motion", value }],
    });
  await motion("no-preference");
  onTestFinished(async () => {
    await motion("reduce");
  });
  // The end of the jump, so the names of topics that it passes waited for it (`jumpTo`).
  const arrived = vi.fn();
  window.addEventListener("jumpend", arrived, { once: true });
  open(whole, WHOLE_ROUTE);
  await page.getByRole("link", { name: "Неправильные глаголы" }).click();
  await expect.poll(() => arrived).toHaveBeenCalled();
});
