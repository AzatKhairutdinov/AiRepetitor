import { pointPieces } from "@airepetitor/formats/phrases";
import { describe, expect, it } from "vitest";
import type { Digest } from "../../../../../libs/contract/src/client/api.schemas.ts";
import { type Piece, markLesson, markPieces } from "./marker.tsx";

/** The marked parts of a text. */
const marked = (pieces: readonly Piece[]) => pieces.filter((p) => p.marked).map((p) => p.text);

const digest: Digest = {
  about: "Урок про прошедшее время.",
  map: [],
  blocks: [{ id: "b1", title: "Окончания", rules: ["Добавляем окончание -ed."], examples: [] }],
  mistakes: [],
  words: [],
};

describe("markPieces", () => {
  it("cuts the text at every place of each phrase and keeps every letter", () => {
    const text = "Час идёт, и час прошёл.";
    const pieces = markPieces(text, ["идёт", "Час", "час"]);
    expect(marked(pieces)).toEqual(["Час", "идёт", "час"]);
    expect(pieces.map((p) => p.text).join("")).toBe(text);
  });

  it("takes a phrase as whole words only", () => {
    expect(marked(markPieces("Время и временами.", ["ремя", "времен"]))).toEqual([]);
    expect(marked(markPieces("Окончание -ed. Всё.", ["окончание -ed", "-ed"]))).toEqual(["-ed"]);
  });

  it("joins phrases that overlap", () => {
    expect(
      marked(markPieces("у нас прошедшее время тут", ["нас прошедшее", "прошедшее время"])),
    ).toEqual(["нас прошедшее время"]);
  });

  it("ignores a phrase that is not in the text, and an empty one", () => {
    expect(markPieces("Урок.", ["Конец", " "])).toEqual([{ text: "Урок.", marked: false }]);
  });
});

describe("pointPieces", () => {
  it("marks a word at each place where it is a word", () => {
    const pieces = pointPieces("La casa y la mesa, lana.", ["la"]);
    expect(marked(pieces)).toEqual(["la"]);
    expect(marked(pointPieces("de la casa y la mesa", ["la"]))).toEqual(["la", "la"]);
  });

  it.each([
    ["an ending", "He worked here.", "ed", "He work"],
    ["a part of a Chinese sentence", "我吃了饭。", "了", "我吃"],
  ])("marks %s that stands once", (_, text, part, before) => {
    expect(pointPieces(text, [part])).toEqual([
      { text: before, marked: false },
      { text: part, marked: true },
      { text: text.slice(before.length + part.length), marked: false },
    ]);
  });

  it.each([
    ["Tú hablas muchas lenguas.", "as"],
    ["Yo como un bocadillo.", "o"],
    ["我吃了饭了。", "了"],
  ])("puts no marker in «%s» for «%s», which stands there more than once", (text, part) => {
    expect(pointPieces(text, [part])).toEqual([{ text, marked: false }]);
  });

  it("leaves a text without the part plain", () => {
    expect(pointPieces("Урок.", ["нет", ""])).toEqual([{ text: "Урок.", marked: false }]);
  });
});

describe("markLesson", () => {
  it("marks the phrases in «О чём материал» and in the block rules", () => {
    const { about, rules } = markLesson({
      ...digest,
      keyPhrases: ["прошедшее время", "окончание -ed"],
    });
    expect(marked(about)).toEqual(["прошедшее время"]);
    expect(marked(rules[0]![0]!)).toEqual(["окончание -ed"]);
  });

  it("leaves «О чём материал» plain when only a rule has a phrase", () => {
    const { about } = markLesson({ ...digest, keyPhrases: ["окончание -ed"] });
    expect(marked(about)).toEqual([]);
  });

  it.each([undefined, [], ["Конец"]])(
    "marks the whole «О чём материал» when the lesson shows no phrase (%j)",
    (keyPhrases) => {
      const { about } = markLesson({ ...digest, ...(keyPhrases ? { keyPhrases } : {}) });
      expect(about).toEqual([{ text: digest.about, marked: true }]);
    },
  );
});
