import { getTeamListCostsQueryKey } from "@airepetitor/contract/react-query";
import { it } from "vitest";
import { COSTS } from "../../screenshot/fixtures.ts";
import { matchScreen, show } from "../../screenshot/harness.tsx";
import { TeamCosts } from "./TeamCosts.tsx";

it("shows what the model calls of the latest Materials cost", async () => {
  show(<TeamCosts />, {
    inShell: true,
    seed: (put) => put(getTeamListCostsQueryKey(), COSTS),
  });
  await matchScreen("team-costs");
});
