import { expect, it } from "vitest";
import { page } from "vitest/browser";
import { show } from "../../screenshot/harness.tsx";
import { startPatch, today } from "@/components/kit/doodle-art.ts";
import { StartPage } from "./StartPage.tsx";
import { START_TEXTS } from "./startTexts.ts";

// The pen drawings of the start page need the layout of a real browser. These tests take no picture.

/** The blocks after the first one, which the pen frames. */
const blocks = () => [...document.querySelectorAll("main > section")].slice(1);
/** The strokes of a block that show. `checkVisibility` says yes inside a hidden `<g>`, so ask for a box. */
const strokes = (part: "frame" | "line", block: Element) =>
  [...block.querySelectorAll(`[data-part="${part}"] path`)]
    .filter((path) => path.getClientRects().length > 0)
    .map((path) => path.getBoundingClientRect());
const patch = () => [...document.querySelectorAll('[data-place="top"] path')];
const sheet = () => document.querySelector("main")!.getBoundingClientRect();

async function open(width: number) {
  await page.viewport(width, 800);
  show(<StartPage />, { seed: () => undefined });
  await document.fonts.ready;
  await expect
    .poll(() => document.querySelectorAll('[data-slot="pen-frame"] svg'))
    .toHaveLength(10);
}

/** The lines of text and the controls of a block. */
function content(block: Element) {
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  const rects: DOMRect[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.textContent!.trim() || !node.parentElement!.checkVisibility()) continue;
    range.selectNodeContents(node);
    rects.push(...range.getClientRects());
  }
  for (const control of block.querySelectorAll("a[href], button, input, table"))
    rects.push(control.getBoundingClientRect());
  return rects.filter((rect) => rect.width > 1);
}

const meet = (a: DOMRect, b: DOMRect) =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

/** Expects each drawing of the pen to stand on the sheet and off what a block says. */
function expectClear(part: "frame" | "line") {
  const paper = sheet();
  for (const block of blocks()) {
    const said = content(block);
    for (const stroke of strokes(part, block)) {
      expect(stroke.left).toBeGreaterThanOrEqual(paper.left);
      expect(stroke.right).toBeLessThanOrEqual(paper.right);
      expect(
        said.filter((rect) => meet(stroke, rect)),
        block.id,
      ).toEqual([]);
    }
  }
}

it.each([840, 1024, 1360])("frames each block after the first at %i px", async (width) => {
  await open(width);
  expect(document.querySelector('#first [data-slot="pen-frame"]')).toBeNull();
  for (const block of blocks()) {
    expect(strokes("frame", block), block.id).toHaveLength(4);
    expect(strokes("line", block), block.id).toHaveLength(0);
  }
  for (const frame of document.querySelectorAll('[data-slot="pen-frame"]'))
    expect(frame.getAttribute("aria-hidden")).toBe("true");
  expectClear("frame");
});

it.each([360, 768, 839])(
  "draws one line over each block after the first at %i px",
  async (width) => {
    await open(width);
    for (const block of blocks()) {
      expect(strokes("frame", block), block.id).toHaveLength(0);
      const [line, ...others] = strokes("line", block);
      expect(others).toEqual([]);
      expect(line!.bottom - block.getBoundingClientRect().top).toBeLessThanOrEqual(8);
    }
    expectClear("line");
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
  },
);

it("draws the frame again round a block that grows", async () => {
  await open(1024);
  const block = document.querySelector("#qa")!;
  const height = () => block.getBoundingClientRect().height;
  /** How far the foot of the right stroke stands over the foot of the block. */
  const gap = () => block.getBoundingClientRect().bottom - strokes("frame", block)[1]!.bottom;
  const before = height();
  await page.getByText(START_TEXTS.questions.list[0].question).click();
  await expect.poll(height).toBeGreaterThan(before);
  // The stroke runs 3 to 9 px past the frame, which stands 24 px inside the block.
  await expect.poll(gap).toBeGreaterThanOrEqual(15);
  await expect.poll(gap).toBeLessThanOrEqual(21);
});

