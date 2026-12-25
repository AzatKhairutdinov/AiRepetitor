// Trimming an edit that its fixes did not make right (ADR 0027): code removes the smallest part that
// each Code Check violation names, and the rest goes into the Textbook and the Dictionary. No model
// is called.
import type {
  CodeChecks,
  DigestExample,
  DigestTable,
  TextbookEdit,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import { tableLines } from "../digest/index.ts";
import { folded } from "./dictionary.ts";
import {
  EDIT_LISTS,
  type TextbookView,
  editViolations,
  rewrittenEntries,
  russianViolations,
  textPieces,
} from "./textbook.ts";

export interface TrimInput {
  view: TextbookView;
  materialId: string;
  checks: CodeChecks;
  /** The lesson is made again. */
  redo?: boolean;
}

interface TrimmedEdit {
  edit: TextbookEdit;
  /** The rules of which nothing from this lesson goes in. */
  skipped: string[];
  /** Nothing is left to add. */
  empty: boolean;
}

const piecesOf = (edit: TextbookEdit, lists: readonly (keyof TextbookEdit)[]) =>
  lists.flatMap((list) =>
    Array.from({ length: edit[list]?.length ?? 0 }, (_, i) => `${list}.${i}`),
  );

/** `value` without the array items and object keys at `paths`. */
function prune(value: unknown, path: string, paths: ReadonlySet<string>): unknown {
  if (Array.isArray(value))
    return value.flatMap((item, i) =>
      paths.has(`${path}${i}`) ? [] : [prune(item, `${path}${i}.`, paths)],
    );
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !paths.has(`${path}${key}`))
      .map(([key, item]) => [key, prune(item, `${path}${key}.`, paths)]),
  );
}

/** The edit without the pieces at `paths`, and without what pointed to a removed new part. */
function without(edit: TextbookEdit, paths: ReadonlySet<string>): TextbookEdit {
  const kept = prune(edit, "", paths) as TextbookEdit;
  const gone = (before: { ref: string }[], after: { ref: string }[]) =>
    new Set(before.map((x) => x.ref).filter((ref) => !after.some((x) => x.ref === ref)));
  const topics = gone(edit.createTopics, kept.createTopics);
  const createEntries = kept.createEntries.filter((e) => !topics.has(e.topic));
  const entries = gone(edit.createEntries, createEntries);
  return {
    ...kept,
    createEntries,
    upsertAngles: kept.upsertAngles.filter((a) => !entries.has(a.entry)),
    links: kept.links.filter((l) => !entries.has(l.entry) && !entries.has(l.seeAlso)),
  };
}

interface Fields {
  rule?: string[];
  table?: DigestTable;
  examples?: DigestExample[];
  exceptions?: string[];
}

/** The lines of one field of a rule, to tell whether a change keeps every old one. */
const FIELD_LINES: { [K in keyof Fields]-?: (fields: Fields) => string[] } = {
  rule: (f) => f.rule ?? [],
  table: (f) => (f.table ? tableLines(f.table) : []),
  examples: (f) => (f.examples ?? []).map((x) => `${x.target} — ${x.translation}`),
  exceptions: (f) => f.exceptions ?? [],
};

/**
 * What a trim left empty, and what a change of an old rule may not do: a field that loses an old
 * line, or changes nothing. A view that loses an old row or branch is a Code Check violation. An
 * Entry in `rewritten` is a new sheet: it has no old line to keep.
 */
function emptyPieces(
  view: TextbookView,
  edit: TextbookEdit,
  rewritten: ReadonlySet<string>,
): string[] {
  const noRows = (f: Fields) => f.table !== undefined && f.table.rows.length === 0;
  const created = edit.createEntries.flatMap((e, i) => {
    if (noRows(e)) return [`createEntries.${i}.table`];
    return e.rule.length || e.view || e.table ? [] : [`createEntries.${i}`];
  });
  const updated = edit.updateEntries.flatMap((u, i) => {
    const old = view.entryByKey.get(u.entry);
    const parts = (["rule", "table", "examples", "exceptions"] as const).filter(
      (k) => u[k] !== undefined,
    );
    if (!parts.length && !u.view) return [`updateEntries.${i}`];
    if (noRows(u)) return [`updateEntries.${i}.table`];
    if (rewritten.has(u.entry))
      return u.rule?.length || u.view || u.table ? [] : [`updateEntries.${i}`];
    if (!old) return [];
    const sameView = u.view && JSON.stringify(u.view) === JSON.stringify(old.view);
    return [
      ...(sameView ? [`updateEntries.${i}.view`] : []),
      ...parts.flatMap((field) => {
        const before = FIELD_LINES[field](old);
        const after = FIELD_LINES[field](u);
        const lost = before.some((line) => !after.includes(line));
        return lost || before.join("\n") === after.join("\n")
          ? [`updateEntries.${i}.${field}`]
          : [];
      }),
    ];
  });
  return [...created, ...updated];
}

/** Entries of a new Topic that repeats another one go into that one. */
function moved(edit: TextbookEdit, from: string, to: string): TextbookEdit {
  const createEntries = edit.createEntries.map((e) => (e.topic === from ? { ...e, topic: to } : e));
  return { ...edit, createEntries };
}

/** The names of the rules of `edit` of which `kept` holds nothing. */
function skippedNames(view: TextbookView, edit: TextbookEdit, kept: TextbookEdit): string[] {
  const rules = (e: TextbookEdit) => [
    ...e.createEntries.map((x) => x.title),
    ...[...e.updateEntries, ...e.upsertAngles].flatMap(
      (x) =>
        view.entryByKey.get(x.entry)?.title ??
        e.createEntries.find((n) => n.ref === x.entry)?.title ??
        [],
    ),
  ];
  const missing = (all: string[], left: string[]) => {
    const found = new Set(left.map(folded));
    return all.filter((name) => !found.has(folded(name)));
  };
  return [...new Set(missing(rules(edit), rules(kept)))];
}

/**
 * The edit without what the Code Checks find wrong. It checks again after each removal until
 * nothing is wrong: every pass removes something, so it ends.
 */
export function trimEdit(input: TrimInput, edit: TextbookEdit): TrimmedEdit {
  const { view, materialId, checks, redo = false } = input;
  const rewritten = rewrittenEntries(view, materialId, redo);
  // A sheet written in full may lose its example here and still go in.
  const hadExample = new Set([
    ...edit.createEntries.filter((e) => e.examples.length).map((e) => e.ref),
    ...edit.updateEntries.filter((u) => u.examples?.length).map((u) => u.entry),
  ]);
  let kept = edit;
  for (;;) {
    let wrong = emptyPieces(view, kept, rewritten);
    if (!wrong.length) {
      const violations = editViolations(view, kept, checks, materialId, hadExample, redo);
      for (const { path, sameAs } of violations) {
        const topic = kept.createTopics[Number(path.split(".")[1])];
        if (sameAs && topic) kept = moved(kept, topic.ref, sameAs);
      }
      const russian = textPieces(kept).flatMap((p) =>
        russianViolations(p.own as TextbookEdit, checks).length ? p.path : [],
      );
      wrong = [...violations.map((v) => v.path), ...russian];
    }
    if (!wrong.length) break;
    kept = without(kept, new Set(wrong));
  }
  return {
    edit: kept,
    skipped: skippedNames(view, edit, kept),
    empty: piecesOf(kept, EDIT_LISTS).length === 0,
  };
}
