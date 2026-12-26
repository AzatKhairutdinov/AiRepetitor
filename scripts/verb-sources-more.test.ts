import { describe, expect, it } from "vitest";

import type { RowsEntry } from "../libs/formats/src/verbs.ts";
import type { WiktionaryLine } from "./verb-sources.ts";
import {
  type SecondVerb,
  addEaglesLines,
  addJmdictEntry,
  addKoreanLine,
  addMorphoLines,
  addMorphyLines,
  addPersonLine,
  addReflexive,
  addUnimorphLines,
  italianSpelling,
  markNouns,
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
  it("puts each form in its person and takes the form of Brazil", () => {
    const all = new Map<string, RowsEntry[]>();
    addPersonLine(
      "pt",
      all,
      line("falar", [
        present("falo", "first-person"),
        form("falámos", "first-person", "plural", "preterite", "indicative"),
        form("falamos", "first-person", "plural", "preterite", "indicative", "Brazil"),
      ]),
    );
    const [entry] = entriesOf(all, "falar");
    expect(entry).toMatchObject({ meanings: ["to do it"], source: "wiktionary" });
    expect(entry!.forms.present?.[0]).toBe("falo");
    expect(entry!.forms.preterite?.[3]).toBe("falamos");
  });

  it("keeps a reflexive table without its pronoun, under the plain verb", () => {
    const all = new Map<string, RowsEntry[]>();
    const reflexive = new Map<string, RowsEntry[]>();
    addPersonLine(
      "fr",
      all,
      line("s'évanouir", [present("m'évanouis", "first-person")]),
      reflexive,
    );
    addReflexive(all, reflexive);
    expect(entriesOf(all, "évanouir")[0]!.forms.present?.[0]).toBe("évanouis");
  });

  it("says that a German verb with no imperative has none", () => {
    const all = new Map<string, RowsEntry[]>();
    addPersonLine("de", all, line("wollen", [present("will", "first-person")]));
    expect(entriesOf(all, "wollen")[0]!.forms.imperative).toEqual(["-", "-"]);
  });

  it("reads the Turkish persons from the order of a block", () => {
    const all = new Map<string, RowsEntry[]>();
    const tags = ["first-person", "singular", "past"];
    addPersonLine(
      "tr",
      all,
      line(
        "gelmek",
        ["geldim", "geldin", "geldi", "geldik", "geldiniz", "geldiler"].map((f) =>
          form(f, ...tags),
        ),
      ),
    );
    expect(entriesOf(all, "gelmek")[0]!.forms.preterite?.[5]).toBe("geldiler");
  });

  it("drops the accent that only marks the stress of an Italian word", () => {
    expect(italianSpelling("pàrlo parlò è")).toBe("parlo parlò è");
  });
});

describe("the second sources", () => {
  const read = (add: (all: Map<string, SecondVerb>) => void) => {
    const all = new Map<string, SecondVerb>();
    add(all);
    return Object.fromEntries([...all].map(([verb, cells]) => [verb, Object.fromEntries(cells)]));
  };

  it("reads the French and Italian files of FreeLing", () => {
    expect(
      read((all) => addEaglesLines("fr", all, "vais aller VMIP1S0\nallée aller VMP00SF\n")),
    ).toEqual({ aller: { "present 0": ["vais"] } });
  });

  it("leaves a German verb with a separable prefix out", () => {
    expect(
      read((all) => addMorphyLines(all, "gehe gehen VVIP1S\nstehe aufstehen VVIP1S\n")),
    ).toEqual({ gehen: { "present 0": ["gehe"] } });
  });

  it("reads the lines of MorphoBr", () => {
    expect(
      read((all) => addMorphoLines(all, "falo\tfalar+V+PRS+1+SG\nfalai\tfalar+V+IMP+2+PL\n")),
    ).toEqual({ falar: { "present 0": ["falo"], "imperative 3": ["falai"] } });
  });

  it("reads no Turkish form of necessity from UniMorph", () => {
    const text =
      "gelmek\tgeldim\tV;IND;PST;1;SG;POS;DECL\ngelmek\tgelmeliyim\tV;OBLIG;1;SG;POS;DECL\n";
    expect(read((all) => addUnimorphLines(all, text))).toEqual({
      gelmek: { "preterite 0": ["geldim"] },
    });
  });

  it("fills what Wiktionary lacks and lists where the two disagree", () => {
    const wiktionary = new Map<string, RowsEntry[]>([
      [
        "falar",
        [{ meanings: [], source: "wiktionary", forms: { present: ["falo", null, "fale"] } }],
      ],
    ]);
    const second = new Map<string, SecondVerb>([
      [
        "falar",
        new Map([
          ["present 1", ["falas"]],
          ["present 2", ["fala"]],
        ]),
      ],
      ["amar", new Map([["present 0", ["amo"]]])],
    ]);
    const { verbs, report } = mergeRows("pt", "morphobr", wiktionary, second);
    expect(entriesOf(verbs, "falar")[0]).toMatchObject({
      source: "wiktionary+morphobr",
      forms: { present: ["falo", "falas", "fale"] },
    });
    expect(entriesOf(verbs, "amar")[0]!.source).toBe("morphobr");
    expect(report).toEqual(["falar\tpresent\t2\tfale\tfala"]);
  });
});

describe("the lines of JMdict and of Korean Wiktionary", () => {
  it("takes each spelling of a Japanese verb with its class", () => {
    const all = new Map<string, RowsEntry[]>();
    addJmdictEntry(
      all,
      "<entry><keb>勉強</keb><reb>べんきょう</reb><sense><pos>&n;</pos><pos>&vs;</pos>" +
        "<gloss>study</gloss></sense></entry>",
    );
    expect(entriesOf(all, "勉強する")[0]).toMatchObject({
      meanings: ["study"],
      source: "jmdict",
      forms: { class: ["vs"] },
    });
    expect(all.has("べんきょうする")).toBe(true);
  });

  it("takes the request of a Korean verb from its honorific table", () => {
    const all = new Map<string, RowsEntry[]>();
    const polite = ["indicative", "informal", "non-past", "polite"];
    addKoreanLine(
      all,
      line("공부하다", [
        form("공부해요", ...polite),
        form("공부하세요", "imperative", "informal", "polite"),
      ]),
    );
    markNouns(all, new Set(["공부"]));
    expect(entriesOf(all, "공부하다")[0]!.forms).toMatchObject({
      polite: ["공부해요"],
      request: ["공부하세요"],
      noun: ["공부"],
    });
  });
});
