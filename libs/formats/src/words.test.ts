import { describe, expect, it } from "vitest";
import { wordGroups } from "./words.ts";

const word = (name: string, group?: { verb: boolean; topic?: string }) => ({
  name,
  ...(group ? { group } : {}),
});
const headings = (words: ReturnType<typeof word>[]) =>
  wordGroups(words).map((g) => [g.title, g.words.map((w) => w.name)]);

describe("wordGroups", () => {
  it("puts the verbs first, then each topic in the order of its first word", () => {
    expect(
      headings([
        word("cama", { verb: false, topic: "Спальня" }),
        word("comer", { verb: true }),
        word("horno", { verb: false, topic: "Кухня" }),
        word("manta", { verb: false, topic: "Спальня " }),
        word("lavar", { verb: true, topic: "Кухня" }),
      ]),
    ).toEqual([
      ["Глаголы урока", ["comer", "lavar"]],
      ["Спальня", ["cama", "manta"]],
      ["Кухня", ["horno"]],
    ]);
  });

  it("keeps a word with no group, or no topic, under a last heading", () => {
    expect(
      headings([
        word("ayer"),
        word("cama", { verb: false, topic: "Спальня" }),
        word("hoy", { verb: false }),
      ]),
    ).toEqual([
      ["Спальня", ["cama"]],
      ["Другие слова", ["ayer", "hoy"]],
    ]);
  });

  it("gives no heading to a lesson with no groups", () => {
    expect(headings([word("ayer"), word("hoy")])).toEqual([]);
  });
});
