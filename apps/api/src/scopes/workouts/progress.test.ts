import { describe, expect, it } from "vitest";
import { NEW_WORD, type Progress, afterAnswer, daysUntil, startOfDay } from "./progress.ts";

const TODAY = startOfDay(Date.UTC(2026, 11, 22, 18, 30));
const NONE = { failed: false, right: false };
const answer = (word: Progress, correct: boolean, hinted = false, earlier = NONE) =>
  afterAnswer(word, { correct, hinted, from: word.level }, earlier, TODAY);
const days = (word: Progress) => daysUntil(TODAY, word.dueAt);

describe("a word after an answer", () => {
  it("goes one level up and returns after 1, 3, 7, 14 and then 30 days", () => {
    let word = NEW_WORD;
    const seen = [];
    for (let i = 0; i < 6; i++) {
      word = answer(word, true);
      seen.push([word.level, days(word)]);
    }
    expect(seen).toEqual([
      ["build", 1],
      ["write", 3],
      ["write", 7],
      ["write", 14],
      ["write", 30],
      ["write", 30],
    ]);
  });

  it("returns tomorrow after a hint and keeps its level and its step", () => {
    const word = { level: "build" as const, mistakes: 1, intervalStep: 3, dueAt: null };
    const hinted = answer(word, true, true);
    expect(hinted).toMatchObject({ level: "build", mistakes: 0, intervalStep: 3 });
    expect(days(hinted)).toBe(1);
  });

  it("stays written after one mistake and is forgotten after two in a row", () => {
    const word = { level: "write" as const, mistakes: 0, intervalStep: 4, dueAt: null };
    const once = answer(word, false);
    expect(once).toMatchObject({ level: "write", mistakes: 1, intervalStep: 0 });
    expect(days(once)).toBe(1);
    expect(answer(once, false)).toMatchObject({ level: "recognise", mistakes: 2 });
    expect(answer(answer(once, true), false)).toMatchObject({ level: "write", mistakes: 1 });
  });

  it("returns tomorrow when a session had a mistake, and moves one step when it had none", () => {
    const failed = answer(answer(NEW_WORD, false), true, false, { failed: true, right: false });
    expect([failed.level, failed.intervalStep, days(failed)]).toEqual(["build", 0, 1]);
    const first = answer(NEW_WORD, true);
    const second = answer(first, true, false, { failed: false, right: true });
    expect([second.level, second.intervalStep, second.dueAt]).toEqual(["write", 1, first.dueAt]);
  });
});
