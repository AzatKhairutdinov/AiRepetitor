import { it } from "vitest";
import { page } from "vitest/browser";
import { PROFILE } from "../../screenshot/fixtures.ts";
import { matchScreen, show } from "../../screenshot/harness.tsx";
import { UploadDialog } from "./UploadDialog.tsx";

it("shows the empty upload window", async () => {
  show(
    <UploadDialog profileId={PROFILE.id} onClose={() => undefined} onUploaded={() => undefined} />,
    { seed: () => undefined },
  );
  // The window opens over the page, outside the screen: it is the picture.
  await matchScreen("upload-dialog", page.getByRole("dialog"));
});
