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
  it("returns a sentence of a block rule as a claim of the main group", () => {
    const claims = extractClaims(named("digest-10-contradiction"));
    expect(claims).toContainEqual(
      expect.objectContaining({
        kind: "rule",
        group: "main",
        text: "У глаголов на -er и -ir окончания разные.",
        quote: "У глаголов на -er и -ir окончания разные.",
      }),
    );
  });

  it("splits a paragraph of a rule after `.`, `!` and `?`", () => {
    const main = texts(named("digest-10-contradiction"), "main");
    expect(main).toContain("К основе добавляем окончания.");
    expect(main).toContain("Ударение в формах yo и él / ella падает на последний слог.");
  });

  it("gives every claim its own id", () => {
    for (const c of cases) {
      const ids = extractClaims(c).map((claim) => claim.id);
      expect(new Set(ids).size, c.id).toBe(ids.length);
    }
  });

  it("returns an invented example as a claim of the group example and none of the main group", () => {
    const c = named("digest-02-invented-example");
    expect(texts(c, "example").some((t) => t.includes("viajamos a Perú"))).toBe(true);
    expect(texts(c, "main").some((t) => t.includes("viajamos a Perú"))).toBe(false);
    const claim = extractClaims(c).find((x) => x.text.includes("viajamos a Perú"))!;
    expect(claim.kind).toBe("example");
    expect(claim.quote).toBe("El año pasado viajamos a Perú.");
  });

  it("takes a table row in the text form of `tableLines` and no column headings", () => {
    const rows = extractClaims(named("digest-10-contradiction")).filter(
      (claim) => claim.kind === "table-row",
    );
    expect(rows.map((r) => r.text)).toContain("yo | habl*é*");
    expect(rows.every((r) => r.group === "main")).toBe(true);
    expect(rows.some((r) => r.text.startsWith("Таблица:") || r.text === "Лицо | hablar")).toBe(
      false,
    );
  });

  it("takes a word with its translation and the right form of a mistake with its note", () => {
    const main = texts(named("digest-01-clean-indefinido"), "main");
    expect(main).toContain("anoche — вчера вечером");
    expect(main).toContain("Hablé con ella. (У глаголов на -ar в форме yo окончание -é.)");
  });

  it("gives no claim for a title, an id, a heading, the framing or the map", () => {
    for (const c of cases.filter((x) => x.type === "digest")) {
      const claims = extractClaims(c).flatMap((claim) => [claim.text, claim.quote]);
      const never = [
        c.digest.about,
        ...c.digest.map.flatMap((m) => [m.title, m.blockId]),
        ...c.digest.blocks.flatMap((b) => [b.id, b.title]),
      ];
      for (const text of never) expect(claims, c.id).not.toContain(text);
      expect(
        claims.some((t) => /^b\d+$/.test(t)),
        c.id,
      ).toBe(false);
    }
  });

  it("gives no claim for the wrong form of a mistake", () => {
    for (const c of cases.filter((x) => x.type === "digest")) {
      const claims = extractClaims(c).flatMap((claim) => [claim.text, claim.quote]);
      for (const m of c.digest.mistakes)
        expect(
          claims.some((t) => t.includes(m.wrong)),
          `${c.id}: ${m.wrong}`,
        ).toBe(false);
    }
  });

  it("takes the rule, the table and the Angle text of an edit, and its examples as the group example", () => {
    const c = named("edit-04-invented-example");
    if (c.type !== "textbookEdit") throw new Error("not an edit");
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
    const c = named("edit-04-invented-example");
    if (c.type !== "textbookEdit") throw new Error("not an edit");
    const claims = extractClaims(c).flatMap((claim) => [claim.text, claim.quote]);
    for (const text of [
      ...c.edit.createEntries.flatMap((e) => [e.ref, e.topic, e.title]),
      ...c.edit.upsertAngles.flatMap((a) => [a.entry, a.heading]),
      ...c.edit.links.flatMap((l) => [l.entry, l.seeAlso]),
    ])
      expect(claims).not.toContain(text);
  });

  it("gives no claim for a clean edit that changes nothing", () => {
    const c = named("edit-03-clean-material-processed-again");
    expect(extractClaims(c)).toEqual([]);
  });
});

describe("referenceText", () => {
  it("is the Sources of a Digest case", () => {
    const c = named("digest-10-contradiction");
    if (c.type !== "digest") throw new Error("not a Digest");
    const text = referenceText(c);
    for (const source of c.sources) {
      expect(text).toContain(source.fileName);
      expect(text).toContain(source.text);
    }
    expect(text).not.toContain(c.digest.about);
  });

  it("is the Digest, the previous Digest and the Textbook of an edit case", () => {
    const c = named("edit-03-clean-material-processed-again");
    if (c.type !== "textbookEdit" || !c.previousDigest) throw new Error("no previous Digest");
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
