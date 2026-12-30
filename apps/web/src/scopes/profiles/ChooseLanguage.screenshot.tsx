import {
  getGetOnboardingQueryKey,
  getListLanguagesQueryKey,
  getProfilesListProfilesQueryKey,
} from "@airepetitor/contract/react-query";
import { expect, it } from "vitest";
import { page } from "vitest/browser";
import { LANGUAGES, PROFILES } from "../../screenshot/fixtures.ts";
import { matchScreen, show } from "../../screenshot/harness.tsx";
import { ChooseLanguage } from "./ChooseLanguage.tsx";

const languagePage = (profiles: typeof PROFILES) =>
  show(<ChooseLanguage />, {
    inShell: true,
    at: "/languages",
    route: "/languages",
    seed: (put) => {
      put(getListLanguagesQueryKey(), LANGUAGES);
      put(getProfilesListProfilesQueryKey(), profiles);
      put(getGetOnboardingQueryKey(), { step: "finished" });
    },
  });

it("shows the languages the Learner does not study yet, under the menu", async () => {
  languagePage({ ...PROFILES, items: PROFILES.items.slice(0, 1) });
  await expect.element(page.getByRole("navigation", { name: "Меню" })).toBeVisible();
  await matchScreen("choose-language");
});

it("shows no menu at the first choice of a language", async () => {
  languagePage({ ...PROFILES, items: [] });
  await expect.element(page.getByRole("button", { name: "Выйти" })).toBeVisible();
  await expect.element(page.getByRole("navigation", { name: "Меню" })).not.toBeInTheDocument();
  await matchScreen("choose-language-first");
});
