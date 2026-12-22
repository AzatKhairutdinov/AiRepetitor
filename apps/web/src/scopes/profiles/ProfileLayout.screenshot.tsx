import {
  getProfileMaterialsListMaterialsQueryKey,
  getProfilesGetProfileQueryKey,
} from "@airepetitor/contract/react-query";
import { Route } from "react-router";
import { expect, it } from "vitest";
import { page } from "vitest/browser";
import { Text } from "@/components/ui/text.tsx";
import { MATERIAL_LIST, PROFILE } from "../../screenshot/fixtures.ts";
import { matchScreen, show } from "../../screenshot/harness.tsx";
import { ProfileHome } from "./ProfileHome.tsx";
import { ProfileLayout } from "./ProfileLayout.tsx";

// The home page opens a lesson; a stand-in for its card says which.
const home = (at = `/profiles/${PROFILE.id}`) =>
  show(<ProfileLayout />, {
    inShell: true,
    at,
    route: "/profiles/:profileId",
    nested: (
      <>
        <Route index element={<ProfileHome />} />
        <Route path="materials/:materialId" element={<Text className="h-160">Урок открыт</Text>} />
      </>
    ),
    seed: (put) => {
      put(getProfilesGetProfileQueryKey(PROFILE.id), PROFILE);
      put(getProfileMaterialsListMaterialsQueryKey(PROFILE.id), MATERIAL_LIST);
    },
  });

it("opens the newest lesson under the top menu", async () => {
  home();
  await expect.element(page.getByText("Урок открыт")).toBeVisible();
  await matchScreen("profile-layout");
});

it("opens the lesson last opened on this device", async () => {
  localStorage.setItem(`airepetitor.lastLesson.${PROFILE.id}`, "m2");
  home();
  await page.getByRole("button", { name: "Конспекты" }).click();
  await expect
    .element(page.getByRole("link", { name: /обрабатывается/ }))
    .toHaveAttribute("aria-current", "page");
});

it("shows the lessons in the list of «Конспекты»", async () => {
  home();
  await page.getByRole("button", { name: "Конспекты" }).click();
  await expect.element(page.getByRole("button", { name: "Загрузить материал" })).toBeVisible();
  await matchScreen("menu-lessons");
});

it("shows the menu as a panel with rows on a phone 360 px wide, with no sideways scroll", async () => {
  await page.viewport(360, 800);
  home();
  await page.getByRole("button", { name: "Конспекты" }).click();
  await expect.element(page.getByRole("button", { name: "Загрузить материал" })).toBeVisible();
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(360);
  await matchScreen("menu-phone", undefined, 360);
});

it("keeps the menu at the top while the page scrolls", async () => {
  home();
  await expect.element(page.getByText("Урок открыт")).toBeVisible();
  const menu = page.getByRole("navigation", { name: "Меню" }).element();
  const before = menu.getBoundingClientRect().top;
  document.body.style.minHeight = "2000px";
  window.scrollTo(0, 500);
  expect(window.scrollY).toBe(500);
  expect(menu.getBoundingClientRect().top).toBeCloseTo(before, 0);
  window.scrollTo(0, 0);
  document.body.style.minHeight = "";
});
