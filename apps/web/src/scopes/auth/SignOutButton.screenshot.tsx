import { getTeamListFlowsQueryKey } from "@airepetitor/contract/react-query";
import { it } from "vitest";
import { Text } from "@/components/ui/text.tsx";
import { matchScreen, show } from "../../screenshot/harness.tsx";
import { SignOutButton } from "./SignOutButton.tsx";

// The widest header: a Profile in the address and the Team menu, with «Выйти» at its right end.
const header = () =>
  show(<Text>Экран профиля</Text>, {
    inShell: true,
    at: "/profiles/p1",
    route: "/profiles/:profileId",
    account: <SignOutButton />,
    seed: (put) => put(getTeamListFlowsQueryKey(), { items: [] }),
  });

it("shows «Выйти» at the right end of the header on a desktop", async () => {
  header();
  await matchScreen("header-sign-out-desktop");
});

it("shows «Выйти» in the header on a phone 360 px wide", async () => {
  header();
  await matchScreen("header-sign-out-phone", undefined, 360);
});
