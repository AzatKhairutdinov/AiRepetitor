import { describe, expect, it } from "vitest";

import type { SourceEntry } from "../libs/formats/src/verbs.ts";
import {
  type FreelingVerb,
  type WiktionaryLine,
  addFreelingLines,
  addTables,
  mergeSources,
  wiktionaryTables,
} from "./verb-sources.ts";

/** A form of a conjugation table of the kaikki.org extract. */
const form = (value: string, ...tags: string[]) => ({ form: value, tags, source: "conjugation" });
const table = form("es-conj", "inflection-template");
const present = (value: string, person: string, number = "singular") =>
  form(value, person, "indicative", "present", number);
const joined = (value: string, ...tags: string[]) => form(value, "combined-form", ...tags);

const PONER: WiktionaryLine = {
  word: "poner",
  pos: "verb",
  senses: [{ glosses: ["to put", "to place"] }, { glosses: ["to lay eggs"] }],
  forms: [
    form("no-table-tags", "table-tags"),
    table,
    form("-er", "class"),
    form("poner", "infinitive"),
    form("poniendo", "gerund"),
    form("puesto", "masculine", "participle", "past", "singular"),
    form("puesta", "feminine", "participle", "past", "singular"),
    present("pongo", "first-person"),
    present("pones", "second-person"),
    form("ponés", "indicative", "present", "second-person", "singular", "vos-form"),
    present("-", "third-person", "plural"),
    form("pusiera", "first-person", "imperfect", "singular", "subjunctive"),
    form("pusiese", "first-person", "imperfect", "imperfect-se", "singular", "subjunctive"),
    form("pon", "imperative", "second-person", "singular"),
    form("pongan", "imperative", "plural", "second-person-semantically", "third-person"),
    form("no pongas", "imperative", "negative", "second-person", "singular"),
    table,
    joined("poniéndome", "gerund", "object-first-person"),
    joined("poniéndose", "gerund", "object-third-person"),
    joined("ponte", "imperative", "with-tú", "object-second-person", "object-singular"),
    joined("póngase", "imperative", "formal", "object-third-person", "object-singular"),
  ],
};

describe("wiktionaryTables", () => {
  it("reads the cells of the table and the forms with «se»", () => {
    const [{ verb, entry }, ...others] = wiktionaryTables(PONER) as [
      { verb: string; entry: SourceEntry },
    ];

    expect(others).toEqual([]);
    expect(verb).toBe("poner");
    expect(entry.meanings).toEqual(["to put", "to lay eggs"]);
    expect(entry.cells.gerund).toEqual(["poniendo"]);
    expect(entry.cells.participle).toEqual(["puesto"]);
    expect(entry.cells.present).toEqual(["pongo", "pones", null, null, null, "-"]);
    expect(entry.cells.subjunctiveImperfect[0]).toBe("pusiera");
    expect(entry.cells.imperative).toEqual(["pon", null, null, null, "pongan"]);
    expect(entry.joined).toEqual({
      gerund: ["poniéndose"],
      imperative: ["ponte", "póngase", null, null, null],
    });
  });

  it("reads no table of another part of speech", () => {
    expect(wiktionaryTables({ ...PONER, pos: "noun" })).toEqual([]);
  });

  it("keeps one set for two lines with the same forms", () => {
    const all = new Map<string, SourceEntry[]>();
    addTables(all, PONER);
    addTables(all, { ...PONER, senses: [{ glosses: ["to set"] }] });

    expect(all.get("poner")).toHaveLength(1);
    expect(all.get("poner")![0]!.meanings).toEqual(["to put", "to lay eggs", "to set"]);
  });
});

describe("mergeSources", () => {
  const freeling = () => {
    const all = new Map<string, FreelingVerb>();
    addFreelingLines(
      all,
      [
        "pongo poner VMIP1S0",
        "pongs poner VMIP2S0",
        "pone poner VMIP3S0",
        "puse poner VMIS1S0",
        "abuela abuela NCFS000",
        "yaciera yacer VMSI1S0",
        "yaciese yacer VMSI1S0",
        "yace yacer VMM02S0",
        "yacida yacer VMP00SF",
        "yacido yacer VMP00SM",
      ].join("\n"),
    );
    return all;
  };
  const main = () => {
    const all = new Map<string, SourceEntry[]>();
    addTables(all, PONER);
    return all;
  };

  it("takes a form that the main source lacks from the second one", () => {
    const { verbs, report } = mergeSources(main(), freeling());
    const [poner] = verbs.get("poner")!;

    expect(poner!.cells.present).toEqual(["pongo", "pones", "pone", null, null, "-"]);
    expect(poner!.cells.preterite[0]).toBe("puse");
    expect(poner!.source).toBe("wiktionary+freeling");
    // The main source wins where the two disagree.
    expect(report).toEqual(["poner\tpresent\t1\tpones\tpongs"]);
  });

  it("takes a verb that the main source lacks from the second one", () => {
    const [yacer, ...others] = mergeSources(main(), freeling()).verbs.get("yacer")!;

    expect(others).toEqual([]);
    expect(yacer!.source).toBe("freeling");
    expect(yacer!.meanings).toEqual([]);
    expect(yacer!.cells.subjunctiveImperfect[0]).toBe("yaciera");
    expect(yacer!.cells.imperative[0]).toBe("yace");
    expect(yacer!.cells.participle).toEqual(["yacido"]);
  });

  it("puts a wrong form of the main source right", () => {
    const correction = {
      verb: "poner",
      row: "present" as const,
      index: 1,
      wrong: "pones",
      right: "pongs",
    };

    const { verbs, report } = mergeSources(main(), freeling(), [correction]);

    expect(verbs.get("poner")![0]!.cells.present[1]).toBe("pongs");
    expect(report).toEqual([]);
  });
});
