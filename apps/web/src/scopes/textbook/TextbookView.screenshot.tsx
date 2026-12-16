import { it } from "vitest";
import { TEXTBOOK } from "../../screenshot/fixtures.ts";
import { matchScreen, show } from "../../screenshot/harness.tsx";
import { TextbookView } from "./TextbookView.tsx";

it("shows the contents and the Entries of a Textbook", async () => {
  show(<TextbookView textbook={TEXTBOOK} serbian={false} />, { seed: () => undefined });
  await matchScreen("textbook-view");
});
