// What all files are made of, as the content that pdfmake takes: plain data, so it can go to a Web
// Worker. A block names its look, not its colours or fonts: render.ts holds the style of the page.
import { latinToCyrillic } from "@airepetitor/formats/serbian";
import type {
  DigestExample,
  DigestTable,
  LanguageCode,
  RuleView,
} from "../../../../../libs/contract/src/client/api.schemas.ts";

export type Look =
  | "part"
  | "section"
  | "topic"
  | "rule"
  | "label"
  | "study"
  | "word"
  | "grey"
  | "changed";

/** A part of a line, with its own look. fonts.ts adds `font` to what Onest cannot draw. */
export type Run = string | { text: string; style?: Look; font?: string };

export interface Block {
  text?: string | Run[];
  style?: Look;
  stack?: Block[];
  /** Keeps the block on one page. A block longer than a page breaks. */
  unbreakable?: boolean;
  columns?: Block[];
  columnGap?: number;
  width?: "*";
  table?: {
    widths: "auto"[];
    body: Block[][];
    headerRows: number;
    keepWithHeaderRows: number;
    dontBreakRows: boolean;
  };
  layout?: "thinLines";
  margin?: [left: number, top: number, right: number, bottom: number];
  pageBreak?: "before";
  /** The list of contents, with the number of the page of each block that has `tocItem`. */
  toc?: { title: Block };
  tocItem?: boolean;
  tocMargin?: Block["margin"];
}

/** The file of one «Скачать», ready for render.ts. */
export interface Sheet {
  /** The name of the file, without «.pdf». */
  title: string;
  /** The notebook, as the first page names it. */
  notebook: string;
  content: Block[];
}

/** Puts a text of the studied language into the script chosen on screen. */
export type Show = (text: string) => string;

/** The letters as stored: names and notes keep them on the pages too. */
export const asWritten: Show = (text) => text;

export const show = (language: LanguageCode, cyrillic: boolean): Show =>
  language === "sr" && cyrillic ? latinToCyrillic : asWritten;

/** Blocks that stay on one page. */
export const keep = (stack: Block[]): Block => ({ stack, unbreakable: true });

/** A word or a phrase of the studied language: blue and semibold. */
export const word = (text: string): Run => ({ text, style: "word" });

/** A translation: grey. */
export const grey = (text: string): Run => ({ text, style: "grey" });

export const paragraph = (text: string): Block => ({ text, margin: [0, 0, 0, 4] });

/** A heading inside a rule, e.g. «Почему?», with the space of a new part of the rule above. */
export const label = (text: string): Block => ({ text, style: "label", margin: [0, 8, 0, 0] });

/** One line that never parts from itself at the end of a page, e.g. a word and its translation. */
export const line = (...runs: Run[]): Block => keep([{ text: runs, margin: [0, 0, 0, 2] }]);

export const bullets = (lines: readonly string[], inScript: Show): Block[] =>
  lines.map((text) => line("• ", inScript(text)));

export const examples = (list: readonly DigestExample[], inScript: Show): Block[] =>
  list.map((e) => line(word(inScript(e.target)), " → ", grey(e.translation)));

/** A table of a rule. The changed part of a word is red and bold, as on the card of a verb. */
export function table({ columns, rows }: DigestTable, inScript: Show, heading: Show): Block {
  return {
    table: {
      widths: columns.map(() => "auto"),
      headerRows: 1,
      keepWithHeaderRows: 1,
      dontBreakRows: true,
      body: [
        columns.map((column) => ({ text: heading(column), style: "label" })),
        ...rows.map((row) =>
          columns.map((_, c) => ({
            text: (row[c]?.segments ?? []).map((s) => ({
              text: inScript(s.text),
              style: s.changed ? ("changed" as const) : ("word" as const),
            })),
          })),
        ),
      ],
    },
    layout: "thinLines",
    margin: [0, 2, 0, 6],
  };
}

/**
 * The view of a rule: its table, formulas, fork, the words of its picture and its scale. A file has
 * no drawing. A branch of the fork does not repeat an example that is listed `beside` the view.
 */
export function view(
  { table: rows, formulas, fork, picture, scale }: RuleView,
  all: readonly DigestExample[],
  beside: readonly DigestExample[],
  inScript: Show,
): Block[] {
  const branches = (fork?.branches ?? []).map((branch): Block => {
    const example = all.find((e) => e.target === branch.example);
    const listed = beside.some((e) => e.target === branch.example);
    return keep([
      { text: inScript(branch.label) },
      { text: [word(inScript(branch.form))] },
      ...(listed ? [] : [{ text: [word(inScript(branch.example))] }]),
      ...(listed || !example ? [] : [{ text: [grey(example.translation)] }]),
    ]);
  });
  const pairs = [...(picture ?? []), ...(scale ?? [])];
  return [
    ...(rows ? [table(rows, inScript, inScript)] : []),
    ...(formulas ?? []).map((formula) =>
      line(
        ...formula.parts.flatMap((part, i): Run[] => [
          i > 0 ? " + " : "",
          part.changed ? word(inScript(part.text)) : inScript(part.text),
        ]),
        ...(formula.result ? [" → ", word(inScript(formula.result))] : []),
      ),
    ),
    ...(fork ? [label(inScript(fork.question))] : []),
    // Two forms stand side by side, as on the page; more of them stand one under another.
    ...(branches.length === 2
      ? [
          {
            columns: branches.map((branch) => ({ ...branch, width: "*" as const })),
            columnGap: 16,
            margin: [0, 0, 0, 6] as Block["margin"],
          },
        ]
      : branches.map((branch): Block => ({ ...branch, margin: [0, 0, 0, 4] }))),
    ...pairs.map(({ form, caption }) => line(word(inScript(form)), " – ", grey(inScript(caption)))),
  ];
}
