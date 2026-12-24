import { describe, expect, it } from "vitest";
import type {
  Dictionary,
  DictionaryWord,
  LanguageCode,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import { alphabetical, byLetter, headword, moveWord, searchWords } from "./dictionary.ts";

/** A Dictionary of one Topic. */
const dictionary = (...words: Partial<DictionaryWord>[]): Dictionary => ({
  choices: [],
  topics: [
    {
      id: "t1",
      title: "Дом и быт",
      words: words.map((w, i) => ({ id: `w${i}`, word: "", translation: "слово", ...w })),
    },
  ],
});

const only = (...words: string[]) => dictionary(...words.map((word) => ({ word })));

/** The letter headings of a Dictionary with the words under each. */
const headings = (words: Dictionary, language: LanguageCode, cyrillic = false) =>
  byLetter(alphabetical(words, language, cyrillic), language, cyrillic).map(
    (g) => [g.letter, g.entries.map((e) => e.word)] as const,
  );

/** The words the search suggests. */
const found = (words: Dictionary, query: string, language: LanguageCode = "es") =>
  searchWords(alphabetical(words, language, false), query, language).map((e) => e.word);

describe("the order of the words", () => {
  it("takes no account of the article: «la almohada» stands under A", () => {
    const words = dictionary(
      { word: "zapato", article: "el", translation: "ботинок" },
      { word: "almohada", article: "la", translation: "подушка" },
      { word: "manta", article: "la", translation: "одеяло" },
    );
    expect(headings(words, "es")).toEqual([
      ["A", ["almohada"]],
      ["M", ["manta"]],
      ["Z", ["zapato"]],
    ]);
  });

  it("takes no account of a stress mark or of punctuation before the word", () => {
    expect(headings(only("arroz", "árbol", "¿cuánto?", "casa"), "es")).toEqual([
      ["A", ["árbol", "arroz"]],
      ["C", ["casa", "¿cuánto?"]],
    ]);
  });

  it("keeps ñ a letter of its own", () => {
    expect(headings(only("oso", "ñu", "nube"), "es")).toEqual([
      ["N", ["nube"]],
      ["Ñ", ["ñu"]],
      ["O", ["oso"]],
    ]);
  });

  it("keeps č and š, and lj, nj and dž, letters of their own in Serbian", () => {
    const words = only("šuma", "čaj", "sto", "cvet", "ljeto", "luk", "njiva", "nos", "džem", "dan");
    expect(headings(words, "sr").map(([letter]) => letter)).toEqual([
      "C",
      "Č",
      "D",
      "Dž",
      "L",
      "Lj",
      "N",
      "Nj",
      "S",
      "Š",
    ]);
  });

  it("orders Serbian words by the Cyrillic form while they show in Cyrillic", () => {
    const words = only("cvet", "grad", "voda", "brat");
    expect(headings(words, "sr").map(([letter]) => letter)).toEqual(["B", "C", "G", "V"]);
    expect(headings(words, "sr", true)).toEqual([
      ["Б", ["brat"]],
      ["В", ["voda"]],
      ["Г", ["grad"]],
      ["Ц", ["cvet"]],
    ]);
  });
});

describe("the search", () => {
  const words = dictionary(
    { word: "almohada", article: "la", translation: "подушка" },
    { word: "árbol", article: "el", translation: "дерево; ёлка" },
    { word: "bufanda", article: "la", translation: "шарф на шею" },
    { word: "ñu", article: "el", translation: "антилопа гну" },
  );

  it("finds a learned word by its start, without the article, from the first letter", () => {
    expect(found(words, "a")).toEqual(["almohada", "árbol"]);
    expect(found(words, "ALM")).toEqual(["almohada"]);
    expect(found(words, "arbol")).toEqual(["árbol"]);
    expect(found(words, "mohada")).toEqual([]);
    expect(found(words, "la")).toEqual([]);
  });

  it("finds a word by the start of a word in its translation, with «ё» as «е»", () => {
    expect(found(words, "Подуш")).toEqual(["almohada"]);
    expect(found(words, "ше")).toEqual(["bufanda"]);
    expect(found(words, "на ше")).toEqual(["bufanda"]);
    expect(found(words, "елк")).toEqual(["árbol"]);
    expect(found(words, "ёлк")).toEqual(["árbol"]);
    expect(found(words, "душка")).toEqual([]);
  });

  it("keeps ñ apart from n", () => {
    expect(found(words, "n")).toEqual([]);
    expect(found(words, "Ñ")).toEqual(["ñu"]);
  });

  it("suggests nothing for no letters and at most 8 words", () => {
    expect(found(words, "  ")).toEqual([]);
    const many = only(..."abcdefghij".split("").map((end) => `casa${end}`));
    expect(found(many, "c")).toHaveLength(8);
  });

  it("finds the same Serbian words in Latin and in Cyrillic", () => {
    const serbian = only("ljubav", "čaj", "cvet");
    for (const query of ["lj", "Љу", "ljub"])
      expect(found(serbian, query, "sr"), query).toEqual(["ljubav"]);
    expect(found(serbian, "чај", "sr")).toEqual(["čaj"]);
    expect(found(serbian, "c", "sr")).toEqual(["cvet"]);
    expect(found(serbian, "ц", "sr")).toEqual(["cvet"]);
  });
});

describe("moveWord", () => {
  const word = (id: string) => ({ id, word: id, translation: "слово" });
  const before: Dictionary = {
    choices: [
      { title: "Общие", topics: [{ key: "time", title: "Время и частота" }] },
      {
        title: "По темам жизни",
        topics: [
          { key: "food", title: "Еда и кухня" },
          { key: "home", title: "Дом и быт" },
        ],
      },
    ],
    topics: [
      { id: "t1", title: "Дом и быт", words: [word("a"), word("b")] },
      { id: "t9", title: "Мебель", words: [word("c")] },
    ],
  };
  const names = (d: Dictionary) => d.topics.map((t) => [t.title, t.words.map((w) => w.id)]);

  it("puts the word into a Topic the Dictionary has, and leaves the emptied one", () => {
    expect(names(moveWord(before, "c", { title: "Дом и быт" }))).toEqual([
      ["Дом и быт", ["a", "b", "c"]],
      ["Мебель", []],
    ]);
    expect(names(before)[0]).toEqual(["Дом и быт", ["a", "b"]]);
  });

  it("adds a Topic in its place: «Разобрать», the choices in their order, then older ones", () => {
    const moved = moveWord(
      moveWord(moveWord(before, "a", { title: "Еда и кухня" }), "b", { title: "Время и частота" }),
      "c",
      { title: "Разобрать", unsorted: true },
    );
    expect(names(moved)).toEqual([
      ["Разобрать", ["c"]],
      ["Время и частота", ["b"]],
      ["Еда и кухня", ["a"]],
      ["Дом и быт", []],
      ["Мебель", []],
    ]);
    expect(moved.topics[0]!.unsorted).toBe(true);
    expect(names(moveWord(before, "a", { title: "Старая" })).at(-1)).toEqual(["Старая", ["a"]]);
  });

  it("changes nothing for a word it does not have", () => {
    expect(moveWord(before, "z", { title: "Еда и кухня" })).toBe(before);
  });
});

describe("headword", () => {
  it("writes the article before the word, with no space after an apostrophe", () => {
    expect(headword({ word: "almohada", article: "la" })).toBe("la almohada");
    expect(headword({ word: "eau", article: "l’" })).toBe("l’eau");
    expect(headword({ word: "soñar" })).toBe("soñar");
  });
});
