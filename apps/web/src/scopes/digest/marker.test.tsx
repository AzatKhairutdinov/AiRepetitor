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
