import {
  getListLanguagesQueryKey,
  getTeamListVerbsQueryKey,
} from "@airepetitor/contract/react-query";
import { it } from "vitest";
import { LANGUAGES } from "../../screenshot/fixtures.ts";
import { matchScreen, show } from "../../screenshot/harness.tsx";
import { TeamVerbs } from "./TeamVerbs.tsx";

const triedAt = "2026-03-14T09:36:10Z";

it("shows the verbs that have no full table", async () => {
  show(<TeamVerbs />, {
    inShell: true,
    seed: (put) => {
      put(getTeamListVerbsQueryKey(), {
        items: [
          { language: "es", verb: "abolir", missing: "нет форм: Presente (yo, tú)", triedAt },
          { language: "es", verb: "tener que", missing: "глагола нет в источниках", triedAt },
        ],
      });
      put(getListLanguagesQueryKey(), LANGUAGES);
    },
  });
  await matchScreen("team-verbs");
});
