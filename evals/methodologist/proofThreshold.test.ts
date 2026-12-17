// Offline check of the threshold of the quote check, on the reference cases. No model is called.
import { describe, expect, it } from "vitest";
import { loadCases } from "./case.ts";
import { PROOF_THRESHOLD } from "../../apps/api/src/scopes/digest/index.ts";
import {
  MIN_WORDS_FOR_CHANGED_WORD,
  PROOF_GRID,
  chooseThreshold,
  lightDamage,
  proofQuotes,
  sweepThresholds,
} from "./proofThreshold.ts";

const cases = loadCases();
const results = sweepThresholds(cases);
const at = (threshold: number) => results.find((r) => r.threshold === threshold)!;

describe("the grid", () => {
  it("runs from 0.6 to 1.0 in steps of 0.05", () => {
    expect(PROOF_GRID).toEqual([0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95, 1]);
  });
});

describe("the damage", () => {
  const quote = {
    caseId: "x",
    kind: "факт",
    quote: "Один два три четыре пять шесть семь восемь девять десять.",
    words: 10,
  };

  it("changes one word at a time in a quote of 10 words or more", () => {
    const words = lightDamage(quote).filter((d) => d.name.endsWith("changed"));
    expect(words).toHaveLength(10);
    expect(words[0]?.text).toBe("zzqx два три четыре пять шесть семь восемь девять десять.");
    expect(words[9]?.text).toBe("Один два три четыре пять шесть семь восемь девять zzqx.");
  });

  it("changes no word in a shorter quote", () => {
    const short = { ...quote, quote: "Один два три четыре пять", words: 5 };
    expect(lightDamage(short).map((d) => d.name)).toEqual([
      "other case",
      "other spaces",
      "other quote marks",
      "all three",
    ]);
    expect(MIN_WORDS_FOR_CHANGED_WORD).toBe(10);
  });
});

describe("the reference quotes", () => {
  it("are enough to tell thresholds apart", () => {
    const quotes = proofQuotes(cases);
    expect(quotes.length).toBeGreaterThanOrEqual(10);
    expect(quotes.every((q) => q.words >= 4)).toBe(true);
    expect(quotes.some((q) => q.words >= MIN_WORDS_FOR_CHANGED_WORD)).toBe(true);
    for (const r of results) {
      expect(r.damaged).toBeGreaterThan(100);
      expect(r.wrong).toBeGreaterThan(300);
    }
  });
});

describe("the sweep", () => {
  it("keeps every wrong quote out from 0.9 up, and some below", () => {
    for (const r of results) expect(r.kept === 0).toBe(r.threshold >= 0.9);
  });

  it("accepts all light damage up to 0.85", () => {
    for (const r of results.filter((x) => x.threshold <= 0.85)) expect(r.lost).toEqual([]);
  });

  it("loses more light damage the higher the threshold", () => {
    const lost = results.map((r) => r.lost.length);
    expect(lost).toEqual([...lost].sort((a, b) => a - b));
    expect(at(1).lost.length).toBeGreaterThan(at(0.95).lost.length);
  });

  it("loses, at 0.9, only the changes at the end of the quote of 16 words in edit-06", () => {
    // The window search of the check skips the window that holds the whole quote when an earlier
    // window is near: 15 of 16 words are there, 0.94, and the quote is still not found (ADR 0021).
    expect(at(0.9).lost).toEqual([
      "edit-06-merged-angles: word 15 changed",
      "edit-06-merged-angles: word 16 changed",
    ]);
  });
});

describe("the chosen threshold", () => {
  it("is the lowest one that keeps no wrong quote", () => {
    expect(chooseThreshold(results)).toBe(0.9);
  });

  it("is the one the check uses", () => {
    expect(PROOF_THRESHOLD).toBe(chooseThreshold(results));
  });

  it("is none when every threshold keeps a wrong quote", () => {
    expect(chooseThreshold(results.filter((r) => r.threshold < 0.9))).toBeNull();
  });
});
