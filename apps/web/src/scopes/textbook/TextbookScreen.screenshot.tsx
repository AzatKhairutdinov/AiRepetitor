import { getProfilesGetTextbookQueryKey } from "@airepetitor/contract/react-query";
import { expect, it } from "vitest";
import { PROFILE, TEXTBOOK } from "../../screenshot/fixtures.ts";
import { matchScreen, show } from "../../screenshot/harness.tsx";
import { TextbookScreen } from "./TextbookScreen.tsx";

const whole = `/profiles/${PROFILE.id}/textbook`;

const open = (at: string, route: string) =>
  show(<TextbookScreen />, {
    at,
    route,
    inProfile: { profile: PROFILE, materials: [] },
    seed: (put) => put(getProfilesGetTextbookQueryKey(PROFILE.id), TEXTBOOK),
  });

it("shows the Textbook of the Profile with every Section", async () => {
  open(whole, "/profiles/:profileId/textbook");
  await matchScreen("textbook-screen");
});

it("shows one Topic with «← Весь учебник»", async () => {
  open(`${whole}/t1`, "/profiles/:profileId/textbook/:topicId");
  await matchScreen("textbook-topic");
});

it("shows the Textbook on a phone with no sideways scroll", async () => {
  open(whole, "/profiles/:profileId/textbook");
  await matchScreen("textbook-phone", undefined, 360);
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(360);
});
