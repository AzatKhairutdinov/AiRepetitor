import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

import type { SourceEntry, VerbGroup } from "@airepetitor/formats/verbs";
import { describe, expect, it } from "vitest";

import { type VerbTable, firstPersonForm, regularTable, spanishSets } from "./spanishTable.ts";

// The 500 most frequent verbs, in the order of their frequency, each with its sets of forms as
// `scripts/build-verbs.ts --sample` wrote them. The file holds the credits of the list and the forms.
const data = readFileSync(`${import.meta.dirname}/frequentVerbs.es.json.gz`);
const { verbs } = JSON.parse(gunzipSync(data).toString()) as { verbs: VerbGroup };
const listed = Object.keys(verbs);

describe("the tables of the most frequent Spanish verbs", () => {
  it("has a full table for each of the 500 verbs", () => {
    expect(listed).toHaveLength(500);
    const notFull = listed.flatMap((verb) => {
      const sets = spanishSets(verb, verbs);
      if (!sets.length) return [`${verb}: no table`];
      return sets.flatMap((set) => (set.missing ? [`${verb}: ${set.missing}`] : []));
    });
    expect(notFull).toEqual([]);
  });

  it("has the forms of «conducir»", () => {
    const [set] = spanishSets("conducir", verbs);
    expect(set!.table).toEqual({
      gerund: ["conduciendo"],
      participle: ["conducido"],
      present: ["conduzco", "conduces", "conduce", "conducimos", "conducís", "conducen"],
      perfect: [
        "he conducido",
        "has conducido",
        "ha conducido",
        "hemos conducido",
        "habéis conducido",
        "han conducido",
      ],
      preterite: ["conduje", "condujiste", "condujo", "condujimos", "condujisteis", "condujeron"],
      imperfect: ["conducía", "conducías", "conducía", "conducíamos", "conducíais", "conducían"],
      pluperfect: [
        "había conducido",
        "habías conducido",
        "había conducido",
        "habíamos conducido",
        "habíais conducido",
        "habían conducido",
      ],
      future: ["conduciré", "conducirás", "conducirá", "conduciremos", "conduciréis", "conducirán"],
      conditional: [
        "conduciría",
        "conducirías",
        "conduciría",
        "conduciríamos",
        "conduciríais",
        "conducirían",
      ],
      subjunctivePresent: [
        "conduzca",
        "conduzcas",
        "conduzca",
        "conduzcamos",
        "conduzcáis",
        "conduzcan",
      ],
      subjunctiveImperfect: [
        "condujera",
        "condujeras",
        "condujera",
        "condujéramos",
        "condujerais",
        "condujeran",
      ],
      imperative: ["conduce", "conduzca", "conduzcamos", "conducid", "conduzcan"],
    });
  });

  const PONERSE = {
    gerund: ["poniéndose"],
    participle: ["puesto"],
    present: ["me pongo", "te pones", "se pone", "nos ponemos", "os ponéis", "se ponen"],
    perfect: [
      "me he puesto",
      "te has puesto",
      "se ha puesto",
      "nos hemos puesto",
      "os habéis puesto",
      "se han puesto",
    ],
    imperative: ["ponte", "póngase", "pongámonos", "poneos", "pónganse"],
  };

  it("has the forms of «ponerse»", () => {
    const sets = spanishSets("ponerse", verbs);
    expect(sets).toHaveLength(1);
    expect(sets[0]!.table).toMatchObject(PONERSE);
    expect(sets[0]!.missing).toBe("");
  });

  it("adds the pronouns to «poner» for a verb with no table of its own", () => {
    const poner = verbs.poner!;
    expect(spanishSets("ponerse", { poner })[0]!.table).toMatchObject(PONERSE);
  });

  const entry = (cells: Partial<SourceEntry["cells"]>): SourceEntry => ({
    meanings: ["to rain"],
    source: "wiktionary",
    cells: { ...verbs.hablar![0]!.cells, ...cells },
  });

  it("names the forms that are not known", () => {
    const table = entry({
      present: [null, null, "habla", "hablamos", "habláis", "hablan"],
      imperative: [null, null, null, null, null],
    });
    expect(spanishSets("hablar", { hablar: [table] })[0]!.missing).toBe(
      "Presente (yo, tú); Imperativo",
    );
  });

  it("keeps a form that does not exist as a dash in the compound tenses too", () => {
    const rain = entry({
      present: ["-", "-", "llueve", "-", "-", "-"],
      imperfect: ["-", "-", "llovía", "-", "-", "-"],
      participle: ["llovido"],
    });
    const [set] = spanishSets("llover", { llover: [rain] });
    expect(set!.table.perfect).toEqual(["-", "-", "ha llovido", "-", "-", "-"]);
    expect(set!.missing).toBe("");
  });

  it("has one set for two entries with the same forms", () => {
    const first = entry({});
    const second = { ...entry({}), meanings: ["to talk"] };
    const sets = spanishSets("hablar", { hablar: [first, second] });
    expect(sets).toHaveLength(1);
    expect(sets[0]!.meanings).toEqual(["to rain", "to talk"]);
  });

  it("has no set for a verb that the file does not hold", () => {
    expect(spanishSets("toString", verbs)).toEqual([]);
  });
});

