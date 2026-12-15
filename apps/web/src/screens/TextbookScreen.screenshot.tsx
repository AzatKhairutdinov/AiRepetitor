import { getProfilesGetTextbookQueryKey } from "@airepetitor/contract/react-query";
import { it } from "vitest";
import { PROFILE, TEXTBOOK } from "../screenshot/fixtures.ts";
import { matchScreen, show } from "../screenshot/harness.tsx";
import { TextbookScreen } from "./TextbookScreen.tsx";

it("shows the Textbook of the Profile with every Entry open", async () => {
  show(<TextbookScreen />, {
    inProfile: { profile: PROFILE, materials: [] },
    seed: (put) => put(getProfilesGetTextbookQueryKey(PROFILE.id), TEXTBOOK),
  });
  await matchScreen("textbook-screen");
});
