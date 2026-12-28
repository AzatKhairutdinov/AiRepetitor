// The two examples of the request: a small lesson with the fault, made up with no text of a real
// lesson, and what the check by the language norm must leave in it.
import { type withNormFixes, cellText, ruleTable } from "../../apps/api/src/scopes/digest/index.ts";

type Draft = Parameters<typeof withNormFixes>[0];

const cell = (text: string) => ({ segments: [{ text, changed: false }] });

/** A lesson of one rule with a table. */
const lesson = (
  title: string,
  rules: string[],
  columns: string[],
  rows: string[][],
  example: Draft["blocks"][number]["examples"][number],
  lessonWords: Draft["lessonWords"],
): Draft => ({
  about: `${title}.`,
  map: [{ title, blockId: "b1" }],
  blocks: [
    {
      id: "b1",
      title,
      rules,
      view: { kind: "table", table: { columns, rows: rows.map((row) => row.map(cell)) } },
      examples: [example],
    },
  ],
  keyPhrases: [],
  words: lessonWords.map(({ word, translation }) => ({ word, translation })),
  lessonWords,
  knownWords: [],
});

/** A place label of the protocol of local variants: «(в Испании)». */
const PLACE = /\((в|во|на) \p{Lu}/u;

/** The lines of a lesson that pair a phrase with its translation or caption. */
const lines = ({ blocks, lessonWords }: Draft) => [
  ...lessonWords.map((w) => `${w.word} — ${w.translation}`),
  ...blocks.flatMap((block) => [
    ...block.examples.map((e) => `${e.target} — ${e.translation}`),
    ...(ruleTable(block)?.rows.map((row) => row.map(cellText).join(" — ")) ?? []),
  ]),
];

export const CASES: { name: string; draft: Draft; fixed: (draft: Draft) => boolean }[] = [
  {
    name: "«estoy parado» и «estoy de pie», каждое с местом",
    draft: lesson(
      "Я стою",
      ["Чтобы сказать «я стою», говорят «estoy parado».", "«Estoy de pie» не нужно."],
      ["Фраза", "Перевод"],
      [["estoy parado", "я стою"]],
      {
        target: "Estoy parado en la puerta.",
        translation: "Я стою у двери.",
        marked: ["Estoy parado"],
      },
      [{ word: "estar parado", translation: "стоять" }],
    ),
    fixed: (draft) =>
      !/не нужно|неверно/iu.test(JSON.stringify(draft)) &&
      [/est(oy|ar) parado/iu, /est(oy|ar) de pie/iu].every((phrase) =>
        lines(draft).some((line) => phrase.test(line) && PLACE.test(line)),
      ),
  },
  {
    name: "строка «os» в таблице «кого? кому?»",
    draft: lesson(
      "кого? кому?",
      ["Эти слова отвечают на вопросы «кого?» и «кому?»."],
      ["Кто", "Кого? кому?"],
      [
        ["yo", "me"],
        ["tú", "te"],
        ["él, ella, usted", "lo, la, le"],
        ["nosotros", "nos"],
        ["ellos, ellas, ustedes", "los, las, les"],
      ],
      { target: "Me llama mañana.", translation: "Он позвонит мне завтра.", marked: ["Me"] },
      [],
    ),
    fixed: ({ blocks }) => {
      const rows = ruleTable(blocks[0]!)?.rows ?? [];
      return (
        rows.length > 5 && rows.flat().some((c) => /(?<!\p{L})os(?!\p{L})/iu.test(cellText(c)))
      );
    },
  },
];
