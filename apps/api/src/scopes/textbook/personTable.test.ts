import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

import type { RowsGroup } from "@airepetitor/formats/verbs";
import { describe, expect, it } from "vitest";

import {
  firstPersonForm,
  PERSON_RULES,
  type PersonCode,
  personSets,
  regularTable,
} from "./personTable.ts";
import { VERB_LANGUAGES } from "./verbLanguages.ts";

// The 500 most frequent verbs of each language, in the order of their frequency, each with its sets
// of forms as `scripts/build-verbs.ts --sample` writes them. Each file holds the credits of the list
// and the forms.
const read = (language: PersonCode) => {
  const data = readFileSync(`${import.meta.dirname}/frequentVerbs.${language}.json.gz`);
  return (JSON.parse(gunzipSync(data).toString()) as { verbs: RowsGroup }).verbs;
};
const VERBS = { fr: read("fr"), de: read("de") };

const set = (language: PersonCode, verb: string) => personSets(language, verb, VERBS[language])[0]!;
const table = (language: PersonCode, verb: string) => set(language, verb).table;

/** The verbs that the sources give no full table; the decision record names them (ADR 0056). */
const GAPS: Record<PersonCode, string[]> = {
  fr: ["voilà: no table"],
  de: ["weiterempfehlen: no table", "eingeweiht: no table"],
};

/** The verbs that take «haben» or «sein» by the meaning, so no button (ADR 0056). */
const NO_SURE_HELPER: Record<PersonCode, string[]> = {
  fr: [],
  de: [
    "treten",
    "ziehen",
    "stoßen",
    "brechen",
    "starten",
    "unterliegen",
    "antreten",
    "scheiden",
    "stürzen",
    "treiben",
    "unterstehen",
    "zurückziehen",
    "übersetzen",
    "rücken",
  ],
};

/**
 * The verbs with a cell where the two sources give different forms, so no button until a person
 * puts the right form (ADR 0056).
 */
