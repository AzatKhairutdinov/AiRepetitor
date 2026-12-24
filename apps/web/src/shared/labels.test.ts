import { describe, expect, it } from "vitest";
import { MATERIAL_STATUS, languageDative, topicsLabel } from "./labels.ts";

describe("topicsLabel", () => {
  it.each([
    [0, "0 тем"],
    [1, "1 тема"],
    [2, "2 темы"],
    [4, "4 темы"],
    [5, "5 тем"],
    [11, "11 тем"],
    [12, "12 тем"],
    [21, "21 тема"],
    [22, "22 темы"],
  ])("writes %i in the right Russian form", (count, label) => {
    expect(topicsLabel(count)).toBe(label);
  });
});

describe("a material with nothing about the language", () => {
  it("is «нет конспекта», not an error", () => {
    expect(MATERIAL_STATUS.noLanguage).toBe("нет конспекта");
  });

  it.each([
    ["Испанский", "испанскому"],
    ["Сербский", "сербскому"],
  ])("names «%s» as «по %s»", (name, dative) => {
    expect(languageDative(name)).toBe(dative);
  });
});
