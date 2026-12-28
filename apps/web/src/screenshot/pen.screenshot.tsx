// Where the pen stands needs a real browser, so this test runs with the screenshot tests. It
// compares no picture.
import { expect, it } from "vitest";
import { page } from "vitest/browser";
import { show } from "./harness.tsx";
import { Pen } from "@/components/kit/pen.tsx";

it("shows the whole pen on a phone, with its tip just above the bottom edge", async () => {
  await page.viewport(360, 800);
  show(<Pen>урок</Pen>, { seed: () => undefined });
  const ends = [...document.querySelectorAll('[aria-label="Взять ручку"] path')].map(
    (path) => path.getBoundingClientRect().bottom,
  );
  expect(ends.length, "the pen is not drawn").toBeGreaterThan(0);
  // The lowest path is the tip, so every other one ends inside the window too.
  const under = window.innerHeight - Math.max(...ends);
  expect(under).toBeGreaterThanOrEqual(4);
  expect(under).toBeLessThanOrEqual(12);
});
