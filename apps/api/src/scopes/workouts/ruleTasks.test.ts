import { describe, expect, it } from "vitest";
import type { RuleView } from "../../../../../libs/contract/src/server/api.schemas.ts";
import { embeddedPlaybook } from "../playbook/index.ts";
import { passesCodeChecks, rightPhrases, ruleTaskOf } from "./ruleTasks.ts";

const { checks } = embeddedPlaybook();

const error = (wrong: string, right: string, hint = "Вспомните правило.") => ({
  kind: "error" as const,
  wrong,
  right,
  translation: "Перевод.",
  hint,
  explanation: "Так говорит правило.",
});

const passes = (wrong: string, right: string, language = "es", view?: RuleView) =>
  passesCodeChecks(error(wrong, right), language, checks, { ...(view && { view }) });

const mark = (form: string) => ({ place: "near" as const, form, caption: "место" });

const PICTURE: RuleView = {
  kind: "picture",
  picture: [mark("*en* la caja"), mark("*tras* la caja")],
};

const SCALE: RuleView = {
  kind: "scale",
  scale: [
    { form: "a *menudo*", caption: "часто" },
    { form: "a *veces*", caption: "иногда" },
  ],
};

describe("«Найди ошибку» with one changed word", () => {
  it.each([
    ["a wrong verb form", "Yo pasamos el día aquí.", "Yo paso el día aquí."],
    ["a wrong number", "Tengo muchas tapa.", "Tengo muchas tapas."],
    ["a wrong choice", "Hay el cuadro aquí.", "Está el cuadro aquí."],
    ["a wrong preposition", "Pienso de ti mucho.", "Pienso en ti mucho."],
  ])("keeps %s", (_, wrong, right) => {
    expect(passes(wrong, right)).toBe(true);
  });

  it.each([
    ["es", "El libro está debajo de mi mesa.", "El libro está encima de mi mesa."],
    ["es", "Él siempre canta aquí.", "Él nunca canta aquí."],
    ["es", "La casa es grande.", "La casa es pequeña."],
    ["en", "The cat is under the table.", "The cat is on the table."],
    ["sr", "Књига је испод стола.", "Књига је изнад стола."],
    ["sr", "Kuća je velika sada.", "Kuća je mala sada."],
  ])("drops an opposite (%s): %s", (language, wrong, right) => {
    expect(passes(wrong, right, language)).toBe(false);
  });

  it.each([
    ["places of the picture", PICTURE, "El gato está tras la caja.", "El gato está en la caja."],
    ["steps of the scale", SCALE, "Voy a veces al cine.", "Voy a menudo al cine."],
  ])("drops two %s", (_, view, wrong, right) => {
    expect(passes(wrong, right)).toBe(true);
    expect(passes(wrong, right, "es", view)).toBe(false);
  });

  it("keeps a wrong form of a word that a place or a step holds", () => {
    expect(passes("El gato duerme en el caja.", "El gato duerme en la caja.", "es", PICTURE)).toBe(
      true,
    );
    expect(passes("Voy a menudos al cine.", "Voy a menudo al cine.", "es", SCALE)).toBe(true);
  });

  it("keeps a choice that a fork of the rule shows", () => {
    const view: RuleView = {
      kind: "fork",
      fork: {
        question: "Что есть?",
        branches: [
          { label: "что-то новое", form: "*hay*", example: "Hay un cuadro." },
          { label: "известная вещь", form: "*está*", example: "Está el cuadro." },
        ],
      },
    };
    expect(passes("Hay el cuadro aquí.", "Está el cuadro aquí.", "es", view)).toBe(true);
  });
});

describe("«Найди ошибку» with a missing word", () => {
  it.each([
    ["es", "El libro está encima la mesa.", "El libro está encima de la mesa."],
    ["es", "Voy casa ahora.", "Voy a casa ahora."],
    ["sr", "Идем школу данас.", "Идем у школу данас."],
  ])("keeps a missing preposition (%s): %s", (language, wrong, right) => {
    expect(passes(wrong, right, language)).toBe(true);
  });

  it.each([
    ["another word", "La casa es.", "La casa es grande."],
    ["a sentence of two words", "Voy casa.", "Voy a casa."],
    ["two missing words", "El libro está la mesa.", "El libro está encima de la mesa."],
    ["a changed word too", "El libro está encima el mesa.", "El libro está encima de la mesa."],
  ])("drops %s", (_, wrong, right) => {
    expect(passes(wrong, right)).toBe(false);
  });

  it("drops a task whose hint names the preposition", () => {
    const named = (hint: string, language: string, wrong: string, right: string) =>
      passesCodeChecks(error(wrong, right, hint), language, checks, {});
    const es = ["Voy casa ahora.", "Voy a casa ahora."] as const;
    expect(named("Перед местом ставят a.", "es", ...es)).toBe(false);
    const sr = ["Књига је столу сада.", "Књига је на столу сада."] as const;
    expect(named("Перед местом ставят na.", "sr", ...sr)).toBe(false);
    // The Russian «на» of the hint is not the Serbian preposition.
    expect(named("Что стоит на месте?", "sr", ...sr)).toBe(true);
  });

  it.each([
    ["in the middle", "El libro está encima la mesa.", "El libro está encima de la mesa.", [3, 4]],
    ["at the start", "Las dos como aquí.", "A las dos como aquí.", [0, undefined]],
    ["at the end", "Es la persona que sueño.", "Es la persona que sueño con.", [4, undefined]],
  ])("takes a tap beside a gap %s", (_, wrong, right, [place, other]) => {
    const built = ruleTaskOf(
      { id: "t1", entryId: "e1", body: error(wrong, right) },
      "topic",
      1,
      "es",
    );
    expect([built.rule!.wrong, built.rule!.wrongToo]).toEqual([place, other]);
  });
});

