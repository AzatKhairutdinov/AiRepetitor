import { it } from "vitest";
import { DIGEST } from "../../screenshot/fixtures.ts";
import { matchScreen, show } from "../../screenshot/harness.tsx";
import { DigestView } from "./DigestView.tsx";

it("shows the Digest: the map, the blocks, the mistakes and the words", async () => {
  show(<DigestView digest={DIGEST} title="Past Simple" serbian={false} />, {
    seed: () => undefined,
  });
  await matchScreen("digest-view");
});
