import {
  getProfileMaterialsListMaterialsQueryKey,
  getProfilesGetProfileQueryKey,
  getProfilesGetTextbookQueryKey,
} from "@airepetitor/contract/react-query";
import { Route } from "react-router";
import { expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { Text } from "@/components/ui/text.tsx";
import { POLL_MS } from "@/shared/processing.ts";
import { MATERIAL_LIST, PROFILE, TEXTBOOK } from "../../screenshot/fixtures.ts";
import { matchScreen, show } from "../../screenshot/harness.tsx";
import { ProfileHome } from "./ProfileHome.tsx";
import { ProfileLayout } from "./ProfileLayout.tsx";

// The home page opens a lesson; stand-ins for its card and for the textbook say what opened.
const home = (at = `/profiles/${PROFILE.id}`) =>
  show(<ProfileLayout />, {
    inShell: true,
    at,
    route: "/profiles/:profileId",
    nested: (
      <>
        <Route index element={<ProfileHome />} />
        <Route path="materials/:materialId" element={<Text className="h-160">Урок открыт</Text>} />
        <Route path="textbook" element={<Text>Открыт весь раздел</Text>} />
        <Route path="textbook/:topicId" element={<Text>Открыта одна тема</Text>} />
      </>
    ),
    seed: (put) => {
      put(getProfilesGetProfileQueryKey(PROFILE.id), PROFILE);
      put(getProfileMaterialsListMaterialsQueryKey(PROFILE.id), MATERIAL_LIST);
      put(getProfilesGetTextbookQueryKey(PROFILE.id), TEXTBOOK);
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

/** Opens the list of «Учебник» from the keyboard, as a tap does. */
const openTextbookList = async () => {
  await expect.element(page.getByText("Урок открыт")).toBeVisible();
  (page.getByRole("button", { name: "Учебник" }).element() as HTMLElement).focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByRole("link", { name: "Весь учебник" })).toBeVisible();
};

it("shows the topics by section when the mouse points at «Учебник»", async () => {
  home();
  await page.getByRole("button", { name: "Учебник" }).hover();
  await expect.element(page.getByRole("link", { name: /Прошедшее время/ })).toBeVisible();
  await matchScreen("menu-textbook");
});

it("opens the whole textbook by a mouse click on «Учебник»", async () => {
  home();
  await page.getByRole("button", { name: "Учебник" }).click();
  await expect.element(page.getByText("Открыт весь раздел")).toBeVisible();
});

it("opens a topic from the list of «Учебник» with the keyboard only", async () => {
  home();
  await openTextbookList();
  await userEvent.tab();
  await expect.element(page.getByRole("link", { name: "Весь учебник" })).toHaveFocus();
  await userEvent.tab();
  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByText("Открыта одна тема")).toBeVisible();
});

it("shows the list of «Учебник» on a phone 360 px wide, with no sideways scroll", async () => {
  await page.viewport(360, 800);
  home();
  await openTextbookList();
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(360);
  await matchScreen("menu-textbook-phone", undefined, 360);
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

it.each([1280, 360])("stops a jump below the menu, not under it, %i px wide", async (width) => {
  await page.viewport(width, 800);
  home();
  await expect.element(page.getByText("Урок открыт")).toBeVisible();
  const menu = page.getByRole("navigation", { name: "Меню" }).element().closest("header")!;
  const block = page.getByText("Урок открыт").element();
  document.body.style.minHeight = "2000px";
  block.scrollIntoView();
  expect(window.scrollY).toBeGreaterThan(0);
  expect(block.getBoundingClientRect().top).toBeGreaterThanOrEqual(
    menu.getBoundingClientRect().bottom,
  );
  window.scrollTo(0, 0);
  document.body.style.minHeight = "";
});

it("reads the list again while a lesson is in processing, after the Learner left its card", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  onTestFinished(() => void vi.useRealTimers());
  // The newest lesson opens; the other one is still in processing.
  home();
  await expect.element(page.getByText("Урок открыт")).toBeVisible();
  const ready = MATERIAL_LIST.items.map((m) => ({ ...m, status: "digestReady", blockCount: 3 }));
  const read = vi
    .fn()
    .mockRejectedValueOnce(new Error("offline"))
    .mockImplementation(async () => Response.json({ items: ready }));
  vi.stubGlobal("fetch", read);

  // A reading that fails leaves the screen as it was.
  await vi.advanceTimersByTimeAsync(POLL_MS);
  await expect.poll(() => read.mock.calls.length).toBe(1);
  await new Promise((resolve) => setTimeout(resolve, 100));
  await expect.element(page.getByText("Урок открыт")).toBeVisible();

  await vi.advanceTimersByTimeAsync(POLL_MS);
  await page.getByRole("button", { name: "Конспекты" }).click();
  await expect.element(page.getByRole("link", { name: /Материал от.*3 темы/ })).toBeVisible();
  // Every lesson is ready now: no more readings.
  await vi.advanceTimersByTimeAsync(3 * POLL_MS);
  expect(read).toHaveBeenCalledTimes(2);
});
