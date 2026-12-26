import { describe, expect, it } from "vitest";

import type { RowsEntry } from "../libs/formats/src/verbs.ts";
import type { WiktionaryLine } from "./verb-sources.ts";
import {
  type ReadEntry,
  type RowsCorrection,
  type SecondVerb,
  addEaglesLines,
  addMorphyLines,
  addPersonLine,
  addReflexive,
  mergeRows,
} from "./verb-sources-more.ts";

/** A form of a conjugation table of the kaikki.org extract. */
const form = (value: string, ...tags: string[]) => ({ form: value, tags, source: "conjugation" });
const present = (value: string, person: string, number = "singular") =>
  form(value, person, "indicative", "present", number);
const line = (word: string, forms: ReturnType<typeof form>[]): WiktionaryLine => ({
  word,
  pos: "verb",
  senses: [{ glosses: ["to do it"] }],
  forms,
});
const entriesOf = (all: Map<string, RowsEntry[]>, verb: string) => all.get(verb)!;

describe("the lines of Wiktionary for tables by person", () => {
  it("puts each form in its person", () => {
    const all = new Map<string, ReadEntry[]>();
    addPersonLine(
      "fr",
      all,
      line("parler", [
        present("parle", "first-person"),
        present("parlons", "first-person", "plural"),
      ]),
    );
    const [entry] = entriesOf(all, "parler");
    expect(entry).toMatchObject({ meanings: ["to do it"], source: "wiktionary" });
    expect(entry!.forms.present).toEqual(["parle", null, null, "parlons", null, null]);
  });

  it("keeps every form of a cell and the «e» of a German imperative", () => {
    const all = new Map<string, ReadEntry[]>();
    const du = ["imperative", "second-person", "singular"];
    addPersonLine("de", all, line("arbeiten", [form("arbeit", ...du), form("arbeite", ...du)]));
    const [entry] = all.get("arbeiten")!;
    expect(entry!.forms.imperative?.[0]).toBe("arbeite");
    expect(entry!.variants).toEqual({ "imperative 0": ["arbeit", "arbeite"] });
  });

  it("keeps a reflexive table without its pronoun, under the plain verb", () => {
    const all = new Map<string, ReadEntry[]>();
    const reflexive = new Map<string, ReadEntry[]>();
    addPersonLine(
      "fr",
      all,
      line("s'évanouir", [present("m'évanouis", "first-person")]),
      reflexive,
    );
    addReflexive(all, reflexive);
    const [entry] = all.get("évanouir")!;
    expect(entry!.forms.present?.[0]).toBe("évanouis");
    expect(entry!.variants).toEqual({ "present 0": ["évanouis"] });
  });

  it("says that a German verb with no imperative has none", () => {
    const all = new Map<string, ReadEntry[]>();
    addPersonLine("de", all, line("wollen", [present("will", "first-person")]));
    expect(entriesOf(all, "wollen")[0]!.forms.imperative).toEqual(["-", "-"]);
  });
});

describe("the second sources", () => {
  const read = (add: (all: Map<string, SecondVerb>) => void) => {
    const all = new Map<string, SecondVerb>();
    add(all);
    return Object.fromEntries([...all].map(([verb, cells]) => [verb, Object.fromEntries(cells)]));
  };

  it("reads the French file of Lefff", () => {
    expect(read((all) => addEaglesLines(all, "vais aller VMIP1S0\nallée aller VMP00SF\n"))).toEqual(
      { aller: { "present 0": ["vais"] } },
    );
  });

  it("reads the German file of Morphy, with no present participle", () => {
    expect(
      read((all) =>
        addMorphyLines(all, "gehe gehen VVIP1S\ngehend gehen VVPP\ngegangen gehen VVPP\n"),
      ),
    ).toEqual({ gehen: { "present 0": ["gehe"], "participle 0": ["gegangen"] } });
  });
});

