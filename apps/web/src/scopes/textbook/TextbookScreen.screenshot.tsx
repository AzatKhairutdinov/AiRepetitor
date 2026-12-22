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
  await matchScreen("textbook-screen");
});

it("shows one Topic with «← Весь учебник»", async () => {
  open(`${whole}/t1`, "/profiles/:profileId/textbook/:topicId");
  await matchScreen("textbook-topic");
});

it("shows the Textbook on a phone 360 px wide, with no sideways scroll", async () => {
  await page.viewport(360, 800);
  open(whole, "/profiles/:profileId/textbook");
  await expect.element(page.getByRole("heading", { name: "Учебник" })).toBeVisible();
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(360);
  await matchScreen("textbook-phone", undefined, 360);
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
