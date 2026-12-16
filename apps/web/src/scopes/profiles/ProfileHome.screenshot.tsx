import { it } from "vitest";
import { PROFILE } from "../../screenshot/fixtures.ts";
import { matchScreen, show } from "../../screenshot/harness.tsx";
import { ProfileHome } from "./ProfileHome.tsx";

it("shows the upload button in an empty Profile", async () => {
  show(<ProfileHome />, {
    at: `/profiles/${PROFILE.id}`,
    route: "/profiles/:profileId",
    inProfile: { profile: PROFILE, materials: [] },
    seed: () => undefined,
  });
  await matchScreen("profile-home");
});