describe("the regular model of a verb", () => {
  const tableOf = (verb: string): VerbTable => spanishSets(verb, verbs)[0]!.table;

  /** The forms of a verb that the model does not give, by row. */
  const irregular = (verb: string) => {
    const regular = regularTable(verb)!;
    return Object.fromEntries(
      Object.entries(tableOf(verb)).flatMap(([row, forms]) => {
        const other = forms.filter((form, i) => form !== regular[row as keyof VerbTable][i]);
        return other.length ? [[row, other]] : [];
      }),
    );
  };

  it.each(["hablar", "comer", "vivir", "cambiar", "levantarse", "meterse", "quedarse"])(
    "gives each form of the regular verb «%s»",
    (verb) => expect(irregular(verb)).toEqual({}),
  );

  it("differs from «conducir» in its irregular forms only", () => {
    expect(irregular("conducir")).toEqual({
      present: ["conduzco"],
      preterite: ["conduje", "condujiste", "condujo", "condujimos", "condujisteis", "condujeron"],
      subjunctivePresent: [
        "conduzca",
        "conduzcas",
        "conduzca",
        "conduzcamos",
        "conduzcáis",
        "conduzcan",
      ],
      subjunctiveImperfect: [
        "condujera",
        "condujeras",
        "condujera",
        "condujéramos",
        "condujerais",
        "condujeran",
      ],
      imperative: ["conduzca", "conduzcamos", "conduzcan"],
    });
  });

  it("differs by a change of stress, also of a verb with «se»", () => {
    expect(irregular("enviar").present).toEqual(["envío", "envías", "envía", "envían"]);
    expect(irregular("sentarse").imperative).toEqual(["siéntate", "siéntese", "siéntense"]);
  });

  it("puts no accent on a form of one syllable", () => {
    expect(regularTable("ver")!.preterite).toEqual([
      "vi",
      "viste",
      "vio",
      "vimos",
      "visteis",
      "vieron",
    ]);
    // Two vowels of two syllables keep the accent.
    expect(regularTable("reír")!.preterite[0]).toBe("reí");
  });

  it("keeps the words after the infinitive, and has no model for another word", () => {
    expect(regularTable("darse cuenta")!.present[0]).toBe("me do cuenta");
    expect(regularTable("darse cuenta")!.imperative[0]).toBe("date cuenta");
    expect(regularTable("manta")).toBeUndefined();
  });

  it("gives «Словарь» the «я» form only when there is a form to learn", () => {
    expect(firstPersonForm("conducir", tableOf("conducir"))).toEqual({
      form: "yo conduzco",
      irregular: true,
    });
    expect(firstPersonForm("hablar", tableOf("hablar"))).toBeUndefined();
    // A verb with «se» always shows it, and says whether it follows the rule.
    expect(firstPersonForm("levantarse", tableOf("levantarse"))).toEqual({
      form: "me levanto",
      irregular: false,
    });
    expect(firstPersonForm("sentarse", tableOf("sentarse"))).toEqual({
      form: "me siento",
      irregular: true,
    });
    expect(firstPersonForm("llover", { ...tableOf("hablar"), present: ["-"] })).toBeUndefined();
  });
});
