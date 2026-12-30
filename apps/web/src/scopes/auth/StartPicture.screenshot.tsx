import { expect, it } from "vitest";
import { page } from "vitest/browser";
import { matchScreen, show } from "../../screenshot/harness.tsx";
import { CARTOON_END } from "./startCartoonArt.ts";
import { StartPage } from "./StartPage.tsx";

// The pictures of the whole start page. `setup.ts` fixes the day, and so the patch of the day. The
// cartoon stands at its last moment.

it.each([360, 768, 1024, 1360])("shows the start page %i px wide", async (width) => {
  await page.viewport(width, 800);
  show(<StartPage moment={CARTOON_END} />, { seed: () => undefined });
  // The drawings come after the first paint: the frames once they have their size, then the patch,
  // and the cartoon once its code is there.
  await expect
    .poll(() => document.querySelectorAll('[data-slot="pen-frame"] svg'))
    .toHaveLength(10);
  await expect
    .poll(() => document.querySelector('[data-slot="start-cartoon"] svg')!.childElementCount)
    .toBeGreaterThan(0);
  if (width >= 1248)
    await expect.poll(() => document.querySelectorAll('[data-place="top"]')).toHaveLength(1);
  await matchScreen(`start-page-${width}`, page.getByTestId("screen"), width);
});
