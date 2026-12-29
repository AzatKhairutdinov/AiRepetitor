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

  const order = "Сказуемое здесь стоит на втором месте: «hat er». Поэтому hat идёт перед er.";
  const moved = { was: "Gestern er hat", now: "Gestern hat er", reason: order };

  it("gives a moved word as one place, with the explanation once", () => {
    const text = "Gestern er hat eine Lampe gekauft.";
    const corrected = "Gestern hat er eine Lampe gekauft.";
    expect(markedText(corrected, text, "de", [moved], PLAYBOOK_CHECKS).parts).toEqual([
      { text: "Gestern ", changed: false },
      { text: "hat er", changed: true, number: 1, was: "er hat", now: "hat er", reason: order },
      { text: " eine Lampe gekauft.", changed: false },
    ]);
  });

  it("gives a word that moved over several words as one place", () => {
    const said = [{ was: "er hat heute keine Zeit", now: "er heute keine Zeit hat", reason: "" }];
    const corrected = "Weil er heute keine Zeit hat.";
    const { parts } = markedText(corrected, "Weil er hat heute keine Zeit.", "de", said);
    expect(parts.filter((p) => p.changed)).toEqual([
      {
        text: "heute keine Zeit hat",
        changed: true,
        number: 1,
        was: "hat heute keine Zeit",
        now: "heute keine Zeit hat",
      },
    ]);
  });

  it("keeps a place with its own fix apart from a longer fix that quotes it too", () => {
    const capital = "Lampe значит «лампа». Существительные пишут с большой буквы.";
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
    const article = "Tinte значит «краска». Перед этим словом нужен артикль.";
    const gender = "Piso значит «этаж». Это слово мужского рода.";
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

  it("keeps the lines and puts each explanation on the place that it quotes", () => {
    const article = "Tinte значит «краска». Перед этим словом нужен артикль.";
    const self = "Tengo значит «у меня есть». Вы говорите о себе.";
    const said = [
      { was: "gusta tinte", now: "gusta el tinte", reason: article },
      { was: "tener", now: "tengo", reason: self },
    ];
    const corrected = "Yo tengo gato.\nMe gusta el tinte.";
    const text = "Yo tener gato.\nMe gusta tinte.";
    expect(markedText(corrected, text, "es", said, PLAYBOOK_CHECKS).parts).toEqual([
      { text: "Yo ", changed: false },
      { text: "tengo", changed: true, number: 1, was: "tener", now: "tengo", reason: self },
      { text: " gato.\nMe gusta ", changed: false },
      {
        text: "el tinte",
        changed: true,
        number: 2,
        was: "tinte",
        now: "el tinte",
        reason: article,
      },
      { text: ".", changed: false },
    ]);
  });

  /** The explanation that the one fix of a letter gets from what the Tutor wrote. */
  const explained = (reason: string, meaning?: string) => {
    const said = [
      { was: "tener", now: "tengo", reason, ...(meaning !== undefined && { meaning }) },
    ];
    return markedText("Yo tengo gato.", "Yo tener gato.", "es", said, PLAYBOOK_CHECKS).parts[1]!
      .reason;
  };

  // The approved samples of the request.
  it.each([
    "«Я завтракаю», от desayunar. Буква y остаётся во всех формах: desayuno, desayunas, desayuna.",
    "Один зуб: el diente, на -e. Во множественном просто добавляем -s: diente → dientes. Так же: noche → noches.",
    "В начале h, она не читается: «уэвос». А j читалась бы как «х». Так же: hola, hotel.",
    "Без значка ударение падало бы на «ка»: слова на гласную читают с ударением на предпоследний слог. Значок переносит его на é. Так же: sofá.",
    "«Он придёт», от venir. В будущем времени основа меняется: vendr- + á. Так же: tener → tendrá.",
    "trae: «приносит», traerá: «принесёт». Берём traer целиком и добавляем á. Так же: comer → comerá.",
    "mi: «мой» (mi casa). mí: «мне, меня» после предлога (para mí). Различает их только значок.",
    "О вкусе еды, которую едят сейчас, говорят estar: la cena está muy buena. Es buena говорят о качестве вообще.",
    // A word of the glossary does not make an explanation wrong.
    "Так мы говорим про урок. Его тема стоит в начале.",
  ])("shows the explanation «%s»", (reason) => {
    expect(explained(reason, "я имею")).toBe(reason);
  });

  it.each([
    ["has one sentence", "Вы говорите о себе."],
    ["has a sentence of more than 20 words", `Так надо. ${"очень ".repeat(20)}длинно.`],
    ["has more than 400 characters", "Это слово женского рода. ".repeat(17)],
    ["is not in Russian", "First person. Use tengo."],
    ["has a stop word", "Это ключевой момент. Его надо запомнить."],
  ])("gives the meaning for an explanation that %s", (_, reason) => {
    expect(explained(reason, "я имею")).toBe("«я имею»");
    expect(explained(reason)).toBeUndefined();
  });

  it("writes an explanation in one line", () => {
    expect(explained("Tengo значит «у меня есть».\nВы говорите о себе.")).toBe(
      "Tengo значит «у меня есть». Вы говорите о себе.",
    );
  });

  it("gives the meaning only when it is a short text in Russian, in one pair of marks", () => {
    expect(explained("", "«я имею»")).toBe("«я имею»");
    expect(explained("", "I have")).toBeUndefined();
    expect(explained("", "я".repeat(101))).toBeUndefined();
  });

  /** The explanation of the one fix, of the letter `was`, with the examples in `list`. */
  const others = (was: string, now: string, list: string, language = "es") => {
    const reason = `Так пишут это слово. Это надо запомнить. Так же: ${list}.`;
    const said = [{ was, now, reason }];
    const { parts } = markedText(now, was, language, said, PLAYBOOK_CHECKS);
    return parts.find((p) => p.changed)?.reason?.replace("Так пишут это слово. ", "");
  };
  const rest = "Это надо запомнить.";

  it.each([
    ["es", "Despues", "Después", "después, también", "también"],
    ["es", "traido", "traído", "¡Traído!; caído и oído", "caído, oído"],
    ["es", "musica", "música", "música (песня, мелодия), página", "página"],
    ["es", "musica", "música", "página — лист, música — музыка", "página — лист"],
    ["es", "musica", "la música", "una música, la página", "la página"],
    ["es", "un cama", "una cama", "una, una mesa", "una mesa"],
    ["es", "trae", "traerá", "traer → traerá, comer → comerá", "comer → comerá"],
    ["en", "an house", "a house", "the house, a horse", "a horse"],
    ["de", "der Lampe", "die Lampe", "eine Lampe, die Tasche", "die Tasche"],
    ["fr", "de le eau", "de l'eau", "l’eau, de l'air", "de l'air"],
    ["sr", "kafa", "kafu", "кафу, воду", "воду"],
  ])("takes the corrected word out of the examples (%s: %s)", (language, was, now, list, left) => {
    expect(others(was, now, list, language)).toBe(`${rest} Так же: ${left}.`);
  });

  it.each([
    ["is another phrase", "un cama", "una cama", "una mesa"],
    ["differs by an accent mark", "mi", "mí", "mi, tú"],
    ["is the word of the Learner, without its accent", "Despues", "Después", "despues и también"],
  ])("keeps the list as written when an example %s", (_, was, now, list) => {
    expect(others(was, now, list)).toBe(`${rest} Так же: ${list}.`);
  });

  it("drops the sentence «Так же:» when its only example is the corrected word", () => {
    expect(others("Despues", "Después", "después")).toBe(rest);
  });

  it("shows changed words without the sentence marks, and keeps them in the letter", () => {
    const { parts } = markedText("Es para mí.", "Es para mi", "es");
    expect(parts[1]).toEqual({ text: "mí.", changed: true, number: 1, was: "mi", now: "mí" });
    const removed = markedText("Comí luego.", "Comi, luego.", "es").parts[0];
    expect(removed).toEqual({ text: "Comí", changed: true, number: 1, was: "Comi", now: "Comí" });
  });

  it("keeps the marks in the list when only they changed", () => {
    const { parts } = markedText("Ich komme heute.", "Ich komme heute", "de");
    expect(parts[1]).toEqual({ text: "heute.", changed: true, number: 1, was: "heute" });
  });

  const eggs = "Huevos значит «яйца». В начале h, она не читается.";
  /** The places of a letter with `juevos` twice, as their numbers, explanations and first places. */
  const twice = (
    said: Parameters<typeof markedText>[3],
    text = "Juevos ricos. Como juevos.",
    corrected = "Huevos ricos. Como huevos.",
  ) =>
    markedText(corrected, text, "es", said, PLAYBOOK_CHECKS)
      .parts.filter((p) => p.changed)
      .map((p) => [p.number, p.reason, p.sameAs]);

  it("explains a mistake that was made again at its first place only", () => {
    expect(twice([{ was: "juevos", now: "huevos", reason: eggs }])).toEqual([
      [1, eggs, undefined],
      [2, undefined, 1],
    ]);
  });

  it("takes the explanation that only the later fix of the same words has", () => {
    const said = [
      { was: "juevos", now: "huevos", reason: "Так же.", meaning: "яйца" },
      { was: "juevos", now: "huevos", reason: eggs },
    ];
    expect(twice(said)).toEqual([
      [1, eggs, undefined],
      [2, undefined, 1],
    ]);
  });

  it("keeps two places when the Tutor quotes another phrase for each", () => {
    const said = [
      { was: "Juevos ricos", now: "Huevos ricos", reason: eggs },
      { was: "Como juevos", now: "Como huevos", reason: eggs },
    ];
    expect(twice(said)).toEqual([
      [1, eggs, undefined],
      [2, eggs, undefined],
    ]);
  });

  it("does not take a missing capital and an extra one for one mistake", () => {
    const said = [{ was: "madrid", now: "Madrid", reason: "" }];
    expect(twice(said, "Es madrid. La Madrid.", "Es Madrid. La madrid.")).toEqual([
      [1, undefined, undefined],
      [2, undefined, undefined],
    ]);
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
