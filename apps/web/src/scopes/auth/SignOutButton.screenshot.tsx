import { expect, it } from "vitest";
import { page } from "vitest/browser";
import { Text } from "@/components/ui/text.tsx";
import { matchScreen, show } from "../../screenshot/harness.tsx";
import { useSignOut } from "./SignOutButton.tsx";

function useAccount() {
  const { button, failure } = useSignOut("menu");
  return { email: "anna@example.com", signOut: button, failure };
}

// The widest window of «Мой профиль»: an account with the Team links, with «Выйти» at its end.
const accountWindow = async () => {
  show(<Text className="h-200">Экран профиля</Text>, {
    inShell: true,
    at: "/profiles/p1",
    route: "/profiles/:profileId",
    useAccount,
    seed: () => undefined,
  });
  await page.getByRole("button", { name: "Мой профиль" }).click();
  await expect.element(page.getByRole("button", { name: "Выйти" })).toBeVisible();
};

it("shows «Выйти» in the window of «Мой профиль» on a desktop", async () => {
  await accountWindow();
  await matchScreen("header-sign-out-desktop");
});

it("shows «Выйти» inside a phone screen 360 px wide, with no sideways scroll", async () => {
  await page.viewport(360, 800);
  await accountWindow();
  const { right } = page.getByRole("button", { name: "Выйти" }).element().getBoundingClientRect();
  expect(right).toBeLessThanOrEqual(360);
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(360);
  await matchScreen("header-sign-out-phone", undefined, 360);
});
