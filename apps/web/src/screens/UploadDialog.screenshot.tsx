import { it } from "vitest";
import { PROFILE } from "../screenshot/fixtures.ts";
import { matchScreen, show } from "../screenshot/harness.tsx";
import { UploadDialog } from "./UploadDialog.tsx";

it("shows the empty upload window", async () => {
  // The window is not modal and sits out of the flow: give it a page of its own to sit on.
  show(
    <div style={{ position: "relative", height: "24rem" }}>
      <UploadDialog profileId={PROFILE.id} onClose={() => undefined} onUploaded={() => undefined} />
    </div>,
    { seed: () => undefined },
  );
  await matchScreen("upload-dialog");
});
