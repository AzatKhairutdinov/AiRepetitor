import {
  type Entry,
  alphabetical,
  headword,
  listedTopics,
  splitForm,
} from "@/shared/dictionaryWords.ts";
import type {
  Dictionary,
  LanguageCode,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import { type Block, type Show, grey, keep, show, word } from "./sheet.ts";

/**
 * A word with its article, preposition and translation, and under them the short forms from its
 * card. What is red on the card is red here. The example and «Спряжение» are not in a file.
 */
function entry(
  { form, regularForm, principalParts, preposition, translation, ...rest }: Entry,
  inScript: Show,
): Block {
  const [pronoun, stem] = splitForm(form ?? "");
  return {
    ...keep([
      {
        text: [
          word(inScript(headword(rest))),
          ...(preposition ? [{ text: ` ${inScript(preposition)}`, style: "study" as const }] : []),
          " – ",
          grey(translation),
        ],
      },
      ...(form
        ? [
            {
              text: regularForm
                ? [word(inScript(form))]
                : [word(inScript(pronoun)), { text: inScript(stem), style: "changed" as const }],
            },
          ]
        : []),
      ...(principalParts
        ? [
            {
              text: principalParts.flatMap((part, i) => [
                i > 0 ? ", " : "",
                {
                  text: part.form,
                  style: part.irregular ? ("changed" as const) : ("word" as const),
                },
              ]),
            },
          ]
        : []),
    ]),
    margin: [0, 0, 0, 4],
  };
}

/** «Словарь»: every word of the language, in the Topics and the order of the page. */
export function dictionaryPart(
  dictionary: Dictionary,
  language: LanguageCode,
  cyrillic: boolean,
): Block[] {
  const words = alphabetical(dictionary, language, cyrillic);
  const inScript = show(language, cyrillic);
  return [
    { text: "Словарь", style: "part" },
    ...listedTopics(dictionary).flatMap((topic) => {
      const [first, ...rest] = words
        .filter((w) => w.topicId === topic.id)
        .map((w) => entry(w, inScript));
      // The name of a Topic stays with its first word.
      return [keep([{ text: topic.title, style: "topic" }, first!]), ...rest];
    }),
  ];
}
