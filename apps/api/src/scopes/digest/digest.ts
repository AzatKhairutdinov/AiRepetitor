// The Digest of a Material («Карта материала»): its JSON Schema for the model, reading the
// model's answer, the Code Checks (content/checks.yaml), the simple table that takes the place of
// a wrong rule view, the short lines of a retelling and the plain text the Methodologist reads. The
// shape comes from the TypeSpec model `Digest`; nothing here restates it.
import type { ReviewError } from "@airepetitor/flows";
import { pointPieces, pointStarts } from "@airepetitor/formats/phrases";
import { wordGroups } from "@airepetitor/formats/words";
import type {
  CodeChecks,
  Digest,
  DigestBlock,
  DigestExample,
  DigestTable,
  DigestWord,
  TableCell,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import { MaterialsGetDigestResponse as DigestSchema } from "../../../../../libs/contract/src/server/api.zod.ts";
import { plainRussianViolations, sentences, structured, words } from "../../shared/structured.ts";
import { proofText, quoteFound } from "./proof.ts";

/** The Digest as the Tutor answers it: strict schema, reading the answer, its text fields. */
export const digestShape = structured<Digest>("digest", DigestSchema);

/** The most sentences of the explanation of a rule, which stands behind «Почему?». */
const MAX_WHY_SENTENCES = 3;

/** The interface is Russian, so a caption with Cyrillic letters is a Russian one. */
const RUSSIAN = /\p{Script=Cyrillic}/u;

/** An edition with a caption limit asks for rule views; an older one asks for none. */
export const asksForViews = (checks: CodeChecks) => checks.maxCaptionWords !== undefined;

const cellText = (cell: TableCell) => cell.segments.map((s) => s.text).join("");

/** The table of a rule: that of its view or, in a lesson written before the views, its own. */
export const ruleTable = (block: DigestBlock) => block.view?.table ?? block.table;

/** The marked parts of an example that stand in it letter for letter. */
const pointsOf = (example: DigestExample) =>
  (example.marked ?? []).filter((part) => part && example.target.includes(part));

/** An example without its marked parts, which repeat words of `target`. */
const unmarked = ({ target, translation }: DigestExample) => ({ target, translation });

const tooLong = (caption: string, max: number) =>
  RUSSIAN.test(caption) && words(caption).length > max;

/** What is wrong with the view of a rule. A view that stays wrong becomes a simple table. */
function viewFaults(block: DigestBlock, max: number): string[] {
  const table = block.view?.table;
  if (block.view?.kind !== "table" || !table?.rows.length)
    return [`В блоке «${block.title}» нет вида правила: заполните view с kind "table" и таблицей.`];
  return [
    ...(block.examples.length
      ? []
      : [`В блоке «${block.title}» таблица без примеров: добавьте в examples примеры правила.`]),
    ...[...table.columns, ...table.rows.flat().map(cellText)]
      .filter((caption) => tooLong(caption, max))
      .map(
        (caption) =>
          `В блоке «${block.title}» подпись длиннее ${max} слов: «${caption}». Сократите подпись.`,
      ),
  ];
}

/** What is wrong with the explanation and the examples of a rule. */
function ruleFaults(block: DigestBlock): string[] {
  const faults: string[] = [];
  const count = block.rules.flatMap(sentences).length;
  if (count > MAX_WHY_SENTENCES)
    faults.push(
      `В блоке «${block.title}» объяснение длиннее трёх предложений (${count}). Оставьте в rules два-три.`,
    );
  for (const example of block.examples) {
    const points = pointsOf(example);
    if (!example.marked?.length || points.length < example.marked.length)
      faults.push(
        `В блоке «${block.title}» нет метки в примере «${example.target}»: впишите в marked его часть, буква в букву.`,
      );
    for (const part of points)
      if (!pointStarts(example.target, part).length)
        faults.push(
          `В блоке «${block.title}» часть «${part}» стоит в примере «${example.target}» несколько раз: впишите в marked часть длиннее, например всё слово.`,
        );
  }
  return faults;
}

/** The headings of the topics of words, each once. */
const wordTopics = (words: readonly DigestWord[]) => [
  ...new Set(words.flatMap((w) => (w.group?.topic ? [w.group.topic] : []))),
];

/** A word without its group. */
const ungrouped = ({ word, translation, note }: DigestWord): DigestWord => ({
  word,
  translation,
  ...(note ? { note } : {}),
});

/** The checks of a lesson with rule views: it shows captions, not paragraphs. */
function viewViolations(digest: Digest, max: number): string[] {
  return [
    ...digest.blocks.flatMap((block) => [...viewFaults(block, max), ...ruleFaults(block)]),
    ...digest.words
      .filter((w) => w.note && tooLong(w.note, max))
      .map((w) => `Пояснение к слову «${w.word}» длиннее ${max} слов. Сократите подпись.`),
    ...wordTopics(digest.words)
      .filter((topic) => tooLong(topic, max))
      .map((topic) => `Название темы слов «${topic}» длиннее ${max} слов. Сократите подпись.`),
  ];
}

/** Code Check violations in Russian, for the Tutor to fix; empty when the Digest passes. */
export function runCodeChecks(digest: Digest, checks: CodeChecks): string[] {
  const violations: string[] = [];

  // (1) Every branch of the map leads to a block, every block is on the map.
  const blockIds = new Set(digest.blocks.map((b) => b.id));
  const mapped = new Set(digest.map.map((m) => m.blockId));
  for (const item of digest.map)
    if (!blockIds.has(item.blockId))
      violations.push(`Ветка карты «${item.title}» ведёт к блоку ${item.blockId}, которого нет.`);
  for (const block of digest.blocks)
    if (!mapped.has(block.id)) violations.push(`Блока «${block.title}» нет на карте материала.`);
  if (blockIds.size !== digest.blocks.length)
    violations.push("У блоков повторяется id: у каждого блока свой id.");

  // The main phrases and the marked parts repeat words of other fields: they are not counted and
  // not checked again. The words of one topic repeat its heading, which counts once.
  const texts = [
    ...digestShape.texts({
      ...digest,
      keyPhrases: [],
      blocks: digest.blocks.map((b) => ({ ...b, examples: b.examples.map(unmarked) })),
      words: digest.words.map(ungrouped),
    }),
    ...wordTopics(digest.words).map((text) => ({ text, target: false })),
  ];
  // (2) Length of the whole Digest.
  const total = texts.reduce((sum, t) => sum + words(t.text).length, 0);
  if (total > checks.maxWords)
    violations.push(
      `Конспект длиннее ${checks.maxWords} слов (${total}). Сократите: оставьте главное.`,
    );

  // (3) Plain Russian, in Russian fields only.
  violations.push(...plainRussianViolations(texts, checks));
  // (4) Rule views, when the instructions of the lesson ask for them.
  if (checks.maxCaptionWords !== undefined)
    violations.push(...viewViolations(digest, checks.maxCaptionWords));
  return [...new Set(violations)];
}

/**
 * A lesson whose instructions ask for no views gets none, and no groups of words, whatever the
 * model answers.
 */
export function withoutViews(digest: Digest): Digest {
  return {
    ...digest,
    blocks: digest.blocks.map(({ id, title, rules, table, examples }) => ({
      id,
      title,
      rules,
      ...(table ? { table } : {}),
      examples: examples.map(unmarked),
    })),
    words: digest.words.map(ungrouped),
  };
}

/** The findings that make a view wrong. A «пропуск» is about what is not in it. */
const WRONG_VIEW: ReadonlySet<ReviewError["kind"]> = new Set(["факт", "шаблон", "простой русский"]);

const cell = (text: string): TableCell => ({ segments: [{ text, changed: false }] });

/**
 * The forms and examples of a rule, the point of each example marked. With no example, the forms of
 * its table; none when the report faults that table.
 */
function simpleTable(block: DigestBlock, reported: boolean): DigestTable | undefined {
  if (block.examples.length) {
    const points = block.examples.map(pointsOf);
    const withForms = points.some((p) => p.length);
    return {
      columns: [...(withForms ? ["Форма"] : []), "Пример", "Перевод"],
      rows: block.examples.map((example, i) => [
        ...(withForms ? [cell(points[i]!.join(" … "))] : []),
        {
          segments: pointPieces(example.target, points[i]!).map((p) => ({
            text: p.text,
            changed: p.marked,
          })),
        },
        cell(example.translation),
      ]),
    };
  }
  const table = ruleTable(block);
  if (!table || reported) return undefined;
  const forms = table.rows
    .flat()
    .map(cellText)
    .filter((text) => text && !RUSSIAN.test(text));
  return forms.length ? { columns: ["Форма"], rows: forms.map((f) => [cell(f)]) } : undefined;
}

/**
 * The Digest to save: each view that a Code Check or the Methodologist's report still faults
 * becomes a simple table of the forms and examples of its rule. Code builds it, with no model call.
 */
export function withSimpleViews(
  digest: Digest,
  maxCaptionWords: number,
  errors: readonly ReviewError[],
): Digest {
  const quotes = errors.filter((e) => WRONG_VIEW.has(e.kind)).map((e) => e.quote);
  return {
    ...digest,
    blocks: digest.blocks.map((block) => {
      const table = block.view?.table;
      const text = table && proofText(tableLines(table).join("\n"));
      const reported = !!text && quotes.some((quote) => quoteFound(text, quote));
      if (!reported && !viewFaults(block, maxCaptionWords).length) return block;
      const simple = simpleTable(block, reported);
      const { id, title, rules, examples } = block;
      return {
        id,
        title,
        rules,
        examples,
        view: { kind: "simple", ...(simple ? { table: simple } : {}) },
      };
    }),
  };
}

/** The most words of a line of a retelling. */
const MAX_LINE_WORDS = 6;

/** Where a long line is split first: at a dash between spaces or after a punctuation mark. */
const LINE_BREAK = /\s+[—–-]\s+|(?<=[.!?…;:,])\s+/;

/** A text cut between words into lines of at most `MAX_LINE_WORDS` words. */
function betweenWords(text: string): string[] {
  const lines: string[] = [];
  for (const token of text.trim().split(/\s+/)) {
    const longer = lines.length ? `${lines.at(-1)} ${token}` : "";
    if (longer && words(longer).length <= MAX_LINE_WORDS) lines[lines.length - 1] = longer;
    else lines.push(token);
  }
  return lines;
}

/** A text as short lines: a long one is split at punctuation first and between words next. */
function shortLines(text: string): string[] {
  const long = words(text).length > MAX_LINE_WORDS;
  return (long ? text.split(LINE_BREAK) : [text])
    .flatMap(betweenWords)
    .map((line) => line.replace(/[,;:]$/, ""))
    .filter((line) => words(line).length);
}

/**
 * A retelling teaches nothing: it keeps no words, typical mistakes, examples or tables. In a
 * lesson with rule views, the text of a block is short lines, its only view, and there are no main
 * phrases. A lesson whose instructions ask for no views keeps its text as the Tutor wrote it.
 */
export function retellingOnly(digest: Digest, views: boolean): Digest {
  return {
    ...digest,
    blocks: digest.blocks.map(({ id, title, rules, view }) => {
      if (!views) return { id, title, rules, examples: [] };
      // The Tutor writes the lines in `rules`; lines it puts in a view are not lost.
      const written = rules.length ? rules : (view?.lines ?? []);
      return {
        id,
        title,
        rules: [],
        view: { kind: "lines", lines: written.flatMap(shortLines) },
        examples: [],
      };
    }),
    mistakes: [],
    words: [],
    ...(views ? { keyPhrases: [] } : {}),
  };
}

/** A table as text lines; the changing part of a cell is in *stars*. */
export function tableLines(table: DigestTable): string[] {
  return [
    `Таблица: ${table.columns.join(" | ")}`,
    ...table.rows.map((row) =>
      row
        .map((cell) => cell.segments.map((s) => (s.changed ? `*${s.text}*` : s.text)).join(""))
        .join(" | "),
    ),
  ];
}

/** The Digest as plain text with the Learner's section names; blocks are named by title. */
export function digestText(digest: Digest): string {
  const lines: string[] = ["# О чём материал", "", digest.about, "", "# Карта материала", ""];
  for (const item of digest.map) lines.push(`- ${item.title}`);
  for (const block of digest.blocks) {
    lines.push("", `## Блок «${block.title}»`, "", ...block.rules.flatMap((r) => [r, ""]));
    for (const line of block.view?.lines ?? []) lines.push(`- ${line}`);
    const table = ruleTable(block);
    if (table) lines.push(...tableLines(table), "");
    for (const example of block.examples)
      lines.push(`- ${example.target} — ${example.translation}`);
  }
  lines.push("", "# Частые ошибки", "");
  for (const m of digest.mistakes)
    lines.push(`- ${m.wrong} → ${m.right}${m.note ? ` (${m.note})` : ""}`);
  lines.push("", "# Слова", "");
  const wordLine = (w: DigestWord) =>
    `- ${w.word} — ${w.translation}${w.note ? ` (${w.note})` : ""}`;
  const groups = wordGroups(digest.words);
  if (groups.length === 0) lines.push(...digest.words.map(wordLine));
  for (const group of groups) lines.push("", `## ${group.title}`, "", ...group.words.map(wordLine));
  return lines
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
