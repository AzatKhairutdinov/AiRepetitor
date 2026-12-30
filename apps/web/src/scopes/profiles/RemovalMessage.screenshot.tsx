import {
  getProfileMaterialsListMaterialsQueryKey,
  getProfilesGetDictionaryQueryKey,
  getProfilesGetTextbookQueryKey,
  getProfilesListProfilesQueryKey,
} from "@airepetitor/contract/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import type { Profile } from "../../../../../libs/contract/src/client/api.schemas.ts";
import { DICTIONARY, PROFILE } from "../../screenshot/fixtures.ts";
import { matchScreen, show } from "../../screenshot/harness.tsx";
import { RemovalMessage } from "./RemovalMessage.tsx";

// «Скачать всё» in the message after removal, in a browser: one picture, and tests that make
// real files.

const LEFT: Profile = {
  ...PROFILE,
  id: "p3",
  readOnly: true,
  formerClass: "A2",
  removalMessageDue: true,
};
const SECOND: Profile = { ...LEFT, id: "p4", formerClass: "B1" };

/** The fetch of the browser, taken before a test puts its own in its place: it reads the fonts. */
const browserFetch = window.fetch.bind(window);

/** A notebook with words only, so the other parts are empty. */
const READS: [end: string, answer: object][] = [
  ["/dictionary", DICTIONARY],
  ["/textbook", { sections: [] }],
  ["/materials", { items: [] }],
];

/**
 * Draws the message of a person with these notebooks and keeps the files that it saves. A read of
 * the file waits for `answer`, so the file stays in the making until then.
 */
function draw(notebooks: Profile[]) {
  let answer = () => {};
  const gate = new Promise<void>((resolve) => (answer = resolve));
  const saved: string[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    saved.push(this.download);
  });
  show(<RemovalMessage />, {
    seed: (put) => {
      put(getProfilesListProfilesQueryKey(), {
        items: [PROFILE, ...notebooks],
        classes: [],
        tutor: false,
        email: "anna@example.com",
        removalMessageDue: true,
      });
      for (const { id } of notebooks) {
        put(getProfilesGetDictionaryQueryKey(id), DICTIONARY);
        put(getProfilesGetTextbookQueryKey(id), { sections: [] });
        put(getProfileMaterialsListMaterialsQueryKey(id), { items: [] });
      }
    },
  });
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const read = READS.find(([end]) => String(input).endsWith(end));
    if (!read) return browserFetch(input, init);
    await gate;
    return Response.json(read[1]);
  });
  return { saved, answer };
}

const message = () => page.getByRole("dialog", { name: "Вы больше не в классе." });
const choice = () => page.getByRole("dialog", { name: "Какую тетрадь скачать?" });
const button = (name: string) => page.getByRole("button", { name });

afterEach(() => {
  vi.restoreAllMocks();
});

it("shows «Скачать всё» in the message, on a phone 360 px wide", async () => {
  await page.viewport(360, 800);
  draw([LEFT]);
  await expect.element(button("Скачать всё")).toBeVisible();
  expect(message().element().getBoundingClientRect().width).toBeLessThanOrEqual(360);
  await matchScreen("removal-message-phone", message(), 360);
});

it("gives the notebook of the left class with no list, and stays open", async () => {
  await page.viewport(360, 800);
  const { saved, answer } = draw([LEFT]);
  await button("Скачать всё").click();
  await expect.element(button("Готовим файл…")).toBeVisible();
  expect(choice().query()).toBeNull();
  await expect.element(message()).toBeVisible();
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(360);
  answer();
  await expect
    .poll(() => saved, { timeout: 20_000 })
    .toEqual(["Bluepen, Английский · из класса «A2».pdf"]);
  await expect.element(message()).toBeVisible();
}, 30_000);

it("asks which notebook after two classes, and stays open after the choice", async () => {
  const { saved, answer } = draw([LEFT, SECOND]);
  await button("Скачать всё").click();
  await choice().getByRole("button", { name: "Английский · из класса «B1»" }).click();
  await expect.element(button("Готовим файл…")).toBeVisible();
  expect(choice().query()).toBeNull();
  await expect.element(message()).toBeVisible();
  answer();
  await expect
    .poll(() => saved, { timeout: 20_000 })
    .toEqual(["Bluepen, Английский · из класса «B1».pdf"]);
  await expect.element(message()).toBeVisible();
}, 30_000);
