import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

import type { EnglishEntry, EnglishGroup } from "@airepetitor/formats/verbs";
import { describe, expect, it } from "vitest";

import {
  type EnglishTable,
  ROW_FORMS,
  type RowForm,
  englishSets,
  markFrom,
  principalParts,
  regularTable,
  rowForm,
} from "./englishTable.ts";

// The 500 most frequent verbs, in the order of their frequency, each with its sets of forms as
// `scripts/build-verbs.ts --language en --sample` wrote them. The file holds the credits of the list
// and the forms.
const data = readFileSync(`${import.meta.dirname}/frequentVerbs.en.json.gz`);
const { verbs } = JSON.parse(gunzipSync(data).toString()) as { verbs: EnglishGroup };
const listed = Object.keys(verbs);

const table = (verb: string): EnglishTable => englishSets(verb, verbs)[0]!.table;
/** The row of a verb as the window shows it; a form that does not follow the rule ends in «*». */
const row = (verb: string, forms: EnglishTable = table(verb)) =>
  (Object.keys(ROW_FORMS) as RowForm[]).flatMap((form) => {
    const shown = rowForm(forms, regularTable(verb), form);
    return shown ? [shown.form + (shown.irregular ? "*" : "")] : [];
  });

describe("the tables of the most frequent English verbs", () => {
  it("has a full set of forms for each of the 500 verbs", () => {
    expect(listed).toHaveLength(500);
    const notFull = listed.flatMap((verb) => {
      const sets = englishSets(verb, verbs);
      if (!sets.length) return [`${verb}: no table`];
      return sets.flatMap((set) => (set.missing ? [`${verb}: ${set.missing}`] : []));
    });
    expect(notFull).toEqual([]);
  });

  it("has the forms of «go» and the forms of each card", () => {
    expect(englishSets("go", verbs)).toHaveLength(1);
    expect(table("go")).toEqual({
      base: ["go"],
      third: ["goes"],
      past: ["went"],
      participle: ["gone"],
      ing: ["going"],
      presentSimple: ["go", "goes"],
      pastSimple: ["went"],
      presentContinuous: ["am going", "is going", "are going"],
      presentPerfect: ["have gone", "has gone"],
      futureSimple: ["will go"],
      pastContinuous: ["was going", "were going"],
    });
  });

  it("has the forms of «be»", () => {
    expect(table("be").presentSimple).toEqual(["am", "is", "are"]);
    expect(row("be")).toEqual(["be", "is*", "was / were*", "been*", "being"]);
  });

  it("marks each form that the rule does not give", () => {
    expect(row("go")).toEqual(["go", "goes", "went*", "gone*", "going"]);
    expect(row("walk")).toEqual(["walk", "walks", "walked", "walked", "walking"]);
    expect(row("like")).toEqual(["like", "likes", "liked", "liked", "liking*"]);
    expect(row("try")).toEqual(["try", "tries*", "tried*", "tried*", "trying"]);
    expect(row("stop")).toEqual(["stop", "stops", "stopped*", "stopped*", "stopping*"]);
    expect(row("watch")).toEqual(["watch", "watches", "watched", "watched", "watching"]);
  });

  it("has two sets of forms of «lie», each with its meanings", () => {
    const sets = englishSets("lie", verbs);
    expect(sets.map((set) => [set.table.past[0], set.table.participle[0]])).toEqual(
      expect.arrayContaining([
        ["lay", "lain"],
        ["lied", "lied"],
      ]),
    );
    expect(sets).toHaveLength(2);
    expect(sets.every((set) => set.meanings.length > 0)).toBe(true);
  });

  it("gives the verb of «to go» and no set for an unknown verb", () => {
    expect(englishSets("to go", verbs)[0]!.table.base).toEqual(["go"]);
    expect(englishSets("frobnicate", verbs)).toEqual([]);
    expect(englishSets("constructor", verbs)).toEqual([]);
  });
});

describe("englishSets", () => {
  const set = (forms: EnglishEntry["forms"]): EnglishEntry => ({
    meanings: [],
    source: "wiktionary",
    forms,
  });

  it("names the forms that no source has", () => {
    const group = {
      sing: [set({ third: ["sings"], past: [null], participle: [null], ing: ["singing"] })],
    };
    expect(englishSets("sing", group)[0]!.missing).toBe("past; past participle");
  });

  it("keeps a form that does not exist out of the row and the cards", () => {
    const none = { third: ["-"], past: ["-"], participle: ["-"], ing: ["-"] };
    const [beware] = englishSets("beware", { beware: [set(none)] });
    expect(beware!.missing).toBe("");
    expect(row("beware", beware!.table as EnglishTable)).toEqual(["beware"]);
    expect(beware!.table.presentContinuous).toEqual(["-", "-", "-"]);
    expect(beware!.table.presentSimple).toEqual(["beware", "-"]);
  });
});

describe("regularTable", () => {
  it("keeps the other words of a verb after each form", () => {
    expect(regularTable("to get up")).toMatchObject({
      third: ["gets up"],
      past: ["geted up"],
      presentPerfect: ["have geted up", "has geted up"],
    });
  });
});

describe("principalParts", () => {
  it("gives the past and the past participle of a verb that does not follow the rule", () => {
    expect(principalParts("go", table("go"))).toEqual([
      { form: "went", irregular: true },
      { form: "gone", irregular: true },
    ]);
    expect(principalParts("show", table("show"))).toEqual([
      { form: "showed" },
      { form: "shown", irregular: true },
    ]);
    expect(principalParts("walk", table("walk"))).toBeUndefined();
  });
});

describe("markFrom", () => {
  it("leaves the auxiliary of a card out of the mark", () => {
    expect("has gone".slice(markFrom("presentPerfect", "has gone"))).toBe("gone");
    expect("has to".slice(markFrom("presentSimple", "has to"))).toBe("has to");
  });
});
