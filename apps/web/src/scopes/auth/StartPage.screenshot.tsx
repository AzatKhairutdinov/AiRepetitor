import { expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { show } from "../../screenshot/harness.tsx";
import { StartPage } from "./StartPage.tsx";
import { START_TEXTS } from "./startTexts.ts";

// The blocks of the start page that a visitor can try. These tests take no picture.

const { demo, grow } = START_TEXTS;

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
