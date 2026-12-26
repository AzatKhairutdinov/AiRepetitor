import { describe, expect, it } from "vitest";

import {
  type SerbianLine,
  type SerbianWord,
  type SrlexVerb,
  addSerbianEntry,
  addSrlexLine,
  frequentVerbs,
  mergeSerbian,
} from "./serbian-sources.ts";

/** A line of srLex with the count of the form. */
const srlexLine = (form: string, lemma: string, tag: string, count = 1) =>
  [form, lemma, tag, "features", "VERB", "features", count, "0.1"].join("\t");

function srlexOf(...lines: string[]) {
  const verbs = new Map<string, SrlexVerb>();
  for (const line of lines) addSrlexLine(verbs, line);
  return verbs;
}

/** A form of a conjugation table of the kaikki.org extract. */
const form = (value: string, ...tags: string[]) => ({ form: value, tags, source: "conjugation" });

const RADITI: SerbianLine = {
  word: "raditi",
  pos: "verb",
  head_templates: [{ args: { "2": "impf", pf: "ùrāditi" } }],
  senses: [{ glosses: ["to work"] }],
  forms: [
    form("rȃdīm", "first-person", "present", "singular"),
    form("radio m", "error-unrecognized-form", "singular"),
    form("radila f", "error-unrecognized-form", "singular"),
    form("radi", "imperative", "second-person", "singular"),
  ],
};

function wordsOf(...lines: SerbianLine[]) {
  const words = new Map<string, SerbianWord[]>();
  for (const line of lines) addSerbianEntry(words, line);
  return words;
}

describe("addSerbianEntry", () => {
  it("reads the partners and the forms with no stress mark", () => {
    const [word] = wordsOf(RADITI).get("raditi")!;

    expect(word).toMatchObject({ meanings: ["to work"], partners: ["uraditi"] });
    expect(word!.cells.present[0]).toBe("radim");
    expect(word!.cells.participle).toEqual(["radio", "radila", null, null]);
    expect(word!.cells.imperative[0]).toBe("radi");
  });

  it("gives no partner to a verb that names none", () => {
    const [word] = wordsOf({ word: "smeti", pos: "verb" }).get("smeti")!;

    expect(word!.partners).toEqual([]);
  });

  it("skips a line that only names a form of another verb", () => {
    const imperative: SerbianLine = {
      word: "raditi",
      pos: "verb",
      senses: [{ glosses: ["imperative of rasti"], form_of: [{ word: "rasti" }] }],
    };

    expect(wordsOf(RADITI, imperative).get("raditi")).toHaveLength(1);
  });
});

