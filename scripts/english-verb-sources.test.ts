import { describe, expect, it } from "vitest";

import {
  type EnglishLine,
  type WiktionaryVerb,
  addEnglishLine,
  agidVerbs,
  headForms,
  mergeEnglish,
} from "./english-verb-sources.ts";

/** A headword line of the kaikki.org extract with the four forms of a verb. */
const line = (
  word: string,
  [third, past, participle, ing]: string[],
  meaning: string,
): EnglishLine => ({
  word,
  pos: "verb",
  senses: [{ glosses: [meaning] }],
  forms: [
    { form: third!, tags: ["present", "singular", "third-person"] },
    { form: past!, tags: ["past"] },
    { form: participle!, tags: ["participle", "past"] },
    { form: ing!, tags: ["participle", "present"] },
  ],
});

const GO = line("go", ["goes", "went", "gone", "going"], "to move");

const AGID = `
be V: was | were | been | being | am | are | is | are
go V: went | gone | going | goes
learn V: learned, learnt | learning | learns
lie V: lay {recline}, lied {tell} | lain {recline}, lied {tell} | lying | lies
dive V: dived, dove 1 | diving | dives
sneak V: sneaked, snuck 2 | sneaking~ | sneaks
can V: could
walk V?: walked | walking | walks
`;

const read = (...lines: EnglishLine[]) => {
  const all = new Map<string, WiktionaryVerb[]>();
  for (const one of lines) addEnglishLine(all, one);
  return all;
};

describe("headForms", () => {
  it("reads the forms of the headword line only, in everyday use", () => {
    const forms = [
      ...GO.forms!,
      { form: "goest", tags: ["present", "second-person", "singular"] },
      { form: "goed", tags: ["past", "nonstandard"] },
      { form: "gaed", tags: ["past"], source: "conjugation" },
    ];
    expect(headForms({ ...GO, forms })).toEqual({
      meanings: ["to move"],
      forms: { third: ["goes"], past: ["went"], participle: ["gone"], ing: ["going"] },
    });
  });

  it("gives no form of a kind that the entry lists as rare only", () => {
    const forms = [{ form: "bewared", tags: ["past", "rare"] }, GO.forms![0]!];
    expect(headForms({ ...GO, forms })!.forms.past).toEqual(["-"]);
  });

  it("skips an entry with old meanings only, or with no form, or of another part of speech", () => {
    expect(headForms({ ...GO, senses: [{ tags: ["obsolete"] }] })).toBeUndefined();
    expect(headForms({ ...GO, forms: [] })).toBeUndefined();
    expect(headForms({ ...GO, pos: "noun" })).toBeUndefined();
    expect(read({ ...GO, word: "Go" }).size).toBe(0);
  });
});

describe("agidVerbs", () => {
  const verbs = agidVerbs(AGID);

  it("reads the four forms of a verb, the past for a missing past participle", () => {
    expect(verbs.get("go")).toEqual({
      past: [{ form: "went", explained: false }],
      participle: [{ form: "gone", explained: false }],
      ing: [{ form: "going", explained: false }],
      third: [{ form: "goes", explained: false }],
    });
    expect(verbs.get("learn")!.participle).toEqual(verbs.get("learn")!.past);
    expect(verbs.get("be")).toMatchObject({ secondPast: "were", third: [{ form: "is" }] });
  });

  it("drops forms that are hardly used or likely wrong, modal verbs and guesses", () => {
    expect(verbs.get("dive")!.past.map((f) => f.form)).toEqual(["dived", "dove"]);
    expect(verbs.get("sneak")!.past.map((f) => f.form)).toEqual(["sneaked"]);
    expect(verbs.get("sneak")!.ing).toEqual([]);
    expect(verbs.has("can")).toBe(false);
    expect(verbs.has("walk")).toBe(false);
  });
});

describe("mergeEnglish", () => {
  const agid = agidVerbs(AGID);
  const merged = (...lines: EnglishLine[]) => mergeEnglish(read(...lines), agid);

  it("takes of two forms the one that AGID lists first", () => {
    const learn = line("learn", ["learns", "learnt", "learnt", "learning"], "to study");
    learn.forms!.push({ form: "learned", tags: ["past"] });
    expect(merged(learn).verbs.get("learn")![0]!.forms.past).toEqual(["learned"]);
  });

  it("fills an empty cell from AGID and names both sources", () => {
    const go = { ...GO, forms: GO.forms!.slice(0, 2) };
    expect(merged(go).verbs.get("go")).toEqual([
      {
        meanings: [],
        source: "wiktionary+agid",
        forms: { third: ["goes"], past: ["went"], participle: ["gone"], ing: ["going"] },
      },
    ]);
  });

  it("keeps two sets of forms with their meanings, and reports a disagreement", () => {
    const recline = line("lie", ["lies", "lay", "lain", "lying"], "to recline");
    const tell = line("lie", ["lies", "lied", "lied", "lying"], "to tell untruths");
    const { verbs, report } = merged(recline, tell);
    expect(verbs.get("lie")!.map((e) => [e.meanings, e.forms.past])).toEqual([
      [["to recline"], ["lay"]],
      [["to tell untruths"], ["lied"]],
    ]);
    expect(report).toEqual([]);
    const wrong = line("go", ["goes", "goed", "gone", "going"], "to move");
    expect(merged(wrong).report).toEqual(["go\tpast\tgoed\twent"]);
  });

  it("puts right a form of the corrections file, and adds a verb that only AGID has", () => {
    const wrong = line("go", ["goes", "goed", "gone", "going"], "to move");
    const corrections = [{ verb: "go", form: "past" as const, wrong: "goed", right: "went" }];
    const { verbs } = mergeEnglish(read(wrong), agid, corrections);
    expect(verbs.get("go")![0]!.forms.past).toEqual(["went"]);
    expect(verbs.get("be")).toEqual([
      {
        meanings: [],
        source: "agid",
        forms: { third: ["is"], past: ["was", "were"], participle: ["been"], ing: ["being"] },
      },
    ]);
  });
});
