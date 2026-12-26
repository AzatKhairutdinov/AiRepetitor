import { describe, expect, it } from "vitest";
import { PLAYBOOK_CHECKS } from "../../playbook.generated.ts";
import { reviewRight } from "./correction.ts";

/** The right form with its marked words in brackets, or nothing. */
function marked(answer: string, corrected: string, language = "es", spoken = false) {
  const said = { text: answer, spoken };
  return reviewRight(said, "", language, { corrected })
    .correction?.map((part) => (part.changed ? `[${part.text}]` : part.text))
    .join("");
}
const heard = (answer: string, corrected: string, language = "es") =>
  marked(answer, corrected, language, true);

describe("reviewRight", () => {
  it("gives the right form in parts, with an added word marked", () => {
    const said = { text: "me gusta tinte de color rojo", spoken: false };
    const corrected = "Me gusta el tinte de color rojo.";
    expect(reviewRight(said, "", "es", { corrected }).correction).toEqual([
      { text: "Me gusta ", changed: false },
      { text: "el", changed: true },
      { text: " tinte de color rojo.", changed: false },
    ]);
  });

  it("marks a word with one or two other letters", () => {
    expect(marked("tengo un casa blanca", "Tengo una casa blanca.")).toBe(
      "Tengo [una] casa blanca.",
    );
    expect(marked("ayer comimos paela", "Ayer comimos paella.")).toBe("Ayer comimos [paella].");
    expect(marked("je vois le ami", "Je vois l'ami.", "fr")).toBe("Je vois [l']ami.");
  });

  it("marks a word next to words that are only removed", () => {
    expect(marked("I am go to school", "I go to school.", "en")).toBe("I [go] to school.");
    expect(marked("voy a a casa", "Voy a casa.")).toBe("Voy a [casa].");
    expect(marked("tengo un perro perro", "Tengo un perro.")).toBe("Tengo un [perro].");
  });

  it.each([
    ["es", "dónde está la manta", "¿Dónde está la manta?"],
    ["es", "tengo 21 años", "Tengo veintiún años."],
    ["zh", "我喜欢茶", "我喜欢茶。"],
    ["ja", "はい、そうです", "はいそうです。"],
    ["sr", "volim kafu", "Волим кафу."],
  ])("finds no slip in capitals, punctuation or script (%s: %s)", (language, answer, right) => {
    expect(marked(answer, right, language)).toBeUndefined();
    expect(heard(answer, right, language)).toBeUndefined();
  });

  it("finds a missing accent in a typed answer only", () => {
    expect(marked("si, claro", "Sí, claro.")).toBe("[Sí], claro.");
    expect(heard("si claro", "Sí, claro.")).toBeUndefined();
    // Another slip of a said answer does not mark the accent.
    expect(heard("si quiero un manzana", "Sí, quiero una manzana.")).toBe(
      "Sí, quiero [una] manzana.",
    );
  });

  it("keeps the marks of Japanese and the letters of Serbian in a said answer", () => {
    expect(heard("かっこうです", "がっこうです。", "ja")).toBe("[が]っこうです。");
    expect(heard("volim caj", "Volim čaj.", "sr")).toBe("Volim [čaj].");
  });

  it("compares Chinese and Japanese character by character", () => {
    expect(marked("我昨天去商店", "我昨天去了商店。", "zh")).toBe("我昨天去[了]商店。");
    expect(marked("私学生です", "私は学生です。", "ja")).toBe("私[は]学生です。");
  });

  it("gives Serbian in Latin, whatever script the model wrote", () => {
    expect(marked("ja volim kafa", "Ја волим кафу.", "sr")).toBe("Ja volim [kafu].");
    expect(marked("Ја волим кафа", "Ja volim kafu.", "sr")).toBe("Ja volim [kafu].");
  });

  it("takes no form that rewrites the answer", () => {
    expect(marked("yo querer ir casa", "Me gustaría volver a mi hogar.")).toBeUndefined();
    expect(marked("casa grande", "La casa es muy grande.")).toBeUndefined();
    expect(marked("casa grande", "La casa es grande.")).toBe("[La] casa [es] grande.");
    // Three words are not more than a third of nine.
    expect(
      marked(
        "mañana voy con mi hermana al cine del centro",
        "Mañana yo voy a ir con mi hermana al cine del centro.",
      ),
    ).toBe("Mañana [yo] voy [a] [ir] con mi hermana al cine del centro.");
  });

  it("says when the sample says what the answer says", () => {
    const review = (text: string, spoken = false) =>
      reviewRight({ text, spoken }, "Sí, claro.", "es", {});
    expect(review("sí claro")).toEqual({ sameAsAnswer: true });
    expect(review("si claro", true)).toEqual({ sameAsAnswer: true });
    expect(review("si claro")).toEqual({});
    expect(review("claro que sí")).toEqual({});
  });

  it("gives a reason that is one short line of plain Russian", () => {
    const note = (reason: string, corrected = "Tengo una casa.") =>
      reviewRight({ text: "tengo un casa", spoken: false }, "", "es", {
        corrected,
        reason,
        checks: PLAYBOOK_CHECKS,
      }).note;
    expect(note(" Слово «casa» женского рода. ")).toBe("Слово «casa» женского рода.");
    expect(note("Слово «casa» женского рода.\nНужно «una».")).toBeUndefined();
    expect(note(`${"Очень ".repeat(20)}длинно.`)).toBeUndefined();
    expect(note("Casa is feminine.")).toBeUndefined();
    expect(note("Данный род неверный.")).toBeUndefined();
    // No reason without a right form.
    expect(note("Слово «casa» женского рода.", "Tengo un casa.")).toBeUndefined();
  });
});
