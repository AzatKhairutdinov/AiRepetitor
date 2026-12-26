// The view of a Textbook sheet (ADR 0032): what a new sheet may hold and what a change of a sheet
// may do. A sheet with no view is an old one: it keeps its look and its text.
import type {
  DigestBlock,
  DigestExample,
  DigestTable,
  RuleView,
  TextbookEdit,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import { sentences } from "../../shared/structured.ts";
import {
  MAX_WHY_SENTENCES,
  drawnView,
  soundView,
  tooLong,
  viewFaults,
  viewForms,
  viewWithoutPairs,
} from "../digest/index.ts";
import type { Violation } from "./dictionary.ts";

/** What a sheet shows. */
export interface SheetParts {
  title: string;
  rule: string[];
  view?: RuleView;
  table?: DigestTable;
  examples: DigestExample[];
  exceptions?: string[];
}

/** An Entry of the Textbook before the edit. */
interface Entry extends SheetParts {
  angles: { materialId: string }[];
  /** The ids of the Entries of «см. также». */
  seeAlso: string[];
}

/** The part of the Textbook the sheet checks read: its Entries by short id. */
interface Entries {
  entryByKey: ReadonlyMap<string, Entry & { id: string }>;
}

/** A sheet as a rule of a Digest, whose view checks it shares. */
export const asBlock = ({ title, rule, view, table, examples }: SheetParts): DigestBlock => ({
  id: "",
  title,
  rules: rule,
  ...(view && { view }),
  ...(table && { table }),
  examples,
});

/** The parts of a new or changed Entry that a model answers for its sheet. */
type SheetAnswer = Pick<Partial<SheetParts>, "view" | "table" | "exceptions">;

/** `old` is the sheet that a change adds to. */
function cleanSheet<T extends SheetAnswer>(
  part: T,
  views: boolean,
  old?: Pick<SheetParts, "view" | "table">,
): T {
  const { view, table, exceptions, ...rest } = part;
  const out = rest as T;
  if (table) out.table = table;
  if (!views) return out;
  if (exceptions?.length) out.exceptions = exceptions;
  // A change of the table of a `simple` sheet keeps its kind: its cells are examples and forms,
  // not captions, and the page does not list those examples again. With no table beside the old
  // view, the `table` of a change is that of the view.
  const addsToSimple =
    old?.view?.kind === "simple" &&
    (view ? view.kind === "table" || view.kind === "simple" : !old.table);
  const rows = view?.table ?? table;
  if (addsToSimple && rows) {
    if (!view?.table) delete out.table;
    out.view = { kind: "simple", table: rows };
    return out;
  }
  // Only code makes the short lines of a retelling.
  if (!view || view.kind === "lines") return out;
  // Only code makes a `simple` table: one that a model writes for another sheet is a table.
  const written: RuleView = view.kind === "simple" ? { ...view, kind: "table" } : view;
  // The table of a table sheet is its view.
  if (written.kind === "table" && !written.table && table) {
    delete out.table;
    out.view = drawnView({ ...written, table }) ?? { ...written, table };
  } else out.view = drawnView(written) ?? written;
  return out;
}

/**
 * The edit with its sheets as the page draws them. Instructions that ask for no views get no view
 * and no exceptions, whatever the model answers. A change of an Entry in `rewritten` adds to no
 * old sheet.
 */
export const cleanSheets = (
  edit: TextbookEdit,
  views: boolean,
  entries: Entries,
  rewritten: ReadonlySet<string> = new Set(),
): TextbookEdit => ({
  ...edit,
  createEntries: edit.createEntries.map((e) => cleanSheet(e, views)),
  updateEntries: edit.updateEntries.map((u) =>
    cleanSheet(u, views, rewritten.has(u.entry) ? undefined : entries.entryByKey.get(u.entry)),
  ),
});

/**
 * The sheets an edit writes in full: the new Entries, and the Entries in `rewritten` that a lesson
 * made again writes anew, of which nothing old stays. `ref` is the new ref or the short id.
 */
export const wholeSheets = (
  entries: Entries,
  edit: TextbookEdit,
  rewritten: ReadonlySet<string>,
): { path: string; ref: string; sheet: SheetParts }[] => [
  ...edit.createEntries.map((e, i) => ({ path: `createEntries.${i}`, ref: e.ref, sheet: e })),
  ...edit.updateEntries.flatMap((u, i) => {
    const old = entries.entryByKey.get(u.entry);
    if (!old || !rewritten.has(u.entry)) return [];
    const { rule = [], view, table, examples = [], exceptions } = u;
    const sheet = { title: old.title, rule, view, table, examples, exceptions };
    return [{ path: `updateEntries.${i}`, ref: u.entry, sheet }];
  }),
];

/** The edit without the pairs of its correction views that are correct language. */
export function editWithoutPairs(
  entries: Entries,
  edit: TextbookEdit,
  correct: readonly string[],
): TextbookEdit {
  const cleaned = <T extends { view?: RuleView }>(part: T, sheet: SheetParts): T =>
    part.view ? { ...part, view: viewWithoutPairs(asBlock(sheet), correct) } : part;
  return {
    ...edit,
    createEntries: edit.createEntries.map((e) => cleaned(e, e)),
    updateEntries: edit.updateEntries.map((u) => {
      // A change keeps the examples of the old sheet that it does not replace.
      const old = entries.entryByKey.get(u.entry);
      return old ? cleaned(u, { ...old, ...u }) : u;
    }),
  };
}

const rowTexts = (table?: DigestTable) =>
  table?.rows.map((row) => row.map((c) => c.segments.map((s) => s.text).join("")).join(" | ")) ??
  [];

/**
 * The rows, branches and other forms of a sheet: a change of it keeps every one. A wrong formula
 * or pair of an older lesson is not one of them: the change may leave it out.
 */
const keptItems = ({ view, table }: Pick<SheetParts, "view" | "table">) => [
  ...rowTexts(view?.table),
  ...rowTexts(table),
  ...(view?.fork?.branches.map((b) => `${b.form} — ${b.example}`) ?? []),
  ...viewForms({ ...(view && soundView(view)), fork: undefined }).map((f) => f.form),
];

const lostItems = (before: readonly string[], after: readonly string[]) =>
  before.filter((item) => !after.includes(item));

const sentenceCount = (paragraphs: readonly string[]) => paragraphs.flatMap(sentences).length;

/** An explanation cut to as many sentences as «Почему?» may hold. */
export function shortExplanation(paragraphs: readonly string[]): string[] {
  if (sentenceCount(paragraphs) <= MAX_WHY_SENTENCES) return [...paragraphs];
  let left = MAX_WHY_SENTENCES;
  return paragraphs.flatMap((paragraph) => {
    const kept = sentences(paragraph).slice(0, left);
    left -= kept.length;
    return kept.length ? [kept.join(" ")] : [];
  });
}

/** The paragraphs of a rule that take it over the limit. */
function longRule(path: string, title: string, rule: readonly string[]): Violation[] {
  const total = sentenceCount(rule);
  const message = `У Пункта «${title}» объяснение длиннее трёх предложений (${total}). Оставьте в rule два-три.`;
  return rule.flatMap((_, j) =>
    sentenceCount(rule.slice(0, j + 1)) > MAX_WHY_SENTENCES
      ? [{ path: `${path}.rule.${j}`, message }]
      : [],
  );
}

/** The long captions of the table and the exceptions of a sheet; its view has its own check. */
function longCaptions(
  path: string,
  title: string,
  { table, exceptions = [] }: Pick<Partial<SheetParts>, "table" | "exceptions">,
  max: number,
): Violation[] {
  const faults = (at: string, captions: readonly string[]) =>
    captions
      .filter((caption) => tooLong(caption, max))
      .map((caption) => ({
        path: `${path}.${at}`,
        message: `У Пункта «${title}» подпись длиннее ${max} слов: «${caption}». Сократите подпись.`,
      }));
  return [
    ...faults("table", table?.columns ?? []),
    ...(table?.rows ?? []).flatMap((row, r) =>
      faults(
        `table.rows.${r}`,
        row.map((c) => c.segments.map((s) => s.text).join("")),
      ),
    ),
    ...exceptions.flatMap((line, j) => faults(`exceptions.${j}`, [line])),
  ];
}

/** A change of an old sheet: it takes only table rows and examples. */
function oldSheetFaults(
  path: string,
  old: Entry,
  change: TextbookEdit["updateEntries"][number],
): Violation[] {
  const v: Violation[] = [];
  const add = (field: string, what: string) =>
    v.push({
      path: `${path}.${field}`,
      message: `Пункт «${old.title}» старый, без вида: ${what}. К нему добавляют только строки таблицы и примеры.`,
    });
  const { rule, view, table, examples, exceptions } = change;
  if (rule && JSON.stringify(rule) !== JSON.stringify(old.rule)) add("rule", "rule не меняйте");
  if (view) add("view", "view не добавляйте");
  if (exceptions) add("exceptions", "exceptions не добавляйте");
  if (table && !old.table) add("table", "новую таблицу не добавляйте");
  else if (
    table &&
    old.table &&
    (table.columns.join("|") !== old.table.columns.join("|") ||
      lostItems(rowTexts(old.table), rowTexts(table)).length)
  )
    add("table", "столбцы и прежние строки таблицы оставьте");
  const phrases = (list: readonly DigestExample[]) => list.map((x) => x.target);
  if (examples && lostItems(phrases(old.examples), phrases(examples)).length)
    add("examples", "прежние примеры оставьте");
  return v;
}

/** A change of a sheet with a view: every old row and branch stays, and the new parts fit. */
function sheetChangeFaults(
  path: string,
  old: Entry,
  change: TextbookEdit["updateEntries"][number],
  max: number,
): Violation[] {
  const { rule, view, table, examples, exceptions } = change;
  const next: SheetParts = {
    ...old,
    view: view ?? old.view,
    table: table ?? old.table,
    examples: examples ?? old.examples,
  };
  const v: Violation[] = [];
  if (view && view.kind !== "simple")
    for (const message of viewFaults(asBlock(next), max, `У Пункта «${old.title}»`))
      v.push({ path: `${path}.view`, message });
  const lost = lostItems(keptItems(old), keptItems(next));
  const changed = [...(view ? ["view"] : []), ...(table ? ["table"] : [])];
  if (lost.length)
    for (const field of changed)
      v.push({
        path: `${path}.${field}`,
        message: `У Пункта «${old.title}» пропали прежние строки или ветки: ${lost.map((x) => `«${x}»`).join(", ")}. Оставьте их и добавьте новое.`,
      });
  if (exceptions && lostItems(old.exceptions ?? [], exceptions).length)
    v.push({
      path: `${path}.exceptions`,
      message: `У Пункта «${old.title}» пропали прежние исключения: оставьте их и добавьте новое.`,
    });
  v.push(...longCaptions(path, old.title, { table, exceptions }, max));
  if (rule) v.push(...longRule(path, old.title, rule));
  return v;
}

/**
 * The Code Checks of the sheets of an edit, for instructions that ask for views: captions of at
 * most `max` words, explanations of at most three sentences, and what a change of a sheet may do.
 * `noExampleNeeded` holds the refs of the sheets written in full that may stay without an example.
 * The Entries in `rewritten` are checked as new sheets.
 */
export function sheetViolations(
  entries: Entries,
  edit: TextbookEdit,
  max: number,
  materialId: string,
  noExampleNeeded: ReadonlySet<string> = new Set(),
  rewritten: ReadonlySet<string> = new Set(),
): Violation[] {
  const v: Violation[] = [];
  /** The Entry before the edit, when the edit adds to it. */
  const kept = (ref: string) => (rewritten.has(ref) ? undefined : entries.entryByKey.get(ref));
  for (const { path, ref, sheet: e } of wholeSheets(entries, edit, rewritten)) {
    // Code builds a `simple` table itself, so it needs no check. A view that passed and then lost
    // its examples in the trim stays.
    const trimmed = !e.examples.length && noExampleNeeded.has(ref);
    if (e.view?.kind !== "simple" && !(trimmed && e.view))
      for (const message of viewFaults(asBlock(e), max, `У Пункта «${e.title}»`))
        v.push({ path: e.view ? `${path}.view` : path, message });
    v.push(...longCaptions(path, e.title, e, max), ...longRule(path, e.title, e.rule));
  }
  for (const [i, u] of edit.updateEntries.entries()) {
    const old = kept(u.entry);
    if (!old) continue;
    const path = `updateEntries.${i}`;
    v.push(...(old.view ? sheetChangeFaults(path, old, u, max) : oldSheetFaults(path, old, u)));
  }
  for (const [i, a] of edit.upsertAngles.entries()) {
    const path = `upsertAngles.${i}`;
    const count = sentenceCount([a.text]);
    if (count > MAX_WHY_SENTENCES)
      v.push({
        path,
        message: `Ракурс «${a.heading}» длиннее трёх предложений (${count}). Оставьте два-три.`,
      });
    const old = kept(a.entry);
    if (old && !old.view && !old.angles.some((x) => x.materialId === materialId))
      v.push({
        path,
        message: `Пункт «${old.title}» старый, без вида: новый Ракурс к нему не добавляйте.`,
      });
  }
  for (const [i, l] of edit.links.entries()) {
    const old = kept(l.entry);
    const target = entries.entryByKey.get(l.seeAlso);
    if (old && !old.view && !(target && old.seeAlso.includes(target.id)))
      v.push({
        path: `links.${i}`,
        message: `Пункт «${old.title}» старый, без вида: новую ссылку «см. также» у него не добавляйте.`,
      });
  }
  return v;
}
