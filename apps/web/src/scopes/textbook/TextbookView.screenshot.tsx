import { it } from "vitest";
import { PROFILE, TEXTBOOK } from "../../screenshot/fixtures.ts";
import { matchScreen, show } from "../../screenshot/harness.tsx";
import { TextbookView } from "./TextbookView.tsx";

it("shows the list of Topics and the sheets of a Textbook", async () => {
  show(<TextbookView textbook={TEXTBOOK} serbian={false} profileId={PROFILE.id} />, {
    seed: () => undefined,
  });
  await matchScreen("textbook-view");
});
