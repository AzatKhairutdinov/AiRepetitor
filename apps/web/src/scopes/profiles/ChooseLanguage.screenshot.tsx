import {
  getListLanguagesQueryKey,
  getProfilesListProfilesQueryKey,
} from "@airepetitor/contract/react-query";
import { expect, it } from "vitest";
import { page } from "vitest/browser";
import { LANGUAGES, PROFILES } from "../../screenshot/fixtures.ts";
import { matchScreen, show } from "../../screenshot/harness.tsx";
import { ChooseLanguage } from "./ChooseLanguage.tsx";

it("shows the languages the Learner does not study yet", async () => {
  show(<ChooseLanguage />, {
    seed: (put) => {
      put(getListLanguagesQueryKey(), LANGUAGES);
      put(getProfilesListProfilesQueryKey(), { items: PROFILES.items.slice(0, 1) });
    },
  });
  await expect.element(page.getByRole("button", { name: "Выйти" })).toBeVisible();
  await matchScreen("choose-language");
});