describe("the two sources together", () => {
  const entry = (cells: (string | null)[], variants: Record<string, string[]> = {}): ReadEntry => ({
    meanings: [],
    source: "wiktionary",
    forms: { present: cells },
    variants: {
      ...Object.fromEntries(
        cells.flatMap((cell, i) => (cell === null ? [] : [[`present ${i}`, [cell]]])),
      ),
      ...variants,
    },
  });
  const merge = (
    entries: ReadEntry[],
    second: Record<string, string>,
    corrections: RowsCorrection[] = [],
  ) => {
    const cells = Object.entries(second).map(([cell, f]): [string, string[]] => [cell, [f]]);
    const { verbs, report } = mergeRows(
      "de",
      "morphy",
      new Map([["gehen", entries]]),
      new Map([["gehen", new Map(cells)]]),
      corrections,
    );
    return { sets: verbs.get("gehen")!, report };
  };

  it("fills the cell that Wiktionary lacks", () => {
    const { sets, report } = merge([entry(["gehe", null])], { "present 1": "gehst" });
    expect(sets).toEqual([
      { meanings: [], source: "wiktionary+morphy", forms: { present: ["gehe", "gehst"] } },
    ]);
    expect(report).toEqual([]);
  });

  it("names the cell and both forms where the two differ", () => {
    const { sets, report } = merge([entry(["gehe", "gehst"])], { "present 1": "gehest" });
    expect(sets[0]!.differs).toEqual([{ row: "present", index: 1, forms: ["gehst", "gehest"] }]);
    expect(report).toEqual(["gehen\tpresent\t1\tgehst\tgehest"]);
  });

  it("takes the form that both have where Wiktionary gives two", () => {
    const { sets } = merge([entry(["geh"], { "present 0": ["geh", "gehe"] })], {
      "present 0": "gehe",
    });
    expect(sets[0]).toMatchObject({ forms: { present: ["gehe"] } });
    expect(sets[0]!.differs).toBeUndefined();
  });

  it("agrees with a form of another table of the verb", () => {
    const { sets } = merge([entry(["gehe"]), entry(["gang"])], { "present 0": "gang" });
    expect(sets.map((set) => set.differs)).toEqual([undefined, undefined]);
  });

  it("does not compare a table of two-word forms or a form that does not exist", () => {
    const split = merge([entry(["gehe aus", null])], { "present 0": "ausgehe", "present 1": "x" });
    expect(split.sets[0]!.forms.present).toEqual(["gehe aus", null]);
    expect(split.sets[0]!.differs).toBeUndefined();
    const none = merge([entry(["-"])], { "present 0": "gehe" });
    expect(none.sets[0]!.differs).toBeUndefined();
  });

  it("takes the form that a person puts right", () => {
    const at = { verb: "gehen", row: "present", index: 0 };
    const differing = merge([entry(["gehe"])], { "present 0": "geh" }, [{ ...at, right: "geh" }]);
    expect(differing.sets[0]!.forms.present).toEqual(["geh"]);
    expect(differing.sets[0]!.differs).toBeUndefined();
    // Without `wrong`, a cell that the sources agree on stays.
    const agreed = merge([entry(["gehe"])], { "present 0": "gehe" }, [{ ...at, right: "geh" }]);
    expect(agreed.sets[0]!.forms.present).toEqual(["gehe"]);
    const wrong = merge([entry(["gehe"])], {}, [{ ...at, wrong: "gehe", right: "geh" }]);
    expect(wrong.sets[0]!.forms.present).toEqual(["geh"]);
  });

  it("gives a table to a French verb that only the second source has, not to a German one", () => {
    const second = new Map([["finir", new Map([["present 0", ["finis"]]])]]);
    expect(mergeRows("fr", "lefff", new Map(), second).verbs.get("finir")![0]).toMatchObject({
      source: "lefff",
    });
    expect(mergeRows("de", "morphy", new Map(), second).verbs.size).toBe(0);
  });
});
