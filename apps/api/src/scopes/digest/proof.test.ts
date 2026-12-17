import type { ReviewError } from "@airepetitor/flows";
import { describe, expect, it } from "vitest";
import { proveFindings } from "./proof.ts";

const text =
  "# О чём материал\n\nВ прошедшем времени мы говорим did not и глагол без изменений. Это тема «Отрицание».";
const source = "In the past we use did not and the base verb. Ёлка — это tree. Cafe is not café.";
const subject = { text, sources: [source, "Второй файл: She doesn't like tea at all."] };

const error = (e: Partial<ReviewError>): ReviewError => ({
  kind: "факт",
  quote: "глагол без изменений",
  sourceQuote: "did not and the base verb",
  fix: "Исправьте.",
  ...e,
});

const reasons = (errors: ReviewError[]) =>
  proveFindings(errors, subject).dropped.map((d) => d.reason);

describe("proveFindings", () => {
  it("keeps a finding whose quotes are found", () => {
    const e = error({});
    expect(proveFindings([e], subject)).toEqual({ kept: [e], dropped: [] });
  });

  it("drops a quote of the text that is not found", () => {
    const e = error({ quote: "глагол всегда меняется" });
    expect(proveFindings([e], subject)).toEqual({
      kept: [],
      dropped: [{ ...e, reason: "text quote not found" }],
    });
  });

  it.each(["факт", "пропуск"] as const)(
    "drops «%s» with a source quote that is not found",
    (kind) => {
      expect(reasons([error({ kind, sourceQuote: "the verb takes an ending" })])).toEqual([
        "source quote not found",
      ]);
    },
  );

  it("drops a finding with no quote", () => {
    expect(
      reasons([
        error({ quote: "" }),
        error({ quote: " «…» " }),
        error({ sourceQuote: undefined }),
        error({ kind: "пропуск", sourceQuote: "  " }),
        error({ kind: "шаблон", quote: "" }),
        error({ kind: "простой русский", quote: "" }),
      ]),
    ).toEqual(Array(6).fill("no quote given"));
  });

  it("keeps a quote that differs in case, spaces or quote marks", () => {
    const e = error({
      quote: "ГЛАГОЛ   без\nизменений.",
      sourceQuote: "“Did not” and the base — verb",
    });
    expect(proveFindings([e], subject).kept).toEqual([e]);
  });

  it("keeps the accents and the letter «ё»", () => {
    const sources = { text: "Ёлка это tree. Cafe is not café.", sources: ["Ёлка это tree"] };
    const found = (quote: string, sourceQuote: string) =>
      proveFindings([error({ quote, sourceQuote })], sources).kept.length === 1;
    expect(found("Ёлка это tree", "Ёлка это tree")).toBe(true);
    expect(found("Елка это tree", "Ёлка это tree")).toBe(false);
    expect(found("is not café", "Ёлка это tree")).toBe(true);
    expect(found("is not cafe", "Ёлка это tree")).toBe(false);
  });

  it("accepts a small damage of a quote of four words or more", () => {
    // 1 of 10 words is wrong: 9/10 = 0.9.
    expect(
      reasons([error({ sourceQuote: "In the past we use did not and the base noun" })]),
    ).toEqual([]);
    // 1 of 7 words is wrong: 6/7 = 0.857, less than the threshold.
    expect(reasons([error({ sourceQuote: "In the past we use do not and" })])).toEqual([
      "source quote not found",
    ]);
    // 2 of 7 words are wrong: 5/7 = 0.714.
    expect(reasons([error({ sourceQuote: "In the past we need do not" })])).toEqual([
      "source quote not found",
    ]);
  });

  it("accepts a word lost or added inside a quote", () => {
    expect(
      reasons([error({ sourceQuote: "In the past we use did not really and the base verb" })]),
    ).toEqual([]);
    expect(reasons([error({ sourceQuote: "In the past we did not and the base verb" })])).toEqual(
      [],
    );
  });

  it("keeps a quote of fewer than 4 words only when it matches exactly", () => {
    expect(reasons([error({ quote: "глагол без изменений" })])).toEqual([]);
    expect(reasons([error({ quote: "глагол без изменение" })])).toEqual(["text quote not found"]);
    expect(reasons([error({ quote: "без глагол" })])).toEqual(["text quote not found"]);
  });

  it("searches each source alone", () => {
    expect(reasons([error({ sourceQuote: "the base verb Второй файл" })])).toEqual([
      "source quote not found",
    ]);
    expect(reasons([error({ sourceQuote: "Второй файл She doesn't like tea" })])).toEqual([]);
  });

  it("needs a quote of the text and the mark «absent» for «добавлено»", () => {
    const e: ReviewError = { kind: "добавлено", quote: "тема Отрицание", fix: "Уберите." };
    expect(reasons([e])).toEqual(["no quote given"]);
    expect(reasons([{ ...e, absent: false }])).toEqual(["no quote given"]);
    expect(reasons([{ ...e, absent: true }])).toEqual([]);
    expect(reasons([{ ...e, quote: "тема Спряжение", absent: true }])).toEqual([
      "text quote not found",
    ]);
  });

  it("needs a quote of the text only for «шаблон» and «простой русский»", () => {
    const quote = "глагол без изменений";
    expect(
      reasons([
        { kind: "шаблон", quote, fix: "x" },
        { kind: "простой русский", quote, fix: "x" },
        { kind: "шаблон", quote: "нет такой цитаты", fix: "x" },
      ]),
    ).toEqual(["text quote not found"]);
  });

  it("keeps «дубль» and «слиты ракурсы» without a check", () => {
    const errors: ReviewError[] = [
      { kind: "дубль", quote: "", fix: "x" },
      { kind: "слиты ракурсы", quote: "нет такой цитаты", fix: "x" },
    ];
    expect(proveFindings(errors, subject)).toEqual({ kept: errors, dropped: [] });
  });

  it("keeps the order of the findings", () => {
    const [a, b, c] = [
      error({}),
      error({ quote: "нет такой цитаты" }),
      error({ quote: "тема Отрицание" }),
    ];
    const { kept, dropped } = proveFindings([a, b, c] as ReviewError[], subject);
    expect(kept).toEqual([a, c]);
    expect(dropped.map((d) => d.quote)).toEqual(["нет такой цитаты"]);
  });

  it("finishes on a text of 50 000 words without a scan for each quote", () => {
    const vocabulary = Array.from({ length: 3000 }, (_, i) => `слово${i}`);
    let seed = 7;
    const next = () => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return seed;
    };
    const words = Array.from({ length: 50_000 }, () => vocabulary[next() % vocabulary.length]);
    const long = { text: words.join(" "), sources: [words.join(" ")] };
    const errors: ReviewError[] = Array.from({ length: 300 }, (_, i) => {
      const at = (i * 160) % 49_000;
      const quote = words.slice(at, at + 25);
      quote[10] = "поломано";
      return error({ quote: quote.join(" "), sourceQuote: words.slice(at, at + 12).join(" ") });
    });
    errors.push(error({ quote: "эти слова не встречаются нигде в тексте вообще" }));
    const started = performance.now();
    const { kept, dropped } = proveFindings(errors, long);
    expect(performance.now() - started).toBeLessThan(3000);
    expect(kept).toHaveLength(300);
    expect(dropped.map((d) => d.reason)).toEqual(["text quote not found"]);
  });
});
