import {
  getProfileMaterialsListMaterialsQueryKey,
  getProfilesGetProfileQueryKey,
  getTeamListFlowsQueryKey,
} from "@airepetitor/contract/react-query";
import { Route } from "react-router";
import { it } from "vitest";
import { MATERIAL_LIST, PROFILE } from "../../screenshot/fixtures.ts";
import { matchScreen, show } from "../../screenshot/harness.tsx";
import { ProfileHome } from "./ProfileHome.tsx";
import { ProfileLayout } from "./ProfileLayout.tsx";

it("shows the Profile menu with the Materials and the Team link", async () => {
  show(<ProfileLayout />, {
    inShell: true,
    at: `/profiles/${PROFILE.id}`,
    route: "/profiles/:profileId",
    nested: <Route index element={<ProfileHome />} />,
    seed: (put) => {
      put(getTeamListFlowsQueryKey(), { items: [] });
      put(getProfilesGetProfileQueryKey(PROFILE.id), PROFILE);
      put(getProfileMaterialsListMaterialsQueryKey(PROFILE.id), MATERIAL_LIST);
    },
  });
  await matchScreen("profile-layout");
});
