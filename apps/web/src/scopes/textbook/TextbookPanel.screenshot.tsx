import {
  getMaterialsGetTextbookEntriesQueryKey,
  getProfilesGetTextbookQueryKey,
} from "@airepetitor/contract/react-query";
import { it } from "vitest";
import { MATERIAL_ID, PROFILE, TEXTBOOK, TOUCHED } from "../../screenshot/fixtures.ts";
import { matchScreen, show } from "../../screenshot/harness.tsx";
import { TextbookPanel } from "./TextbookPanel.tsx";

const VERSION = "done";

it("shows the Textbook beside the card with the touched Entries open", async () => {
  show(
    <TextbookPanel
      profileId={PROFILE.id}
      materialId={MATERIAL_ID}
      serbian={false}
      version={VERSION}
    />,
    {
      // The version is the last part of both keys.
      seed: (put) => {
        put([...getProfilesGetTextbookQueryKey(PROFILE.id), VERSION], TEXTBOOK);
        put([...getMaterialsGetTextbookEntriesQueryKey(MATERIAL_ID), VERSION], TOUCHED);
      },
    },
  );
  await matchScreen("textbook-panel");
});
