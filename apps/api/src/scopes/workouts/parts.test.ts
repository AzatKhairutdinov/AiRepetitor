import { describe, expect, it } from "vitest";
import { changedWords, judgePart, partOf } from "./parts.ts";

const tapas = ["Como mucha tapa.", ["Como muchas tapas."]] as const;
const films = ["Me gusta la película.", ["Me gustan las películas."]] as const;
/** The first word of the sentence changes too. */
const we = ["Yo como tapas.", ["Nosotros comemos tapas."]] as const;

const judged = ([sentence, accept]: readonly [string, readonly string[]], text: string) =>
  judgePart(sentence, accept, text, "es");
const found = ([sentence, accept]: readonly [string, readonly string[]], text: string) =>
  partOf(sentence, accept, text, "es");

describe("a part of a sentence in «Измени предложение»", () => {
  it("finds the words that had to change", () => {
    expect(changedWords(tapas[0], tapas[1][0]!, "es")).toEqual(["muchas", "tapas"]);
    expect(changedWords(films[0], films[1][0]!, "es")).toEqual(["gustan", "las", "películas"]);
  });

  it("is right with all changed words, whatever the capitals and marks", () => {
    expect(judged(tapas, "muchas tapas")).toBe(true);
    expect(judged(tapas, " Muchas  TAPAS! ")).toBe(true);
    expect(judged(films, "gustan las películas")).toBe(true);
    expect(found(tapas, "muchas tapas")).toEqual({ full: "Como muchas tapas.", missing: [] });
  });

  it("is wrong without some of them, and names those", () => {
    expect(judged(films, "las películas")).toBe(false);
    expect(found(films, "las películas")?.missing).toEqual(["gustan"]);
    expect(judged(films, "Me")).toBe(false);
    expect(found(films, "Me")?.missing).toEqual(["gustan", "las", "películas"]);
  });

  it("leaves a part without the first word of the sentence to the model", () => {
    expect(judged(we, "comemos tapas")).toBeUndefined();
    expect(found(we, "comemos tapas")?.missing).toEqual(["Nosotros"]);
    expect(judged(we, "tapas")).toBe(false);
  });

  it("leaves words that are no unbroken part to the model", () => {
    // Another form, a word left out in the middle, the sentence of the task and a longer answer.
    for (const text of ["muchas tapa", "Como tapas", "Como mucha tapa", "Yo como muchas tapas"])
      expect(judged(tapas, text), text).toBeUndefined();
    expect(found(tapas, "muchas tapa")).toBeUndefined();
    expect(found(films, "gustan películas")?.missing).toEqual(["las"]);
    expect(found(tapas, "…")).toBeUndefined();
  });

  it("leaves a sentence where a word is only removed to the model", () => {
    const dropped = ["Yo como tapas.", ["Como tapas."]] as const;
    expect(judged(dropped, "Como")).toBeUndefined();
    const moved = ["Yo no como tapas.", ["Yo comemos tapas."]] as const;
    expect(judged(moved, "comemos")).toBeUndefined();
  });

  it("takes the accepted sentence with the fewest missing words", () => {
    const two = [
      "Como mucha tapa.",
      ["Nosotros comemos muchas tapas.", "Como muchas tapas."],
    ] as const;
    expect(judged(two, "muchas tapas")).toBe(true);
    expect(found(two, "muchas tapas")?.full).toBe("Como muchas tapas.");
  });

  it("compares Serbian in either script", () => {
    expect(judgePart("Ја читам књигу.", ["Ја читам књиге."], "knjige", "sr")).toBe(true);
  });
});
