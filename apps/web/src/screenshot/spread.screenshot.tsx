// The layout of the notebook needs a real browser, so this test runs with the screenshot tests.
import { useLayoutEffect } from "react";
import { expect, it } from "vitest";
import { cdp, page } from "vitest/browser";
import { show } from "./harness.tsx";
import { Spread, SpreadBar, SpreadRow, SpreadTitle } from "@/components/kit/spread.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Text } from "@/components/ui/text.tsx";
import { useTopicScroll } from "@/shared/topicScroll.ts";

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
  // At least two lines of 40 px, and the band grows with them: 8 px over and under.
  expect(name.height).toBeGreaterThanOrEqual(80);
  expect(part.height - name.height).toBeCloseTo(16, 0);
});

it("lays the band of a topic name across the one sheet of a phone", async () => {
  await page.viewport(360, 800);
  show(titled(true), { seed: () => undefined });
  const { part, name, band } = measure();
  expect(band).toEqual(["28px", "8px"]);
  expect(name.left).toBeCloseTo(part.left + 40, 0);
  expect(name.right).toBeCloseTo(part.right - 16, 0);
  expect(getComputedStyle(document.querySelector("h2")!).lineHeight).toBe("32px");
});

it("keeps the name of a topic to the one column of a text with no fold", () => {
  show(titled(false), { seed: () => undefined });
  const { name, band } = measure();
  expect(band).toEqual(["54px", "54px"]);
  // `max-w-3xl` less the two margins of the sheets.
  expect(name.width).toBeCloseTo(624, 0);
});

/** Two names of topics, the second one below the window. */
const twoNames = (
  <Spread>
    <SpreadTitle>
      <h2 className="m-0">Первая тема</h2>
    </SpreadTitle>
    <div className="h-screen" />
    <SpreadTitle>
      <h2 className="m-0">Вторая тема</h2>
    </SpreadTitle>
  </Spread>
);

const titles = () => [...document.querySelectorAll('[data-slot="spread-title"]')];
const stroke = (part: Element) => part.getAttribute("data-stroke");
const band = (part: Element) => getComputedStyle(part, "::before");

/** The run asks for reduced motion (vitest.config.ts). */
const motion = (value: "reduce" | "no-preference") =>
  cdp().send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-motion", value }],
  });

it("draws the band of a topic name when the name comes into view", async () => {
  await page.viewport(1280, 800);
  await motion("no-preference");
  try {
    expect(matchMedia("(prefers-reduced-motion: no-preference)").matches).toBe(true);
    show(twoNames, { seed: () => undefined });
    const [first, second] = titles();
    await expect.poll(() => stroke(first!)).toBe("drawn");
    expect(stroke(second!)).toBe("waiting");
    expect(band(second!).maskSize).toBe("0px 100%");
    second!.scrollIntoView();
    await expect.poll(() => stroke(second!)).toBe("drawn");
    expect(band(second!).maskSize).toBe("100% 100%");
  } finally {
    await motion("reduce");
  }
});

function JumpButton() {
  const { scrollTo } = useTopicScroll([]);
  return <Button onClick={() => scrollTo("far-topic")}>К дальней теме</Button>;
}

/** Three names of topics, each a window apart, and a jump to the last one. */
const threeNames = (
  <Spread>
    <JumpButton />
    <SpreadTitle>
      <h2 className="m-0">Первая тема</h2>
    </SpreadTitle>
    <div className="h-screen" />
    <SpreadTitle>
      <h2 className="m-0">Вторая тема</h2>
    </SpreadTitle>
    <div className="h-screen" />
    <SpreadTitle id="far-topic">
      <h2 className="m-0">Третья тема</h2>
    </SpreadTitle>
    <div className="h-screen" />
  </Spread>
);

