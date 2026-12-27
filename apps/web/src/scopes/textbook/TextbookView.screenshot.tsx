import { it, vi } from "vitest";
import { PROFILE, TEXTBOOK } from "../../screenshot/fixtures.ts";
import { matchScreen, show } from "../../screenshot/harness.tsx";
import { TextbookView } from "./TextbookView.tsx";

it("shows the list of Topics and the sheets of a Textbook", async () => {
  // Nothing is pressed, so no check is asked for.
  const checks = { check: vi.fn(), takeBack: vi.fn() };
  show(
    <TextbookView textbook={TEXTBOOK} serbian={false} profileId={PROFILE.id} checks={checks} />,
    { seed: () => undefined },
  );
  await matchScreen("textbook-view");
});