const DISAGREEMENTS: Record<PersonCode, string[]> = {
  fr: [
    "dire: Impératif (vous): «dites» и «disez»",
    "inclure: Participes (passé): «inclus» и «inclu»",
  ],
  de: [
    "führen: Konjunktiv II (er / sie / es): «führte» и «führe»",
    "gelten: Imperativ (du): «gilt» и «gelte»",
    "fallen: Imperativ (du): «fall» и «gefallen»",
    "entfallen: Imperativ (du): «entfall» и «entgefallen»",
  ],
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

    it("lists each of the 500 verbs that the sources differ on", () => {
      const differing = listed.flatMap((verb) =>
        personSets(language, verb, VERBS[language]).flatMap((one) =>
          one.differs ? [`${verb}: ${one.differs}`] : [],
        ),
      );
      expect(differing).toEqual(DISAGREEMENTS[language]);
    });

    it("lists each of the 500 verbs with no sure helper verb", () => {
      const unsure = listed.filter((verb) =>
        personSets(language, verb, VERBS[language]).some((one) => one.unsure === "helper"),
      );
      expect(unsure).toEqual(NO_SURE_HELPER[language]);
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
      "freue dich",
      "freuen wir uns",
      "freut euch",
      "freuen Sie sich",
    ]);
  });

  it("puts the pronoun of a separable verb before the prefix in the imperative", () => {
    expect(table("de", "sich anschließen").imperative).toEqual([
      "schließ dich an",
      "schließen wir uns an",
      "schließt euch an",
      "schließen Sie sich an",
    ]);
  });

  it("is sure of a German reflexive verb only when its pronoun is surely «mich»", () => {
    for (const verb of ["sich freuen", "sich setzen", "sich anschließen"])
      expect(set("de", verb)).not.toHaveProperty("unsure");
    for (const verb of ["sich vorstellen", "sich verschaffen"])
      expect(set("de", verb)).toMatchObject({ unsure: "pronoun" });
    expect(set("de", "vorstellen")).not.toHaveProperty("unsure");
  });

  it("takes the German helper verb of the main use, where a verb names both", () => {
    for (const [verb, past] of [
      ["bekommen", "habe bekommen"],
      ["sitzen", "habe gesessen"],
      ["fahren", "bin gefahren"],
      ["gehen", "bin gegangen"],
    ]) {
      expect(table("de", verb!).perfect?.[0]).toBe(past);
      expect(set("de", verb!)).not.toHaveProperty("unsure");
    }
    for (const verb of ["ziehen", "treiben"])
      expect(set("de", verb)).toMatchObject({ unsure: "helper" });
    // A reflexive verb always takes «haben».
    expect(set("de", "sich ziehen")).toMatchObject({ unsure: "pronoun" });
  });

  it("keeps the French participle where the pronoun says «to whom»", () => {
    for (const [verb, participle] of [
      ["se parler", "parlé"],
      ["se succéder", "succédé"],
      ["se demander", "demandé"],
      ["se rappeler", "rappelé"],
      ["se interdire", "interdit"],
      ["se souhaiter", "souhaité"],
    ])
      expect(table("fr", verb!).perfect?.[5]).toBe(`se sont ${participle}`);
    expect(table("fr", "se lever").perfect?.[5]).toBe("se sont levés");
  });

  it("is sure of a French participle only for a listed verb, or one that never changes", () => {
    for (const verb of ["se lever", "se prendre"])
      expect(set("fr", verb)).not.toHaveProperty("unsure");
    for (const verb of ["se dire", "se devoir", "se couper"])
      expect(set("fr", verb)).toMatchObject({ unsure: "pronoun" });
    const [participle] = table("fr", "prendre").participle!;
    expect(table("fr", "se prendre").perfect?.[5]).toBe(`se sont ${participle}`);
  });

  it("gives the «я» form of «Словарь» as the table has it", () => {
    const first = (language: PersonCode, verb: string) =>
      firstPersonForm(language, verb, table(language, verb));
    expect(first("fr", "aller")).toEqual({ form: "je vais", irregular: true });
    expect(first("fr", "avoir")).toEqual({ form: "j'ai", irregular: true });
    expect(first("fr", "se lever")).toEqual({ form: "je me lève", irregular: true });
    expect(first("de", "sich freuen")).toEqual({ form: "ich freue mich", irregular: false });
    expect(first("fr", "parler")).toBeUndefined();
    expect(first("de", "machen")).toBeUndefined();
  });

  it("adds the pronouns of a reflexive verb", () => {
    expect(table("fr", "se lever").present?.[0]).toBe("me lève");
    expect(table("fr", "se lever").perfect?.[1]).toBe("t'es levé");
  });

  it("compares a form with the table of the regular model", () => {
    const model = regularTable("fr", "aller", table("fr", "aller"));
    expect(model?.present?.[0]).toBe("alle");
    expect(model?.perfect?.[0]).toBe("suis allé");
  });

  it("takes as regular the German forms that follow the rule", () => {
    // The imperative with and without «e», «-nn-» and «-mm-» stems, «-ieln» and «-eln».
    for (const verb of ["machen", "bauen", "sich freuen", "spielen", "sammeln"]) {
      const model = regularTable("de", verb, table("de", verb));
      expect(model?.present).toEqual(table("de", verb).present);
      expect(model?.imperative).toEqual(table("de", verb).imperative);
    }
    expect(regularTable("de", "kommen", table("de", "kommen"))?.present).toEqual(
      table("de", "kommen").present,
    );
  });
});

describe("a form in the sentence of an example", () => {
  it("is found where a German sentence splits it, with the whole form and the verb to mark", () => {
    const { find } = VERB_LANGUAGES.de;
    expect(find("Ich habe das Buch gekauft.", "habe gekauft", "perfect")).toEqual({
      index: 18,
      0: "gekauft",
      whole: "habe gekauft",
    });
    expect(find("Ich habe das Buch.", "habe gekauft", "perfect")).toBeNull();
    expect(find("Ich habe gekauft.", "habe gekauft", "perfect")?.[0]).toBe("habe gekauft");
  });
});
