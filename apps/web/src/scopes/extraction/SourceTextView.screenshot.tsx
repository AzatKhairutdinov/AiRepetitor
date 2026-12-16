import { getGetSourceTextQueryKey } from "@airepetitor/contract/react-query";
import { it } from "vitest";
import { PROFILE, SOURCE_TEXT } from "../../screenshot/fixtures.ts";
import { matchScreen, show } from "../../screenshot/harness.tsx";
import { SourceTextView } from "./SourceTextView.tsx";

it("shows the text of a recording with the line at the linked moment marked", async () => {
  show(<SourceTextView />, {
    at: `/profiles/${PROFILE.id}/sources/${SOURCE_TEXT.sourceId}#t=00:00:21`,
    route: "/profiles/:profileId/sources/:sourceId",
    inProfile: { profile: PROFILE, materials: [] },
    seed: (put) => put(getGetSourceTextQueryKey(SOURCE_TEXT.sourceId), SOURCE_TEXT),
  });
  await matchScreen("source-text-view");
});
