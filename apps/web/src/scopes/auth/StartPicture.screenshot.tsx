import { expect, it } from "vitest";
import { page } from "vitest/browser";
import { matchScreen, show } from "../../screenshot/harness.tsx";
import { StartPage } from "./StartPage.tsx";

// The pictures of the whole start page. `setup.ts` fixes the day, and so the patch of the day.

it.each([360, 768, 1024, 1360])("shows the start page %i px wide", async (width) => {
  await page.viewport(width, 800);
  show(<StartPage />, { seed: () => undefined });
  // The drawings come after the first paint: the frames once they have their size, then the patch.
  await expect.poll(() => document.querySelectorAll('[data-slot="pen-frame"] svg')).toHaveLength(9);
  if (width >= 1248)
    await expect.poll(() => document.querySelectorAll('[data-place="top"]')).toHaveLength(1);
  await matchScreen(`start-page-${width}`, page.getByTestId("screen"), width);
});