it.each([1248, 1360])(
  "hatches the patch of the day in whole squares at the top right at %i px",
  async (width) => {
    await open(width);
    const drawing = startPatch(today() * 61 + 14).art;
    const paths = [...drawing.matchAll(/ d="([^"]+)"/g)].map(([, d]) => d);
    await expect.poll(() => patch().map((path) => path.getAttribute("d"))).toEqual(paths);
    const layer = document.querySelector('#first [data-slot="doodles"]')!;
    expect(layer.getAttribute("aria-hidden")).toBe("true");
    const paper = sheet();
    expect(paper.width % 24).toBe(0);
    const said = content(document.querySelector("#first")!);
    for (const path of patch()) {
      const box = path.getBoundingClientRect();
      const column = Math.floor((box.left - paper.left) / 24);
      const row = Math.floor((box.top - paper.top) / 24);
      expect(Math.floor((box.right - paper.left) / 24)).toBe(column);
      expect(Math.floor((box.bottom - paper.top) / 24)).toBe(row);
      expect(column).toBeGreaterThanOrEqual(paper.width / 24 - 7);
      expect(column).toBeLessThan(paper.width / 24);
      expect(row).toBeLessThan(5);
      expect(said.filter((rect) => meet(box, rect))).toEqual([]);
    }
  },
);

it("draws no patch under 1248 px", async () => {
  await open(1247);
  // The layer looks for its places in the next frame.
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  expect(patch()).toEqual([]);
});

it("marks a heading of two lines line by line", async () => {
  await open(360);
  const wrapped = [...document.querySelectorAll("h2 > span")].find(
    (mark) => mark.getClientRects().length > 1,
  )!;
  const style = getComputedStyle(wrapped);
  expect(style.getPropertyValue("box-decoration-break")).toBe("clone");
  expect(style.backgroundImage).toContain("data:image/svg+xml");
  expect(getComputedStyle(wrapped.parentElement!, "::before").content).toBe("none");
});

const cartoon = () => document.querySelector('[data-slot="start-cartoon"] svg')!;
const again = () => document.querySelector('[data-slot="start-cartoon"] button')!;
const rect = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();

it.each([1248, 1360])("puts the cartoon right of the headline at %i px", async (width) => {
  await open(width);
  const drawing = cartoon().getBoundingClientRect();
  expect(drawing.left).toBeGreaterThanOrEqual(rect("#first h1").right);
  // Below the patch of the day, 5 squares tall, and the button stays in the block.
  expect(drawing.top - rect("#first").top).toBeGreaterThanOrEqual(120);
  expect(again().getBoundingClientRect().bottom).toBeLessThanOrEqual(rect("#first").bottom);
});

it.each([360, 768, 1247])("puts the cartoon under the button at %i px", async (width) => {
  await open(width);
  const drawing = cartoon().getBoundingClientRect();
  // The caption under «Попробовать бесплатно».
  const caption = [...document.querySelectorAll("#first p")].at(-1)!;
  expect(caption.textContent).toBe(START_TEXTS.noCard);
  expect(drawing.top).toBeGreaterThanOrEqual(caption.getBoundingClientRect().bottom);
  expect(drawing.width).toBeLessThanOrEqual(528);
  expect(again().getBoundingClientRect().top).toBeGreaterThanOrEqual(drawing.bottom);
});

/** The graph of the progress block, and the text beside or over it. */
const graph = () => rect('#between [role="img"]');
const said = () => rect("#between p");

it.each([840, 1360])("puts the graph right of its text at %i px", async (width) => {
  await open(width);
  expect(graph().left).toBeGreaterThanOrEqual(said().right);
});

it.each([360, 839])("puts the graph under its text at %i px", async (width) => {
  await open(width);
  expect(graph().top).toBeGreaterThanOrEqual(said().bottom);
});

it.each([360, 1360])("keeps the labels and the lines of the drawings at %i px", async (width) => {
  await open(width);
  for (const label of document.querySelectorAll("#between text"))
    expect(parseFloat(getComputedStyle(label).fontSize)).toBeGreaterThanOrEqual(14);
  await expect.poll(() => cartoon().childElementCount).toBeGreaterThan(0);
  const lines = document.querySelectorAll(
    '#between path[stroke], [data-slot="start-cartoon"] [stroke]',
  );
  expect(lines.length).toBeGreaterThan(20);
  for (const line of lines) {
    expect(getComputedStyle(line).strokeWidth).toBe("1.4px");
    expect(getComputedStyle(line).vectorEffect).toBe("non-scaling-stroke");
  }
});
