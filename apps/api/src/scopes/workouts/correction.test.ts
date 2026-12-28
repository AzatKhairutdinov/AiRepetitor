import { describe, expect, it } from "vitest";
import { PLAYBOOK_CHECKS } from "../../playbook.generated.ts";
import { markedText, reviewRight } from "./correction.ts";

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

describe("markedText", () => {
  /** The fixes of a text, each as its number, the words of the Learner and the right ones. */
  const fixes = (text: string, corrected: string, language = "es") =>
    markedText(corrected, text, language)
      .parts.filter((p) => p.changed)
      .map((p) => [p.number, p.was, p.text]);

  it.each([
    ["a changed word", "Yo tener gato.", "Yo tengo gato.", [[1, "tener", "tengo"]]],
    ["an added word", "Me gusta tinte.", "Me gusta el tinte.", [[1, "tinte", "el tinte"]]],
    ["a removed word", "Voy a a casa.", "Voy a casa.", [[1, "a casa", "casa"]]],
    [
      "a removed last word",
      "Tengo un perro perro.",
      "Tengo un perro.",
      [[1, "perro perro", "perro"]],
    ],
    [
      "two changed words",
      "Yo tener un casa.",
      "Yo tengo una casa.",
      [
        [1, "tener", "tengo"],
        [2, "un", "una"],
      ],
    ],
    ["two words in one", "Voy a el parque.", "Voy al parque.", [[1, "a el", "al"]]],
    ["a word added on each side", "Casa.", "La casa roja.", [[1, "Casa", "La casa roja"]]],
  ])("gives %s as a fix with both forms", (_, text, corrected, expected) => {
    expect(fixes(text, corrected)).toEqual(expected);
  });

  it.each([
    ["a capital", "Er hat eine lampe.", "Er hat eine Lampe.", [[1, "lampe", "Lampe"]]],
    ["a comma", "Ich weiß dass er kommt.", "Ich weiß, dass er kommt.", [[1, "weiß", "weiß,"]]],
    ["a full stop", "Ich komme heute", "Ich komme heute.", [[1, "heute", "heute."]]],
    ["an opening mark", "Dónde está?", "¿Dónde está?", [[1, "Dónde", "¿Dónde"]]],
  ])("gives %s alone as a fix", (_, text, corrected, expected) => {
    expect(fixes(text, corrected)).toEqual(expected);
  });

  const order = "В немецком сказуемое стоит на втором месте: «hat er».";
  const moved = { was: "Gestern er hat", now: "Gestern hat er", reason: order };

  it("gives a moved word as one place, with the reason once", () => {
    const text = "Gestern er hat eine Lampe gekauft.";
    const corrected = "Gestern hat er eine Lampe gekauft.";
    expect(markedText(corrected, text, "de", [moved], PLAYBOOK_CHECKS).parts).toEqual([
      { text: "Gestern ", changed: false },
      { text: "hat er", changed: true, number: 1, was: "er hat", reason: order },
      { text: " eine Lampe gekauft.", changed: false },
    ]);
  });

  it("gives a word that moved over several words as one place", () => {
    const said = [{ was: "er hat heute keine Zeit", now: "er heute keine Zeit hat", reason: "" }];
    const corrected = "Weil er heute keine Zeit hat.";
    const { parts } = markedText(corrected, "Weil er hat heute keine Zeit.", "de", said);
    expect(parts.filter((p) => p.changed)).toEqual([
      { text: "heute keine Zeit hat", changed: true, number: 1, was: "hat heute keine Zeit" },
    ]);
  });

  it("keeps a place with its own fix apart from a longer fix that quotes it too", () => {
    const capital = "Существительные пишут с большой буквы.";
    const said = [
      { was: "Gestern er hat eine lampe", now: "Gestern hat er eine Lampe", reason: order },
      { was: "lampe", now: "Lampe", reason: capital },
    ];
    const text = "Gestern er hat eine lampe gekauft.";
    const corrected = "Gestern hat er eine Lampe gekauft.";
    const { parts } = markedText(corrected, text, "de", said, PLAYBOOK_CHECKS);
    expect(parts.filter((p) => p.changed).map((p) => [p.was, p.text, p.reason])).toEqual([
      ["er hat", "hat er", order],
      ["lampe", "Lampe", capital],
    ]);
  });

  it("keeps a short fix of another word off the place of an added word", () => {
    const article = "Перед этим словом нужен артикль.";
    const gender = "Слово «piso» мужского рода.";
    const said = [
      { was: "gusta tinte", now: "gusta el tinte", reason: article },
      { was: "la", now: "el", reason: gender },
    ];
    const corrected = "Me gusta el tinte. Vivo en el piso.";
    const text = "Me gusta tinte. Vivo en la piso.";
    const { parts } = markedText(corrected, text, "es", said, PLAYBOOK_CHECKS);
    expect(parts.filter((p) => p.changed).map((p) => [p.was, p.text, p.reason])).toEqual([
      ["tinte", "el tinte", article],
      ["la", "el", gender],
    ]);
  });

  it("keeps the lines and puts each reason on the place that it quotes", () => {
    const said = [
      { was: "gusta tinte", now: "gusta el tinte", reason: "Перед этим словом нужен артикль." },
      { was: "tener", now: "tengo", reason: "Вы говорите о себе." },
    ];
    const corrected = "Yo tengo gato.\nMe gusta el tinte.";
    const text = "Yo tener gato.\nMe gusta tinte.";
    expect(markedText(corrected, text, "es", said, PLAYBOOK_CHECKS).parts).toEqual([
      { text: "Yo ", changed: false },
      { text: "tengo", changed: true, number: 1, was: "tener", reason: "Вы говорите о себе." },
      { text: " gato.\nMe gusta ", changed: false },
      {
        text: "el tinte",
        changed: true,
        number: 2,
        was: "tinte",
        reason: "Перед этим словом нужен артикль.",
      },
      { text: ".", changed: false },
    ]);
  });

  it("shows a fix without a reason that is not one short line of Russian", () => {
    const said = [{ was: "tener", now: "tengo", reason: "First person." }];
    const { parts } = markedText("Tengo gato.", "Tener gato.", "es", said, PLAYBOOK_CHECKS);
    expect(parts[0]).toEqual({ text: "Tengo", changed: true, number: 1, was: "Tener" });
  });

  it("compares a Serbian text in Cyrillic in Latin letters", () => {
    expect(fixes("Ја имам мачка.", "Ја имам мачку.", "sr")).toEqual([[1, "mačka", "mačku"]]);
  });

  it("finds nothing to fix when only the form of marks and spaces differs", () => {
    const corrected = "Er sagt „Ja“ – und geht.";
    expect(markedText(corrected, 'Er  sagt "Ja" - und geht.', "de").parts).toEqual([
      { text: corrected, changed: false },
    ]);
  });
});
