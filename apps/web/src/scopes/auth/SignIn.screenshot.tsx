import { it } from "vitest";
import { matchScreen, show } from "../../screenshot/harness.tsx";
import { SignIn } from "./SignIn.tsx";

it("shows the sign-in form", async () => {
  show(<SignIn />, { seed: () => undefined });
  await matchScreen("sign-in");
});
