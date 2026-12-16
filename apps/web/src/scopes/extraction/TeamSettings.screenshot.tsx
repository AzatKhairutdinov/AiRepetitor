import { getTeamSettingsGetAsrProviderQueryKey } from "@airepetitor/contract/react-query";
import { it } from "vitest";
import { matchScreen, show } from "../../screenshot/harness.tsx";
import { TeamSettings } from "./TeamSettings.tsx";

it("shows the speech provider the Team has chosen", async () => {
  show(<TeamSettings />, {
    inShell: true,
    seed: (put) => put(getTeamSettingsGetAsrProviderQueryKey(), { provider: "whisper" }),
  });
  await matchScreen("team-settings");
});