it("leaves the band of a topic name that a jump passes for a later scroll", async () => {
  await page.viewport(1280, 800);
  await motion("no-preference");
  let passed = false;
  const watcher = new IntersectionObserver(
    (entries) => {
      passed ||= entries.some((e) => e.intersectionRatio >= 0.9);
    },
    { threshold: 0.9 },
  );
  try {
    show(threeNames, { seed: () => undefined });
    const [first, middle, far] = titles();
    await expect.poll(() => stroke(first!)).toBe("drawn");
    watcher.observe(middle!);
    await page.getByRole("button", { name: "К дальней теме" }).click();
    await expect.poll(() => stroke(far!)).toBe("drawn");
    // The jump did show the middle name on its way.
    expect(passed).toBe(true);
    expect(stroke(middle!)).toBe("waiting");
    middle!.scrollIntoView();
    await expect.poll(() => stroke(middle!)).toBe("drawn");
  } finally {
    watcher.disconnect();
    await motion("reduce");
  }
});

/** A name of a topic a window below the strip that stays on top. */
const nameUnderBar = (
  <Spread>
    <SpreadBar>
      <div className="h-16" />
    </SpreadBar>
    <div className="h-screen" />
    <SpreadTitle>
      <h2 className="m-0">Дальняя тема</h2>
    </SpreadTitle>
    <div className="h-screen" />
  </Spread>
);

const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));

it("keeps the band of a topic name waiting while the strip on top covers it", async () => {
  await page.viewport(1280, 800);
  await motion("no-preference");
  let inWindow = false;
  const watcher = new IntersectionObserver(
    (entries) => {
      inWindow ||= entries.some((e) => e.intersectionRatio >= 0.9);
    },
    { threshold: 0.9 },
  );
  try {
    show(nameUnderBar, { seed: () => undefined });
    const name = titles()[0]!;
    await expect.poll(() => stroke(name)).toBe("waiting");
    const top = name.getBoundingClientRect().top + window.scrollY;
    // The name is in the window, all of it behind the strip, 64 px from the top.
    window.scrollTo(0, top - 64);
    const bar = document.querySelector('[data-slot="spread-bar"]')!.getBoundingClientRect();
    expect(bar.top).toBeCloseTo(64, 0);
    expect(name.getBoundingClientRect().bottom).toBeLessThan(bar.bottom);
    watcher.observe(name);
    await expect.poll(() => inWindow).toBe(true);
    await frame();
    await frame();
    expect(stroke(name)).toBe("waiting");
    // A scroll up brings it out from under the strip.
    window.scrollTo(0, top - 300);
    await expect.poll(() => stroke(name)).toBe("drawn");
  } finally {
    watcher.disconnect();
    window.scrollTo(0, 0);
    await motion("reduce");
  }
});

it("shows the whole band of a waiting topic name with reduced motion", async () => {
  await page.viewport(1280, 800);
  show(twoNames, { seed: () => undefined });
  const second = titles()[1]!;
  expect(stroke(second)).toBe("waiting");
  expect(band(second).maskImage).toBe("none");
});

/** Scrolls the page before the parts after it look at it, as on a page that opens scrolled. */
function Scrolled({ to }: { to: number }) {
  // A block body: `scrollTo` returns a promise in this browser, which React would take for a cleanup.
  useLayoutEffect(() => {
    void window.scrollTo(0, to);
  }, [to]);
  return null;
}

/** The strip under a heading, over enough text to scroll under it. */
const barred = (fold: boolean, scrolledTo = 0) => (
  <Spread fold={fold}>
    <div className="h-40" />
    <Scrolled to={scrolledTo} />
    <SpreadBar fold={fold}>
      <p className="m-0">Тема</p>
    </SpreadBar>
    <p className="m-0">Текст страницы</p>
    <div className="h-screen" />
    <div className="h-screen" />
  </Spread>
);

const part = (slot: string) => document.querySelector(`[data-slot="${slot}"]`);
const paperMark = () => part("spread-bar")!.getAttribute("data-paper");

/** How far the strip stands below its place under the top menu, in px. */
function belowPlace() {
  const bar = part("spread-bar")!;
  return bar.getBoundingClientRect().top - parseFloat(getComputedStyle(bar).top);
}

/** Fails unless the strip draws nothing, so the sheet shows through it. */
function expectNoPaper() {
  const bar = part("spread-bar")!;
  // The text after the strip has no background of its own.
  const clear = getComputedStyle(bar.nextElementSibling!).backgroundColor;
  for (const style of [getComputedStyle(bar), getComputedStyle(bar, "::before")]) {
    expect(style.backgroundColor).toBe(clear);
    expect(style.backgroundImage).toBe("none");
  }
  expect(part("spread-bar-fold")).toBeNull();
}

