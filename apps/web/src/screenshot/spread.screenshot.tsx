// The layout of the notebook needs a real browser, so this test runs with the screenshot tests.
import { expect, it } from "vitest";
import { page } from "vitest/browser";
import { show } from "./harness.tsx";
import { Spread, SpreadRow, SpreadTitle } from "@/components/kit/spread.tsx";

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

/** A name of a topic longer than one sheet takes in one line. */
const LONG_NAME = "Настоящее, прошедшее и будущее время глагола в повседневной речи";

const titled = (fold: boolean) => (
  <Spread fold={fold}>
    <SpreadTitle fold={fold}>
      <h2 className="m-0">{LONG_NAME}</h2>
    </SpreadTitle>
  </Spread>
);

/** The sheets, the part of the name, the name itself, and where its marker band starts and ends. */
function measure() {
  const [spread] = boxes('[data-slot="spread"]');
  const [part] = boxes('[data-slot="spread-title"]');
  const [name] = boxes("h2");
  const marker = getComputedStyle(
    document.querySelector('[data-slot="spread-title"]')!,
    "::before",
  );
  return { spread: spread!, part: part!, name: name!, band: [marker.left, marker.right] };
}

it("lays the band of a topic name across both sheets, a long name wrapping on the left one", () => {
  show(titled(true), { seed: () => undefined });
  const { spread, part, name, band } = measure();
  expect(part.width).toBeCloseTo(spread.width, 0);
  expect(band).toEqual(["54px", "54px"]);
  expect(name.right).toBeLessThan(spread.left + spread.width / 2);
  // At least two lines of 40 px, and the band grows with them: 9 px over and under.
  expect(name.height).toBeGreaterThanOrEqual(80);
  expect(part.height - name.height).toBeCloseTo(18, 0);
});

it("lays the band of a topic name across the one sheet of a phone", async () => {
  await page.viewport(360, 800);
  show(titled(true), { seed: () => undefined });
  const { part, name, band } = measure();
  expect(band).toEqual(["28px", "8px"]);
  expect(name.left).toBeCloseTo(part.left + 36, 0);
  expect(name.right).toBeCloseTo(part.right - 20, 0);
  expect(getComputedStyle(document.querySelector("h2")!).lineHeight).toBe("32px");
});

it("keeps the name of a topic to the one column of a text with no fold", () => {
  show(titled(false), { seed: () => undefined });
  const { name, band } = measure();
  expect(band).toEqual(["54px", "54px"]);
  // `max-w-3xl` less the two margins of the sheets.
  expect(name.width).toBeCloseTo(624, 0);
});

it.each([
  ["744 px on a computer", 1280, 744],
  ["85% of the window on a phone", 360, 680],
])("is never shorter than %s", async (_, width, height) => {
  await page.viewport(width, 800);
  show(<Spread>Коротко</Spread>, { seed: () => undefined });
  expect(boxes('[data-slot="spread"]')[0]!.height).toBeCloseTo(height, 0);
});
