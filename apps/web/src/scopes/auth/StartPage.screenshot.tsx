import { expect, it, onTestFinished, vi } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { show } from "../../screenshot/harness.tsx";
import { CARTOON_END, drawCartoon } from "./startCartoonArt.ts";
import { StartPage } from "./StartPage.tsx";
import { START_TEXTS } from "./startTexts.ts";

// The blocks of the start page that a visitor can try, and its two drawings. These tests take no
// picture.

const { between, cartoon, demo, grow, tryFree } = START_TEXTS;

const open = () => show(<StartPage />, { seed: () => undefined });
const button = (name: string) => page.getByRole("button", { name, exact: true });
const hint = () => page.getByRole("status");
/** The sentence of the task, the first text in the language of the lesson. */
const sentence = () => document.querySelector("#demo span[lang]")!.textContent;
const demoText = () => document.querySelector("#demo")!.textContent;
const notebook = () => [...document.querySelectorAll("#grow li")].map((line) => line.textContent);

/** The lines of the notebook after `count` lessons: all the rules, then all the words. */
const linesOf = (count: number) => {
  const passed = grow.lessons.slice(0, count);
  return [
    ...passed.flatMap((lesson) => [...lesson.rules]),
    ...passed.flatMap((lesson) => [...lesson.words]),
  ];
};

it("says that the right answer is right, and shows the hint of a wrong one", async () => {
  open();
  const { before, after, answers } = demo.lessons[0].exercise;
  await button(demo.parts.exercise).click();
  for (const { text, why } of answers.filter((answer) => answer.why)) {
    await button(text).click();
    await expect.element(hint()).toHaveTextContent(why);
    await expect.element(button(text)).toHaveAttribute("aria-pressed", "true");
    expect(sentence()).toBe(`${before} ${demo.gap}${after}`);
  }
  const right = answers.find((answer) => !answer.why)!.text;
  await button(right).click();
  await expect.element(hint()).toHaveTextContent(demo.right);
  expect(sentence()).toBe(`${before} ${right}${after}`);
});

it("shows the chosen part in the chosen language, with no answer picked", async () => {
  open();
  for (const lesson of demo.lessons) {
    const { before, after, answers } = lesson.exercise;
    await button(lesson.language).click();
    await button(demo.parts.notes).click();
    expect(demoText()).toContain(lesson.rule);
    await button(demo.parts.words).click();
    expect(demoText()).toContain(lesson.words[0].text);
    await button(demo.parts.exercise).click();
    expect(sentence()).toBe(`${before} ${demo.gap}${after}`);
    expect(hint().element().textContent).toBe("");
    await button(answers[0].text).click();
  }
  // Another language with the task open: the pick of the last one is gone.
  await button(demo.lessons[0].language).click();
  expect(hint().element().textContent).toBe("");
});

it("holds the rules and words of as many lessons as the number says", async () => {
  open();
  expect(notebook()).toEqual(linesOf(2));
  for (const count of [5, 1, 4, 3]) {
    await button(String(count)).click();
    await expect.element(button(String(count))).toHaveAttribute("aria-pressed", "true");
    expect(notebook()).toEqual(linesOf(count));
  }
});

it("sends no request and saves nothing", async () => {
  const fetched = vi.fn();
  vi.stubGlobal("fetch", fetched);
  const spies = [
    vi.spyOn(XMLHttpRequest.prototype, "send"),
    vi.spyOn(navigator, "sendBeacon"),
    vi.spyOn(Storage.prototype, "setItem"),
  ];
  onTestFinished(() => void vi.restoreAllMocks());
  const cookie = document.cookie;
  open();
  await button(demo.lessons[1].language).click();
  await button(demo.parts.exercise).click();
  await button(demo.lessons[1].exercise.answers[0].text).click();
  await button("5").click();
  for (const spy of [fetched, ...spies]) expect(spy).not.toHaveBeenCalled();
  expect(document.cookie).toBe(cookie);
});

it("reaches each language, tab, answer and number by the keyboard", async () => {
  open();
  await button(demo.parts.exercise).click();
  const all = [...document.querySelectorAll<HTMLElement>("#demo button, #grow button")];
  all[0]!.focus();
  for (const next of all.slice(1)) {
    await userEvent.tab();
    expect(document.activeElement).toBe(next);
  }
  expect(all).toHaveLength(
    demo.lessons.length +
      Object.keys(demo.parts).length +
      demo.lessons[0].exercise.answers.length +
      grow.lessons.length,
  );
});

it("shows both blocks in a window 360 px wide, with nothing past its side", async () => {
  await page.viewport(360, 800);
  open();
  const pastTheSide = () =>
    [...document.querySelectorAll("#demo *, #grow *")].filter(
      (part) => part.getBoundingClientRect().right > 360,
    );
  await button("5").click();
  for (const lesson of demo.lessons) {
    await button(lesson.language).click();
    for (const part of Object.values(demo.parts)) {
      await button(part).click();
      expect(pastTheSide()).toEqual([]);
    }
  }
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(360);
});

const drawing = () => document.querySelector('[data-slot="start-cartoon"] svg')!;
const picture = () => drawing().innerHTML;
/** The picture of a moment, written the way the page writes it. */
const pictureAt = (moment: number) => {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.innerHTML = drawCartoon(moment);
  return svg.innerHTML;
};
/** The button of the cartoon; `null` while it cannot be seen or pressed. */
const again = () => button(cartoon.again).query();
const lines = () => document.querySelector('[data-slot="start-lines"]')!;

