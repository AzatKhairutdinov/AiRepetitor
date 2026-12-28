import { describe, expect, it } from "vitest";
import { lessonNames } from "./lessonName.ts";

describe("lessonNames", () => {
  it("puts the number before a name of its own", () => {
    expect(lessonNames(8, "Дом и комнаты")).toEqual({
      list: "Урок 8. Дом и комнаты",
      heading: "Урок 8",
      line: "Дом и комнаты",
    });
  });

  it.each(["Урок 8", "урок  8.", "УРОК8"])("shows the number once for «%s»", (title) => {
    expect(lessonNames(8, title)).toEqual({ list: "Урок 8", heading: "Урок 8" });
  });

  it("keeps a name with the number of another lesson", () => {
    expect(lessonNames(8, "Урок 5")).toEqual({ list: "Урок 5", heading: "Урок 5" });
  });

  it.each(["урок  8. Дом", "Урок 8: Дом", "Урок 8 — Дом"])("takes the topic of «%s»", (title) => {
    expect(lessonNames(8, title)).toEqual({ list: "Урок 8. Дом", heading: "Урок 8", line: "Дом" });
  });

  it.each(["Урок 8 и 9", "Урок 8-9", "Урок 8.5"])("keeps «%s» as written", (title) => {
    expect(lessonNames(8, title)).toEqual({ list: title, heading: title });
  });

  it("has no number to add for a lesson with an unknown one", () => {
    expect(lessonNames(undefined, "Урок 8")).toEqual({ list: "Урок 8", heading: "Урок 8" });
    expect(lessonNames(undefined, "Дом")).toEqual({ list: "Дом", heading: "Урок", line: "Дом" });
  });
});
