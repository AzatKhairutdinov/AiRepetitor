import { expect, it } from "vitest";
import { page } from "vitest/browser";
import { Text } from "@/components/ui/text.tsx";
import { matchScreen, show } from "../../screenshot/harness.tsx";
import { useSignOut } from "./SignOutButton.tsx";

function useAccount() {
  const { button, failure } = useSignOut("menu");
  return { email: "anna@example.com", signOut: button, failure };
}

// The tallest window of the name: an account with the Team links, with «Выйти из аккаунта» at its end.
const signOut = () => page.getByRole("button", { name: "Выйти из аккаунта" });

const accountWindow = async () => {
  show(<Text className="h-200">Экран профиля</Text>, {
    inShell: true,
    at: "/profiles/p1",
    route: "/profiles/:profileId",
    useAccount,
    seed: () => undefined,
  });
  await page.getByRole("button", { name: "anna@example.com" }).click();
  await expect.element(signOut()).toBeInTheDocument();
};

it("shows «Выйти из аккаунта» in the window of the name on a desktop", async () => {
  await accountWindow();
  await matchScreen("header-sign-out-desktop");
});

it("shows «Выйти из аккаунта» inside a phone screen 360 px wide, with no sideways scroll", async () => {
  await page.viewport(360, 800);
  await accountWindow();
  const { right } = signOut().element().getBoundingClientRect();
  expect(right).toBeLessThanOrEqual(360);
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(360);
  await matchScreen("header-sign-out-phone", undefined, 360);
});
