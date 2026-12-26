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
  singleForms,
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

/** The verbs with no table because the helper verb is not sure; all of the 500 have a sure one. */
const NO_SURE_HELPER: Record<PersonCode, string[]> = { fr: [], de: [] };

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
    expect(table("fr", "aller").perfect).toEqual([
      "suis allé(e)",
      "es allé(e)",
      "est allé(e)",
      "sommes allé(e)s",
      "êtes allé(e)(s)",
      "sont allé(e)s",
    ]);
    expect(table("fr", "aller").participle).toEqual(["allé"]);
  });

  it("gives both French genders, in full words where brackets would give a wrong one", () => {
    // The sample has no «asseoir»: the forms of «prendre» with its participle.
    const [prendre] = VERBS.fr.prendre!;
    const entry = { ...prendre!, forms: { ...prendre!.forms, participle: ["assis"] } };
    const [sit] = personSets("fr", "se asseoir", { asseoir: [entry] });
    expect(sit).not.toHaveProperty("unsure");
    expect(sit!.table.perfect?.slice(2, 5)).toEqual([
      "s'est assis(e)",
      "nous sommes assis(es)",
      "vous êtes assis / assise(s)",
    ]);
    // «se devoir» has no button: its forms show the rule for «dû».
    expect(table("fr", "se devoir").perfect?.slice(2, 5)).toEqual([
      "s'est dû / due",
      "nous sommes dus / dues",
      "vous êtes dû / due / dus / dues",
    ]);
  });

  it("shows both German helper verbs where both are in use", () => {
    const ziehen = table("de", "ziehen");
    expect(ziehen.aux).toEqual(["haben / sein"]);
    expect(ziehen.perfect?.[0]).toBe("habe / bin gezogen");
    expect(ziehen.pluperfect?.[0]).toBe("hatte / war gezogen");
    // Neither the head nor a past is marked as irregular for the second helper.
    const regular = regularTable("de", "starten", table("de", "starten"));
    for (const row of ["aux", "perfect", "pluperfect"])
      expect(regular?.[row]).toEqual(table("de", "starten")[row]);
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

  it("takes the German helper verb of the meaning, where a verb of the 500 names both", () => {
    const both = Object.keys(VERBS.de).filter((verb) =>
      VERBS.de[verb]!.some(({ aux = [] }) => aux.includes("haben") && aux.includes("sein")),
    );
    const pasts = both.map((verb) => {
      const found = personSets("de", verb, VERBS.de).map((one) => `${one.table.perfect![0]}`);
      return [verb, [...new Set(found)].join(", ")];
    });
    expect(Object.fromEntries(pasts)).toEqual({
      liegen: "habe gelegen",
      stehen: "habe gestanden",
      treten: "habe / bin getreten",
      ziehen: "habe / bin gezogen",
      bekommen: "habe bekommen",
      fahren: "bin gefahren",
      verlaufen: "bin verlaufen",
      stoßen: "habe / bin gestoßen",
      brechen: "habe / bin gebrochen",
      starten: "habe / bin gestartet",
      fliehen: "bin geflohen",
      hängen: "habe gehangen, habe gehängt",
      sitzen: "habe gesessen",
      unterliegen: "habe / bin unterlegen, habe / bin untergelegen",
      antreten: "habe / bin angetreten",
      landen: "bin gelandet",
      scheiden: "habe / bin geschieden",
      eingehen: "bin eingegangen",
      fliegen: "bin geflogen",
      passieren: "bin passiert",
      stürzen: "habe / bin gestürzt",
      treiben: "habe / bin getrieben",
      unterstehen: "habe unterstanden, habe untergestanden",
      zurückziehen: "habe / bin zurückgezogen",
      // To translate takes «haben»; to cross over takes both.
      übersetzen: "habe übersetzt, habe / bin übergesetzt",
      rücken: "habe / bin gerückt",
    });
  });

  it("gives no table to a German verb that names both helpers and is on no list", () => {
    const [one] = personSets("de", "biegen", { biegen: VERBS.de.ziehen! });
    expect(one).toMatchObject({ unsure: "helper" });
    // A reflexive verb always takes «haben».
    expect(set("de", "sich ziehen")).toMatchObject({ unsure: "pronoun" });
  });

  it("adds the «-e» of a «du» imperative where the present keeps the vowel", () => {
    for (const [verb, du] of [
      ["anbieten", "biete an"],
      ["fertigen", "fertige"],
      ["ankündigen", "kündige an"],
      ["sich entscheiden", "entscheide dich"],
      ["treten", "tritt"],
      ["abhalten", "halt ab"],
    ])
      expect(table("de", verb!).imperative?.[0]).toBe(du);
    // The first word of «einrichten» and «einladen»: the prefix stands after it.
    for (const [verb, du] of [
      ["einrichten", "richte"],
      ["einladen", "lad"],
    ])
      expect(`${table("de", verb!).imperative?.[0]}`.split(" ")[0]).toBe(du);
    // Each of the 500 verbs with such a stem and no «-e» changes its vowel in «du».
    const without = Object.keys(VERBS.de).flatMap((verb) =>
      personSets("de", verb, VERBS.de).flatMap((one) => {
        const [du] = `${one.table.imperative![0]}`.split(" ");
        return /(?:d|t|ig|(?:ch|[^aeiouäöürlhmn])[mn])$/.test(du!) ? [`${verb}: ${du}`] : [];
      }),
    );
    expect([...new Set(without)]).toEqual([
      "treten: tritt",
      "gelten: gilt",
      "vertreten: vertritt",
      "antreten: tritt",
      "auftreten: tritt",
      "abhalten: halt",
      "einladen: lad",
    ]);
  });

  it("shows no imperative where the source says there is none", () => {
    expect(table("de", "wollen").imperative).toEqual(["-", "-", "-", "-"]);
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
    expect(table("fr", "se lever").perfect?.[5]).toBe("se sont levé(e)s");
    expect(table("fr", "se permettre").perfect?.[5]).toBe("se sont permis");
  });

  it("is sure of a French participle only for a listed verb", () => {
    for (const verb of ["se lever", "se prendre", "se permettre"])
      expect(set("fr", verb)).not.toHaveProperty("unsure");
    for (const verb of ["se dire", "se devoir", "se couper", "se apprendre"])
      expect(set("fr", verb)).toMatchObject({ unsure: "pronoun" });
    expect(table("fr", "se servir").perfect?.[5]).toBe("se sont servi(e)s");
  });

  it("gives each agreeing past with «être» of the 500 verbs both genders", () => {
    const { exampleForms, find } = VERB_LANGUAGES.fr;
    const unchanged = new Set<string>();
    const verbs = Object.keys(VERBS.fr);
    for (const verb of [...verbs, ...verbs.map((one) => `se ${one}`)])
      for (const { table: forms, unsure } of personSets("fr", verb, VERBS.fr)) {
        if (unsure) continue;
        for (const row of ["perfect", "pluperfect"])
          for (const [i, form] of forms[row]!.entries()) {
            if (
              !/(?:suis|es|est|sommes|êtes|sont|étais|était|étions|étiez|étaient) /.test(`${form}`)
            )
              continue;
            if (!/[(/]/.test(`${form}`)) {
              unchanged.add(verb);
              continue;
            }
            // A sentence with either gender is found.
            const single = singleForms("fr", `${form}`);
            expect(single.length, `${verb}: ${form}`).toBeGreaterThan(i === 4 ? 2 : 1);
            expect(exampleForms(forms, row)).toEqual(expect.arrayContaining(single));
            for (const one of single) expect(find(`Oui, ${one}.`, one, row)).not.toBeNull();
          }
      }
    // Here «se» says «to whom», so the participle stays as it is.
    expect([...unchanged]).toEqual(
      "permettre demander parler acheter souhaiter attribuer rappeler succéder payer interdire convenir suffire survivre promettre"
        .split(" ")
        .map((verb) => `se ${verb}`),
    );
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
    expect(table("fr", "se lever").perfect?.[1]).toBe("t'es levé(e)");
  });

  it("compares a form with the table of the regular model", () => {
    const model = regularTable("fr", "aller", table("fr", "aller"));
    expect(model?.present?.[0]).toBe("alle");
    expect(model?.perfect?.[0]).toBe("suis allé(e)");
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

describe("the single forms of a cell", () => {
  it("are one for each helper verb and each gender", () => {
    expect(singleForms("de", "habe / bin gezogen")).toEqual(["habe gezogen", "bin gezogen"]);
    expect(singleForms("fr", "suis allé(e)")).toEqual(["suis allé", "suis allée"]);
    expect(singleForms("fr", "vous êtes allé(e)(s)")).toEqual([
      "vous êtes allé",
      "vous êtes allés",
      "vous êtes allée",
      "vous êtes allées",
    ]);
    expect(singleForms("fr", "êtes assis / assise(s)")).toEqual([
      "êtes assis",
      "êtes assise",
      "êtes assises",
    ]);
    expect(singleForms("fr", "est dû / due")).toEqual(["est dû", "est due"]);
  });

  it("are what the Tutor reads and a German sentence can have", () => {
    const { formsText, exampleForms, find } = VERB_LANGUAGES.de;
    const forms = table("de", "ziehen");
    expect(formsText(forms, "perfect")).toContain("ich: habe gezogen, ich: bin gezogen, du: ");
    for (const sentence of ["Ich habe den Wagen gezogen.", "Ich bin nach Bonn gezogen."])
      expect(exampleForms(forms, "perfect").some((form) => find(sentence, form, "perfect"))).toBe(
        true,
      );
    expect(VERB_LANGUAGES.fr.formsText(table("fr", "aller"), "perfect")).toContain(
      "je: suis allé, je: suis allée, tu: ",
    );
  });
});