describe("the phrases of «Впиши форму»", () => {
  const kept = (cue: string, answer: string, phrases: string[], language = "es") =>
    rightPhrases({ cue, answers: [answer], phrases }, language);

  it.each([
    ["es", "poco · tapas", "pocas", "pocas tapas"],
    ["es", "rojo · la casa", "roja", "la casa roja"],
    ["es", "tener · yo", "tengo", "Yo tengo."],
    ["es", "poco · tapas · plural", "pocas", "pocas tapas"],
    ["sr", "мало · соли", "мало", "malo soli"],
  ])("keeps a right phrase (%s): %s", (language, cue, answer, phrase) => {
    expect(kept(cue, answer, [phrase], language)).toEqual([phrase]);
  });

  it.each([
    ["a word that the cue does not give", "pocas las tapas"],
    ["another form of a word of the cue", "pocas tapa"],
    ["another answer", "pocos tapas"],
    ["a word more often than the cue gives it", "pocas tapas tapas"],
    ["the word of the cue before « · »", "poco pocas"],
    ["the answer alone", "pocas"],
    ["no answer", "tapas"],
  ])("drops %s", (_, phrase) => {
    expect(kept("poco · tapas", "pocas", [phrase, "pocas tapas"])).toEqual(["pocas tapas"]);
  });

  it("drops an answer of two words that is apart", () => {
    expect(kept("gustar · yo · mucho", "me gusta", ["me mucho gusta"])).toEqual([]);
  });

  it("drops a phrase with the name of the tense", () => {
    const phrases = ["nosotros hemos hablado pretérito perfecto", "nosotros hemos hablado"];
    expect(kept("hablar · nosotros", "hemos hablado", phrases)).toEqual(["nosotros hemos hablado"]);
  });

  it("takes the answers and the phrases, and shows the form", () => {
    const body = {
      kind: "form" as const,
      cue: "poco · tapas",
      tense: "",
      answers: ["pocas"],
      phrases: ["pocas tapas"],
      translation: "мало закусок",
      hint: "Вспомните род.",
      explanation: "Слово «tapas» женского рода.",
    };
    const built = ruleTaskOf({ id: "t1", entryId: "e1", body }, "topic", 1, "es");
    expect(built).toMatchObject({
      shown: ["pocas"],
      accept: ["pocas", "pocas tapas"],
      withWords: "pocas tapas",
    });
  });
});

describe("the cue of «Впиши форму»", () => {
  const body = (cue: string, tense: string) => ({
    kind: "form" as const,
    cue,
    tense,
    answers: ["tengo"],
    phrases: [],
    translation: "перевод",
    hint: "Вспомните правило.",
    explanation: "Так говорит правило.",
  });

  it.each([
    ["tener · yo", "presente", "tener · yo · presente"],
    ["poco · tapas", "", "poco · tapas"],
    ["rojo · la casa", " ", "rojo · la casa"],
  ])("shows «%s» with the tense «%s»", (cue, tense, shown) => {
    const task = { id: "t1", entryId: "e1", body: body(cue, tense) };
    expect(ruleTaskOf(task, "topic", 1, "es").task).toMatchObject({ cue: shown });
  });

  it.each([
    ["keeps a task with a tense", "tener · yo", "presente", true],
    ["drops a task whose tense gives the answer", "tener · yo", "presente: tengo", false],
    ["drops a task with a tense and no cue", "", "presente", false],
    ["drops a task whose shown cue is too long", "tener · yo", "presente ".repeat(20), false],
  ])("%s", (_, cue, tense, kept) => {
    expect(passesCodeChecks(body(cue, tense), "es", checks, {})).toBe(kept);
  });
});
