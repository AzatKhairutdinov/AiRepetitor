import {
  getListLanguagesQueryKey,
  getTeamGetStandardsQueryKey,
} from "@airepetitor/contract/react-query";
import { it } from "vitest";
import { LANGUAGES } from "../../screenshot/fixtures.ts";
import { matchScreen, show } from "../../screenshot/harness.tsx";
import { STANDARDS } from "./testData.ts";
import { TeamStandards } from "./TeamStandards.tsx";

it("shows the blocks of each agent, the packs and the stop words with their token estimates", async () => {
  show(<TeamStandards />, {
    inShell: true,
    seed: (put) => {
      put(getTeamGetStandardsQueryKey(), STANDARDS);
      put(getListLanguagesQueryKey(), LANGUAGES);
    },
  });
  await matchScreen("team-standards");
});
