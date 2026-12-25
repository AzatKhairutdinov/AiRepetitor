import type { ReviewError } from "@airepetitor/flows";
import { describe, expect, it } from "vitest";
import type { Digest } from "../../../../../libs/contract/src/server/api.schemas.ts";
import { acceptsNoLanguage, proveReview, readReview, remarksFromReport } from "./index.ts";

const digest: Digest = { about: "Про времена.", map: [], blocks: [], mistakes: [], words: [] };
const KINDS: ReadonlySet<ReviewError["kind"]> = new Set(["факт", "пропуск"]);

describe("readReview", () => {
  it("drops findings of another kind and decides by the findings", () => {
    const review = readReview(
      {
        passed: true,
        errors: [
          { kind: "факт", quote: "a", fix: "b" },
          { kind: "дубль", quote: "c", fix: "d" },
        ],
      },
      KINDS,
    );
    expect(review).toEqual({ passed: false, errors: [{ kind: "факт", quote: "a", fix: "b" }] });
  });
});

describe("the mark «по языку ничего нет»", () => {
  const made = (words: string[], examples: string[]): Digest => ({
    ...digest,
    blocks: [
      {
        id: "b1",
        title: "Сложение",
        rules: [],
        examples: examples.map((target) => ({ target, translation: "" })),
      },
    ],
    words: words.map((word) => ({ word, translation: "" })),
  });
  const bill = ["4500 + 1280 = 5780. Кнопка «Заказать» справа. Sumar."];

  it("stands when the writer made the words and examples up", () => {
    // A sum and a number are not words, and a part of a word is not the word.
    const draft = made(["la suma", "suma"], ["La suma es 5780.", "4500 + 1280 = 5780"]);
    expect(acceptsNoLanguage(draft, bill)).toBe(true);
    expect(acceptsNoLanguage(made([], []), bill)).toBe(true);
  });

  it("does not stand when a word or an example is in a Source text, whatever the case", () => {
    expect(acceptsNoLanguage(made(["sumar"], []), bill)).toBe(false);
    expect(acceptsNoLanguage(made(["la suma"], ["КНОПКА «заказать»"]), bill)).toBe(false);
  });

  it.each([
    ["Chinese", "我喜欢喝茶。", "喜欢", "喝茶", "咖啡"],
    ["Japanese", "私はお茶が好きです。", "お茶", "好きです", "コーヒー"],
  ])(
    "does not stand when a %s word or example is inside a sentence",
    (_, sentence, word, example, absent) => {
      expect(acceptsNoLanguage(made([word], []), [sentence])).toBe(false);
      expect(acceptsNoLanguage(made([absent], [example]), [sentence])).toBe(false);
      expect(acceptsNoLanguage(made([absent], []), [sentence])).toBe(true);
    },
  );
});

describe("readReview and the proof of a finding", () => {
  it("reads the source quote and the mark «absent» of a finding", () => {
    const review = readReview(
      {
        passed: false,
        errors: [
          { kind: "пропуск", quote: "a", sourceQuote: "s", fix: "b" },
          { kind: "факт", quote: "c", sourceQuote: 5, absent: "yes", fix: "d" },
        ],
      },
      KINDS,
    );
    expect(review.errors).toEqual([
      { kind: "пропуск", quote: "a", sourceQuote: "s", fix: "b" },
      { kind: "факт", quote: "c", fix: "d" },
    ]);
  });
});

describe("proveReview", () => {
  const subject = {
    text: "Present Simple для привычек.",
    sources: ["Present Simple is for habits."],
  };
  const found: ReviewError = { kind: "шаблон", quote: "Present Simple для привычек", fix: "x" };
  const lost: ReviewError = { kind: "шаблон", quote: "Past Simple для привычек", fix: "y" };

  it("keeps the findings with proof and lists the others as dropped", () => {
    expect(proveReview({ errors: [found, lost] }, subject)).toEqual({
      passed: false,
      errors: [found],
      dropped: [{ ...lost, reason: "text quote not found" }],
    });
  });

  it("passes the review when every finding is dropped, so no revision round starts", () => {
    const review = proveReview({ errors: [lost] }, subject);
    expect(review).toMatchObject({ passed: true, errors: [] });
    expect(review.dropped).toHaveLength(1);
  });
});

describe("remarksFromReport", () => {
  it("shows the source quote next to the quote of the text", () => {
    expect(
      remarksFromReport([
        { kind: "пропуск", quote: "Блок «Отрицание»", sourceQuote: "did not", fix: "Добавьте." },
        { kind: "шаблон", quote: "Она не дома", fix: "Переведите." },
      ]),
    ).toEqual([
      "[пропуск] «Блок «Отрицание»» (исходник: «did not») — Добавьте.",
      "[шаблон] «Она не дома» — Переведите.",
    ]);
  });
});
