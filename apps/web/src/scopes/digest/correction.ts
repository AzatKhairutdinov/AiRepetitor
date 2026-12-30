// What a Tutor's correction of a lesson does to its Digest: the changes of one topic, and what
// «Сохранить» removes.
import { pointPieces } from "@airepetitor/formats/phrases";
import type {
  Digest,
  DigestBlock,
  DigestExample,
  DigestTable,
  RuleView,
  TableCell,
} from "../../../../../libs/contract/src/client/api.schemas.ts";

/**
 * Where the examples stand in a table that repeats them (the `simple` table that the API builds):
 * its last two columns. A table of forms only has none.
 */
export function exampleColumns(view: RuleView | undefined) {
  const columns = view?.kind === "simple" ? view.table?.columns : undefined;
  if (columns?.at(-2) !== "Пример" || columns.at(-1) !== "Перевод") return undefined;
  return { target: columns.length - 2, translation: columns.length - 1 };
}

/** A topic whose table holds forms only shows no examples, so none can be added to it. */
export const takesExamples = (block: DigestBlock) =>
  !(block.view?.kind === "simple" && block.view.table && !exampleColumns(block.view));

const cellText = (cell: TableCell) => cell.segments.map((s) => s.text).join("");

/** The cell with a new text. A changing part that still stands in the text keeps its mark. */
function retyped(cell: TableCell, text: string): TableCell {
  if (!text) return { segments: [] };
  const changed = cell.segments.filter((s) => s.changed).map((s) => s.text);
  return {
    segments: pointPieces(text, changed).map((p) => ({ text: p.text, changed: p.marked })),
  };
}

const replaced = <T>(items: readonly T[], index: number, item: T) =>
  items.map((old, i) => (i === index ? item : old));

const dropped = <T>(items: readonly T[], index: number) => items.filter((_, i) => i !== index);

const withTable = (block: DigestBlock, table: DigestTable): DigestBlock => ({
  ...block,
  view: { ...block.view!, table },
});

/** The fork of a view with the example of each branch that showed `from` now `to`. */
function withBranchExample(block: DigestBlock, from: string, to: string): DigestBlock {
  const fork = block.view?.fork;
  // An empty phrase names no example.
  if (!fork || !from) return block;
  const branches = fork.branches.map((b) => (b.example === from ? { ...b, example: to } : b));
  return { ...block, view: { ...block.view!, fork: { ...fork, branches } } };
}

export function withExample(
  block: DigestBlock,
  index: number,
  change: Partial<DigestExample>,
): DigestBlock {
  const old = block.examples[index]!;
  const example = { ...old, ...change };
  const next = { ...block, examples: replaced(block.examples, index, example) };
  return withBranchExample(next, old.target, example.target);
}

/** A change of one cell. In a table of examples the example of the row changes with it. */
export function withCell(
  block: DigestBlock,
  row: number,
  column: number,
  text: string,
): DigestBlock {
  const table = block.view?.table ?? block.table!;
  const cells = replaced(table.rows[row]!, column, retyped(table.rows[row]![column]!, text));
  const next = { ...table, rows: replaced(table.rows, row, cells) };
  if (!block.view?.table) return { ...block, table: next };
  const columns = exampleColumns(block.view);
  const changed = withTable(block, next);
  if (columns?.target === column) return withExample(changed, row, { target: text });
  if (columns?.translation === column) return withExample(changed, row, { translation: text });
  return changed;
}

export function withNewExample(block: DigestBlock): DigestBlock {
  const next = { ...block, examples: [...block.examples, { target: "", translation: "" }] };
  const table = block.view?.table;
  if (!table || !exampleColumns(block.view)) return next;
  const row = table.columns.map((): TableCell => ({ segments: [] }));
  return withTable(next, { ...table, rows: [...table.rows, row] });
}

export function withoutExample(block: DigestBlock, index: number): DigestBlock {
  const next = { ...block, examples: dropped(block.examples, index) };
  const table = block.view?.table;
  const cut =
    table && exampleColumns(block.view)
      ? withTable(next, { ...table, rows: dropped(table.rows, index) })
      : next;
  return withBranchExample(cut, block.examples[index]!.target, "");
}

/** Without one row of its table; a row of an example goes with its example. */
export function withoutRow(block: DigestBlock, row: number): DigestBlock {
  if (exampleColumns(block.view)) return withoutExample(block, row);
  const table = block.view?.table ?? block.table!;
  const next = { ...table, rows: dropped(table.rows, row) };
  return block.view?.table ? withTable(block, next) : { ...block, table: next };
}

const filled = (text: string | undefined) => text !== undefined && text.trim() !== "";

/** A list of parts that is left out when it is empty. */
const some = <T>(items: T[]) => (items.length > 0 ? items : undefined);

/** A table without its empty rows; none when no row is left. */
function cleanTable(table: DigestTable | undefined): DigestTable | undefined {
  const rows = table?.rows.filter((row) => row.some((cell) => filled(cellText(cell))));
  return table && rows && rows.length > 0 ? { ...table, rows } : undefined;
}

function cleanView(view: RuleView): RuleView {
  const { table, formulas, fork, picture, scale, lines, kind } = view;
  const branches = fork?.branches.filter((b) => filled(b.form));
  return {
    kind,
    table: cleanTable(table),
    formulas:
      formulas &&
      some(
        formulas.flatMap((formula) => {
          const parts = formula.parts.filter((p) => filled(p.text));
          const result = filled(formula.result) ? formula.result : undefined;
          return parts.length > 0 ? [{ parts, result }] : [];
        }),
      ),
    fork: fork && branches && branches.length > 0 ? { ...fork, branches } : undefined,
    picture: picture && some(picture.filter((mark) => filled(mark.form))),
    scale: scale && some(scale.filter((step) => filled(step.form))),
    lines: lines?.filter(filled),
  };
}

function cleanBlock(block: DigestBlock): DigestBlock {
  // A row of an example table goes with its example, so the two stay in step.
  const emptied = block.examples.flatMap((e, i) => (filled(e.target) ? [] : [i]));
  const kept = emptied.reduceRight(withoutExample, block);
  return {
    ...kept,
    rules: kept.rules.filter(filled),
    table: cleanTable(kept.table),
    view: kept.view && cleanView(kept.view),
  };
}

const isEmpty = ({ title, rules, table, view, examples }: DigestBlock) =>
  !filled(title) &&
  rules.length === 0 &&
  examples.length === 0 &&
  !table &&
  !view?.table &&
  !view?.formulas &&
  !view?.fork &&
  !view?.picture &&
  !view?.scale &&
  !view?.lines?.length;

/** The Digest that «Сохранить» keeps: each emptied field is removed. */
export function cleanDigest(digest: Digest): Digest {
  return {
    ...digest,
    blocks: digest.blocks.map(cleanBlock).filter((block) => !isEmpty(block)),
    words: digest.words
      .filter((w) => filled(w.word))
      .map((w) => (filled(w.note) ? w : { ...w, note: undefined })),
  };
}