/** Fails unless the strip draws the paper of its sheet, from one edge of the sheet to the other. */
function expectPaper() {
  const bar = part("spread-bar")!;
  const sheet = part("spread")!;
  const drawn = getComputedStyle(bar, "::before");
  const paper = getComputedStyle(sheet);
  expect(drawn.backgroundColor).toBe(paper.backgroundColor);
  expect(drawn.backgroundImage).toBe(paper.backgroundImage);
  expect(drawn.backgroundSize).toBe(paper.backgroundSize);
  const { left, width } = sheet.getBoundingClientRect();
  expect(bar.getBoundingClientRect().left + parseFloat(drawn.left)).toBeCloseTo(left, 0);
  expect(parseFloat(drawn.width)).toBeCloseTo(width, 0);
}

it.each([
  ["a computer", 1280, 2],
  ["a phone 360 px wide", 360, 0],
])(
  "draws the paper on the strip from a square before its place under the top menu, on %s",
  async (_, width, foldWidth) => {
    await page.viewport(width, 800);
    show(barred(true), { seed: () => undefined });
    expect(paperMark()).toBe("false");
    expectNoPaper();
    const way = belowPlace();
    window.scrollTo(0, way - 32);
    await frame();
    await frame();
    expect(paperMark()).toBe("false");
    window.scrollTo(0, way - 24);
    await expect.poll(paperMark).toBe("true");

    window.scrollTo(0, way + 40);
    await expect.poll(belowPlace).toBeCloseTo(0, 0);
    const [text] = boxes('[data-slot="spread-bar"] + p');
    expect(text!.top).toBeLessThan(part("spread-bar")!.getBoundingClientRect().bottom);
    expectPaper();
    const [sheetFold] = boxes('[data-slot="spread-fold"]');
    const [barFold] = boxes('[data-slot="spread-bar-fold"]');
    expect(barFold!.width).toBe(foldWidth);
    expect(barFold!.left).toBeCloseTo(sheetFold!.left, 0);

    window.scrollTo(0, 0);
    await expect.poll(paperMark).toBe("false");
    expectNoPaper();
  },
);

it("has the paper on the strip at once on a page that opens scrolled", () => {
  show(barred(true, 400), { seed: () => undefined });
  // No frame has passed, so no scroll event has come yet.
  expect(paperMark()).toBe("true");
  expectPaper();
});

it("draws no fold on the strip of a text with no fold", () => {
  show(barred(false, 400), { seed: () => undefined });
  expectPaper();
  expect(part("spread-bar-fold")).toBeNull();
});

// The window under the menu is 800 less 64 px of the menu and 24 px under the sheet.
it.each([
  ["the window under the menu on a computer", 1280, 800, 712],
  ["600 px in a low window on a computer", 1280, 500, 600],
  ["85% of the window on a phone", 360, 800, 680],
])("makes a short page as high as %s", async (_, width, windowHeight, height) => {
  await page.viewport(width, windowHeight);
  // A page with two sheets, and a page with no spread of its own.
  show(
    <>
      <Spread>Коротко</Spread>
      <div className="sheet-page">Коротко</div>
    </>,
    { seed: () => undefined },
  );
  const [spread] = boxes('[data-slot="spread"]');
  const [sheet] = boxes(".sheet-page");
  expect(spread!.height).toBeCloseTo(height, 0);
  expect(sheet!.height).toBeCloseTo(height, 0);
});

it.each([
  [1280, "48px"],
  [900, "48px"],
  [899, "36px"],
  [360, "36px"],
])("shows the large title of a sheet in a window %i px wide at %s", async (width, size) => {
  await page.viewport(width, 800);
  show(
    <Text as="h1" variant="sheetTitle">
      Словарь
    </Text>,
    { seed: () => undefined },
  );
  const title = getComputedStyle(document.querySelector("h1")!);
  expect([title.fontSize, title.fontWeight]).toEqual([size, "800"]);
});