/** A visitor who does not ask for less motion, with the frames of the screen in the hand of the test. */
const withMotion = async () => {
  const motion = (value: "reduce" | "no-preference") =>
    cdp().send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-motion", value }],
    });
  await motion("no-preference");
  onTestFinished(async () => {
    await motion("reduce");
  });
  vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame"] });
};

/** Lets frames pass one by one until the cartoon moves on from the picture of `moment`. */
const movesFrom = (moment: number) =>
  expect
    .poll(() => {
      vi.advanceTimersByTime(16);
      return picture();
    })
    .not.toBe(pictureAt(moment));

/** The page with the cartoon playing: it has shown its first picture and moves on. */
const playing = async () => {
  await withMotion();
  open();
  await expect.poll(picture).toBe(pictureAt(0));
  await movesFrom(0);
};

/** Lets the cartoon come to its end. */
const toTheEnd = async (milliseconds = CARTOON_END * 1000) => {
  vi.advanceTimersByTime(milliseconds);
  await expect.element(button(cartoon.again)).toBeVisible();
  expect(picture()).toBe(pictureAt(CARTOON_END));
};

it("shows the block on the progress right after the first screen, with its graph", async () => {
  open();
  const sections = [...document.querySelectorAll("section")];
  expect(sections[1]!.id).toBe("between");
  expect(sections[1]!.querySelector('[data-slot="pen-frame"]')).not.toBeNull();
  await expect.element(page.getByRole("heading", { name: between.heading })).toBeInTheDocument();
  expect(sections[1]!.querySelector("p")!.textContent).toBe(between.text);
  await expect.element(page.getByRole("img", { name: between.graphLabel })).toBeInTheDocument();
  const labels = [...sections[1]!.querySelectorAll("text")].map((label) => label.textContent);
  expect(labels).toEqual([
    between.lesson,
    between.lesson,
    between.lesson,
    between.without,
    between.withProduct,
  ]);
  // With less motion the two lines stand there, with no wait for the graph to come on the screen.
  expect(getComputedStyle(lines()).visibility).toBe("visible");
});

it("draws the lines of the graph once half of it comes on the screen", async () => {
  await page.viewport(1280, 600);
  await withMotion();
  open();
  expect(getComputedStyle(lines()).visibility).toBe("hidden");
  page.getByRole("img", { name: between.graphLabel }).element().scrollIntoView();
  await expect.poll(() => getComputedStyle(lines()).visibility).toBe("visible");
  expect(lines().classList).toContain("animate-graph");
});

it("shows the last picture of the cartoon still to a visitor who asks for less motion", async () => {
  open();
  await expect.element(page.getByRole("img", { name: cartoon.pictureLabel })).toBeInTheDocument();
  await expect.poll(picture).toBe(pictureAt(CARTOON_END));
  expect(again()).toBeNull();
});

it("shows the cartoon still at a given moment", async () => {
  await withMotion();
  show(<StartPage moment={4} />, { seed: () => undefined });
  await expect.poll(picture).toBe(pictureAt(4));
  vi.advanceTimersByTime(1000);
  expect(picture()).toBe(pictureAt(4));
  expect(again()).toBeNull();
});

it("plays the cartoon when half of it comes on the screen, and not before", async () => {
  await page.viewport(360, 400);
  await withMotion();
  open();
  await expect.poll(picture).toBe(pictureAt(0));
  vi.advanceTimersByTime(2000);
  expect(picture()).toBe(pictureAt(0));
  drawing().scrollIntoView();
  await movesFrom(0);
});

it("plays the cartoon once for about 12 seconds, then again from the button", async () => {
  const below = () => document.querySelector("#between")!.getBoundingClientRect().top + scrollY;
  await withMotion();
  open();
  const place = below();
  await expect.poll(picture).toBe(pictureAt(0));
  await movesFrom(0);
  vi.advanceTimersByTime(10_000);
  expect(again()).toBeNull();
  await toTheEnd(2000);
  expect(below()).toBe(place);
  // It does not start by itself, also when it goes off the screen and comes back.
  document.querySelector("#end")!.scrollIntoView();
  drawing().scrollIntoView();
  vi.advanceTimersByTime(2000);
  expect(picture()).toBe(pictureAt(CARTOON_END));

  await button(cartoon.again).click();
  await movesFrom(CARTOON_END);
  expect(again()).toBeNull();
  await toTheEnd();
});

it("plays the cartoon again from the keyboard", async () => {
  await playing();
  await toTheEnd();
  // The button comes next after the last link of the first block.
  [...document.querySelectorAll<HTMLElement>("#first a")].at(-1)!.focus();
  expect(document.activeElement!.textContent).toBe(tryFree);
  await userEvent.tab();
  expect(document.activeElement).toBe(again());
  await userEvent.keyboard("{Enter}");
  await movesFrom(CARTOON_END);
});

it("goes on from the same moment when the window gets narrower than 1248 px", async () => {
  await playing();
  vi.advanceTimersByTime(6000);
  await page.viewport(1000, 800);
  // A cartoon that started once more would not be at its end yet.
  await toTheEnd(6000);
});
