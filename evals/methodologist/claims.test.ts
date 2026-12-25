// Offline check of the claims of a case and its reference text, on real cases of the set.
import { describe, expect, it } from "vitest";
import { type MethodologistCase, loadCases } from "./case.ts";
import { extractClaims, referenceText } from "./claims.ts";

const cases = loadCases();
const named = (id: string) => cases.find((c) => c.id === id)!;
const texts = (c: MethodologistCase, group: "main" | "example") =>
  extractClaims(c)
    .filter((claim) => claim.group === group)
    .map((claim) => claim.text);

describe("extractClaims", () => {
  it("returns a sentence of an Entry rule as a claim of the main group", () => {
    const claims = extractClaims(named("edit-05-invented-rule"));
    expect(claims).toContainEqual(
      expect.objectContaining({
        kind: "rule",
        group: "main",
        text: "Неправильные глаголы tener и poder меняют основу: tuve, pude.",
        quote: "Неправильные глаголы tener и poder меняют основу: tuve, pude.",
      }),
    );
  });

  it("splits a paragraph of a rule after `.`, `!` and `?`", () => {
    const main = texts(named("edit-13-clean-similar-titles"), "main");
    expect(main).toContain("У hacer своя основа: hic- и hiz-.");
    expect(main).toContain("Формы: hice, hiciste, hizo, hicimos, hicisteis, hicieron.");
  });

  it("gives every claim its own id", () => {
    for (const c of cases) {
      const ids = extractClaims(c).map((claim) => claim.id);
      expect(new Set(ids).size, c.id).toBe(ids.length);
    }
  });

  it("returns an invented example as a claim of the group example and none of the main group", () => {
    const c = named("edit-04-invented-example");
    expect(texts(c, "example").some((t) => t.includes("cenamos pizza"))).toBe(true);
    expect(texts(c, "main").some((t) => t.includes("cenamos pizza"))).toBe(false);
    const claim = extractClaims(c).find((x) => x.text.includes("cenamos pizza"))!;
    expect(claim.kind).toBe("example");
    expect(claim.quote).toBe("Anoche cenamos pizza.");
  });

  it("takes a table row in the text form of `tableLines` and no column headings", () => {
    const rows = extractClaims(named("edit-04-invented-example")).filter(
      (claim) => claim.kind === "table-row",
    );
    expect(rows.map((r) => r.text)).toContain("yo | com*í*");
    expect(rows.every((r) => r.group === "main")).toBe(true);
    expect(rows.some((r) => r.text.startsWith("Таблица:") || r.text === "Лицо | comer")).toBe(
      false,
    );
  });

  it("takes the rule, the table and the Angle text of an edit, and its examples as the group example", () => {
    const c = named("edit-04-invented-example");
    const claims = extractClaims(c);
    expect(texts(c, "main")).toContain("У глаголов на -er и -ir окончания одни и те же.");
    expect(claims.some((x) => x.kind === "table-row" && x.text === "yo | com*í*")).toBe(true);
    expect(claims).toContainEqual(
      expect.objectContaining({
        kind: "angle",
        group: "main",
        text: "В формах yo и él / ella ударение падает на последний слог: hablé, habló.",
      }),
    );
    expect(texts(c, "example").some((t) => t.includes("Anoche cenamos pizza."))).toBe(true);
  });

  it("gives no claim for the ids, the heading, the links or the new Topics of an edit", () => {
    for (const c of cases) {
      const claims = extractClaims(c).flatMap((claim) => [claim.text, claim.quote]);
      for (const text of [
        ...c.edit.createEntries.flatMap((e) => [e.ref, e.topic, e.title]),
        ...c.edit.upsertAngles.flatMap((a) => [a.entry, a.heading]),
        ...c.edit.links.flatMap((l) => [l.entry, l.seeAlso]),
      ])
        expect(claims, c.id).not.toContain(text);
    }
  });

  it("gives no claim for a clean edit that changes nothing", () => {
    const c = named("edit-03-clean-material-processed-again");
    expect(extractClaims(c)).toEqual([]);
  });
});

describe("referenceText", () => {
  it("is the Digest, the previous Digest and the Textbook of an edit case", () => {
    const c = named("edit-03-clean-material-processed-again");
    if (!c.previousDigest) throw new Error("no previous Digest");
    const text = referenceText(c);
    expect(text).toContain("=== Digest ===");
    expect(text).toContain("=== Previous Digest ===");
    expect(text).toContain("=== Textbook ===");
    expect(text).toContain(c.digest.about);
    expect(text).toContain(c.textbook[0]!.title);
    expect(text).toContain(c.textbook[0]!.entries[0]!.title);
  });

  it("leaves out the previous Digest when the Material is new", () => {
    const c = named("edit-01-clean-new-entry");
    expect(referenceText(c)).not.toContain("Previous Digest");
  });
});
