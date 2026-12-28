// The layout of a ruled row needs a real browser, so this test runs with the screenshot tests.
import { expect, it } from "vitest";
import { page } from "vitest/browser";
import { show } from "./harness.tsx";
import { SpreadRow } from "@/components/kit/spread.tsx";

/** An empty box at the end of a first line: its bottom is the baseline of that line. */
const baseline = <span data-baseline="" className="inline-block size-0" />;

/** A row whose right half starts with a smaller text than the left one. */
const row = (
  <SpreadRow
    ruled
    left={<p className="m-0 text-2xl leading-12">Заголовок{baseline}</p>}
    right={<p className="m-0 text-base">Пример{baseline}</p>}
  />
);

const boxes = (selector: string) =>
  [...document.querySelectorAll(selector)].map((part) => part.getBoundingClientRect());

it("draws the lines of the two halves at one height, with the first lines of text level", () => {
  show(row, { seed: () => undefined });
  const [left, right] = boxes('[data-slot="spread-lines"] > div > div');
  expect(right!.top).toBe(left!.top);
  expect(right!.left).toBeGreaterThan(left!.right);
  const [leftLine, rightLine] = boxes("[data-baseline]");
  expect(rightLine!.bottom).toBeCloseTo(leftLine!.bottom, 0);
  expect(leftLine!.bottom).toBeGreaterThan(left!.bottom);
});

it("draws the line over the left half only in a narrow window", async () => {
  await page.viewport(360, 800);
  show(row, { seed: () => undefined });
  const [left, right] = boxes('[data-slot="spread-lines"] > div > div');
  expect(left!.width).toBeGreaterThan(0);
  expect(right!.width).toBe(0);
});
