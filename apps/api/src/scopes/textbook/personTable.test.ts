import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

import type { RowsGroup } from "@airepetitor/formats/verbs";
import { describe, expect, it } from "vitest";

import { PERSON_RULES, type PersonCode, personSets, regularTable } from "./personTable.ts";

// The 500 most frequent verbs of each language, in the order of their frequency, each with its sets
// of forms as `scripts/build-verbs.ts --sample` writes them. Each file holds the credits of the list
// and the forms.
const read = (language: PersonCode) => {
  const data = readFileSync(`${import.meta.dirname}/frequentVerbs.${language}.json.gz`);
  return (JSON.parse(gunzipSync(data).toString()) as { verbs: RowsGroup }).verbs;
};
const VERBS = {
  fr: read("fr"),
  de: read("de"),
  it: read("it"),
  pt: read("pt"),
  tr: read("tr"),
};

const set = (language: PersonCode, verb: string) => personSets(language, verb, VERBS[language])[0]!;
const table = (language: PersonCode, verb: string) => set(language, verb).table;

/** The verbs that the sources give no full table; the decision record names them (ADR 0052). */
const GAPS: Record<PersonCode, string[]> = {
  fr: ["voilà: no table"],
  de: ["weiterempfehlen: no table", "eingeweiht: no table"],
  it: ["dimmi: no table"],
  pt: [],
  tr: [],
};

describe.each(Object.keys(GAPS) as PersonCode[])(
  "the tables of the most frequent verbs: %s",
  (language) => {
    const listed = Object.keys(VERBS[language]);

    it("lists each of the 500 verbs that has a gap", () => {
      expect(listed).toHaveLength(500);
      const notFull = listed.flatMap((verb) => {
        const sets = personSets(language, verb, VERBS[language]);
        if (!sets.length) return [`${verb}: no table`];
        return sets.flatMap((one) => (one.missing ? [`${verb}: ${one.missing}`] : []));
      });
      expect(notFull).toEqual(GAPS[language]);
    });

    it("has a cell for each person of each tense", () => {
      const { tenses, persons, imperative, head } = PERSON_RULES[language];
      const [first] = listed;
      const forms = table(language, first!);
      for (const [row] of tenses)
        expect(forms[row]).toHaveLength((row === "imperative" ? imperative : persons).length);
      for (const [, row] of head) expect(forms[row]).toHaveLength(1);
    });
  },
);

describe("the shape of each language", () => {
  it("makes the French past with the helper verb of the verb", () => {
    expect(table("fr", "aller").present).toEqual(["vais", "vas", "va", "allons", "allez", "vont"]);
    expect(table("fr", "aller").perfect?.slice(0, 4)).toEqual([
      "suis allé",
      "es allé",
      "est allé",
      "sommes allés",
    ]);
  });

  it("makes the German future and the polite imperative", () => {
    const freuen = table("de", "sich freuen");
    expect(freuen.present?.slice(0, 2)).toEqual(["freue mich", "freust dich"]);
    expect(freuen.perfect?.[0]).toBe("habe mich gefreut");
    expect(freuen.future?.[0]).toBe("werde mich freuen");
    expect(freuen.imperative).toEqual([
      "freu dich",
      "freuen wir uns",
      "freut euch",
      "freuen Sie sich",
    ]);
  });

  it("gives no table to a German verb whose pronoun can be «mir»", () => {
    expect(personSets("de", "sich vorstellen", VERBS.de)).toEqual([]);
  });

  it("writes the Italian past with «essere» and a plural participle", () => {
    expect(table("it", "andare").perfect).toEqual([
      "sono andato",
      "sei andato",
      "è andato",
      "siamo andati",
      "siete andati",
      "sono andati",
    ]);
    expect(table("it", "andare").imperative).toEqual([
      "vai",
      "vada",
      "andiamo",
      "andate",
      "vadano",
    ]);
  });

  it("has the Portuguese forms of the five persons of the imperative", () => {
    expect(table("pt", "fazer").imperative).toEqual(["faze", "faça", "façamos", "fazei", "façam"]);
    expect(table("pt", "fazer").pluperfect?.[0]).toBe("tinha feito");
  });

  it("has the Turkish forms of the four persons of the imperative and the infinitive", () => {
    expect(table("tr", "gitmek").imperative).toEqual(["git", "gitsin", "gidin", "gitsinler"]);
    expect(table("tr", "gitmek").infinitive).toEqual(["gitmek"]);
    expect(table("tr", "gitmek").aorist?.[0]).toBe("giderim");
  });

  it("makes a Turkish verb that no source has by the rules", () => {
    const [made] = personSets("tr", "vazgeçmek", {});
    expect(made).toMatchObject({ source: "rules", missing: "" });
    expect(made!.table.aorist?.[0]).toBe("vazgeçerim");
  });

  it("adds the pronouns of a reflexive verb", () => {
    expect(table("fr", "se lever").present?.[0]).toBe("me lève");
    expect(table("fr", "se lever").perfect?.[1]).toBe("t'es levé");
    expect(table("it", "lavarsi").imperative?.[0]).toBe("lavati");
    expect(table("pt", "levantar-se").imperative?.[0]).toBe("levanta-te");
    expect(table("pt", "levantar-se").pluperfect?.[0]).toBe("tinha me levantado");
  });

  it("compares a form with the table of the regular model", () => {
    const model = regularTable("fr", "aller", table("fr", "aller"));
    expect(model?.present?.[0]).toBe("alle");
    expect(model?.perfect?.[0]).toBe("suis allé");
  });
});
