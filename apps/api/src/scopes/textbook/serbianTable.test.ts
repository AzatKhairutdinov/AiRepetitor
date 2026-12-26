import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

import { NO_FORM, type SerbianGroup } from "@airepetitor/formats/verbs";
import { describe, expect, it } from "vitest";

import {
  serbianExampleForms,
  serbianFirstPersonForm,
  serbianRegularTable,
  serbianSets,
} from "./serbianTable.ts";

// The 500 most frequent verbs, each with its sets of forms as
// `scripts/build-verbs.ts --language sr --sample` wrote them. The file holds the credits of the list
// and the forms.
const data = readFileSync(`${import.meta.dirname}/frequentVerbs.sr.json.gz`);
const { verbs } = JSON.parse(gunzipSync(data).toString()) as { verbs: SerbianGroup };
const listed = Object.keys(verbs);

const tableOf = (verb: string) => serbianSets(verb, verbs)[0]!.table;

describe("the tables of the most frequent Serbian verbs", () => {
  it("has a full table for each of the 500 verbs", () => {
    expect(listed).toHaveLength(500);
    const notFull = listed.flatMap((verb) => {
      const sets = serbianSets(verb, verbs);
      if (!sets.length) return [`${verb}: no table`];
      return sets.flatMap((set) => (set.missing ? [`${verb}: ${set.missing}`] : []));
    });
    expect(notFull).toEqual([]);
  });

  it("has the forms and the pair of «raditi», with both genders", () => {
    const [set, ...others] = serbianSets("raditi", verbs);

    expect(others).toEqual([]);
    expect(set!.pair).toBe("uraditi");
    expect(set!.table).toEqual({
      present: ["radim", "radiš", "radi", "radimo", "radite", "rade"],
      perfect: [
        "radio/radila sam",
        "radio/radila si",
        "radio/radila je",
        "radili/radile smo",
        "radili/radile ste",
        "radili/radile su",
      ],
      future: ["radiću", "radićeš", "radiće", "radićemo", "radićete", "radiće"],
      conditional: [
        "radio/radila bih",
        "radio/radila bi",
        "radio/radila bi",
        "radili/radile bismo",
        "radili/radile biste",
        "radili/radile bi",
      ],
      imperative: ["radi", "radimo", "radite"],
    });
  });

  it("reads a verb in Cyrillic as the same verb", () => {
    expect(serbianSets("радити", verbs)).toEqual(serbianSets("raditi", verbs));
  });

  it("gives no pair to a verb whose sources name none", () => {
    expect(serbianSets("smeti", verbs)[0]).not.toHaveProperty("pair");
  });

  it("gives an Ekavian, Serbian partner", () => {
    const verbsWithPair = ["prenositi", "predviđati", "sprečavati", "prihvatiti"];

    expect(verbsWithPair.map((verb) => serbianSets(verb, verbs)[0]!.pair)).toEqual([
      "preneti",
      "predvideti",
      "sprečiti",
      "prihvatati",
    ]);
  });

  it("adds «se», which takes the place of «je»", () => {
    const [set] = serbianSets("sećati se", verbs);

    expect(set!.pair).toBe("setiti se");
    expect(set!.table.present[0]).toBe("sećam se");
    expect(set!.table.perfect.slice(0, 3)).toEqual([
      "sećao/sećala sam se",
      "sećao/sećala si se",
      "sećao/sećala se",
    ]);
    expect(set!.table.conditional[2]).toBe("sećao/sećala bi se");
  });

  it("writes the future of a verb on «-ći» in two words", () => {
    expect(tableOf("ići").future[0]).toBe("ići ću");
    expect(tableOf("jesti").future[0]).toBe("ješću");
  });

  it("has the fixed forms of «biti», «hteti» and «moći»", () => {
    expect(tableOf("biti").present).toEqual(["sam", "si", "je", "smo", "ste", "su"]);
    // «biti» that means «to beat» keeps its own forms.
    expect(serbianSets("biti", verbs)[1]!.table.present[0]).toBe("bijem");
    expect(tableOf("hteti").present[0]).toBe("hoću");
    expect(tableOf("moći").imperative).toEqual([NO_FORM, NO_FORM, NO_FORM]);
  });

  it("has an Ekavian imperative", () => {
    expect(tableOf("razumeti").imperative).toEqual(["razumej", "razumejmo", "razumejte"]);
  });

  it("makes a verb on «-irati» that the sources lack by its rule", () => {
    const [set] = serbianSets("kontaktirati", {});

    expect(set).toMatchObject({ source: "rule", missing: "" });
    expect(set!.table.present[0]).toBe("kontaktiram");
    expect(set!.table.perfect[0]).toBe("kontaktirao/kontaktirala sam");
    expect(serbianSets("zumbati", {})).toEqual([]);
  });

  it("gives the «я» form of the window when the verb must be learnt by heart", () => {
    expect(serbianFirstPersonForm("pisati", tableOf("pisati"))).toEqual({
      form: `ja ${tableOf("pisati").present[0]}`,
      irregular: true,
    });
    expect(serbianFirstPersonForm("raditi", tableOf("raditi"))).toBeUndefined();
    expect(serbianFirstPersonForm("sećati se", tableOf("sećati se"))).toEqual({
      form: "sećam se",
      irregular: false,
    });
  });

  it("compares with the model of the ending of the verb", () => {
    expect(serbianRegularTable("pisati", {}).present[0]).toBe("pisam");
    expect(serbianRegularTable("pokazivati", {}).present[0]).toBe("pokazujem");
    // A verb on «-ivati» whose «я» form ends in «-ivam» follows the rule of «-ati».
    expect(serbianRegularTable("plivati", { present: ["plivam"] }).present[1]).toBe("plivaš");
  });

  it("keeps the model of the participle of a verb with no model of the present", () => {
    const regular = serbianRegularTable("čuti", tableOf("čuti"));

    expect(regular.present[0]).toBe(NO_FORM);
    expect(regular.perfect[0]).toBe("čuo/čula sam");
    expect(regular.conditional[0]).toBe("čuo/čula bih");
    expect([tableOf("čuti").perfect, tableOf("čuti").conditional]).toEqual([
      regular.perfect,
      regular.conditional,
    ]);
  });

  it("finds in a sentence the participle without its helper", () => {
    expect(serbianExampleForms(tableOf("raditi"), "perfect").slice(0, 2)).toEqual([
      "radio",
      "radila",
    ]);
    expect(serbianExampleForms(tableOf("ići"), "future")[0]).toBe("ići");
  });
});
