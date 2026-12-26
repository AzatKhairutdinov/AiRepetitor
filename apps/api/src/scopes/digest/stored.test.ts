// A lesson and a sheet saved with mistakes (ADR 0046): what their readers take out, and what stays.
import { describe, expect, it } from "vitest";
import type { TableCell } from "../../../../../libs/contract/src/server/api.schemas.ts";
import {
  type StoredDigest,
  type StoredView,
  readDigest,
  readSheet,
  savedPairs,
  withoutMistakes,
} from "./stored.ts";

const cell = (text: string): TableCell => ({ segments: [{ text, changed: false }] });
const correction = (...pairs: [wrong: string, right: string][]): StoredView => ({
  kind: "correction",
  corrections: pairs.map(([wrong, right]) => ({ wrong, right: cell(right) })),
});
const example = { target: "Voy al cine.", translation: "Я иду в кино.", marked: ["al"] };
const mistake = { wrong: "en la mañana", right: "por la mañana" };

const lesson = (part: Partial<StoredDigest["blocks"][number]> = {}): StoredDigest => ({
  about: "Как говорить о планах.",
  map: [{ title: "Планы", blockId: "b1" }],
  blocks: [{ id: "b1", title: "Планы", rules: [], examples: [example], ...part }],
  words: [],
});
const rulesOf = (rules: string[], mistakes = [mistake]) =>
  withoutMistakes({ ...lesson({ rules }), mistakes }).blocks[0]!.rules;

describe("a saved lesson", () => {
  it("stays as before when it has no mistakes", () => {
    const view: StoredView = { kind: "table", table: { columns: ["Форма"], rows: [[cell("al")]] } };
    const saved = lesson({ view, rules: ["Так говорят о месте.  Всегда."] });
    expect(readDigest(JSON.stringify(saved))).toEqual(saved);
    expect(withoutMistakes(saved).blocks[0]!.view).toBe(view);
  });

  it("has no list of mistakes", () => {
    expect(withoutMistakes({ ...lesson(), mistakes: [mistake] })).not.toHaveProperty("mistakes");
  });

  it("shows «Было → надо» as a table of its examples and the right phrases", () => {
    const view = correction(
      ["Voy a el cine.", "Voy al cine."],
      ["Voy a el mar.", "Voy al mar."],
    );
    expect(withoutMistakes(lesson({ view })).blocks[0]!.view).toEqual({
      kind: "simple",
      table: {
        columns: ["Пример", "Перевод"],
        rows: [
          [
            {
              segments: [
                { text: "Voy ", changed: false },
                { text: "al", changed: true },
                { text: " cine.", changed: false },
              ],
            },
            cell(example.translation),
          ],
          [cell("Voy al mar."), cell("")],
        ],
      },
    });
  });

  it("has no column «Перевод» when no row has a translation", () => {
    const view = correction(["Voy a el mar.", "Voy al mar."]);
    expect(withoutMistakes(lesson({ view, examples: [] })).blocks[0]!.view).toEqual({
      kind: "simple",
      table: { columns: ["Пример"], rows: [[cell("Voy al mar.")]] },
    });
  });

  it.each([
    [
      "the quoting sentence only",
      "Время суток — с «por». Не говорите «en la mañana». Это прошлое.",
      "Время суток — с «por». Это прошлое.",
    ],
    [
      "a sentence with the capital that starts it",
      "En la mañana — так нельзя. Иначе так.",
      "Иначе так.",
    ],
    [
      "a sentence with «т. е.» as one",
      "Утро, т. е. «en la mañana», неверно. Верно так.",
      "Верно так.",
    ],
  ])("is cut: %s", (_, rule, left) => {
    expect(rulesOf([rule])).toEqual([left]);
  });

  it("drops an emptied paragraph", () => {
    expect(rulesOf(["Не говорите «en la mañana».", "Так верно."])).toEqual(["Так верно."]);
  });

  it("cuts «О чём материал» too", () => {
    const saved = { ...lesson(), about: "Про утро. Не «en la mañana».", mistakes: [mistake] };
    expect(withoutMistakes(saved).about).toBe("Про утро.");
  });

  it("keeps a sentence with the wrong phrase inside the right one", () => {
    const pair = { wrong: "me gusta", right: "no me gusta" };
    expect(rulesOf(["Скажите «no me gusta»."], [pair])).toEqual(["Скажите «no me gusta»."]);
  });

  it("counts capitals and accents", () => {
    const rules = ["Слово «está» и город «Madrid»."];
    const pairs = [
      { wrong: "esta", right: "está" },
      { wrong: "madrid", right: "Madrid" },
    ];
    expect(rulesOf(rules, pairs)).toEqual(rules);
  });

  it("keeps the sentences of a phrase that an example uses as correct", () => {
    const pair = { wrong: "al cine", right: "a cine" };
    expect(rulesOf(["Говорят «al cine»."], [pair])).toEqual(["Говорят «al cine»."]);
  });

  it("does not count a pair of two equal sides", () => {
    const pair = { wrong: "en casa", right: "en casa." };
    expect(rulesOf(["Говорят «en casa»."], [pair])).toEqual(["Говорят «en casa»."]);
  });
});

describe("a saved sheet", () => {
  const sheet = {
    rule: ["Время суток — с «por»."],
    examples: [example],
    angles: [{ materialId: "m1", text: "Окончание ударное." }],
  };
  const pairs = savedPairs([{ digest: JSON.stringify({ ...lesson(), mistakes: [mistake] }) }]);

  it("has no change with no mistake", () => {
    const view: StoredView = { kind: "scale", scale: [] };
    const read = readSheet({ ...sheet, view }, pairs);
    expect(read).toEqual({ ...sheet, view });
    expect(read.view).toBe(view);
  });

  it("takes wrong phrases from the saved lessons and from its own old view", () => {
    const angles = [
      { materialId: "m1", text: "Нельзя «en la mañana». Окончание ударное." },
      { materialId: "m2", text: "Не «en cocina»." },
    ];
    const rule = [...sheet.rule, "Не говорите «en cocina»."];
    const view = correction(["en cocina", "en la cocina"]);
    const read = readSheet({ ...sheet, rule, exceptions: rule, view, angles }, pairs);
    expect(read).toMatchObject({
      rule: sheet.rule,
      exceptions: sheet.rule,
      view: { kind: "simple" },
      angles: [{ materialId: "m1", text: "Окончание ударное." }],
      cut: {
        angles: [
          { materialId: "m1", text: "Окончание ударное." },
          { materialId: "m2", text: "" },
        ],
      },
    });
  });

  it("does not take a phrase that its lesson uses as correct", () => {
    const used = { wrong: "al cine", right: "a cine" };
    const digest = JSON.stringify({ ...lesson(), mistakes: [used, mistake, mistake] });
    expect(savedPairs([{ digest }])).toEqual([mistake]);
  });
});
