import { getProfilesListProfilesQueryKey } from "@airepetitor/contract/react-query";
import { it } from "vitest";
import { PROFILES } from "../../screenshot/fixtures.ts";
import { matchScreen, show } from "../../screenshot/harness.tsx";
import { ChooseProfile } from "./ChooseProfile.tsx";

it("lists the Profiles when the Learner has several", async () => {
  show(<ChooseProfile />, {
    seed: (put) => put(getProfilesListProfilesQueryKey(), PROFILES),
  });
  await matchScreen("choose-profile");
});
