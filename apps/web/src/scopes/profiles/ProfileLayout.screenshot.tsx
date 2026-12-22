import {
  getProfileMaterialsListMaterialsQueryKey,
  getProfilesGetProfileQueryKey,
  getTeamListFlowsQueryKey,
} from "@airepetitor/contract/react-query";
import { Route } from "react-router";
import { it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { MATERIAL_LIST, PROFILE } from "../../screenshot/fixtures.ts";
import { matchScreen, show } from "../../screenshot/harness.tsx";
import { ProfileHome } from "./ProfileHome.tsx";
import { ProfileLayout } from "./ProfileLayout.tsx";

const layout = () =>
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

it("shows the top row with the language name and «Меню»", async () => {
  layout();
  // The pointer stays where an earlier test left it; keep it off «Меню», or the button draws as hovered.
  await userEvent.hover(page.getByRole("heading", { name: PROFILE.name }));
  await matchScreen("profile-layout");
});

it("shows the menu panel with the Materials after a click on «Меню»", async () => {
  layout();
  await page.getByRole("button", { name: "Меню" }).click();
  await matchScreen("profile-layout-menu", page.getByRole("dialog"));
});
