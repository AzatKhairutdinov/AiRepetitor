// The readers of a saved lesson and of a saved Textbook sheet. The app keeps no mistakes (ADR 0046):
// a row saved before holds the list «Частые ошибки», views of kind `correction` («Было → надо») and
// explanations that quote their wrong phrases. The readers take all three out each time a row is
// read, with no model call, and rewrite no row. The contract no longer has these fields, so their
// stored shape is typed here.
import { pointPieces } from "@airepetitor/formats/phrases";
import { type SQLWrapper, and, eq, inArray, like } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import type {
  Digest,
  DigestBlock,
  DigestExample,
  DigestTable,
  RuleView,
  TableCell,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import { material, materialDigest } from "../../db/schema.ts";
import { cell, cellText, pointsOf, ruleTable } from "./digest.ts";
import { plain, sameSides, side, usedAsCorrect } from "./pairs.ts";

/** A view as it may be stored: of kind `correction` it holds pairs «было → надо». */
export type StoredView = Omit<RuleView, "kind"> & {
  kind: RuleView["kind"] | "correction";
  corrections?: { wrong: string; right: TableCell }[];
};

/** A lesson as it may be stored. */
export type StoredDigest = Omit<Digest, "blocks"> & {
  blocks: (Omit<DigestBlock, "view"> & { view?: StoredView })[];
  /** «Частые ошибки». */
  mistakes?: { wrong: string; right: string }[];
};

/** A saved wrong phrase with its right side. */
export interface Pair {
  wrong: string;
  right: string;
}

const viewPairs = (view?: StoredView): Pair[] =>
  (view?.corrections ?? []).map((c) => ({ wrong: c.wrong, right: cellText(c.right) }));

/** The pairs that name a mistake: two equal sides name none. */
const mistakesIn = (pairs: readonly Pair[]) => pairs.filter((p) => !sameSides(p.wrong, p.right));

/** The texts of rules that show a phrase as correct: their examples and tables. */
const shownAsCorrect = (rules: readonly Pick<DigestBlock, "examples" | "table">[]) =>
  rules.flatMap(({ examples, table }) => [
    ...examples.map((e) => e.target),
    ...(table?.rows.flat().map(cellText) ?? []),
  ]);

const lessonTexts = ({ blocks }: StoredDigest) =>
  shownAsCorrect(
    blocks.map(({ view, table, examples }) => ({
      examples,
      table: ruleTable({ view: view as RuleView | undefined, table }),
    })),
  );

const lessonPairs = (digest: StoredDigest) =>
  mistakesIn([...(digest.mistakes ?? []), ...digest.blocks.flatMap((b) => viewPairs(b.view))]);

/**
 * Where a sentence ends: after its mark, before the start of the next one. The period of one Russian
 * letter is that of a short form, so «т. е.» does not split, also before a quote.
 */
const SENTENCE_END = /(?<=[.!?…][»”"]?)(?<!(?<![\p{L}-])\p{sc=Cyrl}\.)(?=\s+[\p{Lu}«¿¡])/u;

/**
 * A cut of texts: it drops each sentence that holds a wrong phrase of `pairs`, outside its right
 * side. A phrase that `correct` uses is correct, so its sentences stay.
 */
function cutter(pairs: readonly Pair[], correct: readonly string[]) {
  // A quick test comes first: a Textbook has many sentences and pairs, and a request little CPU.
  const tests = pairs.map((pair) => ({ ...pair, tail: side(pair.wrong).slice(1) }));
  const quotes = (sentence: string) => {
    const text = plain(sentence);
    return tests.some(
      ({ wrong, right, tail }) =>
        text.includes(tail) &&
        usedAsCorrect(wrong, right, [sentence]) &&
        !usedAsCorrect(wrong, right, correct),
    );
  };
  /** The text without the quoting sentences; the same text when it has none. */
  const text = (value: string) => {
    if (!tests.length) return value;
    const sentences = value.split(SENTENCE_END);
    const kept = sentences.filter((s) => !quotes(s));
    return kept.length < sentences.length ? kept.join("").trim() : value;
  };
  /** Paragraphs, or lines, without the quoting sentences; an emptied one goes. */
  const list = (values: readonly string[]) => values.map(text).filter(Boolean);
  return { text, list };
}

/**
 * A view as the app has it now. «Было → надо» becomes a simple table: the examples of the rule, then
 * each right phrase that is not among them, with no translation. A view of another kind stays the
 * same object, so the exercises of its rule stay.
 */
function currentView(view: StoredView, examples: readonly DigestExample[]): RuleView {
  if (view.kind !== "correction") return view as RuleView;
  const shown = examples.map((e) => ({
    target: e.target,
    right: {
      segments: pointPieces(e.target, pointsOf(e)).map((p) => ({
        text: p.text,
        changed: p.marked,
      })),
    },
    translation: e.translation,
  }));
  for (const { right } of view.corrections ?? []) {
    const target = cellText(right);
    if (!shown.some((row) => sameSides(row.target, target)))
      shown.push({ target, right, translation: "" });
  }
  if (!shown.length) return { kind: "simple" };
  const translated = shown.some((row) => row.translation);
  return {
    kind: "simple",
    table: {
      columns: ["Пример", ...(translated ? ["Перевод"] : [])],
      rows: shown.map((row) => [row.right, ...(translated ? [cell(row.translation)] : [])]),
    },
  };
}

/** A lesson without its mistakes. */
export function withoutMistakes(stored: StoredDigest): Digest {
  const without = cutter(lessonPairs(stored), lessonTexts(stored));
  const { mistakes: _, ...digest } = stored;
  return {
    ...digest,
    about: without.text(digest.about),
    blocks: digest.blocks.map(({ view, ...block }) => ({
      ...block,
      rules: without.list(block.rules),
      ...(view && { view: currentView(view, block.examples) }),
    })),
  };
}

/** The reader of a stored lesson. */
export const readDigest = (json: string) => withoutMistakes(JSON.parse(json) as StoredDigest);

/**
 * The saved lessons of these Profiles (their ids, or a subquery that selects them) that hold a
 * mistake, as one statement of a D1 batch. `savedPairs` reads its rows.
 */
export const lessonsWithMistakes = (
  d: DrizzleD1Database,
  profileIds: readonly string[] | SQLWrapper,
) =>
  d
    .select({ digest: materialDigest.digest })
    .from(materialDigest)
    .innerJoin(material, eq(material.id, materialDigest.materialId))
    // Both lists of pairs name the wrong side `wrong`: a lesson with no such key has no mistake.
    .where(and(inArray(material.profileId, profileIds), like(materialDigest.digest, '%"wrong":%')));

/** The wrong phrases of these saved lessons, each pair once. */
export function savedPairs(lessons: readonly { digest: string }[]): Pair[] {
  const pairs = lessons.flatMap(({ digest }) => {
    const stored = JSON.parse(digest) as StoredDigest;
    const texts = lessonTexts(stored);
    return lessonPairs(stored).filter((p) => !usedAsCorrect(p.wrong, p.right, texts));
  });
  const unique = new Map(pairs.map(({ wrong, right }) => [`${wrong}\n${right}`, { wrong, right }]));
  return [...unique.values()];
}

/** The parts of a saved sheet that may hold a mistake, and those that show a phrase as correct. */
interface StoredSheet<A> {
  rule: string[];
  view?: StoredView;
  table?: DigestTable;
  examples: DigestExample[];
  exceptions?: string[];
  angles: A[];
}

/**
 * The reader of a stored sheet, with the Angles of its lessons. The sheet takes its wrong phrases
 * from its own old view and from `lessons`, those of `savedPairs`. `cut` is set when a text or the
 * view changed: `angles` then names each Angle whose text changed, with its new text, which is empty
 * when nothing is left of it.
 */
export function readSheet<A extends { materialId: string; text: string }, S extends StoredSheet<A>>(
  sheet: S,
  lessons: readonly Pair[],
) {
  const { view: stored, exceptions, ...rest } = sheet;
  const { rule, table, examples, angles } = sheet;
  const view = stored && currentView(stored, examples);
  const correct = shownAsCorrect([
    { examples, table },
    { examples: [], table: stored?.table },
  ]);
  const without = cutter([...mistakesIn(viewPairs(stored)), ...lessons], correct);
  const texts = angles.map((a) => ({ ...a, text: without.text(a.text) }));
  const changed = texts.filter((a, i) => a.text !== angles[i]!.text);
  const cutRule = without.list(rule);
  const cutExceptions = without.list(exceptions ?? []);
  const differs =
    changed.length > 0 ||
    view !== stored ||
    cutRule.join("\n") !== rule.join("\n") ||
    cutExceptions.join("\n") !== (exceptions ?? []).join("\n");
  return {
    ...rest,
    rule: cutRule,
    ...(view && { view }),
    ...(cutExceptions.length > 0 && { exceptions: cutExceptions }),
    angles: texts.filter((a) => a.text),
    ...(differs && {
      cut: { angles: changed.map(({ materialId, text }) => ({ materialId, text })) },
    }),
  };
}
