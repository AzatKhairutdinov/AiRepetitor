import { estimateTokens } from "@airepetitor/formats";
import { describe, expect, it } from "vitest";
import {
  addLearnedPack,
  addReplyPack,
  blocksOf,
  languagesWithoutPack,
  learnedTokens,
  replyPackProblem,
  setBlockOn,
  setBlockText,
  setLearnedPackText,
  setReplyPackText,
  toDraft,
  toRequest,
  totalTokens,
} from "./draft.ts";
import { STANDARDS } from "./testData.ts";

const draft = toDraft(STANDARDS);
const text = (d: typeof draft, id: string) => d.blocks.find((b) => b.id === id)!.text;

describe("the blocks of an agent", () => {
  it("shows only the blocks the agent can take, «База» for both", () => {
    expect(blocksOf(draft, "tutor").map((b) => b.id)).toEqual(["base", "revise"]);
    expect(blocksOf(draft, "methodologist").map((b) => b.id)).toEqual(["strict", "base"]);
  });

  it("shows the same text of a shared block for both agents after an edit", () => {
    const edited = setBlockText(draft, "base", "Новый текст");
    expect(blocksOf(edited, "tutor")[0]!.text).toBe("Новый текст");
    expect(blocksOf(edited, "methodologist")[1]!.text).toBe("Новый текст");
  });

  it("never gives a block to an agent that cannot take it", () => {
    expect(setBlockOn(draft, "revise", "methodologist", true)).toBe(draft);
    expect(setBlockOn(draft, "strict", "tutor", true)).toBe(draft);
  });
});

describe("the token total of one call", () => {
  const tutor = () =>
    estimateTokens(text(draft, "base")) +
    estimateTokens(text(draft, "revise")) +
    estimateTokens(STANDARDS.replyPacks[0]!.text);

  it("adds the blocks that are on and the reply pack", () => {
    expect(totalTokens(draft, "tutor")).toBe(tutor());
  });

  it("changes when the Team edits a block text", () => {
    const edited = setBlockText(draft, "revise", "Не меняй смысл. ".repeat(20));
    expect(totalTokens(edited, "tutor")).toBeGreaterThan(totalTokens(draft, "tutor"));
  });

  it("takes a block off the total of the agent it is switched off for, and of that agent only", () => {
    const off = setBlockOn(draft, "base", "tutor", false);
    expect(totalTokens(off, "tutor")).toBe(tutor() - estimateTokens(text(draft, "base")));
    expect(totalTokens(off, "methodologist")).toBe(totalTokens(draft, "methodologist"));
    expect(setBlockOn(off, "base", "tutor", true)).toEqual(draft);
  });

  it("shows what a learned language adds, from the largest pack of the agent", () => {
    expect(learnedTokens(draft, "tutor")).toBe(estimateTokens(STANDARDS.learnedPacks[0]!.text));
    const longer = setLearnedPackText(draft, "sr", "Сербский. ".repeat(50));
    expect(learnedTokens(longer, "tutor")).toBeGreaterThan(learnedTokens(draft, "tutor"));
  });

  it("counts the reply pack text of the edit", () => {
    const edited = setReplyPackText(draft, "ru", "Отвечай по-русски. ".repeat(10));
    expect(totalTokens(edited, "methodologist")).toBeGreaterThan(
      totalTokens(draft, "methodologist"),
    );
  });
});

describe("the packs", () => {
  it("adds a learned-language pack for a profile language that has none, with both agents on", () => {
    const languages = [
      { code: "sr", name: "Сербский" },
      { code: "en", name: "Английский" },
    ] as const;
    expect(languagesWithoutPack(draft, languages)).toEqual([languages[1]]);
    const added = addLearnedPack(draft, languages[1]);
    expect(added.learnedPacks.map((p) => p.code)).toEqual(["sr", "en"]);
    expect(added.learnedPacks[1]).toMatchObject({
      name: "Английский",
      text: "",
      agents: ["tutor", "methodologist"],
    });
    expect(languagesWithoutPack(added, languages)).toEqual([]);
    expect(addLearnedPack(added, languages[1])).toBe(added);
  });

  it("adds a reply pack from a code, a name and an English name", () => {
    const input = { code: "sr", name: "Сербский", promptName: "Serbian" };
    expect(replyPackProblem(draft, input)).toBeNull();
    const added = addReplyPack(draft, input);
    expect(added.replyPacks.map((p) => p.code)).toEqual(["ru", "sr"]);
    expect(added.replyPacks[1]).toMatchObject({ promptName: "Serbian", text: "" });
  });

  it.each([
    ["a code that is not two or three Latin letters", { code: "Р", name: "а", promptName: "b" }],
    ["a code that repeats", { code: "ru", name: "а", promptName: "b" }],
    ["an empty name", { code: "sr", name: " ", promptName: "b" }],
    ["an empty English name", { code: "sr", name: "а", promptName: "" }],
  ])("refuses %s", (_why, input) => {
    expect(replyPackProblem(draft, input)).not.toBeNull();
    expect(addReplyPack(draft, input)).toBe(draft);
  });
});

describe("toRequest", () => {
  it("sends the revision the Team started from, the texts, the switches and one stop word a line", () => {
    const edited = setBlockOn(setBlockText(draft, "base", "Новый"), "base", "tutor", false);
    const body = toRequest({ ...edited, stopWords: "один\n\n два \n" }, 3);
    expect(body.baseRevision).toBe(3);
    expect(body.blocks[0]).toEqual({ id: "base", text: "Новый", agents: ["methodologist"] });
    expect(body.blocks[0]).not.toHaveProperty("name");
    expect(body.replyPacks[0]).toMatchObject({ code: "ru", promptName: "Russian" });
    expect(body.stopWords).toEqual(["один", " два "]);
  });

  it("round-trips the standards it was given", () => {
    const body = toRequest(draft, STANDARDS.revision);
    expect(body.stopWords).toEqual(STANDARDS.stopWords);
    expect(body.learnedPacks).toEqual(
      STANDARDS.learnedPacks.map(({ code, name, text, agents }) => ({ code, name, text, agents })),
    );
  });
});
