import { describe, expect, it } from "vitest";
import type {
  Dictionary,
  DictionaryWord,
  LanguageCode,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import { alphabetical, headword } from "@/shared/dictionaryWords.ts";
import { moveWord, searchWords } from "./dictionary.ts";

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

/** The words of a Dictionary in the order of the list. */
const order = (words: Dictionary, language: LanguageCode, cyrillic = false) =>
  alphabetical(words, language, cyrillic).map((e) => e.word);

/** The words the search finds. */
const found = (words: Dictionary, query: string, language: LanguageCode = "es") =>
  searchWords(alphabetical(words, language, false), query, language).map((e) => e.word);

describe("the order of the words", () => {
  it("takes no account of the article: «la almohada» stands before «la manta»", () => {
    const words = dictionary(
      { word: "zapato", article: "el", translation: "ботинок" },
      { word: "almohada", article: "la", translation: "подушка" },
      { word: "manta", article: "la", translation: "одеяло" },
    );
    expect(order(words, "es")).toEqual(["almohada", "manta", "zapato"]);
  });

  it("takes no account of a stress mark or of punctuation before the word", () => {
    expect(order(only("casa", "arroz", "árbol", "¿cuánto?"), "es")).toEqual([
      "árbol",
      "arroz",
      "casa",
      "¿cuánto?",
    ]);
  });

  it("keeps ñ a letter of its own", () => {
    expect(order(only("oso", "ñu", "nube"), "es")).toEqual(["nube", "ñu", "oso"]);
  });

  it("keeps č and š, and lj, nj and dž, letters of their own in Serbian", () => {
    const words = only("šuma", "čaj", "sto", "cvet", "ljeto", "luk", "njiva", "nos", "džem", "dan");
    expect(order(words, "sr")).toEqual([
      "cvet",
      "čaj",
      "dan",
      "džem",
      "luk",
      "ljeto",
      "nos",
      "njiva",
      "sto",
      "šuma",
    ]);
  });

  it("orders Serbian words by the Cyrillic form while they show in Cyrillic", () => {
    const words = only("cvet", "grad", "voda", "brat");
    expect(order(words, "sr")).toEqual(["brat", "cvet", "grad", "voda"]);
    expect(order(words, "sr", true)).toEqual(["brat", "voda", "grad", "cvet"]);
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

  it("finds nothing for no letters, and every word that starts with them", () => {
    expect(found(words, "  ")).toEqual([]);
    const many = only(..."abcdefghij".split("").map((end) => `casa${end}`));
    expect(found(many, "c")).toHaveLength(10);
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
