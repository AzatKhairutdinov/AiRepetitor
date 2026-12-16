import {
  getListLanguagesQueryKey,
  getProfilesListProfilesQueryKey,
} from "@airepetitor/contract/react-query";
import { it } from "vitest";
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
  await matchScreen("choose-language");
});
