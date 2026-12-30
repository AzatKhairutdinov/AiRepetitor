import {
  getProfileMaterialsListMaterialsQueryKey,
  getProfilesGetProfileQueryKey,
} from "@airepetitor/contract/react-query";
import { Route, useParams } from "react-router";
import { expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { Text } from "@/components/ui/text.tsx";
import { POLL_MS } from "@/shared/processing.ts";
import { useProfile } from "@/shared/profile.ts";
import { MATERIAL_LIST, PROFILE } from "../../screenshot/fixtures.ts";
import { matchScreen, show } from "../../screenshot/harness.tsx";
import { ProfileHome } from "./ProfileHome.tsx";
import { ProfileLayout } from "./ProfileLayout.tsx";

/** Stands in for the card of a lesson: it names the lesson and the topic counts of the list. */
function OpenLesson() {
  const { materialId } = useParams();
  const { materials } = useProfile();
  return (
    <>
      <Text className="h-160">Урок открыт</Text>
      <Text>Открыт материал {materialId}</Text>
      <Text>Тем: {materials.map((m) => m.blockCount ?? "–").join(", ")}</Text>
    </>
  );
}

// The home page opens a lesson; stand-ins for its card and for the textbook say what opened.
const home = (at = `/profiles/${PROFILE.id}`) =>
  show(<ProfileLayout />, {
    inShell: true,
    at,
    route: "/profiles/:profileId",
    nested: (
      <>
        <Route index element={<ProfileHome />} />
        <Route path="materials/:materialId" element={<OpenLesson />} />
        <Route path="textbook" element={<Text>Открыт весь раздел</Text>} />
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

const tab = (name: string) => page.getByRole("link", { name, exact: true });

it("opens the lesson last opened on this device, also by the tab «Конспекты»", async () => {
  localStorage.setItem(`airepetitor.lastLesson.${PROFILE.id}`, "m2");
  home(`/profiles/${PROFILE.id}/textbook`);
  await expect.element(page.getByText("Открыт весь раздел")).toBeVisible();
  await tab("Конспекты").click();
  await expect.element(page.getByText("Открыт материал m2")).toBeVisible();
  await expect.element(tab("Конспекты")).toHaveAttribute("aria-current", "page");
});

it("opens each tab at once, with the keyboard only", async () => {
  home();
  await expect.element(page.getByText("Урок открыт")).toBeVisible();
  (tab("Учебник").element() as HTMLElement).focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByText("Открыт весь раздел")).toBeVisible();
  (tab("Конспекты").element() as HTMLElement).focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByText("Урок открыт")).toBeVisible();
});

it("shows the menu with its tabs and the window of the name on a phone 360 px wide, with no sideways scroll", async () => {
  await page.viewport(360, 800);
  home();
  await page.getByRole("button", { name: "anna@example.com" }).click();
  await expect.element(page.getByRole("link", { name: "Мои данные и пароль" })).toBeVisible();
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
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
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
  await expect.element(page.getByText("Тем: 3, 3")).toBeVisible();
  // Every lesson is ready now: no more readings.
  await vi.advanceTimersByTimeAsync(3 * POLL_MS);
  expect(read).toHaveBeenCalledTimes(2);
});