describe("mergeSerbian", () => {
  it("takes the form of srLex that Wiktionary has, and reports the others", () => {
    const srlex = srlexOf(
      srlexLine("radim", "raditi", "Vmr1s", 5),
      srlexLine("radiš", "raditi", "Vmr2s"),
      // A form with more texts loses to the form that Wiktionary also has.
      srlexLine("radin", "raditi", "Vmr1s", 9),
      srlexLine("radili", "raditi", "Vmp-pm"),
    );

    const { verbs, report } = mergeSerbian(srlex, wordsOf(RADITI), []);

    const [entry] = verbs.get("raditi")!;
    expect(entry).toMatchObject({ source: "srlex+wiktionary", pair: "uraditi" });
    expect(entry!.cells.present.slice(0, 2)).toEqual(["radim", "radiš"]);
    expect(entry!.cells.participle).toEqual(["radio", "radila", "radili", null]);
    expect(report).toContain("raditi\tpresent\t1\tradiš\t");
  });

  it("takes no form of another verb that is an aorist or a passive participle of this one", () => {
    const uspeti = (meaning: string, ...forms: ReturnType<typeof form>[]): SerbianLine => ({
      word: "uspeti",
      pos: "verb",
      senses: [{ glosses: [meaning] }],
      forms,
    });
    const words = wordsOf(
      uspeti("to succeed", form("uspe", "present", "singular", "third-person")),
      uspeti(
        "to climb",
        form("uspne", "present", "singular", "third-person"),
        form("uspnemo", "present", "plural"),
        form("uspnete", "present", "plural"),
        form("uspe", "aorist", "past", "singular", "third-person"),
        form("uspete f", "error-unrecognized-form", "plural", "third-person"),
      ),
    );
    const srlex = srlexOf(
      srlexLine("uspe", "uspeti", "Vmr3s", 9),
      srlexLine("uspne", "uspeti", "Vmr3s"),
      srlexLine("uspete", "uspeti", "Vmr2p", 9),
      srlexLine("uspnete", "uspeti", "Vmr2p"),
    );

    const [succeed, climb] = mergeSerbian(srlex, words, []).verbs.get("uspeti")!;

    expect([succeed!.cells.present[2], succeed!.cells.present[4]]).toEqual(["uspe", "uspete"]);
    expect([climb!.cells.present[2], climb!.cells.present[4]]).toEqual(["uspne", "uspnete"]);
  });

  /** A perfective verb that names these verbs as its imperfective partners. */
  const naming = (word: string, ...partners: string[]): SerbianLine => ({
    word,
    pos: "verb",
    head_templates: [{ args: { "2": "pf" } }],
    related: partners.map((partner) => ({ word: partner, tags: ["imperfective"] })),
    // A verb with no present has no set of its own.
    forms: [form("radim", "first-person", "present", "singular")],
  });

  it("takes the Ekavian, Serbian spelling of the partner that Wiktionary also names", () => {
    const words = wordsOf(
      naming("prenositi", "prenijeti", "preneti"),
      naming("steći", "stjecati", "sticati"),
      naming("prihvatiti", "prihvaćati", "prihvatati"),
      // The entry of another verb names the Serbian spelling.
      naming("sprečavati", "spriječiti"),
      { word: "sprečiti", pos: "verb" },
    );
    const srlex = srlexOf(srlexLine("sprečavam", "sprečavati", "Vmr1s"));

    const { verbs } = mergeSerbian(srlex, words, []);

    expect(
      ["prenositi", "steći", "prihvatiti", "sprečavati"].map((verb) => verbs.get(verb)![0]!.pair),
    ).toEqual(["preneti", "sticati", "prihvatati", "sprečiti"]);
  });

  it("writes no partner of its own, and gives none that is only Ijekavian", () => {
    const words = wordsOf(naming("sjediniti", "sjedinjavati"), naming("razliti", "razlijevati"));

    const { verbs } = mergeSerbian(new Map(), words, []);

    expect(verbs.get("sjediniti")![0]!.pair).toBe("sjedinjavati");
    expect(verbs.get("razliti")![0]).not.toHaveProperty("pair");
  });

  it("takes the Ekavian forms", () => {
    const srlex = srlexOf(
      srlexLine("uspijem", "uspeti", "Vmr1s", 9),
      srlexLine("uspem", "uspeti", "Vmr1s"),
      srlexLine("uspio", "uspeti", "Vmp-sm", 9),
      srlexLine("uspeo", "uspeti", "Vmp-sm"),
      srlexLine("uspij", "uspeti", "Vmm2s"),
      srlexLine("uspijmo", "uspeti", "Vmm1p"),
    );

    const [entry] = mergeSerbian(srlex, new Map(), []).verbs.get("uspeti")!;

    expect(entry!.cells.present[0]).toBe("uspem");
    expect(entry!.cells.participle[0]).toBe("uspeo");
    expect(entry!.cells.imperative).toEqual(["uspej", "uspejmo", null]);
  });

  it("corrects a wrong form from the list of the repository", () => {
    const srlex = srlexOf(srlexLine("radin", "raditi", "Vmr1s"));

    const { verbs } = mergeSerbian(srlex, new Map(), [
      { verb: "raditi", row: "present", index: 0, wrong: "radin", right: "radim" },
    ]);

    expect(verbs.get("raditi")![0]!.cells.present[0]).toBe("radim");
  });
});

describe("frequentVerbs", () => {
  it("counts the base forms of the words that are verbs", () => {
    const treebank = ["1\tradi\traditi\tVERB", "2\tje\tbiti\tAUX", "3\tide\tići\tVERB"];

    expect(frequentVerbs([treebank.join("\n"), "1\tradim\traditi\tVERB"], 2)).toEqual([
      "raditi",
      "ići",
    ]);
  });
});
