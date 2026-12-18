import { describe, expect, it } from "vitest";
import type { CodeChecks } from "../../../../libs/contract/src/server/api.schemas.ts";
import { plainRussianViolations } from "./structured.ts";

const checks: CodeChecks = {
  maxWords: 1200,
  maxSentenceWords: 20,
  forbiddenWords: ["данный"],
  stopWords: ["важно отметить"],
  maxEntryWords: 200,
};
const russian = (text: string) => [{ text, target: false }];

describe("plainRussianViolations with stop words", () => {
  const withStop = { ...checks, forbiddenWords: [], stopWords: ["по сути", "Уникальный"] };

  it("reports a stop word in a Russian field", () => {
    expect(plainRussianViolations(russian("Это, по сути, правило."), withStop)).toEqual([
      "Стоп-слово «по сути» в тексте: «Это, по сути, правило.».",
    ]);
  });

  it("catches a stop word in any case, from a list in any case", () => {
    expect(plainRussianViolations(russian("Уникальный случай."), withStop)).toEqual([
      "Стоп-слово «уникальный» в тексте: «Уникальный случай.».",
    ]);
  });

  it("does not check the learned language", () => {
    expect(
      plainRussianViolations([{ text: "Po suti, unikalan.", target: true }], withStop),
    ).toEqual([]);
  });

  it("does not catch a part of a longer word", () => {
    expect(plainRussianViolations(russian("Уникальные случаи."), withStop)).toEqual([]);
  });

  it("catches nothing with an empty or a missing list", () => {
    const text = russian("Это по сути уникальный случай.");
    expect(plainRussianViolations(text, { ...withStop, stopWords: [] })).toEqual([]);
    const old = { ...withStop } as Partial<typeof withStop>;
    delete old.stopWords;
    expect(plainRussianViolations(text, old as typeof withStop)).toEqual([]);
  });

  it("keeps the forbidden words apart", () => {
    const messages = plainRussianViolations(russian("Данный случай."), {
      ...withStop,
      forbiddenWords: ["данный"],
    });
    expect(messages).toEqual(["Запретное слово «данный» в тексте: «Данный случай.»."]);
  });

  it("checks the stop words and the forbidden words of one Edition together", () => {
    expect(plainRussianViolations(russian("Важно отметить главное."), checks)).toHaveLength(1);
    expect(plainRussianViolations(russian("Данный случай."), checks)).toHaveLength(1);
  });
});
